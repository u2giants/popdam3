-- derived-from: none
-- Claim #7704: licensing-sheet art file names — PRODUCTION HALF (schema
-- dflow_prod). Work issue popcre/designflow-backend#845. Owner approval,
-- Albert 2026-12-14 12:38 PM EST: "Yes, build it" (covers the new column;
-- GATEKEEPER rule 1), recorded on popcre/designflow-backend#845.
-- Sandbox half: 20261225181200 on plm."itemAttachment". Production has no
-- plm."itemAttachment"; the live table is dflow_prod."itemAttachment".
--
-- Objects (this file):
--   - nullable column art_files_used text[] on dflow_prod."itemAttachment"
-- No grants: the runtime roles hold table-level grants on
-- dflow_prod."itemAttachment", which cover a new column (as 20261225181101).
-- No data is written.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS; re-apply is a no-op.
-- Rollback:
--   alter table dflow_prod."itemAttachment" drop column if exists art_files_used;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is null then
    raise exception '#7704/20261225181201 self-check: schema dflow_prod is missing — wrong database for the production half (the sandbox half 20261225181200 applies on the sandbox project)'
      using errcode = 'feature_not_supported';
  end if;
  if to_regclass('dflow_prod."itemAttachment"') is null then
    raise exception '#7704/20261225181201 self-check: table dflow_prod."itemAttachment" is missing'
      using errcode = 'feature_not_supported';
  end if;
end $$;

alter table dflow_prod."itemAttachment"
  add column if not exists art_files_used text[];

comment on column dflow_prod."itemAttachment".art_files_used is
  'Art file names read from this licensing-sheet attachment at upload (pdf text + Indra OCR). NULL = not read.';
