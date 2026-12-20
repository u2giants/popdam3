-- #7892: tracking and item-master read only the factory-status columns, never write.
-- Asserted on the NOLOGIN grant roles (CI replay cannot rebuild every runtime membership).
do $test$
declare
  x record;
  a record;
begin
  for x in select * from (values
      ('designflow_prod_tracking_grants', 'dflow_prod.vendor', array['vendor_id', 'vendor_status', 'factory_id_fk']),
      ('designflow_prod_item_master_grants', 'dflow_prod.vendor', array['vendor_id', 'vendor_status', 'factory_id_fk']),
      ('designflow_prod_item_master_grants', 'dflow_prod."Factory"', array['id', 'factory_status'])
    ) v(g, t, cols) loop
    for a in select attname from pg_attribute
        where attrelid = x.t::regclass and attnum > 0 and not attisdropped loop
      if has_column_privilege(x.g, x.t, a.attname, 'SELECT') <> (a.attname = any (x.cols)) then
        raise exception '% SELECT on %.% is wrong', x.g, x.t, a.attname;
      end if;
    end loop;
    if has_table_privilege(x.g, x.t, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
       or has_any_column_privilege(x.g, x.t, 'INSERT, UPDATE, REFERENCES') then
      raise exception '% gained a table-wide read or a write on %', x.g, x.t;
    end if;
  end loop;
end
$test$;
