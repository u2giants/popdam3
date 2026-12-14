-- derived-from: none
-- Claim #7670: DesignFlow item file categories — SANDBOX HALF (schema `dflow`
-- on the DesignFlow non-production project). Work issue
-- popcre/designflow-frontend#840 (owner request 2026-12-14: Item Details files
-- are categorized as Costing/Licensing Sheet, Mockup, Tech Pack, or General).
-- The production half (`dflow_prod`) is deferred until Uma's written
-- GATEKEEPER rule 1 approval is on record on popcre/designflow-frontend#840.
--
-- Objects (this file):
--   - nullable column attachment_category text on dflow."itemAttachment"
-- No constraint on the values: the category list lives in the application and
-- designers will add more categories without a schema change. NULL = an
-- uncategorized (general) file, which is every existing row.
-- No grants: the sandbox item service runs as the owner (as 20261225172143).
-- No data is written.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS; re-apply is a no-op.
-- Rollback:
--   alter table dflow."itemAttachment" drop column if exists attachment_category;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#7670/20261225172548 self-check: schema dflow_prod exists here — this is the production project; never apply the sandbox half here'
      using errcode = 'feature_not_supported';
  end if;
end $$;

do $$
begin
  if to_regnamespace('dflow') is null then
    raise exception '#7670/20261225172548 self-check: schema dflow is missing — wrong database for the sandbox half'
      using errcode = 'feature_not_supported';
  end if;
  if to_regclass('dflow."itemAttachment"') is null then
    raise exception '#7670/20261225172548 self-check: prerequisite table dflow."itemAttachment" is missing'
      using errcode = 'feature_not_supported';
  end if;
end $$;

alter table dflow."itemAttachment"
  add column if not exists attachment_category text;

comment on column dflow."itemAttachment".attachment_category is
  'Item file category key (e.g. costing_licensing_sheet, mockup, tech_pack); NULL = general/uncategorized. Values are owned by the DesignFlow app. popcre/designflow-frontend#840.';
