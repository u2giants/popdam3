-- derived-from: none
-- #7728 (review note on #7718): the ColdLion inventory-transaction ledger holds
-- EDGEHOME records only. The loader filters; the table now enforces it too.
-- PRODUCTION HALF (schema dflow_prod). Sandbox half: 20261226015814 (plm).
-- Added NOT VALID, then validated in a separate statement. Read-only check
-- 2026-12-22: 107,865 rows, none outside EDGEHOME.
-- The post-check also finishes the 20261225181302 one: the data-sync grants
-- group holds SELECT and INSERT and not UPDATE, DELETE or TRUNCATE.
-- Rollback: alter table dflow_prod.coldlion_inventory_transaction
--   drop constraint coldlion_inventory_transaction_company_code_check;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regclass('dflow_prod.coldlion_inventory_transaction') is null then
    raise exception '#7728/20261226015815 self-check: dflow_prod.coldlion_inventory_transaction is missing — wrong database for the production half'
      using errcode = 'feature_not_supported';
  end if;
end $$;

alter table dflow_prod.coldlion_inventory_transaction
  drop constraint if exists coldlion_inventory_transaction_company_code_check,
  add constraint coldlion_inventory_transaction_company_code_check
    check (company_code = 'EDGEHOME') not valid;

alter table dflow_prod.coldlion_inventory_transaction
  validate constraint coldlion_inventory_transaction_company_code_check;

do $$
begin
  if not has_table_privilege('designflow_prod_data_sync_grants', 'dflow_prod.coldlion_inventory_transaction', 'select')
     or not has_table_privilege('designflow_prod_data_sync_grants', 'dflow_prod.coldlion_inventory_transaction', 'insert')
     or has_table_privilege('designflow_prod_data_sync_grants', 'dflow_prod.coldlion_inventory_transaction', 'update')
     or has_table_privilege('designflow_prod_data_sync_grants', 'dflow_prod.coldlion_inventory_transaction', 'delete')
     or has_table_privilege('designflow_prod_data_sync_grants', 'dflow_prod.coldlion_inventory_transaction', 'truncate') then
    raise exception '#7728/20261226015815 post-check: data-sync grants must be exactly SELECT, INSERT';
  end if;
end $$;
