-- Contract for migration 20261225160300 (#7378, #7380): oracle_directory_reader
-- has exactly one SELECT-only policy on each of the seven order tables, and no
-- broader policy (no INSERT/UPDATE/DELETE/ALL) anywhere. Rolls back.

do $contract$
declare
  v_rel text;
  v_n int;
  v_present int := 0;
begin
  if not exists (select 1 from pg_roles where rolname = 'oracle_directory_reader') then
    raise exception 'oracle_directory_reader is missing';
  end if;

  foreach v_rel in array array[
    'coldlion.order_history_line',
    'coldlion.order_history_pick_ticket_ref',
    'coldlion.order_history_invoice_ref',
    'plm.production_order',
    'plm.production_order_line',
    'plm.prod_order_milestone_schedule',
    'plm.licensing_status'
  ] loop
    -- Same rule as the migration: a table absent on this target (some do not
    -- replay into the from-empty CI database) is skipped, not failed.
    if to_regclass(v_rel) is null then
      raise notice '% absent on this target; skipped', v_rel;
      continue;
    end if;
    v_present := v_present + 1;
    select count(*) into v_n
      from pg_policies
     where schemaname || '.' || tablename = v_rel
       and policyname = 'oracle_directory_reader_read'
       and cmd = 'SELECT'
       and permissive = 'PERMISSIVE'
       and roles = array['oracle_directory_reader']::name[]
       and qual = 'true';
    if v_n <> 1 then
      raise exception 'missing SELECT-only oracle_directory_reader_read policy on %', v_rel;
    end if;
  end loop;

  select count(*) into v_n
    from pg_policies
   where 'oracle_directory_reader' = any(roles)
     and (cmd <> 'SELECT' or policyname <> 'oracle_directory_reader_read');
  if v_n <> 0 then
    raise exception 'oracle_directory_reader has % policy(ies) broader than the SELECT-only read', v_n;
  end if;

  select count(*) into v_n
    from pg_policies where policyname = 'oracle_directory_reader_read';
  if v_n <> v_present then
    raise exception 'expected % oracle_directory_reader_read policies, found %', v_present, v_n;
  end if;
end
$contract$;
