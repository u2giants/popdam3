-- #7835: merge the two other Dollar Tree customer records into "Dollar Tree".
-- Owner decision 2026-12-23: may "DOLLAR TREE MERCHANDISING" and "DOLLAR TREE
-- STORES INC CAN" be merged into "Dollar Tree" on the live system? "1) yes".
--
-- The standard merge (core.merge_customer) moves the source references, ERP
-- customer rows and aliases to the survivor, keeps each loser's name as an
-- alias, and removes the loser's customer row. The survivor keeps its name and
-- status. It is refused if either loser holds anything else (orders, assets,
-- emails, contacts or any other linked row), or if the survivor is not active.
--
-- To reverse: old_snapshot of the audit rows with action
-- 'customer_merge_saved_for_reversal' holds each removed customer row, the ids
-- of the source references and aliases it held, and its ERP customer codes.

set lock_timeout = '5s';
set statement_timeout = '60s';

do $merge$
declare
  c_survivor constant uuid := 'cbfd892d-37ac-41f5-960c-bd300d51078f';
  c_losers constant uuid[] := array[
    'fa4a2bb9-bce7-4a00-a16d-b4b18a1c1f8d',
    '06e90fa3-f820-4d0f-9884-07c8fb4ee8c8']::uuid[];
  v_operation constant uuid := gen_random_uuid();
  v_name text;
  v_status text;
  v_loser uuid;
  v_ref record;
  v_count bigint;
begin
  if not exists (select 1 from core.customer where id = any (c_losers)) then
    raise notice '#7835: this database holds neither record to merge';
    return;
  end if;

  select name, status into v_name, v_status from core.customer where id = c_survivor for update;
  if not found or v_status is distinct from 'active' then
    raise exception '#7835: the surviving Dollar Tree record is missing or not active';
  end if;

  perform 1 from core.customer where id = any (c_losers) order by id for update;
  get diagnostics v_count = row_count;
  if v_count <> 2 then
    raise exception '#7835: expected both records to merge, found %', v_count;
  end if;

  -- Only the three kinds of link listed above may hang off a loser.
  for v_ref in
    select c.conrelid::regclass as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f' and c.confrelid = 'core.customer'::regclass
       and c.conrelid <> all (array['core.company_source_ref'::regclass,
                                    'core.customer_alias'::regclass,
                                    'plm.erp_customer'::regclass])
  loop
    execute format('select count(*) from %s where %I = any ($1)', v_ref.tbl, v_ref.col)
      into v_count using c_losers;
    if v_count > 0 then
      raise exception '#7835: a record to merge has gained % row(s) in %', v_count, v_ref.tbl;
    end if;
  end loop;

  insert into app.db_data_admin_audit_event
    (operation_id, operation_item_key, entity_type, entity_id, action, old_snapshot, reason,
     merge_survivor_id, merge_loser_id, succeeded)
  select v_operation, l.id::text, 'customer', l.id, 'customer_merge_saved_for_reversal',
         jsonb_build_object(
           'customer', to_jsonb(l),
           'source_ref_ids', (select coalesce(jsonb_agg(s.id order by s.id), '[]'::jsonb)
                                from core.company_source_ref s where s.company_id = l.id),
           'aliases', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb)
                         from core.customer_alias x where x.customer_id = l.id),
           'erp_customer_codes', (select coalesce(jsonb_agg(e.customer_code order by e.customer_code), '[]'::jsonb)
                                    from plm.erp_customer e where e.customer_id = l.id)),
         '#7835: merged into Dollar Tree (owner decision 2026-12-23)',
         c_survivor, l.id, true
    from core.customer l
   where l.id = any (c_losers);

  foreach v_loser in array c_losers loop
    perform core.merge_customer(v_loser, c_survivor, true);
  end loop;

  if exists (select 1 from core.customer where id = any (c_losers))
     or not exists (select 1 from core.customer
                     where id = c_survivor and name = v_name and status::text = v_status)
     or exists (select 1
                  from app.db_data_admin_audit_event a
                  cross join jsonb_array_elements_text(a.old_snapshot -> 'source_ref_ids') r(id)
                  left join core.company_source_ref s on s.id = r.id::uuid
                 where a.operation_id = v_operation and s.company_id is distinct from c_survivor)
     or exists (select 1
                  from app.db_data_admin_audit_event a
                  cross join jsonb_array_elements_text(a.old_snapshot -> 'erp_customer_codes') r(code)
                  left join plm.erp_customer e on e.customer_code = r.code
                 where a.operation_id = v_operation and e.customer_id is distinct from c_survivor)
  then
    raise exception '#7835: the Dollar Tree merge did not end as expected';
  end if;
end
$merge$;
