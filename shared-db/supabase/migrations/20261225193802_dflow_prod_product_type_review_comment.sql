-- derived-from: none
-- Claim #7813: Product type draft review comment columns — PRODUCTION HALF
-- (schema `dflow_prod`). Paired with sandbox half 20261225193701 (claim #7803,
-- PR #7804, applied to sandbox via dry-run 50134197853 and apply 50134377579).
-- Owner approval (Albert Hazan, GATEKEEPER Rule 1, 2026-12-17 1:37 PM EST):
-- "promote this so Marcel cleans the 217 drafts directly on the live site"
--
-- Objects (this file):
--   - nullable column review_comment text on dflow_prod.product_type
--   - nullable column reviewed_by integer on dflow_prod.product_type
--   - nullable column reviewed_at timestamptz on dflow_prod.product_type
-- No grants: the runtime roles hold table-level grants on
-- dflow_prod.product_type (as 20261225091507), which cover new columns.
-- No data is written.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS; re-apply is a no-op.
-- Rollback:
--   alter table dflow_prod.product_type drop column if exists reviewed_at;
--   alter table dflow_prod.product_type drop column if exists reviewed_by;
--   alter table dflow_prod.product_type drop column if exists review_comment;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is null then
    raise exception '#7813/20261225193802 self-check: schema dflow_prod is missing — wrong database for the production half (the sandbox half 20261225193701 applies on the sandbox project)'
      using errcode = 'feature_not_supported';
  end if;
  if to_regclass('dflow_prod.product_type') is null then
    raise exception '#7813/20261225193802 self-check: table dflow_prod.product_type is missing'
      using errcode = 'feature_not_supported';
  end if;
end $$;

alter table dflow_prod.product_type
  add column if not exists review_comment text,
  add column if not exists reviewed_by integer,
  add column if not exists reviewed_at timestamptz;

comment on column dflow_prod.product_type.review_comment is
  'Optional approval note or required disapproval reason recorded by an approver on the Product Types screen (claim #7813).';
comment on column dflow_prod.product_type.reviewed_by is
  'User id of the approver who last approved or disapproved this product type (claim #7813).';
comment on column dflow_prod.product_type.reviewed_at is
  'Timestamp when this product type was last approved or disapproved (claim #7813).';
