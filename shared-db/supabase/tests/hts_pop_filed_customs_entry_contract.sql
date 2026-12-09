begin;
do $test$
begin
  if (select array_agg(column_name::text order by ordinal_position) from information_schema.columns
      where table_schema='hts_rag' and table_name='pop_filed_customs_entry')
     is distinct from array['style_number','historical_hts','description','entry_number','evidence_status'] then
    raise exception 'pop_filed_customs_entry must expose exactly five fields';
  end if;
  if has_table_privilege('anon','hts_rag.pop_filed_customs_entry','SELECT')
     or has_table_privilege('authenticated','hts_rag.pop_filed_customs_entry','SELECT') then
    raise exception 'pop_filed_customs_entry is browser-readable';
  end if;
  if not has_table_privilege('designflow_hts_prod_runtime','hts_rag.pop_filed_customs_entry','SELECT')
     or not has_table_privilege('designflow_hts_alsand_runtime','hts_rag.pop_filed_customs_entry','SELECT')
     or not has_table_privilege('designflow_hts_prod_worker','hts_rag.pop_filed_customs_entry','SELECT')
     or not has_table_privilege('designflow_hts_alsand_worker','hts_rag.pop_filed_customs_entry','SELECT') then
    raise exception 'HTS runtimes or workers cannot read pop_filed_customs_entry';
  end if;
  if has_table_privilege('designflow_hts_prod_runtime','plm.customs_benchmark_observation','SELECT') then
    raise exception 'HTS runtime must not read the private customs table directly';
  end if;
end $test$;
rollback;
