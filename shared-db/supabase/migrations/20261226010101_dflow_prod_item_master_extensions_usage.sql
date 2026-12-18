-- derived-from: none
-- Claim #7826: Grant USAGE on schema extensions to designflow_prod_item_master_grants
-- (inherited by designflow_prod_item_master_runtime).
--
-- Why: Opening any row on https://designflow.app/apps/admin/product-types calls
-- product_type.service.js nearest() which invokes extensions.similarity() and
-- extensions.word_similarity(), and embed_pending.service.js casts
-- CAST(:v AS extensions.vector). Without USAGE on schema extensions, production
-- fails with: "permission denied for schema extensions" (SYS-PT-05).
-- Live read-only check on production confirmed designflow_prod_item_master_runtime
-- inherits designflow_prod_item_master_grants and already holds EXECUTE on
-- extensions.similarity(text, text), extensions.word_similarity(text, text) and
-- USAGE on type extensions.vector, lacking only schema USAGE on extensions.
--
-- Owner approval (GATEKEEPER Rule 1): Albert Hazan reported the exact live error
-- on 2026-12-17 3:55 PM EST and requested the fix.
--
-- Objects (this file):
--   - grant USAGE on schema extensions to designflow_prod_item_master_grants
-- No anon/authenticated grants. No data is written.
--
-- Idempotent: GRANT USAGE is idempotent; re-apply is a no-op.
-- Rollback:
--   revoke usage on schema extensions from designflow_prod_item_master_grants;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('extensions') is null then
    raise exception '#7826/20261226010101 self-check: schema extensions is missing'
      using errcode = 'feature_not_supported';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'designflow_prod_item_master_grants') then
    raise exception '#7826/20261226010101 self-check: role designflow_prod_item_master_grants does not exist'
      using errcode = 'feature_not_supported';
  end if;
end $$;

grant usage on schema extensions to designflow_prod_item_master_grants;
