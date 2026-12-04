-- Reissue #7496 after #7506. Original 20261225163001 never applied.
-- IF NOT EXISTS lets the disposable fixture replay the older catalog shape.
-- #7496. Licensed rows are loaded only from a protected runtime capture.
-- This landing surface records source observations. Canonical tables have
-- separate exact identity, entitlement, and direct-source requirements.
create table if not exists plm.licensor_catalog_delta_capture (
  portal text not null,
  family text not null,
  capture_key text not null,
  captured_at timestamptz not null,
  source_revision text not null,
  source_sha256 text not null,
  payload_sha256 text not null,
  observation_count integer not null check (observation_count between 1 and 50000),
  imported_at timestamptz not null default now(),
  primary key (portal, family, capture_key)
);

create table if not exists plm.licensor_catalog_delta_observation (
  portal text not null,
  family text not null,
  capture_key text not null,
  subject_key text not null,
  object_key text not null,
  evidence_kind text not null
    check (evidence_kind in ('direct_source_assertion', 'co_occurrence', 'inferred')),
  source_count integer check (source_count >= 0),
  entitled_count integer check (entitled_count >= 0),
  primary key (portal, family, capture_key, subject_key, object_key),
  foreign key (portal, family, capture_key)
    references plm.licensor_catalog_delta_capture (portal, family, capture_key)
);

alter table plm.licensor_catalog_delta_capture enable row level security;
alter table plm.licensor_catalog_delta_observation enable row level security;

revoke all on plm.licensor_catalog_delta_capture, plm.licensor_catalog_delta_observation
  from public, anon, authenticated, service_role;
grant select on plm.licensor_catalog_delta_capture, plm.licensor_catalog_delta_observation
  to service_role;

create or replace function api.import_licensor_catalog_delta(p_capture jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $import$
declare
  v_portal text;
  v_family text;
  v_capture_key text;
  v_captured_at timestamptz;
  v_source_revision text;
  v_source_sha256 text;
  v_payload_sha256 text;
  v_existing_sha256 text;
  v_expected integer;
  v_inserted integer;
  v_evidence_kind text;
begin
  if jsonb_typeof(p_capture) is distinct from 'object'
    or pg_column_size(p_capture) > 20971520 then
    raise exception using errcode = '22023', message = 'Invalid catalog capture envelope';
  end if;

  if (p_capture - array['portal', 'family', 'capture_key', 'captured_at',
        'source_revision', 'source_sha256', 'expected_count', 'rows']) <> '{}'::jsonb
    or jsonb_typeof(p_capture->'rows') is distinct from 'array'
    or jsonb_typeof(p_capture->'expected_count') is distinct from 'number'
    or coalesce(p_capture->>'expected_count', '') !~ '^[1-9][0-9]{0,4}$'
    or jsonb_typeof(p_capture->'portal') is distinct from 'string'
    or jsonb_typeof(p_capture->'family') is distinct from 'string'
    or jsonb_typeof(p_capture->'capture_key') is distinct from 'string'
    or jsonb_typeof(p_capture->'captured_at') is distinct from 'string'
    or jsonb_typeof(p_capture->'source_revision') is distinct from 'string'
    or jsonb_typeof(p_capture->'source_sha256') is distinct from 'string' then
    raise exception using errcode = '22023', message = 'Invalid catalog capture fields';
  end if;

  v_portal := p_capture->>'portal';
  v_family := p_capture->>'family';
  v_capture_key := p_capture->>'capture_key';
  v_source_revision := p_capture->>'source_revision';
  v_source_sha256 := p_capture->>'source_sha256';
  v_expected := (p_capture->>'expected_count')::integer;

  v_evidence_kind := case
    when v_portal in ('disney_dcp', 'marvel_dcp', 'lucasfilm_dcp')
      and v_family = 'guide_property' then 'direct_source_assertion'
    when v_portal = 'warner_starlabs'
      and v_family in ('character_guide_facet', 'character_property_facet') then 'co_occurrence'
    when v_portal = 'nbcu_caf'
      and v_family in ('character_guide_facet', 'character_property_facet',
        'character_ip_family_facet', 'property_ip_family_facet') then 'co_occurrence'
    when v_portal = 'nbcu_caf'
      and v_family = 'related_asset_search' then 'inferred'
    when v_portal = 'paramount_trackerplus'
      and v_family = 'submission_property_product' then 'direct_source_assertion'
    when v_portal = 'nbcu_workfront'
      and v_family = 'submission_property_project' then 'direct_source_assertion'
  end;

  if v_evidence_kind is null
    or v_capture_key !~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$'
    or v_source_revision !~ '^[0-9a-f]{40}$'
    or v_source_sha256 !~ '^[0-9a-f]{64}$'
    or (p_capture->>'captured_at') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$'
    or v_expected > 50000
    or jsonb_array_length(p_capture->'rows') <> v_expected then
    raise exception using errcode = '22023', message = 'Catalog capture identity or count does not match contract';
  end if;
  begin
    v_captured_at := (p_capture->>'captured_at')::timestamptz;
  exception
    when invalid_datetime_format or datetime_field_overflow or invalid_time_zone_displacement_value then
      raise exception using errcode = '22023', message = 'Invalid catalog capture date';
  end;

  if exists (
    select 1 from jsonb_array_elements(p_capture->'rows') as x(observation)
    where jsonb_typeof(observation) is distinct from 'object'
  ) then
    raise exception using errcode = '22023', message = 'Invalid catalog observation shape';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_capture->'rows') as x(observation)
    where (observation - array['subject_key', 'object_key', 'evidence_kind',
          'source_count', 'entitled_count']) <> '{}'::jsonb
      or jsonb_typeof(observation->'subject_key') is distinct from 'string'
      or jsonb_typeof(observation->'object_key') is distinct from 'string'
      or char_length(btrim(observation->>'subject_key')) not between 1 and 512
      or char_length(btrim(observation->>'object_key')) not between 1 and 512
      or octet_length(observation->>'subject_key') > 512
      or octet_length(observation->>'object_key') > 512
      or jsonb_typeof(observation->'evidence_kind') is distinct from 'string'
      or (observation->>'evidence_kind') is distinct from v_evidence_kind
      or (observation->>'subject_key') ~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}'
      or (observation->>'object_key') ~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}'
      or (observation->>'source_count' is not null and (
        jsonb_typeof(observation->'source_count') <> 'number'
        or (observation->>'source_count') !~ '^[0-9]{1,9}$'))
      or (observation->>'entitled_count' is not null and (
        jsonb_typeof(observation->'entitled_count') <> 'number'
        or (observation->>'entitled_count') !~ '^[0-9]{1,9}$'))
  ) then
    raise exception using errcode = '22023', message = 'Catalog observations failed field or provenance validation';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_capture->'rows') as x(observation)
    group by observation->>'subject_key', observation->>'object_key'
    having count(*) > 1
  ) then
    raise exception using errcode = '22023', message = 'Duplicate catalog observation identity';
  end if;

  v_payload_sha256 := encode(sha256(convert_to(p_capture::text, 'UTF8')), 'hex');
  insert into plm.licensor_catalog_delta_capture
    (portal, family, capture_key, captured_at, source_revision, source_sha256,
     payload_sha256, observation_count)
  values
    (v_portal, v_family, v_capture_key, v_captured_at, v_source_revision, v_source_sha256,
     v_payload_sha256, v_expected)
  on conflict (portal, family, capture_key) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 0 then
    select c.payload_sha256 into strict v_existing_sha256
    from plm.licensor_catalog_delta_capture c
    where (c.portal, c.family, c.capture_key) = (v_portal, v_family, v_capture_key);
    if v_existing_sha256 is distinct from v_payload_sha256 then
      raise exception using errcode = '22023', message = 'Catalog capture key has a different payload';
    end if;
    return jsonb_build_object('status', 'unchanged', 'observation_count', v_expected);
  end if;

  insert into plm.licensor_catalog_delta_observation
    (portal, family, capture_key, subject_key, object_key, evidence_kind, source_count, entitled_count)
  select v_portal, v_family, v_capture_key, subject_key, object_key, evidence_kind, source_count, entitled_count
  from jsonb_to_recordset(p_capture->'rows') as x(
    subject_key text, object_key text, evidence_kind text, source_count integer, entitled_count integer);
  return jsonb_build_object('status', 'imported', 'observation_count', v_expected);
end;
$import$;

revoke all on function api.import_licensor_catalog_delta(jsonb) from public, anon, authenticated;
grant execute on function api.import_licensor_catalog_delta(jsonb) to service_role;

-- #7496. Source packet records are supplied at runtime by the locked migration
-- workflow. A scoped observation retains the source report without replacing
-- a published catalog or granting it authority over canonical identities.
create table plm.licensor_catalog_delta_record_batch (
  source_checksum text primary key check (source_checksum ~ '^[0-9a-f]{64}$'),
  source_revision text not null check (source_revision ~ '^[0-9a-f]{40}$'),
  source_family text not null check (source_family ~ '^[a-z][a-z0-9_]{1,95}$'),
  disposition text not null check (btrim(disposition) <> ''),
  source_artifacts jsonb not null check (jsonb_typeof(source_artifacts) = 'array'),
  imported_at timestamptz not null default now()
);

create table plm.licensor_catalog_delta_record (
  source_checksum text not null
    references plm.licensor_catalog_delta_record_batch (source_checksum),
  section text not null check (section ~ '^[a-z][a-z0-9_]{1,95}$'),
  source_position integer not null check (source_position > 0),
  observation jsonb not null check (jsonb_typeof(observation) = 'object'),
  primary key (source_checksum, section, source_position)
);

alter table plm.licensor_catalog_delta_record_batch enable row level security;
alter table plm.licensor_catalog_delta_record enable row level security;

revoke all on plm.licensor_catalog_delta_record_batch, plm.licensor_catalog_delta_record
  from public, anon, authenticated, service_role;
grant select on plm.licensor_catalog_delta_record_batch, plm.licensor_catalog_delta_record
  to service_role;
