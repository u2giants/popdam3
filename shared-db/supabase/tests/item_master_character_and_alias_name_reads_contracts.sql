-- #7926: item-master reads only the name/alias column of these four tables,
-- sees every row through row security, and never writes.
begin;

do $test$
declare
  x record;
  a record;
  v_policies int;
begin
  for x in select * from (values
      ('core.character', 'name'),
      ('core.character_alias', 'alias'),
      ('core.licensor_alias', 'alias'),
      ('core.property_alias', 'alias')
    ) v(t, col)
    -- core.licensor_alias cannot be rebuilt on the empty CI database.
    where v.t <> 'core.licensor_alias' or to_regclass(v.t) is not null loop
    for a in select attname from pg_attribute
        where attrelid = x.t::regclass and attnum > 0 and not attisdropped loop
      if has_column_privilege('designflow_prod_item_master_grants', x.t, a.attname, 'SELECT') <> (a.attname = x.col) then
        raise exception 'item-master SELECT on %.% is wrong', x.t, a.attname;
      end if;
    end loop;
    if has_table_privilege('designflow_prod_item_master_grants', x.t, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
       or has_any_column_privilege('designflow_prod_item_master_grants', x.t, 'INSERT, UPDATE, REFERENCES') then
      raise exception 'item-master gained a table-wide read or a write on %', x.t;
    end if;
    select count(*) into v_policies from pg_policies
     where format('%I.%I', schemaname, tablename)::regclass = x.t::regclass
       and policyname = 'dflow_prod_item_master_read' and cmd = 'SELECT' and permissive = 'PERMISSIVE'
       and roles = array['designflow_prod_item_master_grants']::name[] and qual = 'true';
    if v_policies <> 1 then
      raise exception 'item-master read policy missing or changed on %', x.t;
    end if;
  end loop;
end
$test$;

-- The query licensingNames() runs, as the granted role: no 42501, no hidden rows.
do $query$
declare
  v_sql text := 'select count(*) from (
    select name as n from core.licensor union select name from core.property union select name from core.character
    union select alias from core.property_alias union select alias from core.character_alias';
  v_all bigint;
  v_seen bigint;
begin
  if to_regclass('core.licensor_alias') is not null then
    v_sql := v_sql || ' union select alias from core.licensor_alias';
  end if;
  v_sql := v_sql || ') q';
  execute v_sql into v_all;

  if not pg_has_role(current_user, 'designflow_prod_item_master_grants', 'SET') then
    execute format('grant designflow_prod_item_master_grants to %I with set true', current_user);
  end if;
  set local role designflow_prod_item_master_grants;
  execute v_sql into v_seen;
  reset role;

  if v_all = 0 or v_seen <> v_all then
    raise exception 'item-master sees % of % licensing names', v_seen, v_all;
  end if;
end
$query$;

rollback;
