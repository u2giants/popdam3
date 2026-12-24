-- Contract (popcre/designflow-backend#845): the live backend role can read id,
-- itemheader_id_fk and attachments of dflow_prod."licensingStatus", writes only
-- attachments, and cannot add or remove entries. Its other reads on this table
-- belong to 20261225120302 and are not asserted here.
do $contract$
declare
  v_write text;
begin
  select string_agg(a.attname, ',' order by a.attname) into v_write
    from pg_attribute a
   where a.attrelid = 'dflow_prod."licensingStatus"'::regclass and a.attnum > 0 and not a.attisdropped
     and has_column_privilege('designflow_prod_backend_grants', a.attrelid, a.attnum, 'UPDATE');
  if not (has_column_privilege('designflow_prod_backend_grants', 'dflow_prod."licensingStatus"', 'id', 'SELECT')
      and has_column_privilege('designflow_prod_backend_grants', 'dflow_prod."licensingStatus"', 'itemheader_id_fk', 'SELECT')
      and has_column_privilege('designflow_prod_backend_grants', 'dflow_prod."licensingStatus"', 'attachments', 'SELECT')) then
    raise exception 'designflow_prod_backend_grants cannot read the licensing feedback files';
  end if;
  if v_write is distinct from 'attachments' then
    raise exception 'designflow_prod_backend_grants writes the wrong columns of licensingStatus: %', v_write;
  end if;
  if has_table_privilege('designflow_prod_backend_grants', 'dflow_prod."licensingStatus"', 'INSERT,DELETE,TRUNCATE')
     or has_any_column_privilege('designflow_prod_backend_grants', 'dflow_prod."licensingStatus"', 'INSERT') then
    raise exception 'designflow_prod_backend_grants can add or remove licensing feedback entries';
  end if;
  if not has_column_privilege('designflow_prod_backend_runtime', 'dflow_prod."licensingStatus"', 'attachments', 'UPDATE') then
    raise exception 'designflow_prod_backend_runtime does not inherit the licensing feedback access';
  end if;
end
$contract$;
