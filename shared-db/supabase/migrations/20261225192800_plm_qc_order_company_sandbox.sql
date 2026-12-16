-- derived-from: 20261225182200
-- #7737: ColdLion order numbers are local to a company.
set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#7737: sandbox QC migration cannot run on production';
  end if;
end $$;

-- Backfill only unambiguous orders. Missing or conflicting companies
-- leave NULL and stop the migration at SET NOT NULL rather than guessing.
alter table plm.prod_order_shipment
  add column company_code text check (btrim(company_code) <> '');

update plm.prod_order_shipment q
set company_code = (
  select min(h."companyCode")
  from plm."ProdOrderHeader" h
  where h."prodOrderNo" = q.prod_order_no
  having count(distinct h."companyCode") = 1 and count(h."companyCode") = count(*)
);

alter table plm.prod_order_shipment alter column company_code set not null;

drop index plm.prod_order_shipment_order_seq_idx;
create index prod_order_shipment_order_seq_idx
  on plm.prod_order_shipment (company_code, prod_order_no, shipment_seq, id);

alter table plm.prod_order_qc_photo
  add column company_code text check (btrim(company_code) <> '');

update plm.prod_order_qc_photo q
set company_code = (
  select min(h."companyCode")
  from plm."ProdOrderHeader" h
  where h."prodOrderNo" = q.prod_order_no
  having count(distinct h."companyCode") = 1 and count(h."companyCode") = count(*)
);

alter table plm.prod_order_qc_photo alter column company_code set not null;

drop index plm.prod_order_qc_photo_order_active_idx;
create index prod_order_qc_photo_order_active_idx
  on plm.prod_order_qc_photo (company_code, prod_order_no, created_at desc)
  where deleted_at is null;
