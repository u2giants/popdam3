-- Claim #7892 (popcre/designflow-backend#937): the live DesignFlow item and
-- tracking services refuse deactivated factories, so they must read the status.
-- Owner approval (GATEKEEPER rule 1), Albert Hazan, 2026-12-20: "the live item
-- and tracking services can read factory status".
-- Column-scoped SELECT on exactly the columns read; no table-wide read, no write.
-- Tracking already reads dflow_prod."Factory", so it gets nothing new there.
-- Rollback: revoke the same three column grants.
-- derived-from: none

begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

grant select (vendor_id, vendor_status, factory_id_fk) on dflow_prod.vendor to designflow_prod_tracking_grants;
grant select (vendor_id, vendor_status, factory_id_fk) on dflow_prod.vendor to designflow_prod_item_master_grants;
grant select (id, factory_status) on dflow_prod."Factory" to designflow_prod_item_master_grants;

commit;
