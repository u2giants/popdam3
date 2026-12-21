-- Stage 3 Steps 3.1 & 3.3: Split HTS item prep cache tables and leased maintenance clock
-- (popcre/designflow-backend#918, claim popcre/shared-db#7912).
-- derived-from: none
--
-- Creates three additive tables in hts_rag:
--   1. hts_rag.hts_item_observations     - Step D Vision + allowlisted spec PDF facts (#7) & advisory exclusions (#9)
--   2. hts_rag.hts_item_candidate_cache  - Initial-prep-only corpus candidates guarded by unique lease_token
--   3. hts_rag.hts_maintenance_jobs      - Leased, checkpointed Cloud Scheduler upkeep + corpus_generation clock

set lock_timeout = '5s';
set statement_timeout = '5min';

-- ---------------------------------------------------------------------------
-- 1. hts_rag.hts_item_observations
-- ---------------------------------------------------------------------------
create table if not exists hts_rag.hts_item_observations (
  observation_id uuid primary key default gen_random_uuid(),
  entity_kind text not null check (entity_kind in ('rfq_item', 'item_library', 'art_piece', 'style_review')),
  entity_id text not null,
  source_environment text not null check (source_environment in ('alsand', 'production')),
  observation_hash text not null,
  image_content_version text,
  spec_pdf_sha256 text,
  model_used text not null,
  prompt_version text not null,
  fact_card jsonb not null default '{}'::jsonb,
  exclusions jsonb not null default '[]'::jsonb,
  missing_attributes jsonb not null default '[]'::jsonb,
  cost_usd numeric(10, 6) not null default 0 check (cost_usd >= 0),
  prepared_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hts_item_observations_entity_env_uq unique (entity_kind, entity_id, source_environment)
);

comment on table hts_rag.hts_item_observations is
  'Step D Vision and allowlisted supplier spec PDF (#7) observation cache for HTS item prep (popcre/designflow-backend#918). Split from candidate cache so CBP revocations never force Vision reruns.';
comment on column hts_rag.hts_item_observations.exclusions is
  'Advisory-only absent-vs-unknown exclusion hints (#9, Stage 3.2 bake-off). Never auto-suppress G3-strict clarifying questions without affirmative text negation.';

create index if not exists hts_item_observations_env_hash_idx
  on hts_rag.hts_item_observations (source_environment, entity_kind, entity_id, observation_hash);

alter table hts_rag.hts_item_observations enable row level security;

revoke all on table hts_rag.hts_item_observations from public, anon, authenticated;
grant select on table hts_rag.hts_item_observations to ai_readonly_reader;
grant select, insert, update on table hts_rag.hts_item_observations
  to designflow_hts_alsand_runtime, designflow_hts_prod_runtime;
grant select, insert, update, delete on table hts_rag.hts_item_observations
  to designflow_hts_alsand_worker, designflow_hts_prod_worker, service_role;

drop policy if exists hts_item_observations_readonly_select on hts_rag.hts_item_observations;
create policy hts_item_observations_readonly_select
  on hts_rag.hts_item_observations for select to ai_readonly_reader using (true);

drop policy if exists hts_item_observations_service_all on hts_rag.hts_item_observations;
create policy hts_item_observations_service_all
  on hts_rag.hts_item_observations for all to service_role using (true) with check (true);

drop policy if exists hts_item_observations_alsand_select on hts_rag.hts_item_observations;
create policy hts_item_observations_alsand_select
  on hts_rag.hts_item_observations for select
  to designflow_hts_alsand_runtime, designflow_hts_alsand_worker
  using (source_environment = 'alsand');

drop policy if exists hts_item_observations_alsand_insert on hts_rag.hts_item_observations;
create policy hts_item_observations_alsand_insert
  on hts_rag.hts_item_observations for insert
  to designflow_hts_alsand_runtime, designflow_hts_alsand_worker
  with check (source_environment = 'alsand');

drop policy if exists hts_item_observations_alsand_update on hts_rag.hts_item_observations;
create policy hts_item_observations_alsand_update
  on hts_rag.hts_item_observations for update
  to designflow_hts_alsand_runtime, designflow_hts_alsand_worker
  using (source_environment = 'alsand')
  with check (source_environment = 'alsand');

drop policy if exists hts_item_observations_alsand_delete on hts_rag.hts_item_observations;
create policy hts_item_observations_alsand_delete
  on hts_rag.hts_item_observations for delete
  to designflow_hts_alsand_worker
  using (source_environment = 'alsand');

drop policy if exists hts_item_observations_prod_select on hts_rag.hts_item_observations;
create policy hts_item_observations_prod_select
  on hts_rag.hts_item_observations for select
  to designflow_hts_prod_runtime, designflow_hts_prod_worker
  using (source_environment = 'production');

drop policy if exists hts_item_observations_prod_insert on hts_rag.hts_item_observations;
create policy hts_item_observations_prod_insert
  on hts_rag.hts_item_observations for insert
  to designflow_hts_prod_runtime, designflow_hts_prod_worker
  with check (source_environment = 'production');

drop policy if exists hts_item_observations_prod_update on hts_rag.hts_item_observations;
create policy hts_item_observations_prod_update
  on hts_rag.hts_item_observations for update
  to designflow_hts_prod_runtime, designflow_hts_prod_worker
  using (source_environment = 'production')
  with check (source_environment = 'production');

drop policy if exists hts_item_observations_prod_delete on hts_rag.hts_item_observations;
create policy hts_item_observations_prod_delete
  on hts_rag.hts_item_observations for delete
  to designflow_hts_prod_worker
  using (source_environment = 'production');

-- ---------------------------------------------------------------------------
-- 2. hts_rag.hts_item_candidate_cache
-- ---------------------------------------------------------------------------
create table if not exists hts_rag.hts_item_candidate_cache (
  prep_id uuid primary key default gen_random_uuid(),
  entity_kind text not null check (entity_kind in ('rfq_item', 'item_library', 'art_piece', 'style_review')),
  entity_id text not null,
  source_environment text not null check (source_environment in ('alsand', 'production')),
  observation_hash text not null,
  retrieval_config_hash text not null,
  corpus_generation bigint not null default 0 check (corpus_generation >= 0),
  affected_chapters text[] not null default '{}'::text[],
  status text not null default 'pending' check (status in ('pending', 'running', 'ready', 'stale', 'failed')),
  lease_token uuid,
  lease_until timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  cached_candidates jsonb not null default '[]'::jsonb,
  visual_lookalike_refs jsonb not null default '[]'::jsonb,
  visual_expires_at timestamptz,
  rerank_status text check (rerank_status is null or rerank_status in ('ok', 'skipped', 'fallback_rrf', 'error')),
  last_error text,
  prepared_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint hts_item_candidate_cache_entity_env_uq unique (entity_kind, entity_id, source_environment)
);

comment on table hts_rag.hts_item_candidate_cache is
  'Initial-prep-only HTS candidate cache guarded by unique lease_token (popcre/designflow-backend#918). Never caches past answer-aware retrieval (#895).';

create index if not exists hts_item_candidate_cache_pending_idx
  on hts_rag.hts_item_candidate_cache (source_environment, status, lease_until, updated_at)
  where status in ('pending', 'stale', 'running');

create index if not exists hts_item_candidate_cache_chapters_idx
  on hts_rag.hts_item_candidate_cache
  using gin (affected_chapters);

alter table hts_rag.hts_item_candidate_cache enable row level security;

revoke all on table hts_rag.hts_item_candidate_cache from public, anon, authenticated, ai_readonly_reader;
grant select (
  prep_id, entity_kind, entity_id, source_environment, observation_hash,
  retrieval_config_hash, corpus_generation, affected_chapters, status,
  lease_until, attempts, cached_candidates, visual_lookalike_refs,
  visual_expires_at, rerank_status, last_error, prepared_at, updated_at
) on table hts_rag.hts_item_candidate_cache to ai_readonly_reader;
grant select, insert, update on table hts_rag.hts_item_candidate_cache
  to designflow_hts_alsand_runtime, designflow_hts_prod_runtime;
grant select, insert, update, delete on table hts_rag.hts_item_candidate_cache
  to designflow_hts_alsand_worker, designflow_hts_prod_worker, service_role;

drop policy if exists hts_item_candidate_cache_readonly_select on hts_rag.hts_item_candidate_cache;
create policy hts_item_candidate_cache_readonly_select
  on hts_rag.hts_item_candidate_cache for select to ai_readonly_reader using (true);

drop policy if exists hts_item_candidate_cache_service_all on hts_rag.hts_item_candidate_cache;
create policy hts_item_candidate_cache_service_all
  on hts_rag.hts_item_candidate_cache for all to service_role using (true) with check (true);

drop policy if exists hts_item_candidate_cache_alsand_select on hts_rag.hts_item_candidate_cache;
create policy hts_item_candidate_cache_alsand_select
  on hts_rag.hts_item_candidate_cache for select
  to designflow_hts_alsand_runtime, designflow_hts_alsand_worker
  using (source_environment = 'alsand');

drop policy if exists hts_item_candidate_cache_alsand_insert on hts_rag.hts_item_candidate_cache;
create policy hts_item_candidate_cache_alsand_insert
  on hts_rag.hts_item_candidate_cache for insert
  to designflow_hts_alsand_runtime, designflow_hts_alsand_worker
  with check (source_environment = 'alsand');

drop policy if exists hts_item_candidate_cache_alsand_update on hts_rag.hts_item_candidate_cache;
create policy hts_item_candidate_cache_alsand_update
  on hts_rag.hts_item_candidate_cache for update
  to designflow_hts_alsand_runtime, designflow_hts_alsand_worker
  using (source_environment = 'alsand')
  with check (source_environment = 'alsand');

drop policy if exists hts_item_candidate_cache_alsand_delete on hts_rag.hts_item_candidate_cache;
create policy hts_item_candidate_cache_alsand_delete
  on hts_rag.hts_item_candidate_cache for delete
  to designflow_hts_alsand_worker
  using (source_environment = 'alsand');

drop policy if exists hts_item_candidate_cache_prod_select on hts_rag.hts_item_candidate_cache;
create policy hts_item_candidate_cache_prod_select
  on hts_rag.hts_item_candidate_cache for select
  to designflow_hts_prod_runtime, designflow_hts_prod_worker
  using (source_environment = 'production');

drop policy if exists hts_item_candidate_cache_prod_insert on hts_rag.hts_item_candidate_cache;
create policy hts_item_candidate_cache_prod_insert
  on hts_rag.hts_item_candidate_cache for insert
  to designflow_hts_prod_runtime, designflow_hts_prod_worker
  with check (source_environment = 'production');

drop policy if exists hts_item_candidate_cache_prod_update on hts_rag.hts_item_candidate_cache;
create policy hts_item_candidate_cache_prod_update
  on hts_rag.hts_item_candidate_cache for update
  to designflow_hts_prod_runtime, designflow_hts_prod_worker
  using (source_environment = 'production')
  with check (source_environment = 'production');

drop policy if exists hts_item_candidate_cache_prod_delete on hts_rag.hts_item_candidate_cache;
create policy hts_item_candidate_cache_prod_delete
  on hts_rag.hts_item_candidate_cache for delete
  to designflow_hts_prod_worker
  using (source_environment = 'production');

-- ---------------------------------------------------------------------------
-- 3. hts_rag.hts_maintenance_jobs
-- ---------------------------------------------------------------------------
create table if not exists hts_rag.hts_maintenance_jobs (
  job_name text primary key,
  status text not null default 'idle' check (status in ('idle', 'running', 'paused', 'failed')),
  lease_token uuid,
  lease_until timestamptz,
  paused_until timestamptz,
  cursor jsonb not null default '{}'::jsonb,
  corpus_generation bigint not null default 1 check (corpus_generation >= 1),
  chapter_generations jsonb not null default '{}'::jsonb,
  last_run_at timestamptz,
  last_ok_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);

comment on table hts_rag.hts_maintenance_jobs is
  'Leased, checkpointed Cloud Scheduler upkeep state and global/per-chapter corpus_generation clock (popcre/designflow-backend#918).';

insert into hts_rag.hts_maintenance_jobs (job_name, status, corpus_generation, chapter_generations)
values ('corpus_generation_clock', 'idle', 1, '{}'::jsonb)
on conflict (job_name) do nothing;

alter table hts_rag.hts_maintenance_jobs enable row level security;

revoke all on table hts_rag.hts_maintenance_jobs from public, anon, authenticated, ai_readonly_reader;
grant select (
  job_name, status, lease_until, paused_until, cursor,
  corpus_generation, chapter_generations, last_run_at, last_ok_at,
  last_error, updated_at
) on table hts_rag.hts_maintenance_jobs to ai_readonly_reader;
grant select, insert, update on table hts_rag.hts_maintenance_jobs
  to designflow_hts_alsand_runtime, designflow_hts_alsand_worker,
     designflow_hts_prod_runtime, designflow_hts_prod_worker, service_role;

drop policy if exists hts_maintenance_jobs_readonly_select on hts_rag.hts_maintenance_jobs;
create policy hts_maintenance_jobs_readonly_select
  on hts_rag.hts_maintenance_jobs for select to ai_readonly_reader using (true);

drop policy if exists hts_maintenance_jobs_rw_all on hts_rag.hts_maintenance_jobs;
create policy hts_maintenance_jobs_rw_all
  on hts_rag.hts_maintenance_jobs for all
  to designflow_hts_alsand_runtime, designflow_hts_alsand_worker,
     designflow_hts_prod_runtime, designflow_hts_prod_worker, service_role
  using (true)
  with check (true);
