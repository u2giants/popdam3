-- derived-from: none
-- Claim #7704: licensing-sheet art file names — SANDBOX HALF. Work issue
-- popcre/designflow-backend#845 (owner approval, Albert 2026-12-14: "Yes,
-- build it"). On the DesignFlow non-production project the live item file
-- table is plm."itemAttachment" (config/table-schema-map), not
-- dflow."itemAttachment". Production half: 20261225181201 on
-- dflow_prod."itemAttachment". Same pattern as 20261225172649 (#7677).
--
-- Objects (this file):
--   - nullable column art_files_used text[] on plm."itemAttachment"
-- No grants (the sandbox services run as the owner, as 20261225172649).
-- No data is written.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS; re-apply is a no-op.
-- Rollback:
--   alter table plm."itemAttachment" drop column if exists art_files_used;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#7704/20261225181200 self-check: schema dflow_prod exists here — this is the production project; never apply the sandbox half here'
      using errcode = 'feature_not_supported';
  end if;
end $$;

do $$
begin
  if to_regclass('plm."itemAttachment"') is null then
    raise exception '#7704/20261225181200 self-check: plm."itemAttachment" is missing — wrong database for the sandbox half'
      using errcode = 'feature_not_supported';
  end if;
end $$;

alter table plm."itemAttachment"
  add column if not exists art_files_used text[];

comment on column plm."itemAttachment".art_files_used is
  'Art file names read from this licensing-sheet attachment at upload (pdf text + Indra OCR). NULL = not read.';
