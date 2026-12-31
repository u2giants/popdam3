-- derived-from: none
-- Claim #8735. popcre/designflow-data-syncing#600. Read-only access, no structure and no data change.
--
-- Owner ruling, Albert Hazan, 2026-12-30 2:43 PM EST: "if the products exist and
-- belong in that MG value, have coldlion add that missing MG value and you record
-- the parent child relationship on your side so that when the value comes in it's
-- automatically linked. every MG value can have only 1 parent."
--
-- The nightly ColdLion copy (designflow_prod_data_sync_runtime) must read where the
-- parent was recorded: approved Request MG Code requests and mg_parent_intent.
-- SELECT only. designflow-backend and designflow-item-master stay the only writers.
-- The comments table is not needed and not granted.
--
-- Guarded: the role exists only where the DesignFlow production logins do.
-- Rollback: revoke select on the four tables from designflow_prod_data_sync_grants.

set lock_timeout = '5s';
set statement_timeout = '30s';

do $g$
declare
  t text;
begin
  if not exists (select 1 from pg_roles where rolname = 'designflow_prod_data_sync_grants') then
    raise notice '#600: designflow_prod_data_sync_grants absent; nothing to do';
    return;
  end if;

  grant select on table core."mgCodeRequest" to designflow_prod_data_sync_grants;
  grant select on table core."mgCodeRequestDivision" to designflow_prod_data_sync_grants;
  grant select on table core."mgCodeRequestCode" to designflow_prod_data_sync_grants;
  grant select on table dflow_prod.mg_parent_intent to designflow_prod_data_sync_grants;

  foreach t in array array['core."mgCodeRequest"', 'core."mgCodeRequestDivision"',
                           'core."mgCodeRequestCode"', 'dflow_prod.mg_parent_intent'] loop
    if not has_table_privilege('designflow_prod_data_sync_grants', t, 'select') then
      raise exception '#600 post-check: select missing on %', t;
    end if;
    if has_table_privilege('designflow_prod_data_sync_grants', t, 'insert')
       or has_table_privilege('designflow_prod_data_sync_grants', t, 'update')
       or has_table_privilege('designflow_prod_data_sync_grants', t, 'delete') then
      raise exception '#600 post-check: data-sync must stay read-only on %', t;
    end if;
  end loop;
end
$g$;
