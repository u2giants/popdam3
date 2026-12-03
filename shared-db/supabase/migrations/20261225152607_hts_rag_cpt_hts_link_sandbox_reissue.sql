-- derived-from: none
-- Issue popcre/shared-db#7272 (work issue popcre/designflow-backend#691,
-- plan plan_core-product-type-hts-link.md step 1.1, branch sandbox-albert).
-- Core Product Type -> HTS link storage, SANDBOX HALF of the matched pair
-- (DesignFlow non-production project xupnyeifmpsacrqahwwm, the database behind
-- schema dflow). Production half: 20261225152505.
-- REISSUE of 20261225152504 (refused by the sandbox route in run 46351626581:
-- its self-check named dflow_prod together with live schemas). Same objects;
-- the dflow_prod check is now its own block, as in 20261106050346.
--
-- Objects: hts_rag.cpt_hts_observation (+_history), hts_rag.cpt_hts_link
-- (+_history), function hts_rag.cpt_hts_row_audit(), two triggers, four
-- indexes, and column plm."itemHeader".hts_auto_source (step 3.1 provenance,
-- 'cpt_link:<link id>:<agree_count>'). The sandbox item service writes items to
-- plm."itemHeader" (designflow-item-master config/table-schema-map.js; see
-- 20261225130904); dflow."itemHeader" is a stale copy (read live 2026-11-29).
-- Only the postgres pooler admin reads and writes the sandbox HTS tables (as in
-- 20261106050346). Item and MG ids are plain integers, no FKs (the pair shares
-- one shape; production hts_rag also carries alsand rows).
-- Idempotent (safe on top of a partial 20261225152504). Rollback: drop the two tables, their _history tables, the
-- function, and the column.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#7272/20261225152607 self-check: schema dflow_prod exists here — this is the production project; the paired version 20261225152505 applies there'
      using errcode = 'feature_not_supported';
  end if;
end $$;

do $$
begin
  if to_regnamespace('dflow') is null or to_regnamespace('hts_rag') is null then
    raise exception '#7272/20261225152607 self-check: schema dflow or hts_rag is missing — wrong database for the sandbox half'
      using errcode = 'feature_not_supported';
  end if;
  if to_regclass('plm."itemHeader"') is null then
    raise exception '#7272/20261225152607 self-check: plm."itemHeader" is missing — wrong database'
      using errcode = 'feature_not_supported';
  end if;
end $$;

-- Settled observations: one row per (environment, item) settled HTS answer.
-- Only settled sources count (plan L2); auto-filled values are never observed
-- (the source list has no auto-fill value on purpose — feedback-loop guard).
create table if not exists hts_rag.cpt_hts_observation (
  id bigint generated always as identity primary key,
  environment text not null default 'alsand'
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
  environment text not null default 'alsand'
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

-- Step 3.1 provenance: set only when the item HTS was auto-filled from a link.
alter table plm."itemHeader" add column if not exists hts_auto_source text;
comment on column plm."itemHeader".hts_auto_source is
  'Set only when hts_num_ext_fk was auto-filled from hts_rag.cpt_hts_link: cpt_link:<link id>:<agree_count>. NULL = entered by a person or synced. designflow-backend#691.';
