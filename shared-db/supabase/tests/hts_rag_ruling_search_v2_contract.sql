-- Contract for Stage 1A Step 1.2A (popcre/designflow-backend#916, claim popcre/shared-db#7862):
-- Verifies hts_rag.hts_rag_ruling_search_proj schema, indexes, RLS, grants,
-- parallel v2 RPC privileges, preservation of legacy v1 objects, and
-- transactional search behavior (projected clean text past 3,000 chars,
-- boilerplate stripping, unprojected fallback, and out-of-scope exclusion).

do $search_proj_v2_catalog$
declare
  v_role text;
begin
  if to_regclass('hts_rag.hts_rag_ruling_search_proj') is null then
    raise exception 'table hts_rag.hts_rag_ruling_search_proj missing';
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'hts_rag'
      and tablename = 'hts_rag_ruling_search_proj'
      and indexname = 'hts_rag_ruling_search_proj_tsv_idx'
      and indexdef ilike '%USING gin%'
  ) then
    raise exception 'GIN index hts_rag_ruling_search_proj_tsv_idx missing or malformed';
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'hts_rag'
      and tablename = 'hts_rag_ruling_search_proj'
      and indexname = 'hts_rag_ruling_search_proj_version_updated_idx'
  ) then
    raise exception 'index hts_rag_ruling_search_proj_version_updated_idx missing';
  end if;

  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'hts_rag'
      and c.relname = 'hts_rag_ruling_search_proj'
      and c.relrowsecurity
  ) then
    raise exception 'RLS must be enabled on hts_rag.hts_rag_ruling_search_proj';
  end if;

  -- Legacy v1 objects must remain intact.
  if to_regprocedure('hts_rag.hts_rag_search_rulings(text,text[],integer,extensions.halfvec,integer)') is null then
    raise exception 'legacy hts_rag.hts_rag_search_rulings must remain intact';
  end if;
  if to_regprocedure('hts_rag.hts_rag_search_rulings_pass(text,tsquery,extensions.halfvec,text[])') is null then
    raise exception 'legacy hts_rag.hts_rag_search_rulings_pass must remain intact';
  end if;

  -- Table privileges.
  foreach v_role in array array['anon','authenticated'] loop
    if has_table_privilege(v_role, 'hts_rag.hts_rag_ruling_search_proj', 'SELECT') then
      raise exception '% must not SELECT hts_rag.hts_rag_ruling_search_proj', v_role;
    end if;
  end loop;
  foreach v_role in array array['designflow_hts_prod_runtime','designflow_hts_alsand_runtime','ai_readonly_reader'] loop
    if not has_table_privilege(v_role, 'hts_rag.hts_rag_ruling_search_proj', 'SELECT') then
      raise exception '% cannot SELECT hts_rag.hts_rag_ruling_search_proj', v_role;
    end if;
    if has_table_privilege(v_role, 'hts_rag.hts_rag_ruling_search_proj', 'INSERT') then
      raise exception '% must not INSERT hts_rag.hts_rag_ruling_search_proj', v_role;
    end if;
  end loop;
  foreach v_role in array array['designflow_hts_prod_worker','designflow_hts_alsand_worker','service_role'] loop
    if not has_table_privilege(v_role, 'hts_rag.hts_rag_ruling_search_proj', 'INSERT')
       or not has_table_privilege(v_role, 'hts_rag.hts_rag_ruling_search_proj', 'UPDATE')
       or not has_table_privilege(v_role, 'hts_rag.hts_rag_ruling_search_proj', 'DELETE') then
      raise exception '% missing write privileges on hts_rag.hts_rag_ruling_search_proj', v_role;
    end if;
  end loop;

  -- Function privileges.
  foreach v_role in array array['anon','authenticated','service_role','ai_readonly_reader',
                                'designflow_hts_prod_runtime','designflow_hts_alsand_runtime',
                                'designflow_hts_prod_worker','designflow_hts_alsand_worker'] loop
    if has_function_privilege(v_role, 'hts_rag.hts_rag_search_rulings_pass_v2(text,tsquery,extensions.halfvec,text[])', 'EXECUTE') then
      raise exception '% must not execute internal hts_rag_search_rulings_pass_v2', v_role;
    end if;
  end loop;
  foreach v_role in array array['anon','authenticated'] loop
    if has_function_privilege(v_role, 'hts_rag.hts_rag_search_rulings_v2(text,text[],integer,extensions.halfvec,integer)', 'EXECUTE') then
      raise exception '% must not execute hts_rag_search_rulings_v2', v_role;
    end if;
  end loop;
  foreach v_role in array array['designflow_hts_prod_runtime','designflow_hts_alsand_runtime',
                                'designflow_hts_prod_worker','designflow_hts_alsand_worker',
                                'ai_readonly_reader'] loop
    if not has_function_privilege(v_role, 'hts_rag.hts_rag_search_rulings_v2(text,text[],integer,extensions.halfvec,integer)', 'EXECUTE') then
      raise exception '% cannot execute hts_rag_search_rulings_v2', v_role;
    end if;
  end loop;
end
$search_proj_v2_catalog$;

begin;
insert into hts_rag.hts_rag_rulings (ruling_number, subject, full_text, full_text_hash, ruling_date, source_environment, effective_status)
values
  ('ZCV001', 'Synthetic projected ruling',
   repeat('administrative filler words ', 140) || ' boilerplateaddr9988 xyztokenpast3k ',
   'zcv1', '2026-12-01', 'alsand', 'active'),
  ('ZCV002', 'Synthetic unprojected fallback ruling',
   'Fallback unprojuniqtoken44 description for testing raw search_tsv fallback.',
   'zcv2', '2026-12-01', 'alsand', 'active'),
  ('ZCV003', 'Synthetic out of scope projected ruling',
   'Out of scope xyztokenpast3k boilerplate.',
   'zcv3', '2026-12-01', 'alsand', 'active');

-- Projected rows: ZCV001 keeps xyztokenpast3k (past 3,000 chars) and strips boilerplateaddr9988;
-- ZCV003 is marked out-of-scope and must be excluded.
insert into hts_rag.hts_rag_ruling_search_proj (ruling_number, source_hash, cleaner_version, search_tsv_clean)
values
  ('ZCV001', 'zcv1', 'clean-v1', to_tsvector('english'::regconfig, 'Synthetic projected ruling xyztokenpast3k')),
  ('ZCV003', 'zcv3', 'clean-v1', to_tsvector('english'::regconfig, 'Synthetic out of scope projected ruling xyztokenpast3k'));

insert into hts_rag.hts_rag_ruling_scope_labels (ruling_number, label_version, scope_label, in_scope, method, source_environment)
values
  ('ZCV003', 'scope-labels-v1', 'marking', false, 'rule', 'alsand');

grant designflow_hts_alsand_runtime to postgres;
set local role designflow_hts_alsand_runtime;
do $search_proj_v2_behavior$
declare
  v_hits text[];
begin
  -- Projected clean hit past 3,000 chars matches; out-of-scope ZCV003 is excluded.
  select coalesce(array_agg(ruling_number order by ruling_number), '{}'::text[])
    into v_hits
  from hts_rag.hts_rag_search_rulings_v2('xyztokenpast3k', null, 20, null, 5)
  where ruling_number like 'ZCV%';
  if v_hits <> array['ZCV001'] then
    raise exception 'expected only ZCV001 for xyztokenpast3k, got %', v_hits;
  end if;

  -- Stripped boilerplate token must NOT match ZCV001 through projection.
  select coalesce(array_agg(ruling_number order by ruling_number), '{}'::text[])
    into v_hits
  from hts_rag.hts_rag_search_rulings_v2('boilerplateaddr9988', null, 20, null, 5)
  where ruling_number like 'ZCV%';
  if 'ZCV001' = any (v_hits) then
    raise exception 'stripped token boilerplateaddr9988 unexpectedly matched ZCV001: %', v_hits;
  end if;

  -- Unprojected ruling ZCV002 still matches via raw search_tsv fallback.
  select coalesce(array_agg(ruling_number order by ruling_number), '{}'::text[])
    into v_hits
  from hts_rag.hts_rag_search_rulings_v2('unprojuniqtoken44', null, 20, null, 5)
  where ruling_number like 'ZCV%';
  if v_hits <> array['ZCV002'] then
    raise exception 'expected fallback hit ZCV002 for unprojuniqtoken44, got %', v_hits;
  end if;
end
$search_proj_v2_behavior$;
rollback;
