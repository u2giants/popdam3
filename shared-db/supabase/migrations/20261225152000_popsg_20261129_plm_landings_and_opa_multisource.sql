-- Issue popcre/shared-db#7232 (claim #7241):
--   1. Multi-source optionSourceID support (1007, 7, 15) on plm.opa_property_character
--      and plm.sync_opa_property_character so Disney+Marvel (7) and Lucasfilm (15)
--      two-scope OPA captures can sync into plm.opa_property_character cleanly.
--   2. Additive plm.* landing tables for saved 2026-11-29 portal bundles:
--      - Disney DCP Vault 21-tile style-guide index (plm.dcp_tile_style_guide_*)
--      - Warner Bros. STARLABS 2.0 2026-11-29 delta (plm.wb_starlabs2_*)
--      - NBCU 2026-11-29 submissions choices & CAF tags (plm.caf_taxonomy_capture, caf_submission_choice, caf_tag)
--      - Paramount 2026-11-29 facet & caret-pair delta (plm.pmt_facet_delta_*)
--   3. Extend public.popsg_file_scrape_characters(uuid[]) with Sesame (plm.sesame_asset)
--      and Marvel DCP Vault (plm.marvel_dcp_asset) filename character lookups.
--
-- derived-from: 20260814210518, 20261225151501

-- ============================================================================
-- 1. OPA multi-source optionSourceID support (1007, 7, 15)
-- ============================================================================
alter table plm.opa_property_character
  drop constraint if exists opa_property_character_option_source_chk;

alter table plm.opa_property_character
  add constraint opa_property_character_option_source_chk
  check (option_source_id in (1007, 7, 15));

create or replace function plm.sync_opa_property_character(
  p_snapshot            jsonb,
  p_mode                text    default 'mirror_only',
  p_max_shrink_fraction numeric default 0.10
)
returns table (
  mode              text,
  captured_at       date,
  rows_seen         integer,
  rows_inserted     integer,
  rows_updated      integer,
  rows_unchanged    integer,
  rows_missing      integer,
  distinct_property integer,
  distinct_character integer,
  snapshot_hash     text
)
language plpgsql
security definer
set search_path = plm, core, public, extensions
as $$
declare
  v_role        text := auth.role();
  v_rows        jsonb;
  v_captured    date;
  v_source_url  text;
  v_lob         text;
  v_hash        text;
  v_seen        integer := 0;
  v_before      integer := 0;
  v_ins         integer := 0;
  v_upd         integer := 0;
  v_unch        integer := 0;
  v_missing     integer := 0;
  v_dprop       integer := 0;
  v_dchar       integer := 0;
  v_bad         integer := 0;
  v_dupes       integer := 0;
  v_conflicts   integer := 0;
  v_sample      text;
  v_first_ord   integer;
  v_shrink      numeric;
begin
  -- G1. PRIVILEGE. Non-null role AND positive match; see plm.opa_loader_privilege_ok.
  if not plm.opa_loader_privilege_ok(v_role, session_user) then
    raise exception
      using message = format(
        'OPA import refused: effective JWT role %L / session_user %L is not permitted to '
        'load plm.opa_property_character. Run this through the shared-db apply workflow '
        'or as service_role.', coalesce(v_role, '<null>'), coalesce(session_user, '<null>')),
      errcode = 'P0001';
  end if;

  -- G2. MODE. mirror_only is the only mode that exists.
  if p_mode is distinct from 'mirror_only' then
    raise exception 'OPA import refused: mode %L is not supported; only mirror_only exists. '
      'Resolution and promotion are open owner decisions and have no code path.', p_mode
      using errcode = 'P0001';
  end if;

  -- G3. Serialize overlapping runs.
  perform pg_advisory_xact_lock(hashtext('plm.sync_opa_property_character')::bigint);

  -- G4. SNAPSHOT SHAPE.
  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object' then
    raise exception 'OPA import refused: snapshot must be a jsonb object, got %.',
      coalesce(jsonb_typeof(p_snapshot), 'null') using errcode = 'P0001';
  end if;

  v_rows := p_snapshot -> 'rows';
  if v_rows is null or jsonb_typeof(v_rows) <> 'array' then
    raise exception 'OPA import refused: snapshot.rows must be an array, got %.',
      coalesce(jsonb_typeof(v_rows), 'missing') using errcode = 'P0001';
  end if;

  v_seen := jsonb_array_length(v_rows);
  if v_seen = 0 then
    raise exception 'OPA import refused: snapshot.rows is empty. An empty payload aborts '
      'before any mirror write so a failed extract cannot look like a successful one.'
      using errcode = 'P0001';
  end if;

  -- G5. PROVENANCE. Explicit, never derived from a clock.
  begin
    v_captured := (p_snapshot ->> 'captured_at')::date;
  exception when others then
    v_captured := null;
  end;
  if v_captured is null then
    raise exception 'OPA import refused: snapshot.captured_at is missing or not a date '
      '(got %L). It must be supplied explicitly and never derived from now().',
      p_snapshot ->> 'captured_at' using errcode = 'P0001';
  end if;

  v_source_url := btrim(coalesce(p_snapshot ->> 'source_url', ''));
  if v_source_url = '' then
    raise exception 'OPA import refused: snapshot.source_url is missing or blank. Every '
      'row must carry its own provenance.' using errcode = 'P0001';
  end if;

  v_lob := coalesce(p_snapshot ->> 'line_of_business', 'Home');
  if v_lob <> 'Home' then
    raise exception 'OPA import refused: line_of_business %L is not Home. This landing is '
      'scoped to the Home line of business only; another LOB needs its own reviewed '
      'migration, not a silent load.', v_lob using errcode = 'P0001';
  end if;

  -- G6. ROW SHAPE. Every row must carry both natural-key IDs as numbers, non-blank
  --     names, and an allowed optionSourceID (1007 legacy, 7 Disney+Marvel, 15 Lucas).
  select count(*) filter (where f.reason is not null),
         min(f.ord) filter (where f.reason is not null),
         (array_agg(f.reason order by f.ord) filter (where f.reason is not null))[1]
  into v_bad, v_first_ord, v_sample
  from (
    select r.ord,
      case
        when jsonb_typeof(r.value) <> 'object'                             then 'row is not a JSON object'
        when jsonb_typeof(r.value -> 'licensedPropertyID') <> 'number'     then 'licensedPropertyID is not a number'
        when jsonb_typeof(r.value -> 'characterID') <> 'number'            then 'characterID is not a number'
        when jsonb_typeof(r.value -> 'brandPropertyID') <> 'number'        then 'brandPropertyID is not a number'
        when jsonb_typeof(r.value -> 'optionSourceID') <> 'number'         then 'optionSourceID is not a number'
        when btrim(coalesce(r.value ->> 'property', '')) = ''              then 'property name is blank'
        when btrim(coalesce(r.value ->> 'character', '')) = ''             then 'character name is blank'
        when (r.value ->> 'optionSourceID')::bigint not in (1007, 7, 15)   then 'optionSourceID is not in (1007, 7, 15)'
      end as reason
    from jsonb_array_elements(v_rows) with ordinality as r(value, ord)
  ) f;

  if v_bad > 0 then
    raise exception 'OPA import refused: % of % row(s) failed the shape check. First '
      'offender is row % (1-based, excluding the CSV header): %. Row content is '
      'deliberately NOT included -- look it up by ordinal in the source extract. '
      'optionSourceID is pinned to (1007, 7, 15) so an extract whose shape we have never '
      'verified fails LOUDLY instead of landing silently.',
      v_bad, v_seen, v_first_ord, v_sample using errcode = 'P0001';
  end if;

  -- G7. NATURAL KEY.
  select count(*) into v_dupes from (
    select (r.value ->> 'licensedPropertyID')::bigint as lp,
           (r.value ->> 'characterID')::bigint        as ch
    from jsonb_array_elements(v_rows) r
    group by 1, 2
    having count(*) > 1
  ) d;

  if v_dupes > 0 then
    raise exception 'OPA import refused: % duplicate (licensedPropertyID, characterID) '
      'pair(s) inside one snapshot. The ID pair is the natural key and must be unique; '
      'a duplicate means the extract is wrong, not that a winner should be chosen.',
      v_dupes using errcode = 'P0001';
  end if;

  select count(*) into v_conflicts
  from (
    select (r.value ->> 'licensedPropertyID')::bigint
    from jsonb_array_elements(v_rows) r
    group by 1
    having count(distinct btrim(r.value ->> 'property')) > 1
  ) c;

  if v_conflicts > 0 then
    raise exception 'OPA import refused: % licensedPropertyID value(s) carry conflicting '
      'property names. Identity stays keyed by ID; the database will not choose a name.',
      v_conflicts using errcode = 'P0001';
  end if;

  select count(*) into v_conflicts
  from (
    select (r.value ->> 'characterID')::bigint
    from jsonb_array_elements(v_rows) r
    group by 1
    having count(distinct btrim(r.value ->> 'character')) > 1
  ) c;

  if v_conflicts > 0 then
    raise exception 'OPA import refused: % characterID value(s) carry conflicting '
      'character names. Identity stays keyed by ID; the database will not choose a name.',
      v_conflicts using errcode = 'P0001';
  end if;

  -- G8. SHRINK BAND.
  if p_max_shrink_fraction is null then
    raise exception 'OPA import refused: p_max_shrink_fraction is NULL. Omit the argument '
      'to accept the 0.10 default, or pass an explicit fraction.'
      using errcode = 'P0001';
  end if;

  if p_max_shrink_fraction < 0 or p_max_shrink_fraction > 1 then
    raise exception 'OPA import refused: p_max_shrink_fraction must be between 0 and 1 '
      'inclusive, got %.', p_max_shrink_fraction using errcode = 'P0001';
  end if;

  v_shrink := p_max_shrink_fraction;

  select count(*) into v_before from plm.opa_property_character;

  if v_before > 0 and v_seen < v_before * (1 - v_shrink) then
    raise exception 'OPA import refused: snapshot has % rows against % already stored, a '
      'drop beyond the %%%s shrink band. A truncated or partially-scraped extract looks '
      'exactly like this. Re-extract, or pass a wider p_max_shrink_fraction deliberately.',
      v_seen, v_before, round(v_shrink * 100, 1)
      using errcode = 'P0001';
  end if;

  v_hash := md5(v_rows::text);

  drop table if exists pg_temp._opa_incoming;
  create temporary table pg_temp._opa_incoming on commit drop as
  select
    (r.value ->> 'licensedPropertyID')::bigint as licensed_property_id,
    (r.value ->> 'characterID')::bigint        as character_id,
    (r.value ->> 'property')                   as property_name,
    (r.value ->> 'character')                  as character_name,
    (r.value ->> 'brandPropertyID')::bigint    as brand_property_id,
    (r.value ->> 'optionSourceID')::bigint     as option_source_id,
    r.value                                    as raw,
    md5(r.value::text)                         as source_hash
  from jsonb_array_elements(v_rows) r;

  select count(*) into v_unch
  from pg_temp._opa_incoming i
  join plm.opa_property_character o
    on o.licensed_property_id = i.licensed_property_id
   and o.character_id = i.character_id
  where o.source_hash = i.source_hash
    and o.captured_at = v_captured;

  select count(*) into v_upd
  from pg_temp._opa_incoming i
  join plm.opa_property_character o
    on o.licensed_property_id = i.licensed_property_id
   and o.character_id = i.character_id
  where o.source_hash is distinct from i.source_hash
     or o.captured_at is distinct from v_captured;

  v_ins := v_seen - v_unch - v_upd;

  insert into plm.opa_property as p (
    licensed_property_id, property_name, first_seen_at, last_seen_at, updated_at
  )
  select distinct
    i.licensed_property_id, i.property_name, now(), now(), now()
  from pg_temp._opa_incoming i
  on conflict (licensed_property_id) do update set
    property_name = excluded.property_name,
    last_seen_at  = now(),
    updated_at    = now();

  insert into plm.opa_character as c (
    character_id, character_name, first_seen_at, last_seen_at, updated_at
  )
  select distinct
    i.character_id, i.character_name, now(), now(), now()
  from pg_temp._opa_incoming i
  on conflict (character_id) do update set
    character_name = excluded.character_name,
    last_seen_at   = now(),
    updated_at     = now();

  insert into plm.opa_property_character as t (
    licensed_property_id, character_id,
    brand_property_id, option_source_id,
    captured_at, source_url, line_of_business,
    raw, source_hash,
    first_seen_at, last_seen_at, imported_at, updated_at
  )
  select
    i.licensed_property_id, i.character_id,
    i.brand_property_id, i.option_source_id,
    v_captured, v_source_url, v_lob,
    i.raw, i.source_hash,
    now(), now(), now(), now()
  from pg_temp._opa_incoming i
  on conflict (licensed_property_id, character_id) do update set
    brand_property_id = excluded.brand_property_id,
    option_source_id  = excluded.option_source_id,
    captured_at       = excluded.captured_at,
    source_url        = excluded.source_url,
    line_of_business  = excluded.line_of_business,
    raw               = excluded.raw,
    source_hash       = excluded.source_hash,
    last_seen_at      = now(),
    imported_at       = now(),
    updated_at        = now();

  update plm.opa_property p
  set property_name = i.property_name,
      last_seen_at  = now(),
      updated_at    = now()
  from (
    select distinct licensed_property_id, property_name
    from pg_temp._opa_incoming
  ) i
  where p.licensed_property_id = i.licensed_property_id
    and p.property_name is distinct from i.property_name;

  update plm.opa_character c
  set character_name = i.character_name,
      last_seen_at   = now(),
      updated_at     = now()
  from (
    select distinct character_id, character_name
    from pg_temp._opa_incoming
  ) i
  where c.character_id = i.character_id
    and c.character_name is distinct from i.character_name;

  select count(*) into v_missing
  from plm.opa_property_character o
  where not exists (
    select 1 from pg_temp._opa_incoming i
    where i.licensed_property_id = o.licensed_property_id
      and i.character_id = o.character_id
  );

  select count(distinct i.licensed_property_id), count(distinct i.character_id)
  into v_dprop, v_dchar
  from pg_temp._opa_incoming i;

  raise notice 'OPA import ok: % rows seen (% new, % updated, % unchanged), % held rows '
    'not in this snapshot were LEFT ALONE. captured_at=%.',
    v_seen, v_ins, v_upd, v_unch, v_missing, v_captured;

  return query select
    p_mode, v_captured, v_seen, v_ins, v_upd, v_unch, v_missing, v_dprop, v_dchar, v_hash;
end;
$$;

comment on function plm.sync_opa_property_character(jsonb, text, numeric) is
'MIRROR-ONLY guarded importer for the confidential Disney OPA property-to-character '
'extract. Accepts optionSourceID values 1007 (legacy), 7 (Disney+Marvel), and 15 (Lucas). '
'Upserts plm.opa_property and plm.opa_character before writing links; preserves core resolutions.';

revoke all on function plm.sync_opa_property_character(jsonb, text, numeric) from public;
grant execute on function plm.sync_opa_property_character(jsonb, text, numeric) to service_role;

-- ============================================================================
-- 2. Additive plm.* landings for saved 2026-11-29 portal bundles
-- ============================================================================

-- 2a. Disney DCP Vault 21-tile style-guide index
create table if not exists plm.dcp_tile_style_guide_capture (
  id                     uuid primary key default gen_random_uuid(),
  capture_key            text not null unique,
  source_repository      text not null,
  source_commit_sha      text not null,
  source_manifest_sha256 text not null,
  source_captured_at     timestamptz not null,
  status                 text not null default 'loading',
  expected_link_count    integer not null,
  expected_path_count    integer not null,
  observed_link_count    integer,
  observed_path_count    integer,
  created_by             text not null,
  load_started_at        timestamptz not null default clock_timestamp(),
  load_completed_at      timestamptz,
  constraint dcp_tile_sg_capture_text_ck check (
    btrim(capture_key) <> '' and btrim(source_repository) <> '' and btrim(created_by) <> ''
  ),
  constraint dcp_tile_sg_capture_hash_ck check (
    source_commit_sha ~ '^[0-9a-f]{40}$' and source_manifest_sha256 ~ '^[0-9a-f]{64}$'
  ),
  constraint dcp_tile_sg_capture_status_ck check (status in ('loading', 'complete', 'rejected')),
  constraint dcp_tile_sg_capture_counts_ck check (expected_link_count > 0 and expected_path_count > 0)
);

create table if not exists plm.dcp_tile_style_guide_link (
  id                 uuid primary key default gen_random_uuid(),
  capture_id         uuid not null references plm.dcp_tile_style_guide_capture(id) on delete restrict,
  tile_slug          text not null,
  tile_title         text not null,
  studio_bucket      text not null,
  dam_path           text not null,
  guide_title        text not null,
  region             text,
  year_segment       text,
  style_guide_folder text,
  raw                jsonb not null default '{}'::jsonb,
  source_row_sha256  text not null,
  imported_at        timestamptz not null default clock_timestamp(),
  constraint dcp_tile_sg_link_text_ck check (
    btrim(tile_slug) <> '' and btrim(tile_title) <> '' and btrim(dam_path) <> '' and btrim(guide_title) <> ''
  ),
  constraint dcp_tile_sg_link_studio_ck check (
    studio_bucket in ('disney', 'marvel', 'lucasfilm', 'twentieth_century', 'other')
  ),
  constraint dcp_tile_sg_link_hash_ck check (source_row_sha256 ~ '^[0-9a-f]{64}$'),
  constraint dcp_tile_sg_link_unique unique (capture_id, tile_slug, dam_path)
);

create index if not exists idx_dcp_tile_sg_link_studio
  on plm.dcp_tile_style_guide_link (capture_id, studio_bucket);

-- 2b. Warner Bros. STARLABS 2.0 2026-11-29 delta
create table if not exists plm.wb_starlabs2_delta_capture (
  id                          uuid primary key default gen_random_uuid(),
  capture_key                 text not null unique,
  source_repository           text not null,
  source_commit_sha           text not null,
  source_manifest_sha256      text not null,
  source_captured_at          timestamptz not null,
  status                      text not null default 'loading',
  expected_prop_sg_count      integer not null,
  expected_prop_char_count    integer not null,
  expected_sub_prop_count     integer not null,
  observed_prop_sg_count      integer,
  observed_prop_char_count    integer,
  observed_sub_prop_count     integer,
  created_by                  text not null,
  load_started_at             timestamptz not null default clock_timestamp(),
  load_completed_at           timestamptz,
  constraint wb_sl2_delta_capture_text_ck check (
    btrim(capture_key) <> '' and btrim(source_repository) <> '' and btrim(created_by) <> ''
  ),
  constraint wb_sl2_delta_capture_hash_ck check (
    source_commit_sha ~ '^[0-9a-f]{40}$' and source_manifest_sha256 ~ '^[0-9a-f]{64}$'
  ),
  constraint wb_sl2_delta_capture_status_ck check (status in ('loading', 'complete', 'rejected'))
);

create table if not exists plm.wb_starlabs2_property_style_guide (
  id                uuid primary key default gen_random_uuid(),
  capture_id        uuid not null references plm.wb_starlabs2_delta_capture(id) on delete restrict,
  property_uuid     text not null,
  property_title    text not null,
  style_guide_name  text not null,
  doc_count         integer not null default 0,
  source_row_sha256 text not null,
  imported_at       timestamptz not null default clock_timestamp(),
  constraint wb_sl2_psg_text_ck check (
    btrim(property_uuid) <> '' and btrim(property_title) <> '' and btrim(style_guide_name) <> ''
  ),
  constraint wb_sl2_psg_hash_ck check (source_row_sha256 ~ '^[0-9a-f]{64}$'),
  constraint wb_sl2_psg_unique unique (capture_id, property_uuid, style_guide_name)
);

create table if not exists plm.wb_starlabs2_property_character (
  id                uuid primary key default gen_random_uuid(),
  capture_id        uuid not null references plm.wb_starlabs2_delta_capture(id) on delete restrict,
  property_uuid     text not null,
  property_title    text not null,
  character_uuid    text not null,
  character_title   text not null,
  doc_count         integer not null default 0,
  source_row_sha256 text not null,
  imported_at       timestamptz not null default clock_timestamp(),
  constraint wb_sl2_pc_text_ck check (
    btrim(property_uuid) <> '' and btrim(property_title) <> ''
    and btrim(character_uuid) <> '' and btrim(character_title) <> ''
  ),
  constraint wb_sl2_pc_hash_ck check (source_row_sha256 ~ '^[0-9a-f]{64}$'),
  constraint wb_sl2_pc_unique unique (capture_id, property_uuid, character_uuid)
);

create table if not exists plm.wb_starlabs2_submission_property (
  id                uuid primary key default gen_random_uuid(),
  capture_id        uuid not null references plm.wb_starlabs2_delta_capture(id) on delete restrict,
  contract_number   text not null,
  property_label    text not null,
  source_row_sha256 text not null,
  imported_at       timestamptz not null default clock_timestamp(),
  constraint wb_sl2_sub_text_ck check (
    btrim(contract_number) <> '' and btrim(property_label) <> ''
  ),
  constraint wb_sl2_sub_hash_ck check (source_row_sha256 ~ '^[0-9a-f]{64}$'),
  constraint wb_sl2_sub_unique unique (capture_id, contract_number, property_label)
);

-- 2c. NBCU 2026-11-29 taxonomy & submissions choices (caf_* prefix keeps legacy nbcu_* test pinned)
create table if not exists plm.caf_taxonomy_capture (
  id                      uuid primary key default gen_random_uuid(),
  capture_key             text not null unique,
  source_repository       text not null,
  source_commit_sha       text not null,
  source_manifest_sha256  text not null,
  source_captured_at      timestamptz not null,
  status                  text not null default 'loading',
  expected_choice_count   integer not null,
  expected_tag_count      integer not null,
  observed_choice_count   integer,
  observed_tag_count      integer,
  created_by              text not null,
  load_started_at         timestamptz not null default clock_timestamp(),
  load_completed_at       timestamptz,
  constraint caf_tax_capture_text_ck check (
    btrim(capture_key) <> '' and btrim(source_repository) <> '' and btrim(created_by) <> ''
  ),
  constraint caf_tax_capture_hash_ck check (
    source_commit_sha ~ '^[0-9a-f]{40}$' and source_manifest_sha256 ~ '^[0-9a-f]{64}$'
  ),
  constraint caf_tax_capture_status_ck check (status in ('loading', 'complete', 'rejected'))
);

create table if not exists plm.caf_submission_choice (
  capture_id        uuid not null references plm.caf_taxonomy_capture(id) on delete restrict,
  field_kind        text not null,
  choice_value      text not null,
  choice_label      text not null,
  source_row_sha256 text not null,
  imported_at       timestamptz not null default clock_timestamp(),
  primary key (capture_id, field_kind, choice_value),
  constraint caf_sub_choice_kind_ck check (
    field_kind in ('primary_property', 'property', 'property_ip_franchise')
  ),
  constraint caf_sub_choice_text_ck check (
    btrim(choice_value) <> '' and btrim(choice_label) <> ''
  ),
  constraint caf_sub_choice_hash_ck check (source_row_sha256 ~ '^[0-9a-f]{64}$')
);

create table if not exists plm.caf_tag (
  capture_id        uuid not null references plm.caf_taxonomy_capture(id) on delete restrict,
  tag_kind          text not null,
  tag_id            text not null,
  tag_title         text not null,
  raw               jsonb not null default '{}'::jsonb,
  source_row_sha256 text not null,
  imported_at       timestamptz not null default clock_timestamp(),
  primary key (capture_id, tag_kind, tag_id),
  constraint caf_tag_kind_ck check (tag_kind in ('character', 'property')),
  constraint caf_tag_text_ck check (btrim(tag_id) <> '' and btrim(tag_title) <> ''),
  constraint caf_tag_hash_ck check (source_row_sha256 ~ '^[0-9a-f]{64}$')
);

create or replace function plm.begin_caf_taxonomy_capture(
  p_capture_key text,
  p_source_repository text,
  p_source_commit_sha text,
  p_source_manifest_sha256 text,
  p_source_captured_at timestamptz,
  p_expected_choice_count integer,
  p_expected_tag_count integer,
  p_created_by text
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, plm, public
as $$
declare
  v_id uuid;
  v_existing plm.caf_taxonomy_capture%rowtype;
begin
  select * into v_existing from plm.caf_taxonomy_capture where capture_key = p_capture_key;
  if found then
    if v_existing.status = 'loading'
       and v_existing.source_commit_sha = p_source_commit_sha
       and v_existing.source_manifest_sha256 = p_source_manifest_sha256 then
      return v_existing.id;
    end if;
    raise exception 'begin_caf_taxonomy_capture: capture key already exists with different or terminal state';
  end if;

  insert into plm.caf_taxonomy_capture (
    capture_key, source_repository, source_commit_sha, source_manifest_sha256,
    source_captured_at, expected_choice_count, expected_tag_count, created_by
  )
  values (
    p_capture_key, p_source_repository, p_source_commit_sha, p_source_manifest_sha256,
    p_source_captured_at, p_expected_choice_count, p_expected_tag_count, p_created_by
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function plm.finalize_caf_taxonomy_capture(p_capture_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, plm, public
as $$
declare
  v_c plm.caf_taxonomy_capture%rowtype;
  v_choices integer;
  v_tags integer;
begin
  select * into v_c from plm.caf_taxonomy_capture where id = p_capture_id for update;
  if not found then
    raise exception 'finalize_caf_taxonomy_capture: unknown capture %', p_capture_id;
  end if;
  if v_c.status = 'complete' then
    return jsonb_build_object('status', 'complete', 'capture_id', p_capture_id);
  end if;

  select count(*)::integer into v_choices from plm.caf_submission_choice where capture_id = p_capture_id;
  select count(*)::integer into v_tags from plm.caf_tag where capture_id = p_capture_id;

  if v_choices <> v_c.expected_choice_count or v_tags <> v_c.expected_tag_count then
    update plm.caf_taxonomy_capture
       set status = 'rejected', observed_choice_count = v_choices, observed_tag_count = v_tags,
           load_completed_at = clock_timestamp()
     where id = p_capture_id;
    return jsonb_build_object('status', 'rejected', 'choices', v_choices, 'tags', v_tags);
  end if;

  update plm.caf_taxonomy_capture
     set status = 'complete', observed_choice_count = v_choices, observed_tag_count = v_tags,
         load_completed_at = clock_timestamp()
   where id = p_capture_id;
  return jsonb_build_object('status', 'complete', 'capture_id', p_capture_id, 'choices', v_choices, 'tags', v_tags);
end;
$$;

-- 2d. Paramount 2026-11-29 facet & caret-pair delta
create table if not exists plm.pmt_facet_delta_capture (
  id                     uuid primary key default gen_random_uuid(),
  capture_key            text not null unique,
  source_repository      text not null,
  source_commit_sha      text not null,
  source_manifest_sha256 text not null,
  source_captured_at     timestamptz not null,
  status                 text not null default 'loading',
  expected_entity_count  integer not null,
  expected_pair_count    integer not null,
  observed_entity_count  integer,
  observed_pair_count    integer,
  created_by             text not null,
  load_started_at        timestamptz not null default clock_timestamp(),
  load_completed_at      timestamptz,
  constraint pmt_facet_delta_capture_text_ck check (
    btrim(capture_key) <> '' and btrim(source_repository) <> '' and btrim(created_by) <> ''
  ),
  constraint pmt_facet_delta_capture_hash_ck check (
    source_commit_sha ~ '^[0-9a-f]{40}$' and source_manifest_sha256 ~ '^[0-9a-f]{64}$'
  ),
  constraint pmt_facet_delta_capture_status_ck check (status in ('loading', 'complete', 'rejected'))
);

create table if not exists plm.pmt_facet_delta_entity (
  id                uuid primary key default gen_random_uuid(),
  capture_id        uuid not null references plm.pmt_facet_delta_capture(id) on delete restrict,
  entity_kind       text not null,
  source_id         text not null,
  label             text not null,
  asset_count       integer not null default 0,
  source_row_sha256 text not null,
  imported_at       timestamptz not null default clock_timestamp(),
  constraint pmt_facet_delta_entity_kind_ck check (
    entity_kind in ('property', 'character', 'collection', 'franchise', 'brand')
  ),
  constraint pmt_facet_delta_entity_text_ck check (btrim(source_id) <> '' and btrim(label) <> ''),
  constraint pmt_facet_delta_entity_hash_ck check (source_row_sha256 ~ '^[0-9a-f]{64}$'),
  constraint pmt_facet_delta_entity_unique unique (capture_id, entity_kind, source_id)
);

create table if not exists plm.pmt_facet_delta_pair (
  id                 uuid primary key default gen_random_uuid(),
  capture_id         uuid not null references plm.pmt_facet_delta_capture(id) on delete restrict,
  pair_kind          text not null,
  property_source_id text not null,
  target_source_id   text not null,
  evidence_kind      text not null,
  sample_asset_count integer not null default 0,
  raw_caret_value    text not null,
  source_row_sha256  text not null,
  imported_at        timestamptz not null default clock_timestamp(),
  constraint pmt_facet_delta_pair_kind_ck check (
    pair_kind in ('property_character', 'property_collection')
  ),
  constraint pmt_facet_delta_pair_text_ck check (
    btrim(property_source_id) <> '' and btrim(target_source_id) <> ''
    and btrim(evidence_kind) <> '' and btrim(raw_caret_value) <> ''
  ),
  constraint pmt_facet_delta_pair_hash_ck check (source_row_sha256 ~ '^[0-9a-f]{64}$'),
  constraint pmt_facet_delta_pair_unique unique (capture_id, pair_kind, property_source_id, target_source_id)
);

-- RLS & grants across all new plm.* tables (matching per-licensor house contracts)
alter table plm.dcp_tile_style_guide_capture enable row level security;
alter table plm.dcp_tile_style_guide_link enable row level security;
alter table plm.wb_starlabs2_delta_capture enable row level security;
alter table plm.wb_starlabs2_property_style_guide enable row level security;
alter table plm.wb_starlabs2_property_character enable row level security;
alter table plm.wb_starlabs2_submission_property enable row level security;
alter table plm.caf_taxonomy_capture enable row level security;
alter table plm.caf_submission_choice enable row level security;
alter table plm.caf_tag enable row level security;
alter table plm.pmt_facet_delta_capture enable row level security;
alter table plm.pmt_facet_delta_entity enable row level security;
alter table plm.pmt_facet_delta_pair enable row level security;

revoke all on
  plm.dcp_tile_style_guide_capture, plm.dcp_tile_style_guide_link,
  plm.wb_starlabs2_delta_capture, plm.wb_starlabs2_property_style_guide,
  plm.wb_starlabs2_property_character, plm.wb_starlabs2_submission_property,
  plm.caf_taxonomy_capture, plm.caf_submission_choice, plm.caf_tag,
  plm.pmt_facet_delta_capture, plm.pmt_facet_delta_entity, plm.pmt_facet_delta_pair
  from public, anon, authenticated, service_role;

grant select on
  plm.dcp_tile_style_guide_capture, plm.dcp_tile_style_guide_link,
  plm.wb_starlabs2_delta_capture, plm.wb_starlabs2_property_style_guide,
  plm.wb_starlabs2_property_character, plm.wb_starlabs2_submission_property,
  plm.caf_taxonomy_capture, plm.caf_submission_choice, plm.caf_tag,
  plm.pmt_facet_delta_capture, plm.pmt_facet_delta_entity, plm.pmt_facet_delta_pair
  to authenticated;

-- DCP Vault tile index: service_role holds SELECT + INSERT only (matches dcp_vault_landing_contracts)
grant select, insert on
  plm.dcp_tile_style_guide_capture, plm.dcp_tile_style_guide_link
  to service_role;

-- Warner Bros. STARLABS 2.0 delta: service_role holds SELECT only (matches wb_grants_rls_and_dam_order_list_invoker)
grant select on
  plm.wb_starlabs2_delta_capture, plm.wb_starlabs2_property_style_guide,
  plm.wb_starlabs2_property_character, plm.wb_starlabs2_submission_property
  to service_role;

-- NBCU CAF taxonomy: capture table written only via security definer functions; children SELECT + INSERT
grant select on plm.caf_taxonomy_capture to service_role;
grant select, insert on plm.caf_submission_choice, plm.caf_tag to service_role;

-- Paramount facet delta: service_role keeps INSERT/UPDATE/DELETE (matches plm_maintain_revokes_and_default_privileges)
grant select, insert, update, delete on
  plm.pmt_facet_delta_capture, plm.pmt_facet_delta_entity, plm.pmt_facet_delta_pair
  to service_role;

-- Per-licensor authenticated SELECT RLS policies matching house predicates
create policy dcp_tile_style_guide_capture_read on plm.dcp_tile_style_guide_capture
  for select to authenticated
  using (
    app.has_role('administrator')
    or app.has_app_access('plm')
    or app.has_any_role(array['sales', 'licensing']::app.app_role[])
  );

create policy dcp_tile_style_guide_link_read on plm.dcp_tile_style_guide_link
  for select to authenticated
  using (
    app.has_role('administrator')
    or app.has_app_access('plm')
    or app.has_any_role(array['sales', 'licensing']::app.app_role[])
  );

create policy wb_starlabs2_delta_capture_read on plm.wb_starlabs2_delta_capture
  for select to authenticated
  using (
    app.has_role('administrator')
    or app.has_app_access('plm')
    or app.has_any_role(array['sales', 'licensing']::app.app_role[])
  );

create policy wb_starlabs2_property_style_guide_read on plm.wb_starlabs2_property_style_guide
  for select to authenticated
  using (
    app.has_role('administrator')
    or app.has_app_access('plm')
    or app.has_any_role(array['sales', 'licensing']::app.app_role[])
  );

create policy wb_starlabs2_property_character_read on plm.wb_starlabs2_property_character
  for select to authenticated
  using (
    app.has_role('administrator')
    or app.has_app_access('plm')
    or app.has_any_role(array['sales', 'licensing']::app.app_role[])
  );

create policy wb_starlabs2_submission_property_read on plm.wb_starlabs2_submission_property
  for select to authenticated
  using (
    app.has_role('administrator')
    or app.has_app_access('plm')
    or app.has_any_role(array['sales', 'licensing']::app.app_role[])
  );

create policy caf_taxonomy_capture_plm_read on plm.caf_taxonomy_capture
  for select to authenticated
  using (
    app.has_app_access('plm')
    or app.has_role('administrator')
    or app.has_any_role(array['sales', 'licensing']::app.app_role[])
  );

create policy caf_submission_choice_plm_read on plm.caf_submission_choice
  for select to authenticated
  using (
    app.has_app_access('plm')
    or app.has_role('administrator')
    or app.has_any_role(array['sales', 'licensing']::app.app_role[])
  );

create policy caf_tag_plm_read on plm.caf_tag
  for select to authenticated
  using (
    app.has_app_access('plm')
    or app.has_role('administrator')
    or app.has_any_role(array['sales', 'licensing']::app.app_role[])
  );

create policy pmt_facet_delta_capture_read on plm.pmt_facet_delta_capture
  for select to authenticated
  using (app.has_any_role(array['administrator', 'sales', 'licensing', 'designer']::app.app_role[]));

create policy pmt_facet_delta_entity_read on plm.pmt_facet_delta_entity
  for select to authenticated
  using (app.has_any_role(array['administrator', 'sales', 'licensing', 'designer']::app.app_role[]));

create policy pmt_facet_delta_pair_read on plm.pmt_facet_delta_pair
  for select to authenticated
  using (app.has_any_role(array['administrator', 'sales', 'licensing', 'designer']::app.app_role[]));

revoke all on function plm.begin_caf_taxonomy_capture(text, text, text, text, timestamptz, integer, integer, text),
  plm.finalize_caf_taxonomy_capture(uuid) from public, anon, authenticated;
grant execute on function plm.begin_caf_taxonomy_capture(text, text, text, text, timestamptz, integer, integer, text),
  plm.finalize_caf_taxonomy_capture(uuid) to service_role;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_readonly_reader') then
    grant select on
      plm.dcp_tile_style_guide_capture, plm.dcp_tile_style_guide_link,
      plm.wb_starlabs2_delta_capture, plm.wb_starlabs2_property_style_guide,
      plm.wb_starlabs2_property_character, plm.wb_starlabs2_submission_property,
      plm.caf_taxonomy_capture, plm.caf_submission_choice, plm.caf_tag,
      plm.pmt_facet_delta_capture, plm.pmt_facet_delta_entity, plm.pmt_facet_delta_pair
      to ai_readonly_reader;
  end if;
end
$$;

-- ============================================================================
-- 3. Extend public.popsg_file_scrape_characters with Sesame + Marvel DCP
-- ============================================================================
create index if not exists idx_marvel_dcp_asset_char_obs_asset
  on plm.marvel_dcp_asset_character_observation (marvel_dcp_asset_id);

create or replace function public.popsg_file_scrape_characters(p_file_ids uuid[])
returns table (style_guide_file_id uuid, character_id uuid)
language sql
stable
security definer
set search_path = 'pg_catalog'
set statement_timeout = '15s'
as $function$
  with sgf as (
    select f.id, public.file_name_norm(f.filename) as fn
    from public.style_guide_files f
    where f.id = any(coalesce(p_file_ids, '{}'::uuid[]))
      and f.is_active
      and public.file_name_norm(f.filename) is not null
  ),
  hits as (
    -- Disney DCP Vault
    select sgf.id, r.entity_id
    from sgf
    join plm.dcp_asset a on a.sku_sg_file_key = sgf.fn
    join plm.dcp_asset_character_observation o on o.dcp_asset_id = a.id
    join plm.dcp_character dc on dc.id = o.dcp_character_id
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.dcp_character'
     and r.source_id = dc.source_id
     and r.missing_since is null

    union all
    -- Marvel DCP Vault
    select sgf.id, r.entity_id
    from sgf
    join plm.marvel_dcp_asset a on a.sku_sg_file_key = sgf.fn
    join plm.marvel_dcp_asset_character_observation o on o.marvel_dcp_asset_id = a.id
    join plm.marvel_dcp_character dc on dc.id = o.marvel_dcp_character_id
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.marvel_dcp_character'
     and r.source_id = dc.source_id
     and r.missing_since is null

    union all
    -- Lucasfilm / Star Wars DCP Vault
    select sgf.id, r.entity_id
    from sgf
    join plm.lucasfilm_dcp_asset a on a.sku_sg_file_key = sgf.fn
    join plm.lucasfilm_dcp_asset_character_observation o on o.lucasfilm_dcp_asset_id = a.id
    join plm.lucasfilm_dcp_character dc on dc.id = o.lucasfilm_dcp_character_id
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.lucasfilm_dcp_character'
     and r.source_id = dc.source_id
     and r.missing_since is null

    union all
    -- Warner Bros. STARLABS
    select sgf.id, r.entity_id
    from sgf
    join plm.wb_asset_normalized a on a.sku_sg_file_key = sgf.fn
    join plm.wb_asset_character_normalized o on o.asset_id = a.id
    join plm.wb_character_normalized wc on wc.id = o.character_id
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.wb_character_normalized'
     and r.source_id = wc.source_namespace || ':' || coalesce(nullif(wc.source_id, ''), wc.fallback_key)
     and r.missing_since is null

    union all
    -- Peanuts (Tenovos)
    select sgf.id, r.entity_id
    from sgf
    join plm.peanuts_asset a on a.sku_sg_file_key = sgf.fn
    join plm.peanuts_asset_character o
      on o.capture_id = a.capture_id and o.source_object_id = a.source_object_id
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.peanuts_character'
     and r.source_id = o.character_key
     and r.missing_since is null

    union all
    -- Sesame Workshop (NetX)
    select sgf.id, r.entity_id
    from sgf
    join plm.sesame_asset a on a.sku_sg_file_key = sgf.fn
    join plm.sesame_asset_character o
      on o.capture_id = a.capture_id
     and o.asset_source_id = a.asset_source_id
     and o.field_generation = 'current'
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.sesame_character'
     and r.source_id = o.value_key
     and r.missing_since is null

    union all
    -- Paramount Creative Library
    select sgf.id, r.entity_id
    from sgf
    join plm.pmt_asset a on public.file_name_norm(a.asset_name) = sgf.fn
    join plm.pmt_asset_character o
      on o.capture_id = a.capture_id and o.asset_id = a.asset_id
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.pmt_character'
     and r.source_id = o.character_source_id
     and r.missing_since is null

    union all
    -- WildBrain (Tenovos)
    select sgf.id, r.entity_id
    from sgf
    join plm.wildbrain_asset a on public.file_name_norm(a.original_file_name) = sgf.fn
    join plm.wildbrain_asset_character o
      on o.capture_id = a.capture_id and o.asset_source_id = a.asset_source_id
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.wildbrain_character'
     and r.source_id = o.character_source_id
     and r.missing_since is null

    union all
    -- NBCU Creative Asset Factory
    select sgf.id, r.entity_id
    from sgf
    join plm.nbcu_asset a on a.sku_sg_file_key = sgf.fn
    join plm.nbcu_asset_character o
      on o.capture_id = a.capture_id and o.asset_source_key = a.asset_source_key
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.nbcu_character'
     and r.source_id = o.character_key
     and r.missing_since is null
  )
  select distinct hits.id as style_guide_file_id, cc.id as character_id
  from hits
  join core.character cc
    on cc.id = hits.entity_id
   -- Portal-withdrawn assets remain valid matches for older PopSG NAS files;
   -- only archived/deleted core.character rows are excluded.
   and coalesce(cc.status::text, '') not in ('archived', 'deleted');
$function$;

comment on function public.popsg_file_scrape_characters(uuid[]) is
  'Read-only lookup: map active PopSG style_guide_files ids to core.character ids '
  'linked in per-licensor scrape tables to scraped assets with matching normalized '
  'file name (public.file_name_norm / sku_sg_file_key).';

revoke all on function public.popsg_file_scrape_characters(uuid[]) from public, anon, authenticated;
grant execute on function public.popsg_file_scrape_characters(uuid[]) to service_role;
