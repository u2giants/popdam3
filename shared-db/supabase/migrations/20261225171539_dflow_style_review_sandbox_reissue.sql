-- derived-from: none
-- Issue #7583 (claim #7591): DesignFlow dual-track style review — SANDBOX
-- REISSUE of 20261225171439 (claim #7584), which the sandbox route refused
-- (run 48415812573: its self-check named dflow_prod and dflow in one
-- statement). Same tables, columns and indexes; only the self-check is split
-- so no statement mixes dflow_prod with a live schema. Schema `dflow` on the
-- DesignFlow non-production project. The production half is the paired
-- version 20261225171440 (schema `dflow_prod`, claim #7585). Work issue
-- popcre/designflow-item-master#381; plan plan_style-review-pilot.md step 1.1
-- (develop). Owner approval: Albert Hazan 2026-12-09 4:04 PM EST, "Tables are
-- approved".
--
-- Objects (this file): tables style_review, style_review_field,
-- mg_parent_intent, style_number_claim; indexes style_review_item_open_key
-- (partial unique: one non-cancelled review per item) and
-- mg_parent_intent_review_field_idx. No grants: the sandbox item service runs
-- as the owner (as 20261225091506). No data is written.
--
-- Idempotent: IF NOT EXISTS; re-apply is a no-op. Rollback: drop tables
-- dflow.mg_parent_intent, dflow.style_review_field, dflow.style_review,
-- dflow.style_number_claim (in that order).

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#7583/20261225171539 self-check: schema dflow_prod exists here — this is the production project; the paired version 20261225171440 applies there, never this one'
      using errcode = 'feature_not_supported';
  end if;
end $$;

do $$
begin
  if to_regnamespace('dflow') is null then
    raise exception '#7583/20261225171539 self-check: schema dflow is missing — wrong database for the sandbox half'
      using errcode = 'feature_not_supported';
  end if;
end $$;

-- One row per style sent for review. At most one non-cancelled review per
-- item (partial unique index below). version is the optimistic lock.
create table if not exists dflow.style_review (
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
  on dflow.style_review (item_id)
  where status <> 'cancelled';

-- One row per proposed field per review. Carlos must give a reason (non-blank,
-- at least 5 characters) for every correction and every missing value.
create table if not exists dflow.style_review_field (
  id bigint generated always as identity primary key,
  review_id bigint
    constraint style_review_field_review_id_fkey
    references dflow.style_review (id) on delete cascade,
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
create table if not exists dflow.mg_parent_intent (
  id bigint generated always as identity primary key,
  division_code text not null,
  mg_type text not null,
  code text,
  name text not null,
  category text,
  parent_mg_id integer not null,
  review_field_id bigint
    constraint mg_parent_intent_review_field_id_fkey
    references dflow.style_review_field (id),
  status text not null,
  placed_mg_id integer,
  created_by text,
  created_at timestamptz default now(),
  placed_by text,
  placed_at timestamptz
);

create index if not exists mg_parent_intent_review_field_idx
  on dflow.mg_parent_intent (review_field_id);

-- Per-item style-number claim: guards the SKU request against double clicks
-- and lost replies (plan step 2.3). A table, not new itemHeader columns.
create table if not exists dflow.style_number_claim (
  item_id integer primary key,
  state text,
  "at" timestamptz default now()
);
