-- #7835 A1: link ColdLion customer code MINISO to the existing Miniso customer,
-- both as a source reference and on the ColdLion (ERP) customer row, which the
-- nightly copy leaves as it finds it.

set lock_timeout = '5s';
set statement_timeout = '60s';

do $link$
declare
  c_miniso constant uuid := '452fcdab-5c73-4f2a-9c27-294a2e6a8f65';
begin
  if not exists (select 1 from core.customer where id = c_miniso) then
    raise notice '#7835 A1: this database has no such customer; nothing to link';
    return;
  end if;
  insert into core.company_source_ref (company_id, source_system, source_table, source_id, source_code, source_name, confidence)
  values (c_miniso, 'coldlion', 'customers', 'MINISO', 'MINISO', 'MINISO USA', 'verified')
  on conflict (source_system, source_table, source_id) do nothing;
  if not exists (select 1 from core.company_source_ref
                 where company_id = c_miniso and source_system = 'coldlion' and source_id = 'MINISO') then
    raise warning '#7835 A1: NOT linked: ColdLion code MINISO already belongs to another customer';
    return;
  end if;
  update plm.erp_customer set customer_id = c_miniso
   where company_code = 'EDGEHOME' and customer_code = 'MINISO' and customer_id is null;
  if exists (select 1 from plm.erp_customer
             where customer_code = 'MINISO' and customer_id is distinct from c_miniso) then
    raise warning '#7835 A1: the ColdLion customer row MINISO is linked to another customer; left as it is';
  end if;
end
$link$;
