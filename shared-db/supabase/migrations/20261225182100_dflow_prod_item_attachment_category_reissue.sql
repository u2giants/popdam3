-- derived-from: none
-- Claim #7700 (evidence-pair REISSUE of 20261225181101, PR #7701, which
-- merged without a PR-owned evidence pair; production already has the column,
-- so this is a no-op there). Categorized Item Detail files — PRODUCTION HALF (schema
-- `dflow_prod`). Work issue popcre/designflow-frontend#841 (feature #840).
-- Sandbox half: 20261225172649 on plm."itemAttachment" (claim #7676, PR #7677).
-- Production has no plm."itemAttachment"; the live table is
-- dflow_prod."itemAttachment". Uma's written GATEKEEPER rule 1 approval
-- recorded on popcre/designflow-frontend#841 (issuecomment-7707923669;
-- Albert Hazan relayed "uma approved" 2026-12-14).
--
-- Objects (this file):
--   - nullable column attachment_category text on dflow_prod."itemAttachment"
--     (NULL = general file; otherwise a lowercase key such as mockup,
--     tech_pack, costing_licensing_sheet, validated by the backend).
-- No grants: the runtime roles hold table-level grants on
-- dflow_prod."itemAttachment", which cover a new column. No data is written.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS; re-apply is a no-op.
-- Rollback:
--   alter table dflow_prod."itemAttachment" drop column if exists attachment_category;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is null then
    raise exception '#7700/20261225182100 self-check: schema dflow_prod is missing — wrong database for the production half (the sandbox half 20261225172649 applies on the sandbox project)'
      using errcode = 'feature_not_supported';
  end if;
  if to_regclass('dflow_prod."itemAttachment"') is null then
    raise exception '#7700/20261225182100 self-check: table dflow_prod."itemAttachment" is missing'
      using errcode = 'feature_not_supported';
  end if;
end $$;

alter table dflow_prod."itemAttachment"
  add column if not exists attachment_category text;

comment on column dflow_prod."itemAttachment".attachment_category is
  'File category key (mockup, tech_pack, costing_licensing_sheet, ...); NULL = general file. popcre/designflow-frontend#840/#841.';
