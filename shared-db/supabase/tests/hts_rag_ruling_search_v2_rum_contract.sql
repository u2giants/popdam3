-- Contract for Stage 1.2 RUM v1.3 vs GIN benchmark follow-up (popcre/designflow-backend#916, #933):
-- Verifies rum 1.3 extension installed, both GIN and RUM indexes exist on
-- hts_rag.hts_rag_ruling_search_proj, legacy v1 and GIN v2 RPCs remain intact,
-- least-privilege grants hold, and RUM <=> index-ordered ranking orders multi-term
-- matches ahead of single-term matches while excluding out-of-scope rulings and
-- falling back to raw search_tsv for unprojected rows.

do $search_proj_v2_rum_catalog$
declare
  v_ver text;
  v_role text;
begin
  select extversion into v_ver from pg_extension where extname = 'rum';
  if v_ver is null then
    raise exception 'extension rum is not installed';
  end if;
  if v_ver not like '1.3%' then
    raise exception 'expected rum 1.3.x, got %', v_ver;
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'hts_rag'
      and tablename = 'hts_rag_ruling_search_proj'
      and indexname = 'hts_rag_ruling_search_proj_tsv_rum_idx'
      and indexdef ilike '%USING rum%'
  ) then
    raise exception 'RUM index hts_rag_ruling_search_proj_tsv_rum_idx missing or malformed';
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'hts_rag'
      and tablename = 'hts_rag_ruling_search_proj'
      and indexname = 'hts_rag_ruling_search_proj_tsv_idx'
      and indexdef ilike '%USING gin%'
  ) then
    raise exception 'existing GIN index hts_rag_ruling_search_proj_tsv_idx must remain intact';
  end if;

  -- Legacy v1 and GIN v2 RPCs must remain intact.
  if to_regprocedure('hts_rag.hts_rag_search_rulings(text,text[],integer,extensions.halfvec,integer)') is null then
    raise exception 'legacy hts_rag.hts_rag_search_rulings must remain intact';
  end if;
  if to_regprocedure('hts_rag.hts_rag_search_rulings_v2(text,text[],integer,extensions.halfvec,integer)') is null then
    raise exception 'GIN hts_rag.hts_rag_search_rulings_v2 must remain intact';
  end if;

  -- Function privileges.
  foreach v_role in array array['anon','authenticated','service_role','ai_readonly_reader',
                                'designflow_hts_prod_runtime','designflow_hts_alsand_runtime',
                                'designflow_hts_prod_worker','designflow_hts_alsand_worker'] loop
    if has_function_privilege(v_role, 'hts_rag.hts_rag_search_rulings_pass_v2_rum(text,tsquery,extensions.halfvec,text[])', 'EXECUTE') then
      raise exception '% must not execute internal hts_rag_search_rulings_pass_v2_rum', v_role;
    end if;
  end loop;
  foreach v_role in array array['anon','authenticated'] loop
    if has_function_privilege(v_role, 'hts_rag.hts_rag_search_rulings_v2_rum(text,text[],integer,extensions.halfvec,integer)', 'EXECUTE') then
      raise exception '% must not execute hts_rag_search_rulings_v2_rum', v_role;
    end if;
  end loop;
  foreach v_role in array array['designflow_hts_prod_runtime','designflow_hts_alsand_runtime',
                                'designflow_hts_prod_worker','designflow_hts_alsand_worker',
                                'ai_readonly_reader'] loop
    if not has_function_privilege(v_role, 'hts_rag.hts_rag_search_rulings_v2_rum(text,text[],integer,extensions.halfvec,integer)', 'EXECUTE') then
      raise exception '% cannot execute hts_rag_search_rulings_v2_rum', v_role;
    end if;
  end loop;
end
$search_proj_v2_rum_catalog$;

begin;
insert into hts_rag.hts_rag_rulings (ruling_number, subject, full_text, full_text_hash, ruling_date, source_environment, effective_status)
values
  ('ZRM001', 'Synthetic dual term ruling',
   repeat('administrative filler words ', 140) || ' boilerplaterum77 xylorumbench1 xylorumbench2 ',
   'zrm1', '2026-12-01', 'alsand', 'active'),
  ('ZRM002', 'Synthetic single term ruling',
   'Single term xylorumbench1 description.',
   'zrm2', '2026-12-01', 'alsand', 'active'),
  ('ZRM003', 'Synthetic unprojected fallback ruling',
   'Fallback unprojrum99 token for RUM test.',
   'zrm3', '2026-12-01', 'alsand', 'active'),
  ('ZRM004', 'Synthetic out of scope RUM ruling',
   'Out of scope xylorumbench1 xylorumbench2.',
   'zrm4', '2026-12-01', 'alsand', 'active');

insert into hts_rag.hts_rag_ruling_search_proj (ruling_number, source_hash, cleaner_version, search_tsv_clean)
values
  ('ZRM001', 'zrm1', 'clean-v1', to_tsvector('english'::regconfig, 'Synthetic dual term ruling xylorumbench1 xylorumbench2')),
  ('ZRM002', 'zrm2', 'clean-v1', to_tsvector('english'::regconfig, 'Synthetic single term ruling xylorumbench1')),
  ('ZRM004', 'zrm4', 'clean-v1', to_tsvector('english'::regconfig, 'Synthetic out of scope RUM ruling xylorumbench1 xylorumbench2'));

insert into hts_rag.hts_rag_ruling_scope_labels (ruling_number, label_version, scope_label, in_scope, method, source_environment)
values
  ('ZRM004', 'scope-labels-v1', 'marking', false, 'rule', 'alsand');

grant designflow_hts_alsand_runtime to postgres;
set local role designflow_hts_alsand_runtime;
do $search_proj_v2_rum_behavior$
declare
  v_ordered text[];
  v_hits text[];
begin
  -- RUM <=> ranks dual-term ZRM001 strictly ahead of single-term ZRM002, excluding out-of-scope ZRM004.
  select coalesce(array_agg(ruling_number order by fts_rank), '{}'::text[])
    into v_ordered
  from hts_rag.hts_rag_search_rulings_v2_rum('xylorumbench1 xylorumbench2', null, 20, null, 5)
  where ruling_number like 'ZRM%';
  if v_ordered <> array['ZRM001', 'ZRM002'] then
    raise exception 'expected ordered [ZRM001, ZRM002], got %', v_ordered;
  end if;

  -- Stripped boilerplate token must NOT match ZRM001.
  select coalesce(array_agg(ruling_number order by ruling_number), '{}'::text[])
    into v_hits
  from hts_rag.hts_rag_search_rulings_v2_rum('boilerplaterum77', null, 20, null, 5)
  where ruling_number like 'ZRM%';
  if 'ZRM001' = any (v_hits) then
    raise exception 'stripped token boilerplaterum77 unexpectedly matched ZRM001: %', v_hits;
  end if;

  -- Unprojected ruling ZRM003 still matches via raw search_tsv fallback.
  select coalesce(array_agg(ruling_number order by ruling_number), '{}'::text[])
    into v_hits
  from hts_rag.hts_rag_search_rulings_v2_rum('unprojrum99', null, 20, null, 5)
  where ruling_number like 'ZRM%';
  if v_hits <> array['ZRM003'] then
    raise exception 'expected fallback hit ZRM003 for unprojrum99, got %', v_hits;
  end if;
end
$search_proj_v2_rum_behavior$;
rollback;
