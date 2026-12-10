-- derived-from: none
-- Issue #7583 (claim #7593; reissues 20261225171440 from closed PR #7588): DesignFlow dual-track style review — PRODUCTION
-- HALF of the matched pair (schema `dflow_prod`). The sandbox half is the
-- paired version 20261225171539 (schema `dflow`, claim #7591). Work issue
-- popcre/designflow-item-master#381; plan plan_style-review-pilot.md step 1.1
-- (develop). Owner approval: Albert Hazan 2026-12-09 4:04 PM EST, "Tables are
-- approved"; Uma's OK (GATEKEEPER rule 1) relayed by Albert 2026-12-09 8:22 PM EST before
-- this half merges.
--
-- Objects (this file): tables style_review, style_review_field,
-- mg_parent_intent, style_number_claim; indexes style_review_item_open_key
-- and mg_parent_intent_review_field_idx; grants to
-- designflow_prod_item_master_grants only (as 20261225091507). No
-- anon/authenticated grants. No data is written.
--
-- Idempotent: IF NOT EXISTS; re-apply is a no-op. Rollback: drop tables
-- dflow_prod.mg_parent_intent, dflow_prod.style_review_field,
-- dflow_prod.style_review, dflow_prod.style_number_claim (in that order).

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is null then
    raise exception '#7583/20261225171639 self-check: schema dflow_prod is missing — wrong database for the production half (the sandbox half 20261225171539 applies on the sandbox project)'
      using errcode = 'feature_not_supported';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'designflow_prod_item_master_grants') then
    raise exception '#7583/20261225171639 self-check: role designflow_prod_item_master_grants does not exist'
      using errcode = 'feature_not_supported';
  end if;
end $$;

-- One row per style sent for review. At most one non-cancelled review per
-- item (partial unique index below). version is the optimistic lock.
create table if not exists dflow_prod.style_review (
  id bigint generated always as identity primary key,
  item_id integer not null,
  division_code text not null,
  status text not null,
  image_url text,
  description text,
  model text,
  prompt_version text,
  proposed_at timestamptz,
  sent_at timestamptz,
  decided_at timestamptz,
  sku_requested_at timestamptz,
  created_by text,
  sent_by text,
  decided_by text,
  sku_result jsonb,
  version integer not null default 1
);

create unique index if not exists style_review_item_open_key
  on dflow_prod.style_review (item_id)
  where status <> 'cancelled';

-- One row per proposed field per review. Carlos must give a reason (non-blank,
-- at least 5 characters) for every correction and every missing value.
create table if not exists dflow_prod.style_review_field (
  id bigint generated always as identity primary key,
  review_id bigint
    constraint style_review_field_review_id_fkey
    references dflow_prod.style_review (id) on delete cascade,
  field text,
  ai_value jsonb,
  designer_value jsonb,
  final_value jsonb,
  verdict text,
  reason text,
  missing_kind text,
  missing_note text,
  missing_status text,
  decided_by text,
  decided_at timestamptz,
  constraint style_review_field_review_field_key unique (review_id, field),
  constraint style_review_field_reason_check check (
    verdict is null
    or verdict not in ('correct', 'missing')
    or (reason is not null and length(btrim(reason)) >= 5)
  )
);

-- Where a value Carlos marked missing belongs in DesignFlow's own MG tree.
-- ColdLion's API carries no parent links, so the intended parent is logged
-- here and placed (parent_id only) when the code arrives.
create table if not exists dflow_prod.mg_parent_intent (
  id bigint generated always as identity primary key,
  division_code text not null,
  mg_type text not null,
  code text,
  name text not null,
  category text,
  parent_mg_id integer not null,
  review_field_id bigint
    constraint mg_parent_intent_review_field_id_fkey
    references dflow_prod.style_review_field (id),
  status text not null,
  placed_mg_id integer,
  created_by text,
  created_at timestamptz default now(),
  placed_by text,
  placed_at timestamptz
);

create index if not exists mg_parent_intent_review_field_idx
  on dflow_prod.mg_parent_intent (review_field_id);

-- Per-item style-number claim: guards the SKU request against double clicks
-- and lost replies (plan step 2.3). A table, not new itemHeader columns.
create table if not exists dflow_prod.style_number_claim (
  item_id integer primary key,
  state text,
  "at" timestamptz default now()
);

-- Grants: the item service reads and writes the four tables through its
-- grants role. Identity PKs need sequence USAGE or every app INSERT fails.
grant usage on schema dflow_prod to designflow_prod_item_master_grants;
grant select, insert, update, delete on
  dflow_prod.style_review, dflow_prod.style_review_field,
  dflow_prod.mg_parent_intent, dflow_prod.style_number_claim
  to designflow_prod_item_master_grants;
grant usage on
  sequence dflow_prod.style_review_id_seq, dflow_prod.style_review_field_id_seq,
  dflow_prod.mg_parent_intent_id_seq
  to designflow_prod_item_master_grants;
