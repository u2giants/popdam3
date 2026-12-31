-- derived-from: none
-- Work issue #8597, claim #8602: DesignFlow session revocation cutoff.
-- PRODUCTION HALF (schema dflow_prod).
-- Sandbox half: 20261227172635 on dflow (PR #8599, dry-run 52143980583, apply 52144290953).
-- Related issue: popcre/designflow-backend#1198.
-- Owner approval (GATEKEEPER Rule 1), Albert Hazan, 2026-12-27 11:50 AM EST (verbatim):
--   "Q10: Yes — add sessions_valid_from on users and vendor (rehearsed on develop first)"
--
-- Additive only, no data written, nobody signed out by the release itself:
--   - dflow_prod.users.sessions_valid_from timestamptz (nullable)
--   - dflow_prod.vendor.sessions_valid_from timestamptz (nullable)
--
-- Column-level SELECT grants:
--   designflow_prod_backend_grants already holds table-level SELECT/INSERT/UPDATE on
--   dflow_prod.users and dflow_prod.vendor; designflow_prod_item_master_grants and
--   designflow_prod_tracking_grants already hold table-level SELECT on dflow_prod.users,
--   but only column-level SELECT on dflow_prod.vendor (per #7892).
--   ai_readonly_reader holds column-level SELECT on both tables (never passw/vendor_passw).
--
-- Idempotent: ADD COLUMN IF NOT EXISTS; re-apply is a no-op.
-- Rollback (forward fix):
--   revoke select (sessions_valid_from) on dflow_prod.vendor from designflow_prod_tracking_grants, designflow_prod_item_master_grants, ai_readonly_reader;
--   revoke select (sessions_valid_from) on dflow_prod.users from ai_readonly_reader;
--   alter table dflow_prod.users drop column if exists sessions_valid_from;
--   alter table dflow_prod.vendor drop column if exists sessions_valid_from;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is null then
    raise exception '#8597/20261227175355 self-check: schema dflow_prod is missing — wrong database for the production half (the sandbox half 20261227172635 applies on the sandbox project)'
      using errcode = 'feature_not_supported';
  end if;
  if to_regclass('dflow_prod.users') is null
     or to_regclass('dflow_prod.vendor') is null then
    raise exception '#8597/20261227175355 self-check: dflow_prod.users or dflow_prod.vendor is missing'
      using errcode = 'feature_not_supported';
  end if;
end $$;

alter table dflow_prod.users
  add column if not exists sessions_valid_from timestamptz;

alter table dflow_prod.vendor
  add column if not exists sessions_valid_from timestamptz;

comment on column dflow_prod.users.sessions_valid_from is
  'Earliest token issue time (iat) accepted for this staff account; NULL = no cutoff. Moved forward on password or role change. popcre/designflow-backend#1198.';

comment on column dflow_prod.vendor.sessions_valid_from is
  'Earliest token issue time (iat) accepted for this factory contact; NULL = no cutoff. Moved forward on password or access change. popcre/designflow-backend#1198.';

grant select (sessions_valid_from) on dflow_prod.vendor to designflow_prod_tracking_grants;
grant select (sessions_valid_from) on dflow_prod.vendor to designflow_prod_item_master_grants;
grant select (sessions_valid_from) on dflow_prod.users to ai_readonly_reader;
grant select (sessions_valid_from) on dflow_prod.vendor to ai_readonly_reader;
