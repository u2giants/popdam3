-- #7506: after redaction, replaying the same capture inserts, updates and
-- withdraws nothing and cannot put the contact value back; addresses are removed
-- from parsed JSON values; two different addresses never become one identity; and
-- the redaction refuses anything but the one value in one row per table.
-- Synthetic rows only; addresses are built at run time. Rollback-only.
begin;

create temp table zz7506 (k text primary key, v jsonb);

-- State as the old loader left it: the value stored as received.
do $seed$
declare
  mail text := 'zz7506' || chr(64) || 'example.test';
  c_guide uuid := gen_random_uuid();
  c_link uuid := gen_random_uuid();
  c_asset uuid := gen_random_uuid();
  v_sl2 uuid;
  g jsonb; l jsonb; a jsonb; v_guide uuid; v_asset uuid;
begin
  insert into plm.wb_capture (capture_id, chunk_number, target, status, captured_at, private_source_commit,
    snapshot_sha256, expected_row_count, captured_by, source_url, started_at)
  values (c_asset, 0, 'wb_asset_normalized', 'validating', '2026-12-01', 'zz', repeat('a', 64), 1, 'zz', 'https://example.test', now()),
         (c_guide, 0, 'wb_style_guide_normalized', 'validating', '2026-12-01', 'zz', repeat('b', 64), 1, 'zz', 'https://example.test', now()),
         (c_link, 0, 'wb_asset_style_guide_normalized', 'validating', '2026-12-01', 'zz', repeat('c', 64), 1, 'zz', 'https://example.test', now());

  a := jsonb_build_object('source_namespace', 'zz7506', 'source_id', 'A1', 'file_name', 'f', 'source_path', 'p',
                          'source_url', 'https://example.test');
  g := jsonb_build_object('source_namespace', 'zz7506', 'fallback_key', 'zz key ' || mail, 'label', E'zz guide\n' || mail,
                          'identity_method', 'natural_key_fallback', 'source_url', 'https://example.test');
  l := jsonb_build_object('asset_namespace', 'zz7506', 'asset_source_id', 'A1', 'style_guide_namespace', 'zz7506',
                          'style_guide_fallback_key', 'zz key ' || mail, 'source_url', 'https://example.test');

  perform plm.sync_wb_normalized_target(c_asset, 'wb_asset_normalized',
    jsonb_build_object('captured_at', '2026-12-01', 'rows', jsonb_build_array(a)), 'mirror_only', 1);
  select id into strict v_asset from plm.wb_asset_normalized where source_namespace = 'zz7506';

  insert into plm.wb_style_guide_normalized (source_namespace, fallback_key, label, identity_method, capture_id, source_url, raw, source_hash)
  values ('zz7506', g ->> 'fallback_key', g ->> 'label', 'natural_key_fallback', c_guide, 'https://example.test', g,
          encode(sha256(convert_to(g::text, 'UTF8')), 'hex'))
  returning id into v_guide;
  insert into plm.wb_asset_style_guide_normalized (asset_id, style_guide_id, capture_id, capture_chunk, source_url, raw, source_hash)
  values (v_asset, v_guide, c_link, 0, 'https://example.test',
          -- Addresses right after a newline, tab, quote and backslash, in a JSON key and in a nested array.
          l || jsonb_build_object('zz key ' || mail, jsonb_build_array(jsonb_build_object('note',
                 E'a\n' || mail || E'\t' || mail || '"' || mail || chr(92) || mail))),
          encode(sha256(convert_to(l::text, 'UTF8')), 'hex'));

  insert into plm.wb_starlabs2_delta_capture (capture_key, source_repository, source_commit_sha, source_manifest_sha256,
    source_captured_at, expected_prop_sg_count, expected_prop_char_count, expected_sub_prop_count, created_by)
  values ('zz7506', 'zz/zz', repeat('d', 40), repeat('e', 64), now(), 1, 0, 0, 'zz')
  returning id into v_sl2;
  insert into plm.wb_starlabs2_property_style_guide (capture_id, property_uuid, property_title, style_guide_name, doc_count, source_row_sha256)
  values (v_sl2, 'zz-uuid', 'zz', 'zz guide ' || mail, 1, repeat('f', 64));

  insert into zz7506 values ('guide', g), ('link', l);
end
$seed$;

-- The redaction refuses a fourth row.
savepoint zz_guard_rows;
insert into plm.wb_style_guide_normalized (source_namespace, fallback_key, label, identity_method, capture_id, source_url, raw, source_hash)
select 'zz7506', 'zz second', 'zz second zz7506' || chr(64) || 'example.test', identity_method, capture_id, source_url, '{}', repeat('9', 64)
  from plm.wb_style_guide_normalized where source_namespace = 'zz7506';
\set ON_ERROR_STOP off
\ir ../migrations/20261226020822_wb_contact_redaction.sql
\set zz_guard :LAST_ERROR_MESSAGE
\set ON_ERROR_STOP on
rollback to savepoint zz_guard_rows;
select set_config('zz7506.guard_rows', :'zz_guard', true);

-- The redaction refuses a second, different address.
savepoint zz_guard_value;
update plm.wb_starlabs2_property_style_guide set style_guide_name = 'zz other' || chr(64) || 'example.test'
 where property_uuid = 'zz-uuid';
\set ON_ERROR_STOP off
\ir ../migrations/20261226020822_wb_contact_redaction.sql
\set zz_guard :LAST_ERROR_MESSAGE
\set ON_ERROR_STOP on
rollback to savepoint zz_guard_value;
select set_config('zz7506.guard_value', :'zz_guard', true);

do $guard$
begin
  if current_setting('zz7506.guard_rows') not like '%expected the three known rows%' then
    raise exception 'the 1/1/1 guard did not refuse a fourth row: %', current_setting('zz7506.guard_rows');
  end if;
  if current_setting('zz7506.guard_value') not like '%different addresses%' then
    raise exception 'the guard did not refuse a second address: %', current_setting('zz7506.guard_value');
  end if;
end
$guard$;

\ir ../migrations/20261226020822_wb_contact_redaction.sql

do $replay$
declare
  c_re constant text := '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}';
  c_guide uuid := gen_random_uuid();
  c_link uuid := gen_random_uuid();
  g jsonb; l jsonb; r record;
  v_target text; v_row jsonb; v_capture uuid;
begin
  select v into g from zz7506 where k = 'guide';
  select v into l from zz7506 where k = 'link';
  if exists (select 1 from plm.wb_style_guide_normalized t where t::text ~ c_re)
     or exists (select 1 from plm.wb_asset_style_guide_normalized t where t::text ~ c_re)
     or exists (select 1 from plm.wb_starlabs2_property_style_guide t where t::text ~ c_re) then
    raise exception 'redaction left a contact value';
  end if;

  -- Parsed values were screened, so every surrounding character survives.
  if not exists (
       select 1 from plm.wb_asset_style_guide_normalized t
        where t.raw -> 'zz key [contact removed]' -> 0 ->> 'note'
              = E'a\n[contact removed]\t[contact removed]"[contact removed]' || chr(92) || '[contact removed]') then
    raise exception 'JSON screening lost or damaged nested values';
  end if;

  -- One capture per target may be in flight: close the seed captures first.
  update plm.wb_capture set status = 'failed', failure_message = 'zz seed' where captured_by = 'zz' and chunk_number = 0;
  insert into plm.wb_capture (capture_id, chunk_number, target, status, captured_at, private_source_commit,
    snapshot_sha256, expected_row_count, captured_by, source_url, started_at)
  values (c_guide, 0, 'wb_style_guide_normalized', 'validating', '2026-12-01', 'zz', repeat('1', 64), 1, 'zz', 'https://example.test', now()),
         (c_link, 0, 'wb_asset_style_guide_normalized', 'validating', '2026-12-01', 'zz', repeat('2', 64), 1, 'zz', 'https://example.test', now());

  for v_target, v_row, v_capture in
    values ('wb_style_guide_normalized', g, c_guide), ('wb_asset_style_guide_normalized', l, c_link)
  loop
    select * into r from plm.sync_wb_normalized_target(v_capture, v_target,
      jsonb_build_object('captured_at', '2026-12-01', 'rows', jsonb_build_array(v_row)), 'mirror_only', 1);
    -- rows_missing counts whatever else the database holds; the synthetic row's
    -- own status is checked below.
    if (r.rows_inserted, r.rows_updated, r.rows_unchanged) is distinct from (0, 0, 1) then
      raise exception 'replay of % changed rows: %', v_target, row_to_json(r);
    end if;
  end loop;

  if (select count(*) from plm.wb_style_guide_normalized where source_namespace = 'zz7506') <> 1
     or (select count(*) from plm.wb_style_guide_normalized where source_namespace = 'zz7506' and status = 'active') <> 1
     or (select count(*) from plm.wb_asset_style_guide_normalized l2
         join plm.wb_style_guide_normalized g2 on g2.id = l2.style_guide_id where g2.source_namespace = 'zz7506') <> 1 then
    raise exception 'replay duplicated or withdrew a row';
  end if;
  if exists (select 1 from plm.wb_style_guide_normalized t where t::text ~ c_re)
     or exists (select 1 from plm.wb_asset_style_guide_normalized t where t::text ~ c_re) then
    raise exception 'replay put a contact value back';
  end if;

  -- A later import with a different address is a different original: refused,
  -- for the guide and for a link naming it.
  for v_target, v_row, v_capture in
    values ('wb_style_guide_normalized',
            g || jsonb_build_object('fallback_key', 'zz key other' || chr(64) || 'example.test',
                                    'label', E'zz guide\nother' || chr(64) || 'example.test'), c_guide),
           ('wb_asset_style_guide_normalized',
            l || jsonb_build_object('style_guide_fallback_key', 'zz key other' || chr(64) || 'example.test'), c_link)
  loop
    begin
      perform plm.sync_wb_normalized_target(v_capture, v_target,
        jsonb_build_object('captured_at', '2026-12-01', 'rows', jsonb_build_array(v_row)), 'mirror_only', 1);
      raise exception 'a different address was merged into an existing guide by %', v_target;
    exception when others then
      if sqlerrm not like '%different original%' then raise; end if;
    end;
  end loop;

  -- A later edit of the same guide is accepted: first another field, then the label.
  -- Each edit then replays without change, and the link still resolves.
  for v_row in
    select v from (values
      (1, g || jsonb_build_object('source_url', 'https://example.test/moved')),
      (2, g || jsonb_build_object('source_url', 'https://example.test/moved',
                                  'label', 'zz guide renamed zz7506' || chr(64) || 'example.test'))) e(o, v)
    order by o
  loop
    select * into r from plm.sync_wb_normalized_target(c_guide, 'wb_style_guide_normalized',
      jsonb_build_object('captured_at', '2026-12-01', 'rows', jsonb_build_array(v_row)), 'mirror_only', 1);
    if (r.rows_inserted, r.rows_updated) is distinct from (0, 1) then
      raise exception 'a later edit of the same guide was not applied: %', row_to_json(r);
    end if;
    select * into r from plm.sync_wb_normalized_target(c_guide, 'wb_style_guide_normalized',
      jsonb_build_object('captured_at', '2026-12-01', 'rows', jsonb_build_array(v_row)), 'mirror_only', 1);
    if (r.rows_inserted, r.rows_updated, r.rows_unchanged) is distinct from (0, 0, 1) then
      raise exception 'replaying the edit changed rows: %', row_to_json(r);
    end if;
  end loop;
  select * into r from plm.sync_wb_normalized_target(c_link, 'wb_asset_style_guide_normalized',
    jsonb_build_object('captured_at', '2026-12-01', 'rows',
      jsonb_build_array(l || jsonb_build_object('source_url', 'https://example.test/moved'))), 'mirror_only', 1);
  if (r.rows_inserted, r.rows_updated) is distinct from (0, 1) then
    raise exception 'a later edit of the same link was not applied: %', row_to_json(r);
  end if;

  -- Two successive imports of a new guide: the first is stored screened, the
  -- second carries another address and is refused; the first still replays.
  v_row := jsonb_build_object('source_namespace', 'zz7506', 'fallback_key', E'zz new\na' || chr(64) || 'example.test',
             'label', E'zz new\na' || chr(64) || 'example.test', 'identity_method', 'natural_key_fallback',
             'source_url', 'https://example.test');
  select * into r from plm.sync_wb_normalized_target(c_guide, 'wb_style_guide_normalized',
    jsonb_build_object('captured_at', '2026-12-01', 'rows', jsonb_build_array(v_row)), 'mirror_only', 1);
  if (r.rows_inserted, r.rows_updated) is distinct from (1, 0)
     or not exists (select 1 from plm.wb_style_guide_normalized
                     where source_namespace = 'zz7506' and fallback_key = E'zz new\n[contact removed]'
                       and raw ->> 'label' = E'zz new\n[contact removed]') then
    raise exception 'a new guide was not stored screened: %', row_to_json(r);
  end if;
  begin
    perform plm.sync_wb_normalized_target(c_guide, 'wb_style_guide_normalized',
      jsonb_build_object('captured_at', '2026-12-01', 'rows', jsonb_build_array(v_row || jsonb_build_object(
        'fallback_key', E'zz new\nb' || chr(64) || 'example.test',
        'label', E'zz new\nb' || chr(64) || 'example.test'))), 'mirror_only', 1);
    raise exception 'successive imports merged two addresses';
  exception when others then
    if sqlerrm not like '%different original%' then raise; end if;
  end;
  select * into r from plm.sync_wb_normalized_target(c_guide, 'wb_style_guide_normalized',
    jsonb_build_object('captured_at', '2026-12-01', 'rows', jsonb_build_array(v_row)), 'mirror_only', 1);
  if (r.rows_inserted, r.rows_updated, r.rows_unchanged) is distinct from (0, 0, 1) then
    raise exception 'replaying the new guide changed rows: %', row_to_json(r);
  end if;

  -- Two identities that screen to the same key are refused, never silently collapsed.
  begin
    update plm.wb_capture set status = 'validating' where capture_id = c_guide and chunk_number = 0;
    perform plm.sync_wb_normalized_target(c_guide, 'wb_style_guide_normalized',
      jsonb_build_object('captured_at', '2026-12-01', 'rows', jsonb_build_array(
        g, g || jsonb_build_object('fallback_key', 'zz key other' || chr(64) || 'example.test'))), 'mirror_only', 1);
    raise exception 'collapsing identities were accepted';
  exception when others then
    if sqlerrm not like '%duplicate identities%' then raise; end if;
  end;
end
$replay$;
rollback;
