-- #7552 (review finding on #7551): a canonical production-order header can cover
-- several ColdLion production orders (a split order), but plm.production_order_document
-- allowed one row per header and document type, so receiving QC for one order also
-- marked the other. Document status belongs to the ColdLion production order, as in
-- DesignFlow's ProdOrderHeader (unique on companyCode + prodOrderNo), and ColdLion
-- order numbers are local to a company (#7737).
--
-- The row is now keyed by (coldlion_company_code, coldlion_prod_order_no,
-- document_type). production_order_id stays as the link to the canonical header, with
-- its own index (the old unique constraint was providing one). Types match
-- coldlion.prod_history_line (company_code text, prod_order_no bigint).
--
-- The table holds no rows and no application reads it yet. The migration locks it
-- and refuses if a row exists, because an existing row has no ColdLion order to take.
-- Rollback: drop the two columns and the new index, then restore
-- production_order_document_type_key unique (production_order_id, document_type).

begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

lock table plm.production_order_document in access exclusive mode;

do $$
begin
  if exists (select from plm.production_order_document) then
    raise exception '#7552: plm.production_order_document is not empty; its rows have no ColdLion order to take';
  end if;
end
$$;

alter table plm.production_order_document
  drop constraint production_order_document_type_key,
  add column coldlion_company_code text not null
    constraint production_order_document_company_code_check
    check (coldlion_company_code <> '' and coldlion_company_code = upper(btrim(coldlion_company_code))),
  add column coldlion_prod_order_no bigint not null,
  add constraint production_order_document_coldlion_order_key
    unique (coldlion_company_code, coldlion_prod_order_no, document_type);

create index production_order_document_production_order_idx
  on plm.production_order_document (production_order_id);

comment on table plm.production_order_document is
  'Documents received for a ColdLion production order, one row per document type (legacy DesignFlow doc_* flags: qc, inv, pl, bl, fcr, ctpat, tsca, at_home). A row means the document is received. Keyed by the ColdLion order, so split orders under one canonical header keep separate status; production_order_id is the link to that header (shared-db#4710, #7552).';

commit;
