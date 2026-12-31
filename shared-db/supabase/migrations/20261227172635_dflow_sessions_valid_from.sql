-- derived-from: none
-- Work issue #8597, claim #8598: DesignFlow session revocation cutoff.
-- SANDBOX/DEVELOP HALF (schema dflow on the DesignFlow non-production project).
-- Related issue: popcre/designflow-backend#1198.
-- Owner approval (GATEKEEPER Rule 1), Albert Hazan, 2026-12-27 11:50 AM EST (verbatim):
--   "Q10: Yes — add sessions_valid_from on users and vendor (rehearsed on develop first)"
--
-- Additive only, no data written, nobody signed out by the release itself:
--   - dflow.users.sessions_valid_from timestamptz (nullable)
--   - dflow.vendor.sessions_valid_from timestamptz (nullable)
--
-- Idempotent: ADD COLUMN IF NOT EXISTS; re-apply is a no-op.
-- Rollback (forward fix):
--   alter table dflow.users drop column if exists sessions_valid_from;
--   alter table dflow.vendor drop column if exists sessions_valid_from;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#8597/20261227172635 self-check: schema dflow_prod exists here. This is the production project; never apply the sandbox half here.'
      using errcode = 'feature_not_supported';
  end if;
end $$;

do $$
begin
  if to_regclass('dflow.users') is null
     or to_regclass('dflow.vendor') is null then
    raise exception '#8597/20261227172635 self-check: dflow.users or dflow.vendor is missing'
      using errcode = 'feature_not_supported';
  end if;
end $$;

alter table dflow.users
  add column if not exists sessions_valid_from timestamptz;

alter table dflow.vendor
  add column if not exists sessions_valid_from timestamptz;

comment on column dflow.users.sessions_valid_from is
  'Earliest token issue time (iat) accepted for this staff account; NULL = no cutoff. Moved forward on password or role change. popcre/designflow-backend#1198.';

comment on column dflow.vendor.sessions_valid_from is
  'Earliest token issue time (iat) accepted for this factory contact; NULL = no cutoff. Moved forward on password or access change. popcre/designflow-backend#1198.';
