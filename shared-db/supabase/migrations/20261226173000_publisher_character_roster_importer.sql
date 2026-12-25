-- popcre/shared-db#8188 (u2giants/popdam3#680, follow-up to #5683)
-- derived-from: none
--
-- Privacy-safe governed RPC for loading publisher-sourced character rosters into
-- core.character and core.taxonomy_source_ref without storing licensed character
-- names in this public repository (same pattern as popcre/shared-db#7793).
--
-- Rules enforced:
--   - Execute is revoked from public, anon, authenticated, service_role and granted
--     only to service_role (standard backend loader route).
--   - Parent core.licensor must match licensor_code uniquely, have status in
--     ('active', 'inactive'), and carry at least one active ColdLion witness in
--     core.taxonomy_source_ref (missing_since is null). Locked FOR SHARE only.
--   - Duplicate normalized names or duplicate source_ids within a packet are refused.
--   - Exact replay of an already-loaded (source_system, source_table, source_id)
--     pointing to the same licensor and normalized name is idempotent (existing
--     core.character row is untouched).
--   - Any conflict on a new source_id against core.character (any status),
--     core.character_alias, or core.taxonomy_source_ref refuses the entire packet.
--   - Both first_seen_at and last_seen_at are populated on core.taxonomy_source_ref.
--   - Zero licensed names appear in this file.

create or replace function api.import_publisher_character_roster(p_packet jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $import$
declare
  v_licensor_code text;
  v_source_system text;
  v_source_table text;
  v_source_url text;
  v_capture_sha256 text;
  v_captured_at text;
  v_issue text;
  v_expected integer;
  v_licensor_id uuid;
  v_licensor_count integer;
  v_coldlion_refs integer;
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_inserted integer := 0;
  v_existing integer := 0;
  v_total integer := 0;
  v_bad_count integer;
  v_dup_count integer;
  v_item record;
  v_norm text;
  v_existing_ref record;
  v_existing_char_name text;
  v_char_id uuid;
begin
  if jsonb_typeof(p_packet) is distinct from 'object'
     or pg_column_size(p_packet) > 1048576 then
    raise exception using errcode = '22023', message = '#8188: invalid publisher character roster envelope';
  end if;

  if (p_packet - array[
        'licensor_code', 'source_system', 'source_table', 'source_url',
        'capture_sha256', 'captured_at', 'expected_count', 'characters', 'issue'
      ]) <> '{}'::jsonb
     or jsonb_typeof(p_packet->'licensor_code') is distinct from 'string'
     or jsonb_typeof(p_packet->'source_system') is distinct from 'string'
     or jsonb_typeof(p_packet->'source_table') is distinct from 'string'
     or jsonb_typeof(p_packet->'source_url') is distinct from 'string'
     or jsonb_typeof(p_packet->'capture_sha256') is distinct from 'string'
     or jsonb_typeof(p_packet->'captured_at') is distinct from 'string'
     or jsonb_typeof(p_packet->'expected_count') is distinct from 'number'
     or jsonb_typeof(p_packet->'characters') is distinct from 'array'
     or (p_packet ? 'issue' and jsonb_typeof(p_packet->'issue') is distinct from 'string') then
    raise exception using errcode = '22023', message = '#8188: invalid publisher character roster field types';
  end if;

  if coalesce(p_packet->>'expected_count', '') !~ '^[1-9][0-9]{0,2}$' then
    raise exception using errcode = '22023', message = '#8188: expected_count must be an integer between 1 and 999';
  end if;

  v_licensor_code := btrim(p_packet->>'licensor_code');
  v_source_system := p_packet->>'source_system';
  v_source_table := p_packet->>'source_table';
  v_source_url := p_packet->>'source_url';
  v_capture_sha256 := p_packet->>'capture_sha256';
  v_captured_at := p_packet->>'captured_at';
  v_issue := coalesce(nullif(btrim(p_packet->>'issue'), ''), 'popcre/shared-db#8188');
  v_expected := (p_packet->>'expected_count')::integer;

  if v_licensor_code = ''
     or v_licensor_code !~ '^[A-Za-z0-9_-]{1,32}$'
     or v_source_system is distinct from 'primary_publisher'
     or v_source_table is distinct from 'publisher_character_roster'
     or v_source_url !~ '^https://'
     or v_capture_sha256 !~ '^[0-9a-f]{64}$'
     or v_captured_at !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$'
     or v_expected not between 1 and 500
     or jsonb_array_length(p_packet->'characters') <> v_expected then
    raise exception using errcode = '22023', message = '#8188: publisher character roster envelope failed validation';
  end if;

  begin
    perform v_captured_at::timestamptz;
  exception
    when invalid_datetime_format or datetime_field_overflow or invalid_time_zone_displacement_value then
      raise exception using errcode = '22023', message = '#8188: invalid captured_at timestamp';
  end;

  select count(*) into v_bad_count
  from jsonb_array_elements(p_packet->'characters') as x(entry)
  where jsonb_typeof(entry) is distinct from 'object'
     or (entry - array['name', 'source_id']) <> '{}'::jsonb
     or jsonb_typeof(entry->'name') is distinct from 'string'
     or jsonb_typeof(entry->'source_id') is distinct from 'string'
     or char_length(btrim(entry->>'name')) = 0
     or char_length(btrim(entry->>'name')) > 200
     or char_length(btrim(entry->>'source_id')) = 0
     or char_length(btrim(entry->>'source_id')) > 512
     or regexp_replace(lower(btrim(entry->>'name')), '[^a-z0-9]', '', 'g') = '';

  if v_bad_count > 0 then
    raise exception using errcode = '22023', message = '#8188: invalid character entry in roster packet';
  end if;

  select count(*) into v_dup_count
  from (
    select regexp_replace(lower(btrim(entry->>'name')), '[^a-z0-9]', '', 'g') as norm_name
    from jsonb_array_elements(p_packet->'characters') as x(entry)
    group by 1
    having count(*) > 1
  ) d;

  if v_dup_count > 0 then
    raise exception using errcode = '22023', message = '#8188: duplicate normalized character names in packet';
  end if;

  select count(*) into v_dup_count
  from (
    select btrim(entry->>'source_id') as source_id
    from jsonb_array_elements(p_packet->'characters') as x(entry)
    group by 1
    having count(*) > 1
  ) d;

  if v_dup_count > 0 then
    raise exception using errcode = '22023', message = '#8188: duplicate source_id values in packet';
  end if;

  select count(*) into v_licensor_count
  from core.licensor l
  where l.code = v_licensor_code
    and l.status in ('active'::app.entity_status, 'inactive'::app.entity_status);

  if v_licensor_count <> 1 then
    raise exception using errcode = '22023', message = '#8188: licensor_code must resolve to exactly one active/inactive core.licensor';
  end if;

  select l.id into strict v_licensor_id
  from core.licensor l
  where l.code = v_licensor_code
    and l.status in ('active'::app.entity_status, 'inactive'::app.entity_status)
  for share;

  select count(*) into v_coldlion_refs
  from core.taxonomy_source_ref r
  where r.entity_schema = 'core'
    and r.entity_table = 'licensor'
    and r.entity_id = v_licensor_id
    and r.source_system = 'coldlion'
    and r.missing_since is null;

  if v_coldlion_refs < 1 then
    raise exception using errcode = '22023', message = '#8188: licensor lacks an active ColdLion taxonomy_source_ref witness';
  end if;

  for v_item in
    select btrim(entry->>'name') as name,
           btrim(entry->>'source_id') as source_id
    from jsonb_array_elements(p_packet->'characters') as x(entry)
    order by btrim(entry->>'source_id')
  loop
    v_norm := regexp_replace(lower(v_item.name), '[^a-z0-9]', '', 'g');

    select r.id, r.entity_schema, r.entity_table, r.entity_id, r.source_licensor_id
    into v_existing_ref
    from core.taxonomy_source_ref r
    where r.source_system = v_source_system
      and r.source_table = v_source_table
      and r.source_id = v_item.source_id;

    if found then
      if v_existing_ref.entity_schema is distinct from 'core'
         or v_existing_ref.entity_table is distinct from 'character'
         or v_existing_ref.source_licensor_id is distinct from v_licensor_id then
        raise exception using errcode = '23505', message = '#8188: existing source_ref belongs to another entity or licensor';
      end if;

      select c.name into v_existing_char_name
      from core.character c
      where c.id = v_existing_ref.entity_id
        and c.licensor_id = v_licensor_id;

      if not found
         or regexp_replace(lower(btrim(v_existing_char_name)), '[^a-z0-9]', '', 'g') is distinct from v_norm then
        raise exception using errcode = '23505', message = '#8188: existing source_ref character mismatches packet entry';
      end if;

      v_existing := v_existing + 1;
      continue;
    end if;

    -- New source_id: refuse any existing identity collision across all statuses.
    if exists (
      select 1 from core.character c
      where c.licensor_id = v_licensor_id
        and (
          regexp_replace(lower(btrim(c.name)), '[^a-z0-9]', '', 'g') = v_norm
          or regexp_replace(lower(coalesce(c.code, '')), '[^a-z0-9]', '', 'g') = v_norm
        )
    ) then
      raise exception using errcode = '23505', message = '#8188: conflicting existing core.character identity; packet abstained';
    end if;

    if exists (
      select 1 from core.character_alias a
      where a.licensor_id = v_licensor_id
        and (
          regexp_replace(lower(btrim(a.alias)), '[^a-z0-9]', '', 'g') = v_norm
          or regexp_replace(lower(btrim(coalesce(a.normalized_alias, ''))), '[^a-z0-9]', '', 'g') = v_norm
        )
    ) then
      raise exception using errcode = '23505', message = '#8188: conflicting existing core.character_alias identity; packet abstained';
    end if;

    if exists (
      select 1 from core.taxonomy_source_ref r
      where r.entity_table = 'character'
        and (
          r.source_id = v_item.source_id
          or (
            (
              r.source_licensor_id = v_licensor_id
              or r.entity_id in (select c.id from core.character c where c.licensor_id = v_licensor_id)
            )
            and (
              regexp_replace(lower(btrim(coalesce(r.source_name, ''))), '[^a-z0-9]', '', 'g') = v_norm
              or regexp_replace(lower(btrim(coalesce(r.source_code, ''))), '[^a-z0-9]', '', 'g') = v_norm
            )
          )
        )
    ) then
      raise exception using errcode = '23505', message = '#8188: conflicting existing core.taxonomy_source_ref identity; packet abstained';
    end if;

    insert into core.character (licensor_id, name, code, status, metadata)
    values (
      v_licensor_id,
      v_item.name,
      null,
      'active'::app.entity_status,
      jsonb_build_object(
        'issue', v_issue,
        'loaded_by', 'api.import_publisher_character_roster',
        'source_system', v_source_system,
        'source_table', v_source_table,
        'source_id', v_item.source_id,
        'source_url', v_source_url,
        'capture_sha256', v_capture_sha256,
        'captured_at', v_captured_at
      )
    )
    returning id into v_char_id;

    insert into core.taxonomy_source_ref (
      entity_schema, entity_table, entity_id,
      source_system, source_table, source_id, source_name,
      confidence, source_licensor_id, raw,
      first_seen_at, last_seen_at
    )
    values (
      'core', 'character', v_char_id,
      v_source_system, v_source_table, v_item.source_id, v_item.name,
      'verified'::app.source_confidence, v_licensor_id,
      jsonb_build_object(
        'issue', v_issue,
        'loaded_by', 'api.import_publisher_character_roster',
        'source_url', v_source_url,
        'capture_sha256', v_capture_sha256,
        'captured_at', v_captured_at
      ),
      v_now, v_now
    );

    v_inserted := v_inserted + 1;
  end loop;

  select count(*) into v_dup_count
  from (
    select regexp_replace(lower(btrim(c.name)), '[^a-z0-9]', '', 'g') as norm_name
    from core.character c
    where c.licensor_id = v_licensor_id
      and c.status not in ('archived'::app.entity_status, 'deleted'::app.entity_status)
    group by 1
    having count(*) > 1
  ) d;

  if v_dup_count > 0 then
    raise exception using errcode = '23505', message = '#8188: duplicate normalized character names remain for licensor';
  end if;

  select count(*) into v_total
  from core.character c
  where c.licensor_id = v_licensor_id
    and c.status not in ('archived'::app.entity_status, 'deleted'::app.entity_status);

  return jsonb_build_object(
    'licensor_code', v_licensor_code,
    'licensor_id', v_licensor_id,
    'expected_count', v_expected,
    'inserted_count', v_inserted,
    'existing_count', v_existing,
    'total_characters', v_total
  );
end;
$import$;

revoke all on function api.import_publisher_character_roster(jsonb) from public, anon, authenticated, service_role;
grant execute on function api.import_publisher_character_roster(jsonb) to service_role;

comment on function api.import_publisher_character_roster(jsonb) is
  'Governed, idempotent, service_role-only loader for publisher-sourced character rosters into core.character and core.taxonomy_source_ref (popcre/shared-db#8188).';
