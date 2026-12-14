-- Issue #7660: extend the RFQ reader to the live DesignFlow production tables.
-- Rollback: drop the two policies and revoke the two SELECT grants and schema USAGE.

begin;
set lock_timeout = '5s';
set statement_timeout = '5min';

do $$
begin
  if to_regnamespace('dflow_prod') is null then
    return;
  end if;

  grant usage on schema dflow_prod to oracle_directory_reader;
  grant select on dflow_prod."RFQItem", dflow_prod."RFQVendor" to oracle_directory_reader;

  drop policy if exists oracle_directory_reader_read on dflow_prod."RFQItem";
  create policy oracle_directory_reader_read on dflow_prod."RFQItem"
    for select to oracle_directory_reader using (true);

  drop policy if exists oracle_directory_reader_read on dflow_prod."RFQVendor";
  create policy oracle_directory_reader_read on dflow_prod."RFQVendor"
    for select to oracle_directory_reader using (true);
end $$;

commit;
