-- derived-from: 20261225153410
-- popcre/shared-db#7314. Owner instruction 2026-11-30 4:30 PM EST:
-- switch Paul Frank to the standard backend loader used for other licensors.

create or replace function api.import_paul_frank_catalog(p_capture jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $import$
declare
  v_run text := p_capture ->> 'run_key';
  v_source_property text := p_capture ->> 'property_source_id';
  v_contract text := p_capture ->> 'contract_source_id';
  v_style_root text := p_capture ->> 'style_guide_root_id';
  v_character_root text := p_capture ->> 'character_root_id';
  v_expected jsonb := p_capture -> 'expected_counts';
  v_actual jsonb;
  v_digest text;
  v_existing plm.paul_frank_capture%rowtype;
  v_licensor uuid;
  v_property uuid;
  v_folder_count integer;
  v_reachable_count integer;
  v_guides jsonb;
  v_character_folders text[];
  v_bad_tree boolean;
  v_changed integer;
begin
  -- Standard backend loader authorization (#7314, owner instruction 2026-11-30 4:30 PM EST):
  -- allow only service_role or governed backend database owner sessions (postgres / supabase_admin)
  -- without an anon/authenticated JWT. Ordinary and staff application users cannot execute.
  if coalesce((select auth.role()), '') in ('anon', 'authenticated')
     or not (
       coalesce((select auth.role()), '') = 'service_role'
       or coalesce(nullif(current_setting('role', true), ''), '') = 'service_role'
       or (
         session_user in ('postgres', 'supabase_admin')
         and coalesce(nullif(current_setting('role', true), ''), 'none') in ('none', 'postgres', 'supabase_admin')
       )
     ) then
    raise exception 'Paul Frank catalog import is not authorized' using errcode = '42501';
  end if;

  if jsonb_typeof(p_capture) is distinct from 'object'
     or p_capture -> 'complete' is distinct from 'true'::jsonb
     or nullif(btrim(v_run), '') is null
     or nullif(btrim(v_source_property), '') is null
     or nullif(btrim(v_contract), '') is null
     or p_capture ->> 'contract_property_source_id' is distinct from v_source_property
     or nullif(btrim(v_style_root), '') is null
     or nullif(btrim(v_character_root), '') is null
     or v_style_root = v_character_root
     or jsonb_typeof(v_expected) is distinct from 'object'
     or jsonb_typeof(p_capture -> 'folders') is distinct from 'array'
     or jsonb_typeof(p_capture -> 'files') is distinct from 'array'
     or jsonb_typeof(p_capture -> 'candidates') is distinct from 'array'
     or jsonb_typeof(p_capture -> 'evidence') is distinct from 'array'
     or jsonb_typeof(p_capture -> 'articles') is distinct from 'array'
     or jsonb_array_length(p_capture -> 'files') = 0
     or jsonb_array_length(p_capture -> 'articles') = 0 then
    raise exception 'Paul Frank catalog capture is incomplete';
  end if;

  v_digest := encode(sha256(convert_to(p_capture::text, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtext('api.import_paul_frank_catalog')::bigint);
  select * into v_existing from plm.paul_frank_capture where run_key = v_run;
  if found then
    if v_existing.completed_at is null or v_existing.payload_checksum is distinct from v_digest then
      raise exception 'Paul Frank catalog run key already has a different payload';
    end if;
    return v_existing.actual_counts;
  end if;

  -- Require a unique, active ColdLion-owned licensor and property. The submissions
  -- label corroborates the existing property. The first verified portal identity is
  -- pinned by its source reference, so later imports cannot silently change it.
  if lower(btrim(p_capture ->> 'property_source_label')) is distinct from 'paul frank' then
    raise exception 'Paul Frank submissions property is missing or ambiguous';
  end if;
  select l.id into strict v_licensor from core.licensor l
  where lower(btrim(l.name)) = 'paul frank' and l.status = 'active';
  select p.id into strict v_property from core.property p
  where p.licensor_id = v_licensor and p.status = 'active'
    and lower(btrim(p.name)) = lower(btrim(p_capture ->> 'property_source_label'));

  if exists (
    select 1 from core.taxonomy_source_ref r
    where r.source_system = 'paul_frank_portal' and r.source_table = 'submission_property'
      and (r.source_id, r.entity_schema, r.entity_table, r.entity_id, r.source_licensor_id)
        is distinct from (v_source_property, 'core'::text, 'property'::text, v_property, v_licensor)
  ) then
    raise exception 'Paul Frank submissions property conflicts with an existing source reference';
  end if;
  if exists (
    select 1 from plm.paul_frank_capture
    where captured_at >= (p_capture ->> 'captured_at')::timestamptz
       or property_source_id <> v_source_property or property_id <> v_property
  ) then
    raise exception 'Paul Frank catalog capture is stale or its property mapping changed';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_capture -> 'articles')
      as a(article_source_id text, contract_source_id text)
    where nullif(btrim(a.article_source_id), '') is null
      or a.contract_source_id is distinct from v_contract
  ) or (
    select count(distinct a.article_source_id) from jsonb_to_recordset(p_capture -> 'articles')
      as a(article_source_id text)
  ) <> jsonb_array_length(p_capture -> 'articles') then
    raise exception 'Paul Frank submissions article identity is invalid';
  end if;

  insert into plm.paul_frank_capture (
    run_key, source_version, source_checksum, payload_checksum, captured_at,
    property_source_id, property_id, contract_source_id, contract_source_label,
    contract_portal_status, style_guide_root_id, character_root_id, article_context, expected_counts
  )
  select v_run, p_capture ->> 'source_version', p_capture ->> 'source_checksum',
         v_digest, (p_capture ->> 'captured_at')::timestamptz,
         v_source_property, v_property, v_contract, p_capture ->> 'contract_source_label',
         p_capture ->> 'contract_portal_status', v_style_root, v_character_root,
         coalesce(jsonb_agg(to_jsonb(a) order by a.article_source_id), '[]'::jsonb), v_expected
  from jsonb_to_recordset(p_capture -> 'articles') as a(
    article_source_id text, contract_source_id text, category text,
    product text, article_type text, channel text
  );

  insert into plm.paul_frank_folder (run_key, folder_id, parent_folder_id, label, section, folder_path, is_guide)
  select v_run, f.folder_id, f.parent_folder_id, f.label, f.section, f.folder_path, f.is_guide
  from jsonb_to_recordset(p_capture -> 'folders') as f(
    folder_id text, parent_folder_id text, label text, section text, folder_path text, is_guide boolean
  );
  get diagnostics v_folder_count = row_count;

  -- Every root is retained. A cycle has no route from a root and is rejected
  -- by the reachability count. Only descendants of the explicit guide root
  -- can be guides. Carry the nearest guide down the tree once.
  with recursive tree as (
    select f.folder_id, f.is_guide, null::text as guide_id, null::text as parent_guide_id,
           (f.folder_id = v_style_root) as in_style_tree,
           (f.folder_id = v_character_root) as in_character_tree
    from plm.paul_frank_folder f
    where f.run_key = v_run and f.parent_folder_id is null
    union all
    select f.folder_id, f.is_guide,
           case when f.is_guide and p.in_style_tree then f.folder_id else p.guide_id end,
           p.guide_id,
           p.in_style_tree or f.folder_id = v_style_root,
           p.in_character_tree or f.folder_id = v_character_root
    from tree p
    join plm.paul_frank_folder f on f.run_key = v_run and f.parent_folder_id = p.folder_id
  )
  select count(*), jsonb_object_agg(folder_id, jsonb_build_object(
           'guide_id', guide_id, 'parent_guide_id', parent_guide_id
         )), array_agg(folder_id) filter (where in_character_tree),
         bool_or((is_guide and guide_id is distinct from folder_id) or (in_style_tree and in_character_tree))
  into v_reachable_count, v_guides, v_character_folders, v_bad_tree
  from tree;
  if v_folder_count <> v_reachable_count or v_bad_tree is distinct from false
     or not (v_guides ? v_style_root and v_guides ? v_character_root) then
    raise exception 'Paul Frank folder tree has a cycle or invalid guide or character scope';
  end if;

  insert into plm.paul_frank_file (
    run_key, file_id, filename, folder_id, guide_id, extension, uploaded_at_label, size_label
  )
  select v_run, f.file_id, f.filename, f.folder_id,
         v_guides -> f.folder_id ->> 'guide_id', f.extension, f.uploaded_at_label, f.size_label
  from jsonb_to_recordset(p_capture -> 'files') as f(
    file_id text, filename text, folder_id text, guide_id text,
    extension text, uploaded_at_label text, size_label text
  )
  where f.guide_id is not distinct from (v_guides -> f.folder_id ->> 'guide_id');
  get diagnostics v_changed = row_count;
  if v_changed <> jsonb_array_length(p_capture -> 'files') then
    raise exception 'Paul Frank file guide does not match its folder ancestry';
  end if;

  insert into plm.paul_frank_character_candidate (run_key, candidate_id, label)
  select v_run, c.candidate_id, c.label
  from jsonb_to_recordset(p_capture -> 'candidates') as c(candidate_id text, label text);

  insert into plm.paul_frank_character_evidence (run_key, candidate_id, file_id, evidence_kind)
  select v_run, e.candidate_id, e.file_id, e.evidence_kind
  from jsonb_to_recordset(p_capture -> 'evidence') as e(candidate_id text, file_id text, evidence_kind text);

  if exists (
    select 1 from plm.paul_frank_character_candidate c
    where c.run_key = v_run and not exists (
      select 1 from plm.paul_frank_character_evidence e
      where e.run_key = c.run_key and e.candidate_id = c.candidate_id
    )
  ) then
    raise exception 'Paul Frank character candidate is missing its source evidence';
  end if;

  select jsonb_build_object(
    'folders', v_folder_count,
    'guides', (select count(*) from plm.paul_frank_folder where run_key = v_run and is_guide),
    'nested_guides', (select count(*) from plm.paul_frank_folder f
      where f.run_key = v_run and f.is_guide and v_guides -> f.folder_id ->> 'parent_guide_id' is not null),
    'files', count(*),
    'files_with_guide', count(guide_id),
    'files_without_guide', count(*) - count(guide_id),
    'character_files', count(*) filter (where folder_id = any(v_character_folders)),
    'candidates', (select count(*) from plm.paul_frank_character_candidate where run_key = v_run),
    'evidence', (select count(*) from plm.paul_frank_character_evidence where run_key = v_run),
    'candidate_guide_pairs', (select count(distinct (e.candidate_id, f.guide_id))
      from plm.paul_frank_character_evidence e
      join plm.paul_frank_file f using (run_key, file_id)
      where e.run_key = v_run and f.guide_id is not null),
    'filename_groups', (select count(*) from plm.paul_frank_filename_reuse where run_key = v_run),
    'filename_group_files', (select coalesce(sum(cardinality(file_ids)), 0)
      from plm.paul_frank_filename_reuse where run_key = v_run),
    'filename_guide_pairs', (select count(distinct (first_guide_id, second_guide_id))
      from plm.paul_frank_filename_guide_pair where run_key = v_run),
    'properties', 1, 'contracts', 1, 'articles', jsonb_array_length(p_capture -> 'articles')
  ) into v_actual from plm.paul_frank_file where run_key = v_run;
  if v_actual is distinct from v_expected then
    raise exception 'Paul Frank catalog counts do not reconcile';
  end if;

  -- Only previously sourced guides can be updated. A pre-existing local guide
  -- with a colliding name causes abstention through the canonical unique key.
  if exists (
    select 1 from plm.paul_frank_folder f
    join core.taxonomy_source_ref r on r.source_system = 'paul_frank_portal'
      and r.source_table = 'creative_guide' and r.source_id = f.folder_id
    left join core.style_guide g on g.id = r.entity_id
    where f.run_key = v_run and f.is_guide
      and (r.entity_schema, r.entity_table, r.source_licensor_id, g.licensor_id, g.property_id)
        is distinct from ('core'::text, 'style_guide'::text, v_licensor, v_licensor, v_property)
  ) then
    raise exception 'Paul Frank guide conflicts with an existing source reference';
  end if;

  with new_guides as materialized (
    select f.folder_id, f.label, gen_random_uuid() as id
    from plm.paul_frank_folder f
    where f.run_key = v_run and f.is_guide and not exists (
      select 1 from core.taxonomy_source_ref r
      where r.source_system = 'paul_frank_portal' and r.source_table = 'creative_guide' and r.source_id = f.folder_id
    )
  ), published as (
    insert into core.style_guide (id, licensor_id, property_id, name)
    select id, v_licensor, v_property, label from new_guides
    returning id
  )
  insert into core.taxonomy_source_ref (
    entity_table, entity_id, source_system, source_table, source_id, source_name, source_licensor_id
  )
  select 'style_guide', n.id, 'paul_frank_portal', 'creative_guide', n.folder_id, n.label, v_licensor
  from new_guides n join published p on p.id = n.id;

  insert into core.taxonomy_source_ref (
    entity_table, entity_id, source_system, source_table, source_id, source_name, source_licensor_id
  ) values (
    'property', v_property, 'paul_frank_portal', 'submission_property',
    v_source_property, p_capture ->> 'property_source_label', v_licensor
  ) on conflict (source_system, source_table, source_id) do nothing;

  update core.style_guide g set name = f.label, parent_style_guide_id = parent.entity_id
  from plm.paul_frank_folder f
  join core.taxonomy_source_ref r on r.source_system = 'paul_frank_portal'
    and r.source_table = 'creative_guide' and r.source_id = f.folder_id
  left join core.taxonomy_source_ref parent on parent.source_system = 'paul_frank_portal'
    and parent.source_table = 'creative_guide'
    and parent.source_id = (v_guides -> f.folder_id ->> 'parent_guide_id')
  where f.run_key = v_run and f.is_guide and g.id = r.entity_id
    and (g.name, g.parent_style_guide_id) is distinct from (f.label, parent.entity_id);

  insert into core.property_style_guide_source_edge (
    property_id, style_guide_id, licensor_id, source_system, source_id, source_evidence, evidence_kind
  )
  select v_property, r.entity_id, v_licensor, 'paul_frank_portal', f.folder_id,
         'Portal creative guide under the verified submissions property', 'direct_source_assertion'
  from plm.paul_frank_folder f
  join core.taxonomy_source_ref r on r.source_system = 'paul_frank_portal'
    and r.source_table = 'creative_guide' and r.source_id = f.folder_id
  where f.run_key = v_run and f.is_guide
  on conflict (property_id, style_guide_id, licensor_id, source_system, evidence_kind)
    where is_current do nothing;

  insert into core.property_style_guide (property_id, style_guide_id, is_current)
  select v_property, r.entity_id, true
  from plm.paul_frank_folder f
  join core.taxonomy_source_ref r on r.source_system = 'paul_frank_portal'
    and r.source_table = 'creative_guide' and r.source_id = f.folder_id
  where f.run_key = v_run and f.is_guide
  on conflict (property_id, style_guide_id) do nothing;

  insert into dam.style_guide_file (
    licensor_id, property_id, style_guide_id, title, relative_path, folder, source_system, source_id, metadata
  )
  select v_licensor, v_property, r.entity_id, f.filename, d.folder_path || ' / ' || f.filename,
         d.folder_path, 'paul_frank_portal', f.file_id,
         jsonb_build_object('folder_id', f.folder_id, 'extension', f.extension,
                            'uploaded_at_label', f.uploaded_at_label, 'size_label', f.size_label)
  from plm.paul_frank_file f
  join plm.paul_frank_folder d using (run_key, folder_id)
  left join core.taxonomy_source_ref r on r.source_system = 'paul_frank_portal'
    and r.source_table = 'creative_guide' and r.source_id = f.guide_id
  where f.run_key = v_run
  on conflict (source_system, source_id) do update
    set style_guide_id = excluded.style_guide_id, title = excluded.title,
        relative_path = excluded.relative_path, folder = excluded.folder, metadata = excluded.metadata
    where style_guide_file.licensor_id = excluded.licensor_id
      and style_guide_file.property_id = excluded.property_id
      and style_guide_file.file_object_id is null;
  get diagnostics v_changed = row_count;
  if v_changed <> (v_actual ->> 'files')::integer then
    raise exception 'Paul Frank file conflicts with an existing catalog record';
  end if;

  update plm.paul_frank_capture
  set actual_counts = v_actual, completed_at = statement_timestamp()
  where run_key = v_run;
  return v_actual;
exception
  when no_data_found or too_many_rows then
    raise exception 'Paul Frank licensor or submissions property is missing or ambiguous';
  when integrity_constraint_violation or data_exception then
    raise exception 'Paul Frank catalog rejected an invalid, duplicate, or conflicting metadata record';
end
$import$;

revoke all on function api.import_paul_frank_catalog(jsonb) from public, anon, authenticated, service_role;
grant execute on function api.import_paul_frank_catalog(jsonb) to service_role;

comment on function api.import_paul_frank_catalog(jsonb) is
  'Atomically validates and publishes one complete Paul Frank portal metadata capture. Execute is restricted to the standard backend loader (service_role or governed database backend session). Returns reconciliation counts only.';

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_readonly_reader') then
    grant select on
      plm.paul_frank_capture, plm.paul_frank_folder, plm.paul_frank_file,
      plm.paul_frank_character_candidate, plm.paul_frank_character_evidence,
      plm.paul_frank_filename_reuse, plm.paul_frank_filename_guide_pair
      to ai_readonly_reader;
  end if;
end
$$;
