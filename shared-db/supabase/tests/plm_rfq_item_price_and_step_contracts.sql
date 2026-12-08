-- #4709 contracts: plm.rfq_item_price and plm.rfq_step. Synthetic rows only; CI wraps in begin/rollback.
do $$
declare
  t text;
begin
  foreach t in array array['plm.rfq_item_price', 'plm.rfq_step'] loop
    if to_regclass(t) is null then
      raise exception '% missing', t;
    end if;
    if not (select relrowsecurity from pg_class where oid = t::regclass) then
      raise exception 'RLS must be enabled on %', t;
    end if;
    if has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select') then
      raise exception 'browser roles must not read %', t;
    end if;
  end loop;

  if not exists (select 1 from pg_constraint where conrelid = 'plm.rfq_item_price'::regclass
                 and contype = 'f' and confrelid = 'plm.rfq_item'::regclass) then
    raise exception 'FK plm.rfq_item_price -> plm.rfq_item missing';
  end if;
  if (select count(*) from information_schema.columns where table_schema = 'plm'
      and table_name = 'rfq_item_price' and data_type = 'numeric') <> 9 then
    raise exception 'rfq_item_price must carry nine numeric price measures';
  end if;

  insert into plm.rfq_step (title, source_id) values ('zztest step', 'zztest-1');
  begin
    insert into plm.rfq_step (title, source_id) values ('zztest step 2', 'zztest-1');
    raise exception 'duplicate step source accepted';
  exception when unique_violation then null;
  end;

  insert into plm.rfq_item_price (scenario, basis, sell_price, source_values, source_rfq_item_id)
  values ('gen', 'fob', 12.5, '{"sellprice":"12.5"}', 'zztest-1');
  begin
    insert into plm.rfq_item_price (scenario, basis, source_rfq_item_id) values ('gen', 'fob', 'zztest-1');
    raise exception 'duplicate price row accepted';
  exception when unique_violation then null;
  end;
  begin
    insert into plm.rfq_item_price (scenario, basis, source_rfq_item_id) values ('xyz', 'fob', 'zztest-2');
    raise exception 'unknown scenario accepted';
  exception when check_violation then null;
  end;
  begin
    insert into plm.rfq_item_price (scenario, basis, source_rfq_item_id) values ('lic', 'cif', 'zztest-3');
    raise exception 'unknown basis accepted';
  exception when check_violation then null;
  end;
  begin
    insert into plm.rfq_item_price (rfq_item_id, scenario, basis, source_rfq_item_id)
    values (gen_random_uuid(), 'lic', 'fob', 'zztest-4');
    raise exception 'orphan rfq item accepted';
  exception when foreign_key_violation then null;
  end;
end
$$;
