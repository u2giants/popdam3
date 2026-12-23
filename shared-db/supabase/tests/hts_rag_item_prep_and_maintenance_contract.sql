-- Contract for Stage 3 Steps 3.1 & 3.3 (popcre/designflow-backend#918, claim popcre/shared-db#7912):
-- Verifies hts_rag.hts_item_observations, hts_rag.hts_item_candidate_cache, and
-- hts_rag.hts_maintenance_jobs catalog, indexes, RLS, least-privilege grants,
-- env-scoped isolation, stale lease_token guard, and corpus_generation_clock seed.

do $stage3_catalog$
declare
  v_tbl text;
  v_role text;
begin
  foreach v_tbl in array array[
    'hts_rag.hts_item_observations',
    'hts_rag.hts_item_candidate_cache',
    'hts_rag.hts_maintenance_jobs'
  ] loop
    if to_regclass(v_tbl) is null then
      raise exception 'table % missing', v_tbl;
    end if;

    if not exists (
      select 1 from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = split_part(v_tbl, '.', 1)
        and c.relname = split_part(v_tbl, '.', 2)
        and c.relrowsecurity
    ) then
      raise exception 'RLS must be enabled on %', v_tbl;
    end if;

    foreach v_role in array array['anon', 'authenticated'] loop
      if has_table_privilege(v_role, v_tbl, 'SELECT')
         or has_table_privilege(v_role, v_tbl, 'INSERT')
         or has_table_privilege(v_role, v_tbl, 'UPDATE')
         or has_table_privilege(v_role, v_tbl, 'DELETE') then
        raise exception '% must have zero privileges on %', v_role, v_tbl;
      end if;
    end loop;

    if not has_any_column_privilege('ai_readonly_reader', v_tbl, 'SELECT') then
      raise exception 'ai_readonly_reader cannot SELECT %', v_tbl;
    end if;
    if v_tbl in ('hts_rag.hts_item_candidate_cache', 'hts_rag.hts_maintenance_jobs')
       and has_column_privilege('ai_readonly_reader', v_tbl, 'lease_token', 'SELECT') then
      raise exception 'ai_readonly_reader must not SELECT lease_token on %', v_tbl;
    end if;
    if has_table_privilege('ai_readonly_reader', v_tbl, 'INSERT')
       or has_table_privilege('ai_readonly_reader', v_tbl, 'UPDATE')
       or has_table_privilege('ai_readonly_reader', v_tbl, 'DELETE') then
      raise exception 'ai_readonly_reader must be read-only on %', v_tbl;
    end if;
  end loop;

  -- #7914: the web runtime logins only read these tables; the workers write.
  foreach v_tbl in array array[
    'hts_rag.hts_item_observations',
    'hts_rag.hts_item_candidate_cache',
    'hts_rag.hts_maintenance_jobs'
  ] loop
    foreach v_role in array array['designflow_hts_alsand_runtime', 'designflow_hts_prod_runtime'] loop
      if not has_any_column_privilege(v_role, v_tbl, 'SELECT') then
        raise exception '% cannot SELECT %', v_role, v_tbl;
      end if;
      if has_any_column_privilege(v_role, v_tbl, 'INSERT')
         or has_any_column_privilege(v_role, v_tbl, 'UPDATE')
         or has_table_privilege(v_role, v_tbl, 'DELETE, TRUNCATE') then
        raise exception '% must be read-only on %', v_role, v_tbl;
      end if;
    end loop;
    foreach v_role in array array['designflow_hts_alsand_worker', 'designflow_hts_prod_worker'] loop
      if not (has_table_privilege(v_role, v_tbl, 'SELECT')
              and has_table_privilege(v_role, v_tbl, 'INSERT')
              and has_table_privilege(v_role, v_tbl, 'UPDATE')) then
        raise exception '% lost its write access on %', v_role, v_tbl;
      end if;
    end loop;
  end loop;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'hts_rag'
      and tablename = 'hts_item_candidate_cache'
      and indexname = 'hts_item_candidate_cache_pending_idx'
      and indexdef ilike '%WHERE%'
  ) then
    raise exception 'partial index hts_item_candidate_cache_pending_idx missing';
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'hts_rag'
      and tablename = 'hts_item_candidate_cache'
      and indexname = 'hts_item_candidate_cache_chapters_idx'
      and indexdef ilike '%USING gin%'
  ) then
    raise exception 'GIN index hts_item_candidate_cache_chapters_idx missing';
  end if;

  if not exists (
    select 1 from hts_rag.hts_maintenance_jobs where job_name = 'corpus_generation_clock'
  ) then
    raise exception 'singleton row corpus_generation_clock missing from hts_rag.hts_maintenance_jobs';
  end if;
end
$stage3_catalog$;

begin;
-- 1. Environment-scoped RLS isolation for alsand vs production
grant designflow_hts_alsand_worker to postgres;
grant designflow_hts_prod_runtime to postgres;
set local role designflow_hts_alsand_worker;

insert into hts_rag.hts_item_observations (
  entity_kind, entity_id, source_environment, observation_hash,
  spec_pdf_sha256, model_used, prompt_version, fact_card, exclusions, missing_attributes
) values (
  'rfq_item', 'contract-sku-1', 'alsand', 'obs-hash-1',
  'pdf-sha-1', 'gpt-6-luna', 'stepd-v1',
  '{"article_type":"accent rug"}'::jsonb,
  '[{"feature":"glass_component","status":"unknown","evidence":"unseen"}]'::jsonb,
  '["fiber %"]'::jsonb
);

do $deny_cross_env_insert$
begin
  insert into hts_rag.hts_item_observations (
    entity_kind, entity_id, source_environment, observation_hash,
    model_used, prompt_version
  ) values (
    'rfq_item', 'contract-sku-bad', 'production', 'obs-hash-x', 'gpt-6-luna', 'stepd-v1'
  );
  raise exception 'alsand worker must not insert production row';
exception when insufficient_privilege then
  null;
end
$deny_cross_env_insert$;

-- 2. Stale lease_token conditional completion write guard on hts_item_candidate_cache
insert into hts_rag.hts_item_candidate_cache (
  entity_kind, entity_id, source_environment, observation_hash,
  retrieval_config_hash, corpus_generation, affected_chapters, status,
  lease_token, lease_until
) values (
  'rfq_item', 'contract-sku-1', 'alsand', 'obs-hash-1',
  'ret-cfg-1', 1, array['57', '63'], 'running',
  '22222222-2222-2222-2222-222222222222'::uuid, now() + interval '5 minutes'
);

do $stale_lease_guard$
declare
  v_updated integer;
begin
  -- Worker A wakes up with stale lease_token 1111... -> MUST update 0 rows.
  update hts_rag.hts_item_candidate_cache
  set status = 'ready',
      cached_candidates = '[{"rulingNumber":"N000001"}]'::jsonb,
      updated_at = now()
  where source_environment = 'alsand'
    and entity_kind = 'rfq_item'
    and entity_id = 'contract-sku-1'
    and observation_hash = 'obs-hash-1'
    and corpus_generation = 1
    and lease_token = '11111111-1111-1111-1111-111111111111'::uuid;
  get diagnostics v_updated = row_count;
  if v_updated <> 0 then
    raise exception 'stale lease_token must update 0 rows, updated %', v_updated;
  end if;

  -- Worker B holds current lease_token 2222... -> MUST update 1 row.
  update hts_rag.hts_item_candidate_cache
  set status = 'ready',
      cached_candidates = '[{"rulingNumber":"N000002"}]'::jsonb,
      rerank_status = 'skipped',
      prepared_at = now(),
      updated_at = now()
  where source_environment = 'alsand'
    and entity_kind = 'rfq_item'
    and entity_id = 'contract-sku-1'
    and observation_hash = 'obs-hash-1'
    and corpus_generation = 1
    and lease_token = '22222222-2222-2222-2222-222222222222'::uuid;
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then
    raise exception 'current lease_token must update 1 row, updated %', v_updated;
  end if;
end
$stale_lease_guard$;

-- 3. Production runtime cannot see alsand rows
reset role;
set local role designflow_hts_prod_runtime;
do $prod_isolated$
declare
  v_cnt integer;
begin
  select count(*) into v_cnt from hts_rag.hts_item_observations where entity_id = 'contract-sku-1';
  if v_cnt <> 0 then
    raise exception 'prod runtime saw % alsand observation rows', v_cnt;
  end if;
  select count(*) into v_cnt from hts_rag.hts_item_candidate_cache where entity_id = 'contract-sku-1';
  if v_cnt <> 0 then
    raise exception 'prod runtime saw % alsand candidate rows', v_cnt;
  end if;
end
$prod_isolated$;

-- 4. Maintenance clock update works for the authorized worker role
reset role;
grant designflow_hts_alsand_worker to postgres;
set local role designflow_hts_alsand_worker;
update hts_rag.hts_maintenance_jobs
set corpus_generation = corpus_generation + 1,
    chapter_generations = jsonb_set(chapter_generations, '{57}', '2'::jsonb, true),
    updated_at = now()
where job_name = 'corpus_generation_clock';

rollback;
