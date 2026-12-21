-- Claim #7929: the live nightly ColdLion copy (popcre-sync-prod) signs in as
-- designflow_prod_data_sync_runtime. It must remove prepack links it made itself
-- once ColdLion no longer lists the component (popcre/designflow-data-syncing#371),
-- but holds only SELECT, INSERT and UPDATE on the link table.
-- Grant DELETE on this one table. The grants role has one login member, that runtime.
-- The owner approved the corrections; the question put to him did not mention
-- this permission.
-- Production and preview only: the DesignFlow sandbox has no dflow_prod schema.
-- Rollback (forward fix): revoke delete on the table from the grants role.
-- derived-from: none

begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

grant delete on table dflow_prod.item_prod_order_detail_associations to designflow_prod_data_sync_grants;

commit;
