-- derived-from: none
-- Issue popcre/shared-db#7272 (work issue popcre/designflow-backend#691,
-- plan plan_core-product-type-hts-link.md step 1.1, branch sandbox-albert).
-- Core Product Type -> HTS link storage, PRODUCTION HALF of the matched pair
-- (project qsllyeztdwjgirsysgai: hts_rag serves both production and alsand
-- rows, split by environment like hts_rag_broker_opinions; items in
-- dflow_prod). Sandbox half: 20261225152607.
-- REISSUE of 20261225152505 + 20261225152606 in one file. Both parked
-- (promotion-parked): the automatic trigger put the sandbox half 20261225152504
-- in PR7273's preview allowlist (run 46359692892, foreign-target block), and
-- 20261225152606 could not run without 20261225152505 (run 46363360392).
-- Uma (devopswithkube) approved production; relayed by Albert 2026-11-30 8:37 AM EST.
--
-- Objects: hts_rag.cpt_hts_observation (+_history), hts_rag.cpt_hts_link
-- (+_history), function hts_rag.cpt_hts_row_audit(), two triggers, four
-- indexes, RLS policies per environment, grants to the HTS worker/runtime roles
-- and read on the link to designflow_prod_item_master_grants, and column
-- dflow_prod."itemHeader".hts_auto_source (step 3.1 provenance). The
-- designflow DB change needs Uma's (devopswithkube) approval before production.
-- Idempotent. Rollback: drop the two tables, their _history tables, the
-- function, and the column.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regclass('dflow_prod."itemHeader"') is null or to_regnamespace('hts_rag') is null then
    raise exception '#7272/20261225152708 self-check: dflow_prod."itemHeader" or hts_rag is missing — this is not the production project'
      using errcode = 'feature_not_supported';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'designflow_prod_item_master_grants')
     or not exists (select 1 from pg_roles where rolname = 'designflow_hts_prod_worker')
     or not exists (select 1 from pg_roles where rolname = 'designflow_hts_alsand_worker') then
    raise exception '#7272/20261225152708 self-check: an expected production role is missing — not the production project'
      using errcode = 'feature_not_supported';
  end if;
end $$;

-- Settled observations: one row per (environment, item) settled HTS answer.
-- Only settled sources count (plan L2); auto-filled values are never observed
-- (the source list has no auto-fill value on purpose — feedback-loop guard).
create table if not exists hts_rag.cpt_hts_observation (
  id bigint generated always as identity primary key,
  environment text not null 
    constraint cpt_hts_observation_environment_check
    check (environment in ('production','alsand')),
  item_id integer not null,
  mg01_id integer not null,
  mg02_id integer not null,
  mg03_id integer not null,
  material text,
  feature_set text not null default '',
  hts10 char(10) not null
    constraint cpt_hts_observation_hts10_check check (hts10 ~ '^[0-9]{10}$'),
  source text not null
    constraint cpt_hts_observation_source_check
    check (source in ('owner_confirmed','broker_authoritative','filed','ruling_matched','human_item_edit')),
  source_ref text,
  observed_at timestamptz not null default now(),
  superseded_at timestamptz
);
comment on table hts_rag.cpt_hts_observation is
  'Settled HTS observation per item, keyed by Core Product Type natural key. Never an auto-filled value. designflow-backend#691.';
-- One live observation per item (per environment).
create unique index if not exists cpt_hts_observation_live_item_uq
  on hts_rag.cpt_hts_observation (environment, item_id) where superseded_at is null;
create index if not exists cpt_hts_observation_live_key_idx
  on hts_rag.cpt_hts_observation (environment, mg01_id, mg02_id, mg03_id, material, feature_set)
  where superseded_at is null;

-- One link per Core Product Type natural key (never combination.id; plan L4).
create table if not exists hts_rag.cpt_hts_link (
  id bigint generated always as identity primary key,
  environment text not null 
    constraint cpt_hts_link_environment_check
    check (environment in ('production','alsand')),
  mg01_id integer not null,
  mg02_id integer not null,
  mg03_id integer not null,
  material text,
  feature_set text not null default '',
  hts10 char(10)
    constraint cpt_hts_link_hts10_check check (hts10 is null or hts10 ~ '^[0-9]{10}$'),
  agree_count integer not null default 0
    constraint cpt_hts_link_agree_count_check check (agree_count >= 0),
  disagree_count integer not null default 0
    constraint cpt_hts_link_disagree_count_check check (disagree_count >= 0),
  state text not null default 'building'
    constraint cpt_hts_link_state_check
    check (state in ('building','active','off_disagreement','off_invalid_code')),
  evaluated_at timestamptz not null default now(),
  last_change_reason text,
  -- active only with a code, 10+ agreeing items and zero disagreements (plan L1).
  constraint cpt_hts_link_active_check
    check (state <> 'active' or (hts10 is not null and agree_count >= 10 and disagree_count = 0))
);
comment on table hts_rag.cpt_hts_link is
  'Core Product Type -> HTS link built from settled observations; active at 10 agreeing, 0 disagreeing items. designflow-backend#691.';
create unique index if not exists cpt_hts_link_natural_key_uq
  on hts_rag.cpt_hts_link (environment, mg01_id, mg02_id, mg03_id, material, feature_set)
  nulls not distinct;
create index if not exists cpt_hts_link_state_idx on hts_rag.cpt_hts_link (environment, state);

-- History tables (house pattern of 20261106050346: identity + history_at + LIKE).
create table if not exists hts_rag.cpt_hts_observation_history (
  history_id bigint generated always as identity primary key,
  history_at timestamptz not null default now(),
  like hts_rag.cpt_hts_observation including defaults
);
create table if not exists hts_rag.cpt_hts_link_history (
  history_id bigint generated always as identity primary key,
  history_at timestamptz not null default now(),
  like hts_rag.cpt_hts_link including defaults
);

-- Audit: every UPDATE/DELETE copies the OLD row into the matching _history
-- table. SECURITY DEFINER so writer roles need no grant on history tables.
create or replace function hts_rag.cpt_hts_row_audit() returns trigger
language plpgsql security definer set search_path = pg_catalog as $fn$
declare
  cols text;
begin
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum)
    into cols
  from pg_attribute a
  where a.attrelid = tg_relid and a.attnum > 0 and not a.attisdropped;
  execute format('insert into %I.%I (%s) select $1.*',
    tg_table_schema, tg_table_name || '_history', cols)
    using old;
  return null;
end
$fn$;
revoke all on function hts_rag.cpt_hts_row_audit() from public;

drop trigger if exists cpt_hts_audit on hts_rag.cpt_hts_observation;
create trigger cpt_hts_audit
  after update or delete on hts_rag.cpt_hts_observation
  for each row execute function hts_rag.cpt_hts_row_audit();
drop trigger if exists cpt_hts_audit on hts_rag.cpt_hts_link;
create trigger cpt_hts_audit
  after update or delete on hts_rag.cpt_hts_link
  for each row execute function hts_rag.cpt_hts_row_audit();

alter table hts_rag.cpt_hts_observation enable row level security;
alter table hts_rag.cpt_hts_link enable row level security;
alter table hts_rag.cpt_hts_observation_history enable row level security;
alter table hts_rag.cpt_hts_link_history enable row level security;
revoke all on hts_rag.cpt_hts_observation, hts_rag.cpt_hts_link,
  hts_rag.cpt_hts_observation_history, hts_rag.cpt_hts_link_history
  from public, anon, authenticated;
revoke all on hts_rag.cpt_hts_observation, hts_rag.cpt_hts_link,
  hts_rag.cpt_hts_observation_history, hts_rag.cpt_hts_link_history
  from service_role, designflow_hts_prod_runtime, designflow_hts_alsand_runtime,
       designflow_hts_prod_worker, designflow_hts_alsand_worker;

-- Backend recorder/evaluator (worker roles): read, insert, update; no delete.
grant select, insert, update on hts_rag.cpt_hts_observation, hts_rag.cpt_hts_link
  to designflow_hts_prod_worker, designflow_hts_alsand_worker;
grant select on hts_rag.cpt_hts_observation, hts_rag.cpt_hts_link
  to designflow_hts_prod_runtime, designflow_hts_alsand_runtime;
grant select on hts_rag.cpt_hts_link to designflow_prod_item_master_grants;
grant usage on schema hts_rag to designflow_prod_item_master_grants;

drop policy if exists designflow_hts_prod_worker_select on hts_rag.cpt_hts_observation;
create policy designflow_hts_prod_worker_select on hts_rag.cpt_hts_observation for select to designflow_hts_prod_worker using (environment = 'production');
drop policy if exists designflow_hts_prod_worker_insert on hts_rag.cpt_hts_observation;
create policy designflow_hts_prod_worker_insert on hts_rag.cpt_hts_observation for insert to designflow_hts_prod_worker with check (environment = 'production');
drop policy if exists designflow_hts_prod_worker_update on hts_rag.cpt_hts_observation;
create policy designflow_hts_prod_worker_update on hts_rag.cpt_hts_observation for update to designflow_hts_prod_worker using (environment = 'production') with check (environment = 'production');
drop policy if exists designflow_hts_alsand_worker_select on hts_rag.cpt_hts_observation;
create policy designflow_hts_alsand_worker_select on hts_rag.cpt_hts_observation for select to designflow_hts_alsand_worker using (environment = 'alsand');
drop policy if exists designflow_hts_alsand_worker_insert on hts_rag.cpt_hts_observation;
create policy designflow_hts_alsand_worker_insert on hts_rag.cpt_hts_observation for insert to designflow_hts_alsand_worker with check (environment = 'alsand');
drop policy if exists designflow_hts_alsand_worker_update on hts_rag.cpt_hts_observation;
create policy designflow_hts_alsand_worker_update on hts_rag.cpt_hts_observation for update to designflow_hts_alsand_worker using (environment = 'alsand') with check (environment = 'alsand');
drop policy if exists designflow_hts_prod_runtime_select on hts_rag.cpt_hts_observation;
create policy designflow_hts_prod_runtime_select on hts_rag.cpt_hts_observation for select to designflow_hts_prod_runtime using (environment = 'production');
drop policy if exists designflow_hts_alsand_runtime_select on hts_rag.cpt_hts_observation;
create policy designflow_hts_alsand_runtime_select on hts_rag.cpt_hts_observation for select to designflow_hts_alsand_runtime using (environment = 'alsand');
drop policy if exists designflow_hts_prod_worker_select on hts_rag.cpt_hts_link;
create policy designflow_hts_prod_worker_select on hts_rag.cpt_hts_link for select to designflow_hts_prod_worker using (environment = 'production');
drop policy if exists designflow_hts_prod_worker_insert on hts_rag.cpt_hts_link;
create policy designflow_hts_prod_worker_insert on hts_rag.cpt_hts_link for insert to designflow_hts_prod_worker with check (environment = 'production');
drop policy if exists designflow_hts_prod_worker_update on hts_rag.cpt_hts_link;
create policy designflow_hts_prod_worker_update on hts_rag.cpt_hts_link for update to designflow_hts_prod_worker using (environment = 'production') with check (environment = 'production');
drop policy if exists designflow_hts_alsand_worker_select on hts_rag.cpt_hts_link;
create policy designflow_hts_alsand_worker_select on hts_rag.cpt_hts_link for select to designflow_hts_alsand_worker using (environment = 'alsand');
drop policy if exists designflow_hts_alsand_worker_insert on hts_rag.cpt_hts_link;
create policy designflow_hts_alsand_worker_insert on hts_rag.cpt_hts_link for insert to designflow_hts_alsand_worker with check (environment = 'alsand');
drop policy if exists designflow_hts_alsand_worker_update on hts_rag.cpt_hts_link;
create policy designflow_hts_alsand_worker_update on hts_rag.cpt_hts_link for update to designflow_hts_alsand_worker using (environment = 'alsand') with check (environment = 'alsand');
drop policy if exists designflow_hts_prod_runtime_select on hts_rag.cpt_hts_link;
create policy designflow_hts_prod_runtime_select on hts_rag.cpt_hts_link for select to designflow_hts_prod_runtime using (environment = 'production');
drop policy if exists designflow_hts_alsand_runtime_select on hts_rag.cpt_hts_link;
create policy designflow_hts_alsand_runtime_select on hts_rag.cpt_hts_link for select to designflow_hts_alsand_runtime using (environment = 'alsand');
drop policy if exists item_master_select on hts_rag.cpt_hts_link;
create policy item_master_select on hts_rag.cpt_hts_link for select to designflow_prod_item_master_grants using (environment = 'production');

-- Step 3.1 provenance: set only when the item HTS was auto-filled from a link.
alter table dflow_prod."itemHeader" add column if not exists hts_auto_source text;
comment on column dflow_prod."itemHeader".hts_auto_source is
  'Set only when hts_num_ext_fk was auto-filled from hts_rag.cpt_hts_link: cpt_link:<link id>:<agree_count>. NULL = entered by a person or synced. designflow-backend#691.';

-- Backend recorder/evaluator through the backend app login (was 20261225152606).
grant usage on schema hts_rag to designflow_prod_backend_grants;
grant select, insert, update on hts_rag.cpt_hts_observation, hts_rag.cpt_hts_link
  to designflow_prod_backend_grants;
grant select on dflow_prod.item_product_description, dflow_prod.mg_combination_description
  to designflow_prod_backend_grants;

drop policy if exists backend_all on hts_rag.cpt_hts_observation;
create policy backend_all on hts_rag.cpt_hts_observation
  for all to designflow_prod_backend_grants
  using (environment = 'production') with check (environment = 'production');
drop policy if exists backend_all on hts_rag.cpt_hts_link;
create policy backend_all on hts_rag.cpt_hts_link
  for all to designflow_prod_backend_grants
  using (environment = 'production') with check (environment = 'production');
