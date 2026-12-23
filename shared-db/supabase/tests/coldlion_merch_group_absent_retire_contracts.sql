-- Rollback-only contracts for #7835 slice 1: a value absent from a complete
-- ColdLion pull is switched off in core.merch_group when no item carries it.
-- All rows below are synthetic.
begin;

do $contract$
declare
  p text := 'Z' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  v_run1 uuid;
  v_run2 uuid;
  v_run3 uuid;
  v_empty uuid;
  v_r jsonb;
  v_item uuid;
  v_hdr_twin int;
  v_case record;
  v_off text;
begin
  -- Isolate the fixtures from any seeded value.
  update core.merch_group set metadata = metadata || '{"active":"N"}' where level = 4;

  insert into coldlion.sync_run (endpoint, company_code, request_params, status, requested_by, started_at, finished_at, http_status)
  values ('/merchGroupDetails', 'EDGEHOME', '{"fullSnapshot":true,"requests":[{"companyCode":"EDGEHOME"}]}',
          'succeeded', '7835-contract', now() - interval '2 hours', now() - interval '2 hours', 200)
  returning id into v_run1;

  insert into coldlion.sync_run (endpoint, company_code, status, requested_by, started_at, finished_at, rows_fetched)
  values ('/items', 'EDGEHOME', 'succeeded', '7835-contract', now() - interval '1 day', now() - interval '1 day', 1000000),
         ('/items', 'EDGEHOME', 'succeeded', '7835-contract', now() - interval '2 hours', now() - interval '2 hours', 1000000);

  insert into coldlion.merch_group_header (company_code, division_code, mg_type_code, mg_type_desc, run_id, fetched_at, source_hash, first_seen_at, last_seen_at)
  select 'EDGEHOME', d, t, 'Contract', v_run1, now(), repeat('a', 64), now(), now()
  from unnest(array['CW001', 'EH001', 'SP001']) d cross join unnest(array['02', '03', '05', '06', '97']) t
  on conflict do nothing;

  -- First complete pull: CW001/02 has 100 values plus the ones that will later
  -- disappear; EH001/03 has 13; CW001/97 has 430; SP001 has one.
  insert into coldlion.merch_group_detail (company_code, division_code, mg_type_code, mg_code, mg_category, mg_desc, active, run_id, fetched_at, source_hash, first_seen_at, last_seen_at)
  select 'EDGEHOME', c.d, c.t, p || c.stem || n, 'Wall', 'fixture', 'Y', v_run1, now() - interval '2 hours', repeat('b', 64), now() - interval '2 hours', now() - interval '2 hours'
  from (values ('CW001', '02', 'P', 100), ('EH001', '03', 'E', 13), ('CW001', '97', 'M', 430), ('SP001', '02', 'S', 1), ('CW001', '05', 'L', 20), ('CW001', '06', 'R', 20)) c(d, t, stem, k)
  cross join lateral generate_series(1, c.k) n;
  insert into coldlion.merch_group_detail (company_code, division_code, mg_type_code, mg_code, mg_category, mg_desc, active, run_id, fetched_at, source_hash, first_seen_at, last_seen_at)
  select 'EDGEHOME', 'CW001', '02', p || s, 'Wall', 'fixture', 'Y', v_run1, now() - interval '2 hours', repeat('c', 64), now() - interval '2 hours', now() - interval '2 hours'
  from unnest(array['UNUSED', 'LINKED', 'DFITEM', 'DFON', 'CLCAT', 'CARRIED', 'OTHCAT']) s;
  update coldlion.sync_run set rows_unchanged = (select count(*) from coldlion.merch_group_detail where run_id = v_run1) where id = v_run1;
  perform plm.sync_core_merch_group_from_coldlion(true);

  -- Items and DesignFlow links that carry some of the values.
  insert into plm.item default values returning id into v_item;
  insert into plm.item_merch_group (item_id, slot_number, merch_group_id, resolution)
  select v_item, 2, id, 'resolved' from core.merch_group
  where metadata->>'source_identity' = 'L4|EDGEHOME|CW001|02|Wall|' || p || 'LINKED';

  insert into dflow_prod."merchGroup" (mg_code, "mgTypeCode", "mgCategory", "divisionCode_fk", "companyCode_fk", is_active)
  values (p || 'DFITEM', '02', 'Wall', 'CW001', 'EDGEHOME', false) returning mg_id into v_hdr_twin;
  insert into dflow_prod."itemHeader" (div_code, udf_merchgroup02_id, udf_merchgroup02) values ('CW001', v_hdr_twin, p || 'DFITEM');
  insert into dflow_prod."merchGroup" (mg_code, "mgTypeCode", "mgCategory", "divisionCode_fk", "companyCode_fk", is_active)
  values (p || 'DFON', '02', 'Wall', 'CW001', 'EDGEHOME', true);

  insert into coldlion.item_header (company_code, division_code, item_no, mg_category, run_id, fetched_at, source_hash, first_seen_at, last_seen_at)
  values ('EDGEHOME', 'CW001', p || 'IT1', 'Wall', v_run1, now(), repeat('d', 64), now(), now()),
         ('EDGEHOME', 'CW001', p || 'IT2', 'Tabletop', v_run1, now(), repeat('d', 64), now(), now());
  insert into coldlion.item_merch_group (company_code, division_code, item_no, slot_no, mg_code, run_id, fetched_at, source_hash, first_seen_at, last_seen_at)
  values ('EDGEHOME', 'CW001', p || 'IT1', 2, p || 'CLCAT', v_run1, now(), repeat('e', 64), now(), now()),
         ('EDGEHOME', 'CW001', p || 'IT2', 2, p || 'OTHCAT', v_run1, now(), repeat('e', 64), now(), now());
  insert into dflow_prod."itemHeader" (div_code, udf_merchgroup02) values ('CW001', p || 'CARRIED');

  -- Second pull: the seven CW001/02 values, 3 of 13 EH001/03 values (a short
  -- division) and 30 of 430 CW001/97 values are gone. OTHCAT is still there
  -- under another category.
  insert into coldlion.sync_run (endpoint, company_code, request_params, status, requested_by, started_at, finished_at, http_status)
  values ('/merchGroupDetails', 'EDGEHOME', '{"fullSnapshot":true,"requests":[{"companyCode":"EDGEHOME"}]}',
          'succeeded', '7835-contract', now() - interval '1 hour', now() - interval '1 hour', 200)
  returning id into v_run2;
  update coldlion.merch_group_detail d
     set run_id = v_run2, last_seen_at = now() - interval '1 hour'
   where d.run_id = v_run1
     and d.mg_code like p || '%'
     and d.mg_code not in (p || 'UNUSED', p || 'LINKED', p || 'DFITEM', p || 'DFON', p || 'CLCAT', p || 'CARRIED', p || 'OTHCAT')
     and d.mg_code not in (p || 'E1', p || 'E2', p || 'E3', p || 'L1', p || 'R1')
     and d.mg_code !~ ('^' || p || 'M([1-9]|[12][0-9]|30)$');
  insert into coldlion.merch_group_detail (company_code, division_code, mg_type_code, mg_code, mg_category, mg_desc, active, run_id, fetched_at, source_hash, first_seen_at, last_seen_at)
  values ('EDGEHOME', 'CW001', '02', p || 'OTHCAT', 'Tabletop', 'fixture', 'Y', v_run2, now() - interval '1 hour', repeat('f', 64), now() - interval '1 hour', now() - interval '1 hour');
  update coldlion.sync_run set rows_unchanged = (select count(*) from coldlion.merch_group_detail where run_id = v_run2) where id = v_run2;

  -- A: more than 25 candidates changes nothing.
  v_r := plm.sync_core_merch_group_from_coldlion(true);
  if v_r->>'complete_pull' is distinct from 'true' or v_r->>'would_retire' is distinct from '32'
     or v_r->>'retired' is distinct from '0' or v_r->>'retire_held' is distinct from 'true' then
    raise exception 'A: the more-than-25 brake failed: %', v_r - 'retire_keys' - 'kept';
  end if;
  -- The held values are reported once, however often the run repeats.
  perform plm.sync_core_merch_group_from_coldlion(true);
  if (select count(*) from plm.taxonomy_sync_alert
      where source_name = 'coldlion_core_merch_group_sync' and jsonb_array_length(payload->'codes') = 35) is distinct from 1 then
    raise exception 'A: the held values were not reported exactly once';
  end if;
  update core.merch_group set metadata = metadata || '{"active":"N"}'
  where metadata->>'source_identity' like 'L4|EDGEHOME|CW001|97|%';

  -- B: proof of a complete pull. Each broken proof retires nothing.
  for v_case in
    select * from (values
      ('failed run', 'status = ''failed'', error_message = ''contract'''),
      ('filtered request', 'request_params = jsonb_set(request_params, ''{requests,0,active}'', ''"Y"'')'),
      ('not a full snapshot', 'request_params = request_params - ''fullSnapshot'''),
      ('row count mismatch', 'rows_unchanged = rows_unchanged + 1'),
      ('stale run', 'started_at = started_at - interval ''48 hours'', finished_at = finished_at - interval ''48 hours'''),
      ('bad http status', 'http_status = 500')
    ) c(name, change)
  loop
    begin
      -- every merch-group run ages together, so the newest one stays newest
      execute format('update coldlion.sync_run set %s where id = %L or (%L = ''stale run'' and id = %L)',
                     v_case.change, v_run2, v_case.name, v_run1);
      v_r := plm.sync_core_merch_group_from_coldlion(true);
      if v_r->>'complete_pull' is distinct from 'false' or v_r->>'retired' is distinct from '0' then
        raise exception 'B: % still counted as a complete pull: %', v_case.name, v_r - 'retire_keys' - 'kept';
      end if;
      raise exception 'B_UNDO';
    exception when others then
      if sqlerrm <> 'B_UNDO' then raise; end if;
    end;
  end loop;

  -- B2: a short item list cannot prove that a value is carried by nothing.
  begin
    insert into coldlion.sync_run (endpoint, company_code, status, requested_by, started_at, finished_at, rows_fetched)
    values ('/items', 'EDGEHOME', 'succeeded', '7835-contract', now(), now(), 800000);
    v_r := plm.sync_core_merch_group_from_coldlion(true);
    if v_r->>'complete_pull' is distinct from 'false' or v_r->>'retired' is distinct from '0' then
      raise exception 'B2: a short item list still counted as complete: %', v_r - 'retire_keys' - 'kept';
    end if;
    raise exception 'B2_UNDO';
  exception when others then
    if sqlerrm <> 'B2_UNDO' then raise; end if;
  end;

  -- C: a newer empty pull changes nothing.
  begin
    insert into coldlion.sync_run (endpoint, company_code, request_params, status, requested_by, started_at, finished_at, http_status)
    values ('/merchGroupDetails', 'EDGEHOME', '{"fullSnapshot":true,"requests":[{"companyCode":"EDGEHOME"}]}',
            'succeeded', '7835-contract', now(), now(), 200) returning id into v_empty;
    v_r := plm.sync_core_merch_group_from_coldlion(true);
    if v_r->>'complete_pull' is distinct from 'false' or v_r->>'retired' is distinct from '0' then
      raise exception 'C: an empty pull counted as complete: %', v_r - 'retire_keys' - 'kept';
    end if;
    raise exception 'C_UNDO';
  exception when others then
    if sqlerrm <> 'C_UNDO' then raise; end if;
  end;

  -- D: dry run reports and writes nothing; the short EH001/03 division is skipped.
  v_r := plm.sync_core_merch_group_from_coldlion(false);
  if v_r->>'would_retire' is distinct from '2' or v_r->>'retired' is distinct from '0' or v_r->>'skipped_short_cells' is distinct from '1'
     or coalesce(v_r->'retire_keys' ? ('CW001/02/Wall/' || p || 'UNUSED'), false) is false
     or coalesce(v_r->'retire_keys' ? ('CW001/02/Wall/' || p || 'OTHCAT'), false) is false
     or exists (select 1 from core.merch_group where metadata->>'retired_reason' is not null and metadata->>'source_identity' like '%' || p || '%') then
    raise exception 'D: dry run wrong: %', v_r;
  end if;

  -- E: apply switches off only what no item carries.
  v_r := plm.sync_core_merch_group_from_coldlion(true);
  select string_agg(split_part(metadata->>'source_identity', '|', 6), ',' order by split_part(metadata->>'source_identity', '|', 6))
    into v_off
  from core.merch_group
  where metadata->>'retired_reason' = 'absent_from_coldlion' and metadata->>'source_identity' like '%' || p || '%';
  if v_r->>'retired' is distinct from '2' or v_off is distinct from p || 'OTHCAT,' || p || 'UNUSED'
     or exists (select 1 from core.merch_group
                where metadata->>'source_identity' in (
                        select 'L4|EDGEHOME|CW001|02|Wall|' || p || s from unnest(array['LINKED', 'DFITEM', 'DFON', 'CLCAT', 'CARRIED']) s)
                  and metadata->>'active' <> 'Y')
     or exists (select 1 from core.merch_group where metadata->>'source_identity' like 'L4|EDGEHOME|EH001|03|Wall|' || p || 'E%' and metadata->>'active' <> 'Y') then
    raise exception 'E: wrong values switched off (%): %', v_off, v_r;
  end if;
  if (select count(*) from jsonb_array_elements(v_r->'kept') k where k->>'key' like '%' || p || '%') <> 5 then
    raise exception 'E: kept list wrong: %', v_r->'kept';
  end if;

  -- F: a second run does not flap, although the old rows are under 3 days old.
  v_r := plm.sync_core_merch_group_from_coldlion(true);
  if v_r->>'retired' is distinct from '0' or v_r->>'updated_l4' is distinct from '0' then
    raise exception 'F: second run changed rows again: %', v_r - 'retire_keys' - 'kept';
  end if;
  if (select count(*) from plm.taxonomy_sync_alert
      where source_name = 'coldlion_core_merch_group_sync' and jsonb_array_length(payload->'codes') = 3) is distinct from 1 then
    raise exception 'F: the short division was not reported exactly once';
  end if;
  -- MG05/MG06 (licensor, property) are never switched off by this step.
  if (select count(*) from core.merch_group
      where metadata->>'source_identity' in ('L4|EDGEHOME|CW001|05|Wall|' || p || 'L1', 'L4|EDGEHOME|CW001|06|Wall|' || p || 'R1')
        and metadata->>'active' = 'Y') is distinct from 2 then
    raise exception 'F: an MG05/MG06 value was switched off';
  end if;

  -- G: the value comes back with ColdLion's own flag and loses the retirement mark.
  insert into coldlion.sync_run (endpoint, company_code, request_params, status, requested_by, started_at, finished_at, http_status)
  values ('/merchGroupDetails', 'EDGEHOME', '{"fullSnapshot":true,"requests":[{"companyCode":"EDGEHOME"}]}',
          'succeeded', '7835-contract', now(), now(), 200) returning id into v_run3;
  update coldlion.merch_group_detail set run_id = v_run3, last_seen_at = now()
  where (run_id = v_run2 and mg_code like p || '%') or (mg_code = p || 'UNUSED' and mg_category = 'Wall');
  update coldlion.sync_run set rows_unchanged = (select count(*) from coldlion.merch_group_detail where run_id = v_run3) where id = v_run3;
  perform plm.sync_core_merch_group_from_coldlion(true);
  if not exists (select 1 from core.merch_group
                 where metadata->>'source_identity' = 'L4|EDGEHOME|CW001|02|Wall|' || p || 'UNUSED'
                   and metadata->>'active' = 'Y' and not metadata ? 'retired_reason') then
    raise exception 'G: a returning value did not come back';
  end if;
end
$contract$;

rollback;
