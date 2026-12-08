-- shared-db#4710 (parent #4248): DesignFlow production orders -> canonical headers.
-- Claim: #7550. Crosswalk: docs/verification/cloudsql-piecemeal-cutover-20261002/
-- designflow-legacy-column-crosswalk.md ("ProdOrderHeader -> plm.production_order columns,
-- with the eight doc_* flags as plm.production_order_document rows").
--
-- plm.production_order is written by the PopDAM order list (Import PO numbers such as
-- D3515). DesignFlow and ColdLion use ColdLion production-order numbers (24136). ColdLion
-- already carries the link: coldlion.prod_history_line.prod_reference_no holds the Import
-- PO (24136 -> D3515). This migration exposes that link as a derived view, so no
-- application's rows change and the link stays current as either side loads.
--
--   reference_exact  : the ColdLion reference equals the canonical number.
--   reference_prefix : the reference is the Import PO plus a suffix ("D3637COS",
--                      "D0636-B"); used only when there is no exact header. Read-only check
--                      2026-12-08: 491 of 506 such ColdLion orders share an item with the
--                      canonical header's lines.
-- One Import PO can have several ColdLion production orders (a split order), so a
-- canonical header may appear more than once. A ColdLion order uses its latest non-blank
-- reference.
--
-- plm.production_order_document: one row per document received for a production order
-- (legacy flags doc_qc, doc_inv, doc_pl, doc_bl, doc_fcr, doc_ctpat, doc_tsca, doc_athome;
-- DesignFlow tracking reads and writes them). No rows are loaded: the only legacy row with
-- any flag set is a test row (comment "Test"). num_docs is a count, not stored.
--
-- Access: server services only, like every plm table: service_role only; anon and
-- authenticated get nothing; RLS on with no policies; the view runs as the caller.
-- Purely additive. Rollback: drop view plm.production_order_coldlion_link;
-- drop table plm.production_order_document.

create or replace view plm.production_order_coldlion_link
with (security_invoker = true) as
with coldlion_ref as (
  select distinct on (l.company_code, l.prod_order_no)
         l.company_code,
         l.prod_order_no,
         btrim(l.prod_reference_no) as prod_reference_no,
         upper(btrim(l.prod_reference_no)) as ref_key
  from coldlion.prod_history_line l
  where nullif(btrim(l.prod_reference_no), '') is not null
  order by l.company_code, l.prod_order_no, l.source_observed_at desc, l.source_version_seq desc nulls last
),
canonical as (
  select p.id, p.production_order_number, upper(btrim(p.production_order_number)) as number_key
  from plm.production_order p
  where p.voided_at is null
)
select c.id as production_order_id,
       c.production_order_number,
       r.company_code as coldlion_company_code,
       r.prod_order_no as coldlion_prod_order_no,
       r.prod_reference_no as coldlion_prod_reference_no,
       'reference_exact'::text as match_method
from coldlion_ref r
join canonical c on c.number_key = r.ref_key
union all
select c.id,
       c.production_order_number,
       r.company_code,
       r.prod_order_no,
       r.prod_reference_no,
       'reference_prefix'::text
from coldlion_ref r
join canonical c on c.number_key = substring(r.ref_key from '^(D[0-9]{4,})[^0-9]')
where not exists (select 1 from canonical x where x.number_key = r.ref_key);

comment on view plm.production_order_coldlion_link is
  'Canonical production order (PopDAM order list Import PO) for each ColdLion production order, derived from coldlion.prod_history_line.prod_reference_no. match_method: reference_exact or reference_prefix (Import PO plus suffix). A header can have several ColdLion orders (shared-db#4710).';

create table if not exists plm.production_order_document (
  id uuid primary key default gen_random_uuid(),
  production_order_id uuid not null references plm.production_order (id) on delete cascade,
  document_type text not null
    check (document_type in ('qc', 'inv', 'pl', 'bl', 'fcr', 'ctpat', 'tsca', 'at_home')),
  source_system text null,
  source_id text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint production_order_document_type_key unique (production_order_id, document_type)
);

comment on table plm.production_order_document is
  'Documents received for a production order, one row per document type (legacy DesignFlow doc_* flags: qc, inv, pl, bl, fcr, ctpat, tsca, at_home). A row means the document is received (shared-db#4710).';

do $trg$
begin
  if not exists (select 1 from pg_trigger where tgrelid = 'plm.production_order_document'::regclass
                 and tgname = 'set_updated_at' and not tgisinternal) then
    create trigger set_updated_at before update on plm.production_order_document
      for each row execute function app.set_updated_at();
  end if;
end
$trg$;

alter table plm.production_order_document enable row level security;
revoke all on table plm.production_order_document, plm.production_order_coldlion_link from anon, authenticated;
grant select, insert, update, delete on table plm.production_order_document to service_role;
grant select on table plm.production_order_coldlion_link to service_role;
