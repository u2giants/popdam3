-- derived-from: none
-- Work issue #8597, claim #8613: DesignFlow session revocation cutoff.
-- SANDBOX/DEVELOP FOLLOW-UP REISSUE (schema core on the DesignFlow non-production project).
-- Supersedes unapplied 20261227190228 (PR #8610; sandbox dry-run 52155193119 refused
-- statement 3 as mixed-schema because its dflow_prod guard message literally mentioned core.vendor).
-- Related issue: popcre/designflow-backend#1198.
-- On the multi-schema DesignFlow sandbox (MULTI_SCHEMA=true), config/table-schema-map.js
-- maps vendor to core.vendor (not dflow.vendor). Production (single-schema dflow_prod)
-- already has dflow_prod.vendor.sessions_valid_from via 20261227175355 (#8603) and has
-- no core.vendor table (retired in 20261226200900).
-- Owner approval (GATEKEEPER Rule 1), Albert Hazan, 2026-12-27 11:50 AM EST (verbatim):
--   "Q10: Yes — add sessions_valid_from on users and vendor (rehearsed on develop first)"
--
-- Additive only, no data written, nobody signed out by the release itself:
--   - core.vendor.sessions_valid_from timestamptz (nullable)
--
-- Idempotent: ADD COLUMN IF NOT EXISTS; re-apply is a no-op.
-- Rollback (forward fix):
--   alter table core.vendor drop column if exists sessions_valid_from;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#8597/20261227192340 self-check: schema dflow_prod exists here. This is the production project; never apply the sandbox half here.'
      using errcode = 'feature_not_supported';
  end if;
end $$;

do $$
begin
  if to_regclass('core.vendor') is null then
    raise exception '#8597/20261227192340 self-check: core.vendor is missing on the sandbox project'
      using errcode = 'feature_not_supported';
  end if;
end $$;

alter table core.vendor
  add column if not exists sessions_valid_from timestamptz;

comment on column core.vendor.sessions_valid_from is
  'Earliest token issue time (iat) accepted for this factory contact; NULL = no cutoff. Moved forward on password or access change. popcre/designflow-backend#1198.';
