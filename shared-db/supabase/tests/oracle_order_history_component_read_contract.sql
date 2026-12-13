-- Contract for migration 20261225172446 (#7661): oracle_directory_reader has
-- SELECT, no write, and exactly one SELECT-only policy on the two the
-- Coldlion order-line component table. Tables absent on this target are skipped.

do $contract$
declare
  v_rel text;
  v_total int;
  v_matching int;
begin
  if not exists (select 1 from pg_roles where rolname = 'oracle_directory_reader') then
    raise exception 'oracle_directory_reader is missing';
  end if;
  foreach v_rel in array array['coldlion.order_history_component'] loop
    if to_regclass(v_rel) is null then
      raise notice '% absent on this target; skipped', v_rel;
      continue;
    end if;
    if not has_table_privilege('oracle_directory_reader', v_rel, 'SELECT') then
      raise exception 'oracle_directory_reader lacks SELECT on %', v_rel;
    end if;
    if has_table_privilege('oracle_directory_reader', v_rel, 'INSERT,UPDATE,DELETE') then
      raise exception 'oracle_directory_reader can write %', v_rel;
    end if;
    select count(*), count(*) filter (
             where p.policyname = 'oracle_directory_reader_read'
               and p.cmd = 'SELECT'
               and p.permissive = 'PERMISSIVE'
               and p.roles = array['oracle_directory_reader']::name[]
               and p.qual = 'true'
           )
      into v_total, v_matching
      from pg_policies p
     where p.schemaname = split_part(v_rel, '.', 1)
       and p.tablename = replace(split_part(v_rel, '.', 2), '"', '')
       and 'oracle_directory_reader' = any(p.roles);
    if v_total <> 1 or v_matching <> 1 then
      raise exception 'expected exactly one unrestricted SELECT policy for oracle_directory_reader on %', v_rel;
    end if;
  end loop;
end
$contract$;
