-- Contract for the DesignFlow packaging-list read (#4253): the live backend role
-- reads name and status of core.packaging_type, nothing else, and writes nothing.
do $contract$
declare
  v_got text;
begin
  select string_agg(a.attname, ',' order by a.attname) into v_got
    from pg_attribute a
   where a.attrelid = 'core.packaging_type'::regclass and a.attnum > 0 and not a.attisdropped
     and has_column_privilege('designflow_prod_backend_grants', a.attrelid, a.attnum, 'SELECT');
  if v_got is distinct from 'name,status' then
    raise exception 'designflow_prod_backend_grants reads the wrong columns of core.packaging_type: %', v_got;
  end if;
  if has_table_privilege('designflow_prod_backend_grants', 'core.packaging_type', 'INSERT,UPDATE,DELETE,TRUNCATE')
     or has_any_column_privilege('designflow_prod_backend_grants', 'core.packaging_type', 'INSERT,UPDATE') then
    raise exception 'designflow_prod_backend_grants can write core.packaging_type';
  end if;
  if (select count(*) from pg_policies
       where schemaname = 'core' and tablename = 'packaging_type'
         and 'designflow_prod_backend_grants' = any(roles)
         and policyname = 'dflow_prod_backend_read' and cmd = 'SELECT' and qual = 'true') <> 1 then
    raise exception 'the read policy for designflow_prod_backend_grants is missing on core.packaging_type';
  end if;
  if not has_schema_privilege('designflow_prod_backend_runtime', 'core', 'USAGE')
     or not has_column_privilege('designflow_prod_backend_runtime', 'core.packaging_type', 'name', 'SELECT') then
    raise exception 'designflow_prod_backend_runtime does not inherit the packaging read';
  end if;
end
$contract$;
