-- Issue #7045: revoke the production item service's direct DELETE grant on
-- append-only description history. The existing delete trigger still allows
-- the itemHeader foreign-key cascade. Rollback: re-grant DELETE on this table.
-- derived-from: none

set lock_timeout = '5s';
set statement_timeout = '2min';

revoke delete on table dflow_prod.item_description_parts from designflow_prod_item_master_grants;
