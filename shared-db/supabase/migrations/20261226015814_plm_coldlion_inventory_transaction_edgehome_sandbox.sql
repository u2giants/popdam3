-- derived-from: none
-- #7728 (review note on #7718): the ColdLion inventory-transaction ledger holds
-- EDGEHOME records only. The loader filters; the table now enforces it too.
-- SANDBOX HALF (schema plm, DesignFlow non-production project). Production half:
-- 20261226015815 (dflow_prod).
-- Added NOT VALID, then validated in a separate statement.
-- Rollback: alter table plm.coldlion_inventory_transaction
--   drop constraint coldlion_inventory_transaction_company_code_check;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#7728/20261226015814 self-check: schema dflow_prod exists here — this is the production project; the production half is 20261226015815'
      using errcode = 'feature_not_supported';
  end if;
end $$;

do $$
begin
  if to_regclass('plm.coldlion_inventory_transaction') is null then
    raise exception '#7728/20261226015814 self-check: plm.coldlion_inventory_transaction is missing'
      using errcode = 'feature_not_supported';
  end if;
end $$;

alter table plm.coldlion_inventory_transaction
  drop constraint if exists coldlion_inventory_transaction_company_code_check,
  add constraint coldlion_inventory_transaction_company_code_check
    check (company_code = 'EDGEHOME') not valid;

alter table plm.coldlion_inventory_transaction
  validate constraint coldlion_inventory_transaction_company_code_check;
