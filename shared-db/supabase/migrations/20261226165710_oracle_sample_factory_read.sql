-- u2giants/theoracle#2197: Oracle names the step that makes a sample late, by
-- factory and by Product Type. It reads an item's MG01 and MG02, their names, the
-- date it was sent to the factory, and the factory on its production PO. Column-limited and read-only. Shared
-- preview does not hold every one of these tables, so each is guarded. One DO
-- statement, so it is atomic by itself. Rollback: revoke these grants, drop the
-- policies (itemHeader's policy is older and stays).

do $$
begin
  perform set_config('lock_timeout', '5s', true);

  if to_regnamespace('dflow_prod') is null then
    return;
  end if;

  if to_regclass('dflow_prod."itemHeader"') is not null then
    grant select (udf_merchgroup01_id, udf_merchgroup02_id, lic_vendor_sent_date)
      on dflow_prod."itemHeader" to oracle_directory_reader;
  end if;

  if to_regclass('dflow_prod."merchGroup"') is not null then
    grant select (mg_id, mg_desc, "mgCategory")
      on dflow_prod."merchGroup" to oracle_directory_reader;
    drop policy if exists oracle_directory_reader_read on dflow_prod."merchGroup";
    create policy oracle_directory_reader_read on dflow_prod."merchGroup"
      for select to oracle_directory_reader using (true);
  end if;

  if to_regclass('dflow_prod."ProdOrderDetail"') is not null then
    grant select ("itemNo", "prodOrderNo")
      on dflow_prod."ProdOrderDetail" to oracle_directory_reader;
    drop policy if exists oracle_directory_reader_read on dflow_prod."ProdOrderDetail";
    create policy oracle_directory_reader_read on dflow_prod."ProdOrderDetail"
      for select to oracle_directory_reader using (true);
  end if;

  if to_regclass('dflow_prod."ProdOrderHeader"') is not null then
    grant select ("prodOrderNo", "vendorCode")
      on dflow_prod."ProdOrderHeader" to oracle_directory_reader;
    drop policy if exists oracle_directory_reader_read on dflow_prod."ProdOrderHeader";
    create policy oracle_directory_reader_read on dflow_prod."ProdOrderHeader"
      for select to oracle_directory_reader using (true);
  end if;

  if to_regclass('dflow_prod."externalVendor"') is not null then
    grant select ("companyCode", "vendorCode", "vendorDesc")
      on dflow_prod."externalVendor" to oracle_directory_reader;
    drop policy if exists oracle_directory_reader_read on dflow_prod."externalVendor";
    create policy oracle_directory_reader_read on dflow_prod."externalVendor"
      for select to oracle_directory_reader using (true);
  end if;
end $$;
