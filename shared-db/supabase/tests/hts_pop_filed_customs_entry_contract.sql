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
  if has_any_column_privilege('designflow_hts_prod_runtime','plm.customs_benchmark_observation','SELECT')
     or has_any_column_privilege('designflow_hts_alsand_runtime','plm.customs_benchmark_observation','SELECT')
     or has_any_column_privilege('designflow_hts_prod_worker','plm.customs_benchmark_observation','SELECT')
     or has_any_column_privilege('designflow_hts_alsand_worker','plm.customs_benchmark_observation','SELECT') then
    raise exception 'an HTS login can read columns of the private customs table';
  end if;
end $test$;

-- #7569: each HTS login reads the filing history, the private entry number is
-- never returned, the four evidence columns pass through unchanged, and an
-- excluded status stays excluded. Fixtures and memberships roll back.
grant designflow_hts_prod_runtime, designflow_hts_alsand_runtime,
  designflow_hts_prod_worker, designflow_hts_alsand_worker to postgres;

insert into plm.customs_benchmark_dataset (
  dataset_id, benchmark_name, authority_scope, source_manifest, original_intelligence,
  authority_context, source_file_count, source_byte_count, observation_count
) values (
  repeat('a', 64), 'contract-7569', 'historical_customs_evidence', '[]'::jsonb, '{}'::jsonb,
  'contract fixture', 1, 1, 2
);
insert into plm.customs_benchmark_observation (
  dataset_id, section, source_ordinal, style_number, historical_hts, evidence_status, original_record
) values
  (repeat('a', 64), 'matches', 0, 'CONTRACT-7569-A', '0000.00.0000', 'Packet-level candidate',
   '{"description":"contract fixture article","entry":"CONTRACT-ENTRY"}'::jsonb),
  (repeat('a', 64), 'matches', 1, 'CONTRACT-7569-B', '0000.00.0000', 'Contract excluded status',
   '{"description":"contract fixture article","entry":"CONTRACT-ENTRY"}'::jsonb);

do $read_as_each_login$
declare
  v_role text;
  v_rows integer;
  v_match integer;
  v_entries integer;
begin
  foreach v_role in array array['designflow_hts_prod_runtime', 'designflow_hts_alsand_runtime',
    'designflow_hts_prod_worker', 'designflow_hts_alsand_worker'] loop
    perform set_config('role', v_role, true);
    select count(*),
      count(*) filter (where style_number = 'CONTRACT-7569-A' and historical_hts = '0000.00.0000'
        and description = 'contract fixture article' and evidence_status = 'Packet-level candidate')
      into v_rows, v_match
      from hts_rag.pop_filed_customs_entry where style_number like 'CONTRACT-7569-%';
    select count(entry_number) into v_entries from hts_rag.pop_filed_customs_entry;
    perform set_config('role', 'none', true);
    if v_rows <> 1 or v_match <> 1 then
      raise exception '% did not read exactly the qualifying filing (% rows)', v_role, v_rows;
    end if;
    if v_entries <> 0 then
      raise exception '% can read % customs entry numbers', v_role, v_entries;
    end if;
  end loop;
end
$read_as_each_login$;
rollback;
