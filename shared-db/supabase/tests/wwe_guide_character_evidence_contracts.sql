-- Disposable database only. Synthetic capture, catalog rows and assertions roll back.
begin;

do $fixture$
declare
  v_capture constant uuid := '74740000-0000-0000-0000-000000000001';
  v_licensor uuid;
  v_talent uuid;
  v_other_talent uuid;
begin
  select id into v_licensor from core.licensor where code = 'WW';
  if v_licensor is null then
    insert into plm.licensing_write_authorization
      (backend_pid, transaction_id, target_table, write_kind, plan_id, plan_hash,
       actor, protected_columns, expires_at)
    values (pg_backend_pid(), txid_current(), 'core.licensor', 'scrape_consolidation',
            gen_random_uuid(), repeat('a',64), 'ZZTEST-7474',
            array['name','code','status'], clock_timestamp() + interval '1 minute');
    insert into core.licensor (name, code, status)
    values ('ZZTEST licensor 7474', 'WW', 'active')
    returning id into v_licensor;
  end if;

  insert into core.character (licensor_id, name, status)
  values (v_licensor, 'ZZTEST talent A 7474', 'active') returning id into v_talent;
  insert into core.character (licensor_id, name, status)
  values (v_licensor, 'ZZTEST talent B 7474', 'active') returning id into v_other_talent;

  insert into core.taxonomy_source_ref
    (entity_schema, entity_table, entity_id, source_system, source_table, source_id)
  values ('core', 'character', v_talent, 'wwe_bam', 'plm.wwe_asset_folder', 'ZZTEST-7474-root-a'),
         ('core', 'character', v_other_talent, 'wwe_bam', 'plm.wwe_asset_folder', 'ZZTEST-7474-root-b');

  insert into plm.wwe_creative_capture
    (id, capture_key, source_repository, source_commit_sha, source_manifest_sha256,
     portal_base_url, source_captured_at, load_completed_at, status, expected_counts,
     guidelines_visible, guidelines_reported, raw_summary, created_by)
  values (v_capture, 'ZZTEST-7474', 'ZZTEST-repo', repeat('a',40), repeat('b',64),
          'https://example.invalid', '2099-01-01Z', now(), 'complete', '{}',
          277, 277, '{}', 'ZZTEST');
  insert into plm.wwe_creative_brand (capture_id, brand_source_id, brand_label, raw)
  values (v_capture, 'ZZTEST-brand', 'ZZTEST brand', '{}');
  insert into plm.wwe_asset_library (capture_id, library_source_id, brand_source_id, library_label, raw)
  values (v_capture, 'ZZTEST-lib', 'ZZTEST-brand', 'ZZTEST library', '{}');

  -- The roots deliberately have identical labels, opaque paths and no library key in raw.
  insert into plm.wwe_asset_folder
    (capture_id, folder_source_id, parent_folder_source_id, folder_label, folder_path, folder_depth, raw)
  values (v_capture, 'ZZTEST-7474-root-a', null, 'ZZTEST root', '/opaque-first', 1, '{}'),
         (v_capture, 'ZZTEST-7474-root-b', null, 'ZZTEST root', '/opaque-second', 1, '{}'),
         (v_capture, 'ZZTEST-7474-unmapped', null, 'ZZTEST unmapped', '/opaque-third', 1, '{}'),
         (v_capture, 'ZZTEST-7474-child', 'ZZTEST-7474-root-a', 'ZZTEST child', '/opaque-child', 2, '{}');

  insert into plm.wwe_style_guide
    (capture_id, guideline_source_id, brand_source_id, guideline_label, source_url, raw)
  select v_capture, 'ZZTEST-7474-' || n, 'ZZTEST-brand',
         case when n <= 275 then 'ZZTEST guide ' || n else 'ZZTEST ambiguous' end,
         'https://example.invalid/guide', '{}'
  from generate_series(1,277) n;
  insert into core.style_guide (licensor_id, name, code, status)
  select v_licensor, g.guideline_label || ' ' || g.guideline_source_id,
         'wwe:' || g.guideline_source_id, 'active'
  from plm.wwe_style_guide g where g.capture_id = v_capture;

  insert into plm.wwe_asset (capture_id, asset_source_id, library_source_id, file_name, source_hash, raw)
  select v_capture, n::text, 'ZZTEST-lib', 'zztest-' || n || '.jpg', repeat('e',64), '{}'
  from generate_series(1,280) n;
  insert into plm.wwe_asset_folder_member (capture_id, asset_source_id, folder_source_id, raw)
  select v_capture, n::text,
         case when n = 280 then 'ZZTEST-7474-unmapped' else 'ZZTEST-7474-child' end, '{}'
  from generate_series(1,280) n;
  insert into plm.wwe_asset_folder_member (capture_id, asset_source_id, folder_source_id, raw)
  values (v_capture, '1', 'ZZTEST-7474-root-a', '{}'),
         (v_capture, '279', 'ZZTEST-7474-root-b', '{}');

  insert into plm.wwe_tag (capture_id, tag_source_key, tag_label, normalized_tag_label, raw)
  select v_capture, n::text, 'ZZTEST guide ' || n, 'zztest guide ' || n, '{}'
  from generate_series(1,275) n;
  insert into plm.wwe_tag (capture_id, tag_source_key, tag_label, normalized_tag_label, raw)
  values (v_capture, 'ambiguous', 'ZZTEST ambiguous', 'zztest ambiguous', '{}');
  insert into plm.wwe_asset_tag (capture_id, asset_source_id, tag_source_key, tag_value, tag_source, raw)
  select v_capture, n::text, n::text, '  ZZTEST   GUIDE ' || n || '  ', 'manual', '{}'
  from generate_series(1,275) n;
  insert into plm.wwe_asset_tag (capture_id, asset_source_id, tag_source_key, tag_value, tag_source, raw)
  values (v_capture, '276', 'ambiguous', 'ZZTEST ambiguous', 'manual', '{}'),
         (v_capture, '277', '1', 'ZZTEST guide 1', 'machine_generated', '{}'),
         (v_capture, '278', '1', 'ZZTEST guide 1', 'manual', '{}'),
         (v_capture, '278', '2', 'ZZTEST guide 2', 'manual', '{}'),
         (v_capture, '279', '1', 'ZZTEST guide 1', 'manual', '{}'),
         (v_capture, '280', '1', 'ZZTEST guide 1', 'manual', '{}');
end
$fixture$;

\ir ../migrations/20261225161112_wwe_inferred_guide_character_evidence.sql
\ir ../migrations/20261225161112_wwe_inferred_guide_character_evidence.sql

do $assert$
begin
  if (
    select count(*)
    from core.style_guide_character_source_edge e
    join core.character ch on ch.id = e.character_id
    where e.metadata ->> 'capture_id' = '74740000-0000-0000-0000-000000000001'
      and e.evidence_kind = 'inferred' and not e.is_direct_source_relationship
      and e.observation_count = 1 and e.is_current and ch.name = 'ZZTEST talent A 7474'
  ) <> 275 then
    raise exception '#7474: inference retained an ambiguous or synthetic negative-case photo';
  end if;
  if exists (
    select 1
    from core.style_guide_character edge
    join core.style_guide guide on guide.id = edge.style_guide_id
    where guide.code like 'wwe:ZZTEST-7474-%'
  ) then
    raise exception '#7474: inferred evidence created a canonical guide pair';
  end if;
end
$assert$;

rollback;
