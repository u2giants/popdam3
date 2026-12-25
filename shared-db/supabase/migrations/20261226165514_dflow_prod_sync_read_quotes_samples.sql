-- Claim #8351.
-- The live nightly ColdLion copy (popcre-sync-prod) signs in as
-- designflow_prod_data_sync_runtime. When it makes an item inactive because
-- ColdLion deleted it, it must report the open quotes and samples on that item
-- (popcre/designflow-data-syncing#371), but it cannot read either list.
-- Grant SELECT on only the six columns the count uses. No write access.
-- The view belongs to postgres and is not security_invoker, so its base tables
-- need no further grant. The grants role has one login member, that runtime.
-- Owner approval: Q91, December 24, 2026 (recorded on #371).
-- Production and preview only: the DesignFlow sandbox has no dflow_prod schema.
-- Rollback (forward fix): revoke select on these columns from the grants role.
-- derived-from: none

begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

grant select ("rfqItem_source_item_id", "rfqItem_archive") on table dflow_prod."RFQItem" to designflow_prod_data_sync_grants;
grant select (sample_id_pk, item_id_fk) on table dflow_prod.sample to designflow_prod_data_sync_grants;
grant select (sample_id_pk, derived_status) on table dflow_prod.sample_global_status to designflow_prod_data_sync_grants;

commit;
