-- #7835: merge the placeholder factory DF174 into CNJDK.
-- Owner decision 2026-12-23: are the factories coded DF174 and CNJDK the same
-- factory? "4) yes".
--
-- The standard merge (core.merge_factory) moves DF174's source reference for
-- DesignFlow factory 174 to CNJDK, so DesignFlow's quotes, samples and factory
-- login under id 174 keep resolving to one shared factory. CNJDK keeps its own
-- designflow_vendor_id (179), its name and status. DF174's row is removed.
-- No DesignFlow data changes.
--
-- To reverse: old_snapshot of the audit row with action
-- 'factory_merge_saved_for_reversal' holds both factory rows, both sets of
-- approvals, and DF174's source references and aliases.

set lock_timeout = '5s';
set statement_timeout = '60s';

do $merge$
declare
  c_survivor constant uuid := '62f9b22e-ea1a-4011-bcb4-21fbfb7134b9';
  c_loser constant uuid := '4f28548b-d124-487c-9655-068d2034465a';
  v_operation constant uuid := gen_random_uuid();
  v_before core.factory%rowtype;
  v_ref record;
  v_count bigint;
begin
  if not exists (select 1 from core.factory where id = c_loser) then
    raise notice '#7835: this database does not hold the record to merge';
    return;
  end if;

  select * into v_before from core.factory where id = c_survivor for update;
  if not found or v_before.status::text <> 'active' or v_before.designflow_vendor_id is distinct from 179 then
    raise exception '#7835: CNJDK is missing, not active, or no longer linked to DesignFlow factory 179';
  end if;
  perform 1 from core.factory where id = c_loser and designflow_vendor_id = 174 for update;
  if not found then
    raise exception '#7835: DF174 is no longer linked to DesignFlow factory 174';
  end if;

  -- DF174 may hold only its source reference and its approvals, none approved.
  for v_ref in
    select c.conrelid::regclass as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f' and c.confrelid = 'core.factory'::regclass
       and c.conrelid <> all (array['core.factory_source_ref'::regclass,
                                    'core.factory_approval'::regclass])
  loop
    execute format('select count(*) from %s where %I = $1', v_ref.tbl, v_ref.col)
      into v_count using c_loser;
    if v_count > 0 then
      raise exception '#7835: DF174 has gained % row(s) in %', v_count, v_ref.tbl;
    end if;
  end loop;
  if exists (select 1 from core.factory_approval where factory_id = c_loser and is_approved) then
    raise exception '#7835: DF174 has gained an approval';
  end if;

  insert into app.db_data_admin_audit_event
    (operation_id, entity_type, entity_id, action, old_snapshot, reason,
     merge_survivor_id, merge_loser_id, succeeded)
  select v_operation, 'factory', c_loser, 'factory_merge_saved_for_reversal',
         jsonb_build_object(
           'loser', to_jsonb(l),
           'survivor', to_jsonb(v_before),
           'loser_source_refs', (select coalesce(jsonb_agg(to_jsonb(s) - 'raw' order by s.id), '[]'::jsonb)
                                   from core.factory_source_ref s where s.factory_id = c_loser),
           'loser_approvals', (select coalesce(jsonb_agg(to_jsonb(x) order by x.program), '[]'::jsonb)
                                 from core.factory_approval x where x.factory_id = c_loser),
           'survivor_approvals', (select coalesce(jsonb_agg(to_jsonb(x) order by x.program), '[]'::jsonb)
                                    from core.factory_approval x where x.factory_id = c_survivor)),
         '#7835: DF174 merged into CNJDK (owner decision 2026-12-23)',
         c_survivor, c_loser, true
    from core.factory l
   where l.id = c_loser;

  perform core.merge_factory(c_loser, c_survivor, true);

  if exists (select 1 from core.factory where id = c_loser)
     or not exists (select 1 from core.factory f
                     where f.id = c_survivor and f.name = v_before.name and f.status = v_before.status
                       and f.designflow_vendor_id = 179)
     or (select count(*) from core.factory_source_ref s
          where s.factory_id = c_survivor and s.source_system = 'designflow_plm'
            and s.source_table = 'Factory' and s.source_id in ('174', '179')) <> 2
  then
    raise exception '#7835: the factory merge did not end as expected';
  end if;
end
$merge$;
