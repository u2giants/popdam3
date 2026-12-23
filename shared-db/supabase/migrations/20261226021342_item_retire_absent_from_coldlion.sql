-- #7835 slice 2b: an item ColdLion deleted is made inactive, never deleted
-- (owner ruling 2026-12-22). The item loader calls this after a successful
-- import, in the same transaction.
--
-- An item is made inactive only when all of these hold:
--   * it was seen in a ColdLion read before (never an item still waiting for
--     its SKU, a reference number or a DesignFlow-only entry);
--   * two complete item-list reads, 4 to 48 hours apart, both miss it;
--   * the daily master read of the item list (coldlion.item_header) has not seen
--     it for 48 hours;
--   * the item-detail read of the last 48 hours did not return it either. That
--     loader does not land a detail row without a list row; it names it on its
--     run (request_params ->> 'orphanedWithoutItemHeader').
-- More than 50 at once: none, with an alert that repeats daily. EP001 is out of
-- scope. If ColdLion lists the item again, the import writes ColdLion's own
-- status back. Open work never stops it; it is counted and reported.
-- p_enabled false only records what it sees: nothing is switched off or alerted.
-- Held item: VSZ66NBNX01 waits for an answer from Carlos (owner, 2026-12-22) and
-- must stay as it is, so it is never switched off here. Release it with a new
-- migration once the question is answered.

set lock_timeout = '5s';
set statement_timeout = '60s';

alter table plm.item add column if not exists coldlion_missing_since timestamptz;

comment on column plm.item.coldlion_missing_since is
  'When a complete ColdLion item list first missed this item; null while ColdLion lists it.';

create or replace function plm.retire_coldlion_absent_items(
  p_sweep_id uuid, p_total_elements integer, p_complete boolean, p_enabled boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  c_limit constant integer := 50;
  c_source constant text := 'coldlion_item_retirement';
  -- Never switched off while an open question covers them (see the header).
  c_held constant text[] := array['EDGEHOME|CW001|VSZ66NBNX01'];
  v_listed integer;
  v_detail integer;
  v_judged boolean;
  v_previous timestamptz;
  v_ids uuid[];
  v_count integer;
  v_open jsonb;
begin
  select count(*) into v_listed from plm.item_import;
  select count(*) into v_detail from coldlion.item_header where last_seen_at > now() - interval '48 hours';
  -- Judged only when the list is exactly as long as ColdLion says it is and the
  -- second read is current.
  v_judged := coalesce(p_complete, false) and v_listed > 0
    and p_total_elements is not distinct from v_listed
    and v_detail >= 0.8 * v_listed;

  select max(r.started_at) into v_previous
    from ingest.sync_run r
   where r.source_system = 'coldlion' and r.source_name = 'item_taxonomy_resolver'
     and r.id <> p_sweep_id and r.metadata ->> 'absence_judged' = 'true';

  update ingest.sync_run
     set metadata = coalesce(metadata, '{}'::jsonb)
           || jsonb_build_object('absence_judged', v_judged, 'total_elements', p_total_elements)
   where id = p_sweep_id;

  if not v_judged then
    if p_enabled
       and exists (select 1 from ingest.sync_run r
                    where r.source_name = 'item_taxonomy_resolver' and r.metadata ? 'absence_judged'
                      and r.started_at < now() - interval '72 hours')
       and not exists (select 1 from ingest.sync_run r
                        where r.source_name = 'item_taxonomy_resolver' and r.metadata ->> 'absence_judged' = 'true'
                          and r.started_at > now() - interval '72 hours')
       and not exists (select 1 from plm.taxonomy_sync_alert a
                        where a.source_name = c_source and a.payload ->> 'reason' = 'no_complete_read'
                          and a.fired_at > now() - interval '24 hours') then
      perform plm.record_taxonomy_sync_alert(
        'warning', c_source,
        'no_complete_read: no complete ColdLion item list for 72 hours, so deleted items are not being made inactive',
        null, null, (now() at time zone 'utc')::date, false,
        jsonb_build_object('reason', 'no_complete_read', 'human_response_owner', 'Albert Hazan',
          'first_response', 'Check the ColdLion item sweep and item-detail sweep runs.'));
    end if;
    return jsonb_build_object('judged', false);
  end if;

  -- A gap over 48 hours between complete reads starts the two-read count again.
  -- A listed item is never marked.
  update plm.item i set coldlion_missing_since = null
   where i.source_system = 'coldlion' and i.coldlion_missing_since is not null
     and (v_previous is null or v_previous < now() - interval '48 hours'
          or exists (select 1 from plm.item_import s
                      where s.company_code || '|' || s.division_code || '|' || s.item_no = i.source_id));

  select array_agg(i.id order by i.id) into v_ids
    from plm.item i
   where i.source_system = 'coldlion'
     and i.coldlion_missing_since <= now() - interval '4 hours'
     and split_part(i.source_id, '|', 2) <> 'EP001'
     and i.source_id <> all (c_held)
     and coalesce(lower(btrim(i.status)), '') <> 'inactive'
     and not exists (select 1 from coldlion.item_header h
                      where h.company_code = split_part(i.source_id, '|', 1)
                        and h.division_code = split_part(i.source_id, '|', 2)
                        and h.item_no = split_part(i.source_id, '|', 3)
                        and h.last_seen_at > now() - interval '48 hours')
     and not exists (select 1
                       from coldlion.sync_run dr,
                            jsonb_array_elements(coalesce(dr.request_params -> 'orphanedWithoutItemHeader', '[]'::jsonb)) o
                      where dr.started_at > now() - interval '48 hours'
                        and dr.company_code = split_part(i.source_id, '|', 1)
                        and o ->> 'divisionCode' = split_part(i.source_id, '|', 2)
                        and o ->> 'itemNo' = split_part(i.source_id, '|', 3))
     -- Proof it was once in ColdLion.
     and (exists (select 1 from ingest.raw_record rr
                   where rr.source_system = 'coldlion' and rr.source_table = 'items' and rr.source_id = i.source_id)
          or exists (select 1 from coldlion.item_header h
                      where h.company_code = split_part(i.source_id, '|', 1)
                        and h.division_code = split_part(i.source_id, '|', 2)
                        and h.item_no = split_part(i.source_id, '|', 3)));
  v_count := coalesce(cardinality(v_ids), 0);

  update plm.item i set coldlion_missing_since = now()
   where i.source_system = 'coldlion' and i.coldlion_missing_since is null
     and not exists (select 1 from plm.item_import s
                      where s.company_code || '|' || s.division_code || '|' || s.item_no = i.source_id);

  if not p_enabled or v_count = 0 then
    return jsonb_build_object('judged', true, 'enabled', p_enabled, 'candidates', v_count, 'retired', 0);
  end if;

  if v_count > c_limit then
    if not exists (select 1 from plm.taxonomy_sync_alert a
                    where a.source_name = c_source and a.payload ->> 'reason' = 'retire_limit'
                      and a.fired_at > now() - interval '24 hours') then
      perform plm.record_taxonomy_sync_alert(
        'warning', c_source,
        'retire_limit: ' || v_count || ' items ColdLion no longer lists are still active; more than ' || c_limit
          || ' at once, so none was made inactive',
        null, null, (now() at time zone 'utc')::date, false,
        jsonb_build_object('reason', 'retire_limit', 'count', v_count, 'human_response_owner', 'Albert Hazan',
          'first_response', 'Review the list and retire it with a one-off change; do not raise the limit.'));
    end if;
    return jsonb_build_object('judged', true, 'enabled', true, 'candidates', v_count, 'retired', 0);
  end if;

  -- Linked work per item, reported beside the retirement.
  with work as (
    select i.id, i.item_number, i.status,
           (select count(*) from plm.production_order_line l where l.item_id = i.id) as order_lines,
           (select count(*) from plm.rfq_item q where q.item_id = i.id)
             + (select count(*) from plm.designflow_item d
                  join dflow_prod."RFQItem" q on q."rfqItem_source_item_id"::text = d.legacy_item_id::text
                 where d.canonical_item_id = i.id) as quotes,
           (select count(*) from plm.designflow_item d
              join dflow_prod.sample s on s.item_id_fk = d.legacy_item_id
             where d.canonical_item_id = i.id) as samples,
           (select count(*) from plm.licensing_status ls
             where ls.item_id = i.id
                or ls.designflow_item_id in (select d.legacy_item_id from plm.designflow_item d
                                              where d.canonical_item_id = i.id)) as licensing_steps
      from plm.item i
     where i.id = any (v_ids))
  select jsonb_agg(to_jsonb(work)) into v_open from work;

  update plm.item set status = 'inactive', updated_at = now() where id = any (v_ids);

  insert into app.db_data_admin_audit_event
    (operation_id, entity_type, entity_id, action, old_snapshot, reason, succeeded)
  values (p_sweep_id, 'item', p_sweep_id, 'retired_absent_from_coldlion',
          jsonb_build_object('items', v_open),
          'ColdLion no longer lists these items (owner ruling 2026-12-22)', true);

  select jsonb_build_object(
           'order_lines', count(*) filter (where (w ->> 'order_lines')::int > 0),
           'quotes', count(*) filter (where (w ->> 'quotes')::int > 0),
           'samples', count(*) filter (where (w ->> 'samples')::int > 0),
           'licensing_steps', count(*) filter (where (w ->> 'licensing_steps')::int > 0))
    into v_open
    from jsonb_array_elements(v_open) w;

  if exists (select 1 from jsonb_each_text(v_open) e where e.value::int > 0) then
    perform plm.record_taxonomy_sync_alert(
      'warning', c_source,
      'retired_with_open_work: ' || v_count || ' item(s) ColdLion deleted were made inactive. Items with linked work: '
        || 'order lines ' || (v_open ->> 'order_lines') || ', quotes ' || (v_open ->> 'quotes')
        || ', samples ' || (v_open ->> 'samples') || ', licensing steps ' || (v_open ->> 'licensing_steps')
        || '. The item list is in app.db_data_admin_audit_event, operation ' || p_sweep_id,
      null, null, (now() at time zone 'utc')::date, false,
      jsonb_build_object('reason', 'retired_with_open_work', 'linked', v_open, 'human_response_owner', 'Albert Hazan',
        'first_response', 'Tell whoever holds the open order, quote, sample or licensing step.'));
  end if;

  return jsonb_build_object('judged', true, 'enabled', true, 'candidates', v_count, 'retired', v_count, 'linked', v_open);
end
$function$;

revoke all on function plm.retire_coldlion_absent_items(uuid, integer, boolean, boolean) from public, anon, authenticated;
grant execute on function plm.retire_coldlion_absent_items(uuid, integer, boolean, boolean) to service_role;
