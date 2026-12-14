-- derived-from: none
-- Claim #7676: DesignFlow item file categories — SANDBOX FIX-FORWARD of
-- 20261225172548 (claim #7670). On the DesignFlow non-production project the
-- live item file table is plm."itemAttachment" (the apps map itemAttachment to
-- plm via config/table-schema-map), not dflow."itemAttachment", so the item
-- service failed with "column itemAttachments.attachment_category does not
-- exist". Work issue popcre/designflow-frontend#840.
--
-- The column 20261225172548 added to dflow."itemAttachment" is unused and
-- harmless; it is left in place (fix forward, never edit an applied migration).
-- Production intentionally has no plm."itemAttachment"
-- (docs/plm-itemattachment-shell-retirement-runbook.md); the production half
-- (dflow_prod) is deferred until Uma's written GATEKEEPER rule 1 approval is on
-- record on popcre/designflow-frontend#840.
--
-- Objects (this file):
--   - nullable column attachment_category text on plm."itemAttachment"
-- No constraint on the values (the app owns the category list). NULL = a
-- general/uncategorized file. No grants (the sandbox services run as the
-- owner, as 20261225172548). No data is written.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS; re-apply is a no-op.
-- Rollback:
--   alter table plm."itemAttachment" drop column if exists attachment_category;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#7676/20261225172649 self-check: schema dflow_prod exists here — this is the production project; never apply the sandbox fix-forward here'
      using errcode = 'feature_not_supported';
  end if;
end $$;

do $$
begin
  if to_regclass('plm."itemAttachment"') is null then
    raise exception '#7676/20261225172649 self-check: plm."itemAttachment" is missing — wrong database for the sandbox fix-forward'
      using errcode = 'feature_not_supported';
  end if;
end $$;

alter table plm."itemAttachment"
  add column if not exists attachment_category text;

comment on column plm."itemAttachment".attachment_category is
  'Item file category key (e.g. costing_licensing_sheet, mockup, tech_pack); NULL = general/uncategorized. Values are owned by the DesignFlow app. popcre/designflow-frontend#840.';
