-- derived-from: none
-- Claim #7717: ColdLion inventory-transaction ledger — PRODUCTION HALF (schema
-- dflow_prod). Sandbox half: 20261225181301 (plm, DesignFlow sandbox project).
-- Append-only ledger of ColdLion /EhpApi/inventorytransaction: every
-- inventory move (receipts, invoices, their reversals, adjustments), EDGEHOME
-- only, primary key = ColdLion pkey (never reused, never edited). Loaded by the
-- nightly job popcre-item-header-sync-* (designflow-data-syncing). Owner
-- approval: Albert Hazan 2026-12-14 (build decision on
-- popcre/designflow-data-syncing#274; GATEKEEPER rule 1).
-- Not stored: generalLedgerDate (ColdLion: ignore it). vendor_code,
-- customer_code, customer_po are nullable; ColdLion has promised them.
-- Indexes: (inv_trans_fkey, inv_trans_type_code) reversal link, item_pkey,
-- prod_order_no, transaction_date. No data is written.
-- Idempotent: IF NOT EXISTS; re-apply is a no-op.
-- Grants: SELECT, INSERT to designflow_prod_data_sync_grants only. No UPDATE
-- or DELETE: the ledger is append-only. No anon/authenticated grants.
-- Rollback: drop table if exists dflow_prod.coldlion_inventory_transaction;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is null then
    raise exception '#7717/20261225181302 self-check: schema dflow_prod is missing — wrong database for the production half (the sandbox half 20261225181301 applies on the sandbox project)'
      using errcode = 'feature_not_supported';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'designflow_prod_data_sync_grants') then
    raise exception '#7717/20261225181302 self-check: role designflow_prod_data_sync_grants does not exist'
      using errcode = 'feature_not_supported';
  end if;
end $$;

create table if not exists dflow_prod.coldlion_inventory_transaction (
  pkey bigint primary key,
  company_code text not null,
  division_code text,
  item_no text,
  color_code text,
  label_code text,
  dim_code text,
  prepack_code text,
  size_code text,
  item_pkey bigint,
  warehouse_code text,
  warehouse_loc_code text,
  inventory_qty numeric(18,4),
  inventory_cost numeric(18,6),
  uom_code text,
  currency_code text,
  fiscal_year smallint,
  fiscal_month smallint,
  fiscal_week smallint,
  invoice_no bigint,
  receive_no bigint,
  return_no bigint,
  inv_trans_type_code text not null,
  inv_trans_fkey bigint,
  inv_trans_batch_no bigint,
  transaction_date date,
  prod_order_no bigint,
  prod_detail_fkey bigint,
  prod_reference_no text,
  container_no text,
  sales_order_no bigint,
  comment text,
  vendor_code text,
  customer_code text,
  customer_po text,
  created_time timestamp,
  created_user text,
  mod_time timestamp,
  mod_user text,
  loaded_at timestamptz not null default now()
);

create index if not exists coldlion_inventory_transaction_link_idx
  on dflow_prod.coldlion_inventory_transaction (inv_trans_fkey, inv_trans_type_code);
create index if not exists coldlion_inventory_transaction_item_pkey_idx
  on dflow_prod.coldlion_inventory_transaction (item_pkey);
create index if not exists coldlion_inventory_transaction_prod_order_no_idx
  on dflow_prod.coldlion_inventory_transaction (prod_order_no);
create index if not exists coldlion_inventory_transaction_transaction_date_idx
  on dflow_prod.coldlion_inventory_transaction (transaction_date);

comment on table dflow_prod.coldlion_inventory_transaction is
  'Append-only copy of ColdLion /EhpApi/inventorytransaction (EDGEHOME only), keyed on ColdLion pkey. ColdLion never edits or deletes a record; a correction is a new *-REV record sharing inv_trans_fkey. inventory_qty sign = stock direction (Receive +, Invoice -). Loaded nightly by designflow-data-syncing (popcre/designflow-data-syncing#274). generalLedgerDate is not stored (ColdLion: ignore it). vendor_code, customer_code, customer_po stay NULL until ColdLion ships them.';

revoke all on table dflow_prod.coldlion_inventory_transaction from public;
grant select, insert on table dflow_prod.coldlion_inventory_transaction to designflow_prod_data_sync_grants;

do $$
begin
  if not has_table_privilege('designflow_prod_data_sync_grants', 'dflow_prod.coldlion_inventory_transaction', 'insert')
     or has_table_privilege('designflow_prod_data_sync_grants', 'dflow_prod.coldlion_inventory_transaction', 'update')
     or has_table_privilege('designflow_prod_data_sync_grants', 'dflow_prod.coldlion_inventory_transaction', 'delete') then
    raise exception '#7717/20261225181302 post-check: data-sync grants must be exactly SELECT, INSERT';
  end if;
end $$;
