-- #7835: merge the duplicate factory CNXFA into CNHFU, and finish EHT8RCASU01's
-- move to Generic on its item link (#8099).
-- Owner decisions 2026-12-23: "if they all say 'Xianju Fenda' then they're all
-- the same." and, to merging CNXFA into CNHFU and deleting CNXFA's record,
-- "Q27: Yes, merge and delete."
--
-- The standard merge (core.merge_factory) moves CNXFA's ColdLion source reference
-- to CNHFU, so a returning CNXFA vendor row resolves to CNHFU and is not re-added.
-- CNHFU keeps its name, code and status. CNXFA's row is removed.
--
-- Reissue of 20261226163804, which preview refused before any write: preview still holds
-- CNXFA's ColdLion vendor row, and the merge moves that row to CNHFU.
--
-- To reverse: old_snapshot of the audit row with action
-- 'factory_merge_saved_for_reversal' holds both factory rows, both sets of
-- approvals and aliases, and CNXFA's source references and ColdLion vendor codes.

set lock_timeout = '5s';
set statement_timeout = '60s';

do $merge$
declare
  c_survivor constant uuid := 'b54045ad-7359-4334-b23e-a36c502b70c8';
  c_loser constant uuid := 'f818fc55-d7bd-46c5-ac4a-789a2b0887fc';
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
  if not found or v_before.status::text <> 'active' or v_before.code is distinct from 'CNHFU' then
    raise exception '#7835: CNHFU is missing, not active, or has another code';
  end if;
  perform 1 from core.factory where id = c_loser and code = 'CNXFA' and designflow_vendor_id is null for update;
  if not found then
    raise exception '#7835: CNXFA has another code or has gained a DesignFlow factory';
  end if;

  -- CNXFA may hold only its ColdLion records, aliases and approvals, none approved.
  for v_ref in
    select c.conrelid::regclass as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f' and c.confrelid = 'core.factory'::regclass
       and c.conrelid <> all (array['core.factory_source_ref'::regclass,
                                    'core.factory_alias'::regclass,
                                    'plm.erp_vendor'::regclass,
                                    'core.factory_approval'::regclass])
  loop
    execute format('select count(*) from %s where %I = $1', v_ref.tbl, v_ref.col)
      into v_count using c_loser;
    if v_count > 0 then
      raise exception '#7835: CNXFA has gained % row(s) in %', v_count, v_ref.tbl;
    end if;
  end loop;
  if exists (select 1 from core.factory_approval where factory_id = c_loser and is_approved) then
    raise exception '#7835: CNXFA has gained an approval';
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
           'aliases', (select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb)
                         from core.factory_alias a where a.factory_id in (c_loser, c_survivor)),
           'loser_erp_vendor_codes', (select coalesce(jsonb_agg(e.vendor_code order by e.vendor_code), '[]'::jsonb)
                                        from plm.erp_vendor e where e.factory_id = c_loser),
           'loser_approvals', (select coalesce(jsonb_agg(to_jsonb(x) order by x.program), '[]'::jsonb)
                                 from core.factory_approval x where x.factory_id = c_loser),
           'survivor_approvals', (select coalesce(jsonb_agg(to_jsonb(x) order by x.program), '[]'::jsonb)
                                    from core.factory_approval x where x.factory_id = c_survivor)),
         '#7835: CNXFA merged into CNHFU (owner decision 2026-12-23)',
         c_survivor, c_loser, true
    from core.factory l
   where l.id = c_loser;

  perform core.merge_factory(c_loser, c_survivor, true);

  if exists (select 1 from core.factory where id = c_loser)
     or not exists (select 1 from core.factory f
                     where f.id = c_survivor and f.name = v_before.name and f.status = v_before.status
                       and f.code = 'CNHFU')
     or (select count(*) from core.factory_source_ref s
          where s.factory_id = c_survivor and s.source_system = 'coldlion'
            and s.source_table = 'vendors' and s.source_id in ('CNXFA', 'CNHFU')) <> 2
  then
    raise exception '#7835: the factory merge did not end as expected';
  end if;
end
$merge$;

-- #8099: the tracker row moved to Generic in 20261226160319. Its item link copies
-- the tab only when a refresh runs, so copy it now. The linked item is unchanged.
update plm.style_tracker_item_bridge b
   set tracker_type = t.tracker_type,
       source_sheet = t.source_sheet,
       source_row_number = t.source_row_number
  from public.style_tracker_rows t
 where t.id = b.style_tracker_row_id
   and t.id = '8186bafc-5613-4877-8d04-71b7186cd8de'
   and t.sku = 'EHT8RCASU01'
   and t.tracker_type = 'generic'
   and b.tracker_type = 'licensed';
