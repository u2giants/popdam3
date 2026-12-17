-- derived-from: none
-- popcre/shared-db#7793. No licensed character names, filenames, or credentials are part of this migration.
-- Atomically validates and publishes one complete Steal a Brainrot creative metadata capture.

create table plm.sabr_capture (
  run_key text primary key check (btrim(run_key) <> ''),
  source_version text not null check (btrim(source_version) <> ''),
  source_checksum text not null check (source_checksum ~ '^[0-9a-f]{64}$'),
  payload_checksum text not null check (payload_checksum ~ '^[0-9a-f]{64}$'),
  captured_at timestamptz not null,
  nas_host text not null check (btrim(nas_host) <> ''),
  nas_root text not null check (btrim(nas_root) <> ''),
  popsg_licensor_folder text not null check (btrim(popsg_licensor_folder) <> ''),
  licensor_id uuid not null references core.licensor(id),
  property_id uuid not null references core.property(id),
  style_guide_2027_rules jsonb not null check (jsonb_typeof(style_guide_2027_rules) = 'object'),
  expected_counts jsonb not null check (jsonb_typeof(expected_counts) = 'object'),
  actual_counts jsonb,
  completed_at timestamptz,
  check ((completed_at is null and actual_counts is null)
      or (completed_at is not null and actual_counts is not null and actual_counts = expected_counts))
);
create index sabr_capture_licensor_idx on plm.sabr_capture (licensor_id);
create index sabr_capture_property_idx on plm.sabr_capture (property_id);

create table plm.sabr_folder (
  run_key text not null references plm.sabr_capture(run_key),
  folder_path text not null check (btrim(folder_path) <> ''),
  era text not null check (btrim(era) <> ''),
  category text not null check (btrim(category) <> ''),
  style_guide_group text not null default '',
  direct_file_count integer not null check (direct_file_count >= 0),
  recursive_file_count integer not null check (recursive_file_count >= 0),
  primary key (run_key, folder_path)
);
create index sabr_folder_run_idx on plm.sabr_folder (run_key);

create table plm.sabr_style_guide (
  run_key text not null references plm.sabr_capture(run_key),
  style_guide_key text not null check (btrim(style_guide_key) <> ''),
  era text not null check (btrim(era) <> ''),
  style_guide_name text not null check (btrim(style_guide_name) <> ''),
  season text not null default '',
  folder_path text not null check (btrim(folder_path) <> ''),
  file_count integer not null check (file_count >= 0),
  parsed_character_count integer not null check (parsed_character_count >= 0),
  unparsed_file_count integer not null check (unparsed_file_count >= 0),
  primary key (run_key, style_guide_key),
  foreign key (run_key, folder_path) references plm.sabr_folder(run_key, folder_path)
);
create index sabr_style_guide_folder_idx on plm.sabr_style_guide (run_key, folder_path);

create table plm.sabr_asset (
  run_key text not null references plm.sabr_capture(run_key),
  nas_relative_path text collate "C" not null check (btrim(nas_relative_path) <> ''),
  file_name text collate "C" not null check (btrim(file_name) <> ''),
  extension text not null default '', size_bytes bigint not null check (size_bytes >= 0),
  mtime_utc timestamptz not null, era text not null check (btrim(era) <> ''),
  category text not null check (btrim(category) <> ''), style_guide_group text not null default '',
  art_style text not null default '', season text not null default '',
  parsed_character_name text not null default '', effects text not null default '',
  pose_and_angle text not null default '', variant_note text not null default '',
  parse_status text not null check (parse_status in ('parsed_structured','parsed_simple','unparsed','non_character')),
  primary key (run_key, nas_relative_path)
);
create index sabr_asset_group_idx on plm.sabr_asset (run_key, style_guide_group);
create index sabr_asset_character_idx on plm.sabr_asset (run_key, lower(parsed_character_name)) where parsed_character_name <> '';

create table plm.sabr_character (
  run_key text not null references plm.sabr_capture(run_key),
  character_key text not null check (btrim(character_key) <> ''),
  character_name text not null check (btrim(character_name) <> ''),
  authoritative boolean not null default false check (authoritative = false),
  in_style_guide_2027_pdf boolean not null,
  engagement_rank_2026_12 integer check (engagement_rank_2026_12 is null or engagement_rank_2026_12 > 0),
  pdf_rarity_tier_example text not null default '', has_2027_art boolean not null,
  art_styles_2027 text not null default '', seasons_2027 text not null default '',
  asset_count_2027 integer not null check (asset_count_2027 >= 0),
  has_2026_art boolean not null, art_styles_2026 text not null default '',
  asset_count_2026 integer not null check (asset_count_2026 >= 0),
  total_asset_count integer not null check (total_asset_count >= 0),
  strongest_evidence text not null check (btrim(strongest_evidence) <> ''),
  primary key (run_key, character_key)
);
create index sabr_character_run_idx on plm.sabr_character (run_key);

create table plm.sabr_character_evidence (
  run_key text not null, character_key text not null,
  evidence_source text not null check (btrim(evidence_source) <> ''),
  evidence_detail text not null default '',
  nas_relative_path text collate "C" not null default '',
  primary key (run_key, character_key, evidence_source, evidence_detail, nas_relative_path),
  foreign key (run_key, character_key) references plm.sabr_character(run_key, character_key)
);
create index sabr_character_evidence_path_idx on plm.sabr_character_evidence (run_key, nas_relative_path)
  where nas_relative_path <> '';

alter table plm.sabr_capture enable row level security;
alter table plm.sabr_folder enable row level security;
alter table plm.sabr_style_guide enable row level security;
alter table plm.sabr_asset enable row level security;
alter table plm.sabr_character enable row level security;
alter table plm.sabr_character_evidence enable row level security;

revoke all on plm.sabr_capture, plm.sabr_folder, plm.sabr_style_guide,
  plm.sabr_asset, plm.sabr_character, plm.sabr_character_evidence
  from public, anon, authenticated, service_role;
grant select on plm.sabr_capture, plm.sabr_folder, plm.sabr_style_guide,
  plm.sabr_asset, plm.sabr_character, plm.sabr_character_evidence
  to authenticated, service_role;

create policy sabr_capture_read on plm.sabr_capture for select to authenticated
  using (completed_at is not null and (
    (select app.has_app_access('plm'))
    or (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[]))
  ));
create policy sabr_folder_read on plm.sabr_folder for select to authenticated
  using (exists (select 1 from plm.sabr_capture c where c.run_key = sabr_folder.run_key) and (
    (select app.has_app_access('plm'))
    or (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[]))
  ));
create policy sabr_style_guide_read on plm.sabr_style_guide for select to authenticated
  using (exists (select 1 from plm.sabr_capture c where c.run_key = sabr_style_guide.run_key) and (
    (select app.has_app_access('plm'))
    or (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[]))
  ));
create policy sabr_asset_read on plm.sabr_asset for select to authenticated
  using (exists (select 1 from plm.sabr_capture c where c.run_key = sabr_asset.run_key) and (
    (select app.has_app_access('plm'))
    or (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[]))
  ));
create policy sabr_character_read on plm.sabr_character for select to authenticated
  using (exists (select 1 from plm.sabr_capture c where c.run_key = sabr_character.run_key) and (
    (select app.has_app_access('plm'))
    or (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[]))
  ));
create policy sabr_character_evidence_read on plm.sabr_character_evidence for select to authenticated
  using (exists (select 1 from plm.sabr_capture c where c.run_key = sabr_character_evidence.run_key) and (
    (select app.has_app_access('plm'))
    or (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[]))
  ));

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_readonly_reader') then
    grant select on plm.sabr_capture, plm.sabr_folder, plm.sabr_style_guide,
      plm.sabr_asset, plm.sabr_character, plm.sabr_character_evidence to ai_readonly_reader;
  end if;
end $$;

create view api.sabr_catalog_characters with (security_invoker = true) as
select c.run_key, c.character_key, c.character_name, c.authoritative,
       c.in_style_guide_2027_pdf, c.engagement_rank_2026_12, c.pdf_rarity_tier_example,
       c.has_2027_art, c.art_styles_2027, c.seasons_2027, c.asset_count_2027,
       c.has_2026_art, c.art_styles_2026, c.asset_count_2026,
       c.total_asset_count, c.strongest_evidence
from plm.sabr_character c join plm.sabr_capture x using (run_key)
where x.completed_at is not null
  and not exists (select 1 from plm.sabr_capture newer where newer.completed_at is not null
    and newer.licensor_id = x.licensor_id and newer.property_id = x.property_id
    and (newer.captured_at, newer.run_key) > (x.captured_at, x.run_key));

create view api.sabr_catalog_files with (security_invoker = true) as
select a.run_key, a.nas_relative_path, a.file_name, a.era, a.category,
       a.style_guide_group, a.art_style, a.season, a.parsed_character_name,
       a.effects, a.pose_and_angle, a.parse_status, a.size_bytes, a.mtime_utc
from plm.sabr_asset a join plm.sabr_capture c using (run_key)
where c.completed_at is not null;

create view api.sabr_style_guide_rules with (security_invoker = true) as
select run_key, source_version, captured_at, nas_host, nas_root,
       style_guide_2027_rules, actual_counts
from plm.sabr_capture where completed_at is not null;

revoke all on api.sabr_catalog_characters, api.sabr_catalog_files, api.sabr_style_guide_rules
  from public, anon, authenticated, service_role;
grant select on api.sabr_catalog_characters, api.sabr_catalog_files, api.sabr_style_guide_rules
  to authenticated, service_role;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_readonly_reader') then
    grant select on api.sabr_catalog_characters, api.sabr_catalog_files, api.sabr_style_guide_rules
      to ai_readonly_reader;
  end if;
end $$;

create function api.import_sabr_catalog(p_capture jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $import$
declare
  v_run text := p_capture ->> 'run_key';
  v_expected jsonb := p_capture -> 'expected_counts';
  v_actual jsonb; v_digest text; v_existing plm.sabr_capture%rowtype;
  v_licensor uuid; v_property uuid; v_captured_at timestamptz; v_rows integer;
  v_tag text; v_tag_id uuid;
begin
  if coalesce((select auth.role()), '') in ('anon', 'authenticated')
     or not (coalesce((select auth.role()), '') = 'service_role'
       or coalesce(nullif(current_setting('role', true), ''), '') = 'service_role'
       or (session_user in ('postgres', 'supabase_admin')
         and coalesce(nullif(current_setting('role', true), ''), 'none') in ('none', 'postgres', 'supabase_admin'))) then
    raise exception 'Steal a Brainrot catalog import is not authorized' using errcode = '42501';
  end if;

  if jsonb_typeof(p_capture) is distinct from 'object'
     or p_capture -> 'complete' is distinct from 'true'::jsonb
     or nullif(btrim(v_run), '') is null
     or nullif(btrim(p_capture ->> 'source_version'), '') is null
     or nullif(btrim(p_capture ->> 'source_checksum'), '') is null
     or (p_capture ->> 'source_checksum') !~ '^[0-9a-f]{64}$'
     or nullif(btrim(p_capture ->> 'captured_at'), '') is null
     or nullif(btrim(p_capture ->> 'nas_host'), '') is null
     or nullif(btrim(p_capture ->> 'nas_root'), '') is null
     or nullif(btrim(p_capture ->> 'popsg_licensor_folder'), '') is null
     or nullif(btrim(p_capture ->> 'licensor_name'), '') is null
     or nullif(btrim(p_capture ->> 'property_name'), '') is null
     or jsonb_typeof(p_capture -> 'style_guide_2027_rules') is distinct from 'object'
     or jsonb_typeof(v_expected) is distinct from 'object'
     or jsonb_typeof(p_capture -> 'folders') is distinct from 'array' or jsonb_array_length(p_capture -> 'folders') = 0
     or jsonb_typeof(p_capture -> 'style_guides') is distinct from 'array' or jsonb_array_length(p_capture -> 'style_guides') = 0
     or jsonb_typeof(p_capture -> 'assets') is distinct from 'array' or jsonb_array_length(p_capture -> 'assets') = 0
     or jsonb_typeof(p_capture -> 'characters') is distinct from 'array' or jsonb_array_length(p_capture -> 'characters') = 0
     or jsonb_typeof(p_capture -> 'evidence') is distinct from 'array' or jsonb_array_length(p_capture -> 'evidence') = 0 then
    raise exception 'Steal a Brainrot catalog capture is incomplete';
  end if;

  v_captured_at := (p_capture ->> 'captured_at')::timestamptz;
  v_digest := encode(pg_catalog.sha256(convert_to(p_capture::text, 'UTF8')), 'hex');
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('api.import_sabr_catalog')::bigint);
  select * into v_existing from plm.sabr_capture where run_key = v_run;
  if found then
    if v_existing.completed_at is null or v_existing.payload_checksum is distinct from v_digest then
      raise exception 'Steal a Brainrot catalog run key already has a different payload';
    end if;
    return v_existing.actual_counts;
  end if;

  select l.id into strict v_licensor from core.licensor l
    where lower(btrim(l.name)) = lower(btrim(p_capture ->> 'licensor_name')) and l.status = 'active';
  select p.id into strict v_property from core.property p where p.licensor_id = v_licensor
    and p.status = 'active' and lower(btrim(p.name)) = lower(btrim(p_capture ->> 'property_name'));
  if exists (select 1 from plm.sabr_capture x where x.captured_at >= v_captured_at
      or x.licensor_id <> v_licensor or x.property_id <> v_property) then
    raise exception 'Steal a Brainrot catalog capture is stale or its property mapping changed';
  end if;

  insert into plm.sabr_capture (run_key, source_version, source_checksum, payload_checksum,
    captured_at, nas_host, nas_root, popsg_licensor_folder, licensor_id, property_id,
    style_guide_2027_rules, expected_counts)
  values (v_run, p_capture ->> 'source_version', p_capture ->> 'source_checksum', v_digest,
    v_captured_at, p_capture ->> 'nas_host', p_capture ->> 'nas_root',
    p_capture ->> 'popsg_licensor_folder', v_licensor, v_property,
    p_capture -> 'style_guide_2027_rules', v_expected);

  insert into plm.sabr_folder select v_run, x.folder_path, x.era, x.category,
    coalesce(x.style_guide_group,''), x.direct_file_count, x.recursive_file_count
  from jsonb_to_recordset(p_capture -> 'folders') as x(folder_path text, era text, category text,
    style_guide_group text, direct_file_count integer, recursive_file_count integer);
  insert into plm.sabr_style_guide select v_run, x.style_guide_key, x.era, x.style_guide_name,
    coalesce(x.season,''), x.folder_path, x.file_count, x.parsed_character_count, x.unparsed_file_count
  from jsonb_to_recordset(p_capture -> 'style_guides') as x(style_guide_key text, era text,
    style_guide_name text, season text, folder_path text, file_count integer,
    parsed_character_count integer, unparsed_file_count integer);
  insert into plm.sabr_asset select v_run, x.nas_relative_path, x.file_name, coalesce(x.extension,''),
    x.size_bytes, x.mtime_utc, x.era, x.category, coalesce(x.style_guide_group,''), coalesce(x.art_style,''),
    coalesce(x.season,''), coalesce(x.parsed_character_name,''), coalesce(x.effects,''),
    coalesce(x.pose_and_angle,''), coalesce(x.variant_note,''), x.parse_status
  from jsonb_to_recordset(p_capture -> 'assets') as x(nas_relative_path text, file_name text,
    extension text, size_bytes bigint, mtime_utc timestamptz, era text, category text,
    style_guide_group text, art_style text, season text, parsed_character_name text, effects text,
    pose_and_angle text, variant_note text, parse_status text);
  insert into plm.sabr_character select v_run, x.character_key, x.character_name,
    coalesce(x.authoritative,false), x.in_style_guide_2027_pdf, x.engagement_rank_2026_12,
    coalesce(x.pdf_rarity_tier_example,''), x.has_2027_art, coalesce(x.art_styles_2027,''),
    coalesce(x.seasons_2027,''), x.asset_count_2027, x.has_2026_art,
    coalesce(x.art_styles_2026,''), x.asset_count_2026, x.total_asset_count, x.strongest_evidence
  from jsonb_to_recordset(p_capture -> 'characters') as x(character_key text, character_name text,
    authoritative boolean, in_style_guide_2027_pdf boolean, engagement_rank_2026_12 integer,
    pdf_rarity_tier_example text, has_2027_art boolean, art_styles_2027 text, seasons_2027 text,
    asset_count_2027 integer, has_2026_art boolean, art_styles_2026 text,
    asset_count_2026 integer, total_asset_count integer, strongest_evidence text);
  insert into plm.sabr_character_evidence select v_run, x.character_key,
    x.evidence_source, coalesce(x.evidence_detail,''), coalesce(x.nas_relative_path,'')
  from jsonb_to_recordset(p_capture -> 'evidence') as x(character_key text, evidence_source text,
    evidence_detail text, nas_relative_path text);

  if exists (select 1 from plm.sabr_character c where c.run_key = v_run and not exists
       (select 1 from plm.sabr_character_evidence e where e.run_key=c.run_key and e.character_key=c.character_key))
     or exists (select 1 from plm.sabr_character_evidence e where e.run_key=v_run
       and e.nas_relative_path <> '' and not exists (select 1 from plm.sabr_asset a
         where a.run_key=e.run_key and a.nas_relative_path=e.nas_relative_path)) then
    raise exception 'Steal a Brainrot catalog evidence is incomplete or points to an unknown file';
  end if;

  select jsonb_build_object(
    'folders',(select count(*) from plm.sabr_folder where run_key=v_run),
    'style_guides',(select count(*) from plm.sabr_style_guide where run_key=v_run),
    'style_guides_2027',(select count(*) from plm.sabr_style_guide where run_key=v_run and era='2027'),
    'assets',(select count(*) from plm.sabr_asset where run_key=v_run),
    'characters',(select count(*) from plm.sabr_character where run_key=v_run),
    'pdf_asserted_characters',(select count(*) from plm.sabr_character where run_key=v_run and in_style_guide_2027_pdf),
    'evidence',(select count(*) from plm.sabr_character_evidence where run_key=v_run),
    'character_style_guide_2027_pairs',(select count(*) from (select distinct c.character_key,g.style_guide_key
      from plm.sabr_character c join plm.sabr_asset a on a.run_key=c.run_key
        and lower(btrim(a.parsed_character_name))=lower(btrim(c.character_name))
      join plm.sabr_style_guide g on g.run_key=a.run_key and a.style_guide_group=g.style_guide_key and g.era='2027'
      where c.run_key=v_run and a.era='2027' and a.parsed_character_name<>'') pairs)
  ) into v_actual;
  if v_actual is distinct from v_expected then raise exception 'Steal a Brainrot catalog counts do not reconcile'; end if;

  -- Style guide identities are source-linked so local guides remain untouched.
  with source_guides as (
    select g.*, 'sabr:' || encode(pg_catalog.sha256(convert_to(g.style_guide_key,'UTF8')),'hex') as guide_code
    from plm.sabr_style_guide g where g.run_key=v_run and g.era='2027'
  ), new_guides as (
    select s.*, gen_random_uuid() as id from source_guides s where not exists
      (select 1 from core.taxonomy_source_ref r where r.source_system='sabr_style_guide'
        and r.source_table='style_guide' and r.source_id=s.style_guide_key)
  ), inserted as (
    insert into core.style_guide (id,licensor_id,property_id,name,code,metadata)
    select n.id,v_licensor,v_property,n.style_guide_key,n.guide_code,
      jsonb_build_object('source_system','sabr_style_guide','source_version',p_capture->>'source_version',
        'era',n.era,'season',nullif(n.season,''),'folder_path',n.folder_path,'issue','popcre/shared-db#7793')
    from new_guides n returning id
  )
  insert into core.taxonomy_source_ref (entity_table,entity_id,source_system,source_table,source_id,source_code,source_name,source_licensor_id)
  select 'style_guide',n.id,'sabr_style_guide','style_guide',n.style_guide_key,n.guide_code,n.style_guide_key,v_licensor
  from new_guides n join inserted i on i.id=n.id;
  if exists (select 1 from plm.sabr_style_guide s
    join core.taxonomy_source_ref r on r.source_system='sabr_style_guide'
      and r.source_table='style_guide' and r.source_id=s.style_guide_key
    join core.style_guide g on g.id=r.entity_id
    where s.run_key=v_run and s.era='2027'
      and (r.entity_schema,r.entity_table,r.source_licensor_id,g.licensor_id,g.property_id)
        is distinct from ('core'::text,'style_guide'::text,v_licensor,v_licensor,v_property)) then
    raise exception 'Steal a Brainrot style guide conflicts with an existing source reference';
  end if;
  update core.style_guide g set name=s.style_guide_key, code='sabr:'||encode(pg_catalog.sha256(convert_to(s.style_guide_key,'UTF8')),'hex'),
    metadata=g.metadata||jsonb_build_object('source_system','sabr_style_guide','source_version',p_capture->>'source_version',
      'era',s.era,'season',nullif(s.season,''),'folder_path',s.folder_path,'issue','popcre/shared-db#7793')
  from plm.sabr_style_guide s join core.taxonomy_source_ref r on r.source_system='sabr_style_guide'
    and r.source_table='style_guide' and r.source_id=s.style_guide_key
  where s.run_key=v_run and s.era='2027' and g.id=r.entity_id
    and (r.entity_schema,r.entity_table,r.source_licensor_id,g.licensor_id,g.property_id)
      is not distinct from ('core'::text,'style_guide'::text,v_licensor,v_licensor,v_property);
  insert into core.property_style_guide_source_edge (property_id,style_guide_id,licensor_id,source_system,source_id,
    source_evidence,evidence_kind,is_current)
  select v_property,r.entity_id,v_licensor,'sabr_style_guide',s.style_guide_key,
    'Published in 2027 Global Licensing Style Guide PDF under single-property brand','direct_source_assertion',true
  from plm.sabr_style_guide s join core.taxonomy_source_ref r on r.source_system='sabr_style_guide'
    and r.source_table='style_guide' and r.source_id=s.style_guide_key
  where s.run_key=v_run and s.era='2027'
  on conflict (property_id,style_guide_id,licensor_id,source_system,evidence_kind) where is_current
  do update set source_id=excluded.source_id,source_evidence=excluded.source_evidence;
  insert into core.property_style_guide (property_id,style_guide_id,is_current)
  select v_property,r.entity_id,true from plm.sabr_style_guide s join core.taxonomy_source_ref r
    on r.source_system='sabr_style_guide' and r.source_table='style_guide' and r.source_id=s.style_guide_key
  where s.run_key=v_run and s.era='2027'
  on conflict (property_id,style_guide_id) do update set is_current=true;

  -- Provisional character rows keep source evidence and do not treat inferred names as direct authority.
  with source_chars as (
    select c.*, 'sabr:'||encode(pg_catalog.sha256(convert_to(c.character_key,'UTF8')),'hex') as char_code
    from plm.sabr_character c where c.run_key=v_run
  ), new_chars as (
    select s.*,gen_random_uuid() as id from source_chars s where not exists
      (select 1 from core.taxonomy_source_ref r where r.source_system='sabr_style_guide'
        and r.source_table='character' and r.source_id=s.character_key)
  ), inserted as (
    insert into core.character (id,licensor_id,name,code,status,metadata)
    select n.id,v_licensor,n.character_name,n.char_code,'active',jsonb_build_object(
      'source_system','sabr_style_guide','provisional',true,'in_style_guide_2027_pdf',n.in_style_guide_2027_pdf,
      'engagement_rank_2026_12',n.engagement_rank_2026_12,'pdf_rarity_tier_example',nullif(n.pdf_rarity_tier_example,''),
      'strongest_evidence',n.strongest_evidence,'issue','popcre/shared-db#7793')
    from new_chars n returning id
  )
  insert into core.taxonomy_source_ref (entity_table,entity_id,source_system,source_table,source_id,source_code,source_name,source_licensor_id)
  select 'character',n.id,'sabr_style_guide','character',n.character_key,n.char_code,n.character_name,v_licensor
  from new_chars n join inserted i on i.id=n.id;
  if exists (select 1 from plm.sabr_character c
    join core.taxonomy_source_ref r on r.source_system='sabr_style_guide'
      and r.source_table='character' and r.source_id=c.character_key
    join core.character ch on ch.id=r.entity_id
    where c.run_key=v_run and (r.entity_schema,r.entity_table,r.source_licensor_id,ch.licensor_id)
      is distinct from ('core'::text,'character'::text,v_licensor,v_licensor)) then
    raise exception 'Steal a Brainrot character conflicts with an existing source reference';
  end if;
  update core.character ch set name=c.character_name,code='sabr:'||encode(pg_catalog.sha256(convert_to(c.character_key,'UTF8')),'hex'),
    metadata=ch.metadata||jsonb_build_object('source_system','sabr_style_guide','provisional',true,
      'in_style_guide_2027_pdf',c.in_style_guide_2027_pdf,'engagement_rank_2026_12',c.engagement_rank_2026_12,
      'pdf_rarity_tier_example',nullif(c.pdf_rarity_tier_example,''),'strongest_evidence',c.strongest_evidence,
      'issue','popcre/shared-db#7793')
  from plm.sabr_character c join core.taxonomy_source_ref r on r.source_system='sabr_style_guide'
    and r.source_table='character' and r.source_id=c.character_key
  where c.run_key=v_run and ch.id=r.entity_id;
  insert into core.property_character_source_edge (property_id,character_id,licensor_id,source_system,source_id,
    source_evidence,evidence_kind,is_current)
  select v_property,r.entity_id,v_licensor,'sabr_style_guide',c.character_key,
    case when c.in_style_guide_2027_pdf then 'Published in the 2027 style guide PDF under a single-property brand'
      else 'Observed in creative asset filenames' end,
    case when c.in_style_guide_2027_pdf then 'direct_source_assertion'::core.relationship_evidence_kind
      else 'inferred'::core.relationship_evidence_kind end,true
  from plm.sabr_character c join core.taxonomy_source_ref r on r.source_system='sabr_style_guide'
    and r.source_table='character' and r.source_id=c.character_key where c.run_key=v_run
  on conflict (property_id,character_id,licensor_id,source_system,evidence_kind) where is_current
  do update set source_id=excluded.source_id,source_evidence=excluded.source_evidence;
  insert into core.property_character_associations (property_id,character_id)
  select v_property,r.entity_id from plm.sabr_character c join core.taxonomy_source_ref r
    on r.source_system='sabr_style_guide' and r.source_table='character' and r.source_id=c.character_key
  where c.run_key=v_run and c.in_style_guide_2027_pdf on conflict do nothing;

  insert into core.style_guide_character_source_edge (style_guide_id,character_id,licensor_id,source_system,source_id,
    source_evidence,evidence_kind,observation_count,is_current)
  select gr.entity_id,cr.entity_id,v_licensor,'sabr_style_guide',a.style_guide_group,
    'Filename match inside 2027 style guide folder','inferred',count(*)::integer,true
  from plm.sabr_asset a join plm.sabr_character c on c.run_key=a.run_key
    and lower(btrim(c.character_name))=lower(btrim(a.parsed_character_name))
  join core.taxonomy_source_ref gr on gr.source_system='sabr_style_guide' and gr.source_table='style_guide'
    and gr.source_id=a.style_guide_group
  join core.taxonomy_source_ref cr on cr.source_system='sabr_style_guide' and cr.source_table='character'
    and cr.source_id=c.character_key
  where a.run_key=v_run and a.era='2027' and a.parsed_character_name<>''
  group by gr.entity_id,cr.entity_id,a.style_guide_group
  on conflict (style_guide_id,character_id,licensor_id,source_system,evidence_kind) where is_current
  do update set source_id=excluded.source_id,source_evidence=excluded.source_evidence,
    observation_count=excluded.observation_count;

  insert into dam.style_guide_file (licensor_id,property_id,style_guide_id,title,relative_path,folder,source_system,source_id,metadata)
  select v_licensor,v_property,gr.entity_id,a.file_name,
    (p_capture->>'popsg_licensor_folder')||'/'||a.nas_relative_path,
    case when position('/' in a.nas_relative_path)>0 then regexp_replace(a.nas_relative_path,'/[^/]*$','') else '' end,
    'sabr_style_guide',a.nas_relative_path,jsonb_build_object('run_key',v_run,'size_bytes',a.size_bytes,'mtime_utc',a.mtime_utc)
  from plm.sabr_asset a left join core.taxonomy_source_ref gr on gr.source_system='sabr_style_guide'
    and gr.source_table='style_guide' and gr.source_id=a.style_guide_group
  where a.run_key=v_run
  on conflict (source_system,source_id) do update set style_guide_id=excluded.style_guide_id,
    title=excluded.title,relative_path=excluded.relative_path,folder=excluded.folder,metadata=excluded.metadata
  where style_guide_file.licensor_id=excluded.licensor_id and style_guide_file.property_id=excluded.property_id
    and style_guide_file.file_object_id is null;
  get diagnostics v_rows=row_count;
  if v_rows<>(v_actual->>'assets')::integer then raise exception 'Steal a Brainrot file conflicts with an existing catalog record'; end if;

  for v_tag in select distinct lower(btrim(regexp_replace(c.character_name,'\s+',' ','g')))
    from plm.sabr_asset a join plm.sabr_character c on c.run_key=a.run_key
      and lower(btrim(c.character_name))=lower(btrim(a.parsed_character_name))
    where a.run_key=v_run and a.parsed_character_name<>''
  loop
    if not exists (select 1 from public.style_guide_tags t where t.tag=v_tag or t.normalized_tag=v_tag) then
      insert into public.style_guide_tags (tag,normalized_tag,facet,display_name,is_active,is_system)
      select v_tag,v_tag,'character',c.character_name,true,false from plm.sabr_character c
      where c.run_key=v_run and lower(btrim(regexp_replace(c.character_name,'\s+',' ','g')))=v_tag limit 1
      on conflict do nothing;
    end if;
  end loop;
  insert into public.style_guide_file_tags (style_guide_file_id,tag_id,source,facet,confidence,status,evidence,inherited,rule_version)
  select distinct on (f.id, t.id)
    f.id,t.id,'filename','character',1.0,'accepted',jsonb_build_object('run_key',v_run,
    'character_key',c.character_key,'character_id',cr.entity_id,'parse_status',a.parse_status,
    'nas_relative_path',a.nas_relative_path),false,'sabr-catalog-v1'
  from plm.sabr_asset a join plm.sabr_character c on c.run_key=a.run_key
    and lower(btrim(c.character_name))=lower(btrim(a.parsed_character_name))
  join public.style_guide_files f on f.licensor_name=p_capture->>'popsg_licensor_folder'
    and f.is_active=true and f.relative_path=(p_capture->>'popsg_licensor_folder')||'/'||a.nas_relative_path
  join core.taxonomy_source_ref cr on cr.source_system='sabr_style_guide' and cr.source_table='character'
    and cr.source_id=c.character_key
  join lateral (select tg.id from public.style_guide_tags tg
    where tg.tag=lower(btrim(regexp_replace(c.character_name,'\s+',' ','g')))
       or tg.normalized_tag=lower(btrim(regexp_replace(c.character_name,'\s+',' ','g')))
    order by (tg.tag=lower(btrim(regexp_replace(c.character_name,'\s+',' ','g')))) desc, tg.id limit 1) t on true
  where a.run_key=v_run and a.parsed_character_name<>''
  order by f.id, t.id, c.character_key
  on conflict (style_guide_file_id,tag_id,source,rule_version) do update set status='accepted',
    facet='character',confidence=1.0,evidence=excluded.evidence;

  update plm.sabr_capture set actual_counts=v_actual,completed_at=statement_timestamp() where run_key=v_run;
  return v_actual;
exception
  when no_data_found or too_many_rows then raise exception 'Steal a Brainrot licensor or property is missing or ambiguous';
  when integrity_constraint_violation or data_exception then
    raise exception 'Steal a Brainrot catalog rejected invalid, duplicate, or conflicting metadata';
end
$import$;

revoke all on function api.import_sabr_catalog(jsonb) from public, anon, authenticated, service_role;
grant execute on function api.import_sabr_catalog(jsonb) to service_role;
comment on function api.import_sabr_catalog(jsonb) is
  'Atomically validates and publishes one complete Steal a Brainrot creative metadata capture. Execute is restricted to the standard backend loader.';
