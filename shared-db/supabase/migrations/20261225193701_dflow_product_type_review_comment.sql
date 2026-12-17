-- derived-from: none
-- Claim #7803: Product type draft review comment columns — SANDBOX HALF
-- (schema `dflow` on the DesignFlow non-production project).
-- Owner request (Albert Hazan, 2026-12-17 1:03 PM EST): allow Marcel and
-- approvers to approve or disapprove product type drafts with a comment.
--
-- Objects (this file):
--   - nullable column review_comment text on dflow.product_type
--   - nullable column reviewed_by integer on dflow.product_type
--   - nullable column reviewed_at timestamptz on dflow.product_type
-- No grants: the sandbox item service runs as the owner (as 20261225091506 and
-- 20261225172143). No data is written.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS; re-apply is a no-op.
-- Rollback:
--   alter table dflow.product_type drop column if exists reviewed_at;
--   alter table dflow.product_type drop column if exists reviewed_by;
--   alter table dflow.product_type drop column if exists review_comment;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#7803/20261225193701 self-check: schema dflow_prod exists here — this is the production project; never apply the sandbox half here'
      using errcode = 'feature_not_supported';
  end if;
end $$;

do $$
begin
  if to_regnamespace('dflow') is null then
    raise exception '#7803/20261225193701 self-check: schema dflow is missing — wrong database for the sandbox half'
      using errcode = 'feature_not_supported';
  end if;
  if to_regclass('dflow.product_type') is null then
    raise exception '#7803/20261225193701 self-check: table dflow.product_type is missing'
      using errcode = 'feature_not_supported';
  end if;
end $$;

alter table dflow.product_type
  add column if not exists review_comment text,
  add column if not exists reviewed_by integer,
  add column if not exists reviewed_at timestamptz;

comment on column dflow.product_type.review_comment is
  'Optional approval note or required disapproval reason recorded by an approver on the Product Types screen (claim #7803).';
comment on column dflow.product_type.reviewed_by is
  'User id of the approver who last approved or disapproved this product type (claim #7803).';
comment on column dflow.product_type.reviewed_at is
  'Timestamp when this product type was last approved or disapproved (claim #7803).';
