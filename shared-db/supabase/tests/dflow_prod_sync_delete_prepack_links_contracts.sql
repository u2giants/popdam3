-- #7929: the Data Syncing runtime may delete prepack links, may not truncate the
-- table, and no other DesignFlow or API role gained a delete on it.
do $test$
declare
  t constant text := 'dflow_prod.item_prod_order_detail_associations';
  r text;
begin
  if to_regclass(t) is null or to_regrole('designflow_prod_data_sync_grants') is null then
    return;
  end if;
  if not has_table_privilege('designflow_prod_data_sync_grants', t, 'DELETE') then
    raise exception 'data sync cannot delete stale prepack links';
  end if;
  if has_table_privilege('designflow_prod_data_sync_grants', t, 'TRUNCATE') then
    raise exception 'data sync can truncate the prepack links';
  end if;
  for r in select rolname from pg_roles where rolname in
      ('designflow_prod_tracking_grants', 'designflow_prod_item_master_grants',
       'tracking_query_reader', 'ai_readonly_reader', 'anon', 'authenticated') loop
    if has_table_privilege(r, t, 'DELETE') then
      raise exception '% can delete prepack links', r;
    end if;
  end loop;
end
$test$;
