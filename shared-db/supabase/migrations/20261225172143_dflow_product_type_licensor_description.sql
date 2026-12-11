-- derived-from: none
-- Issue #7633 (claim #7634): DesignFlow licensor-compatible product description
-- mapping — SANDBOX HALF (schema `dflow` on the DesignFlow non-production
-- project). The production half (`dflow_prod`) is deferred until Uma's
-- written GATEKEEPER rule 1 approval is on record on
-- popcre/designflow-item-master#381. Work issue
-- popcre/designflow-item-master#381; plan plan_style-review-pilot.md step 5.2c
-- (develop). Owner rulings O7–O9 settled 2026-12-10..11.
--
-- Objects (this file):
--   - table dflow.product_type_licensor_description (per-licensor exception
--     overrides, UNIQUE (product_type_id, licensor_mg_code), NO uniqueness on
--     licensor_description per O7 many-to-one)
--   - index dflow.product_type_licensor_description_licensor_idx
--   - nullable audit column licensor_description on dflow.item_description_parts
--   - nullable audit column licensor_description on dflow.style_review
-- No grants: the sandbox item service runs as the owner (as 20261225091506 and
-- 20261225171539). No data is written.
--
-- Idempotent: IF NOT EXISTS / ADD COLUMN IF NOT EXISTS; re-apply is a no-op.
-- Rollback:
--   alter table dflow.style_review drop column if exists licensor_description;
--   alter table dflow.item_description_parts drop column if exists licensor_description;
--   drop table if exists dflow.product_type_licensor_description;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#7633/20261225172143 self-check: schema dflow_prod exists here — this is the production project; never apply the sandbox half here'
      using errcode = 'feature_not_supported';
  end if;
end $$;

do $$
begin
  if to_regnamespace('dflow') is null then
    raise exception '#7633/20261225172143 self-check: schema dflow is missing — wrong database for the sandbox half'
      using errcode = 'feature_not_supported';
  end if;
  if to_regclass('dflow.product_type') is null
     or to_regclass('dflow.item_description_parts') is null
     or to_regclass('dflow.style_review') is null then
    raise exception '#7633/20261225172143 self-check: prerequisite dflow tables (product_type, item_description_parts, style_review) are missing'
      using errcode = 'feature_not_supported';
  end if;
end $$;

-- Per-licensor (MG05) exception overrides for Core Product Types (O7, O8).
-- Many-to-one is allowed: multiple Core Product Types may share the same
-- licensor_description, so there is intentionally no uniqueness on it.
create table if not exists dflow.product_type_licensor_description (
  id bigint generated always as identity primary key,
  product_type_id bigint not null
    constraint product_type_licensor_description_product_type_id_fkey
    references dflow.product_type (id) on delete cascade,
  licensor_mg_code text not null,
  licensor_description text not null,
  updated_by integer,
  updated_at timestamptz not null default now(),
  constraint product_type_licensor_description_licensor_not_blank
    check (btrim(licensor_mg_code) <> ''),
  constraint product_type_licensor_description_text_not_blank
    check (btrim(licensor_description) <> ''),
  constraint product_type_licensor_description_key
    unique (product_type_id, licensor_mg_code)
);

create index if not exists product_type_licensor_description_licensor_idx
  on dflow.product_type_licensor_description (licensor_mg_code);

comment on table dflow.product_type_licensor_description is
  'Per-licensor (MG05) exception overrides for Core Product Type descriptions (O7-O9). Unmapped pairs use the Core Product Type directly. designflow-item-master#381.';

-- Audit trail of the resolved licensor-compatible wording used when a
-- per-licensor override applied; product_type_id remains the Core Product Type.
alter table dflow.item_description_parts
  add column if not exists licensor_description text;

comment on column dflow.item_description_parts.licensor_description is
  'Resolved licensor-compatible product type description used when an override applied; NULL when Core Product Type wording was used directly. designflow-item-master#381.';

alter table dflow.style_review
  add column if not exists licensor_description text;

comment on column dflow.style_review.licensor_description is
  'Resolved licensor-compatible product type description used at SKU request when an override applied; NULL when Core Product Type wording was used directly. designflow-item-master#381.';
