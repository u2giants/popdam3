-- ColdLion items: record when an item stops arriving, instead of re-dating every row
-- (popcre/shared-db#8158, step 4).
-- derived-from: 20261226022556, 20261226165404, 20261011224904
--
-- Every nightly load rewrites all of coldlion.item_header, item_detail and prepack_detail only
-- to move last_seen_at. Before the loader can stop, every reader of that date must stop needing
-- it to move. A row now counts as seen at the later of:
--   * its own last_seen_at, and
--   * when absent_since is null, the newest complete load (coldlion.complete_load).
-- The new loader sets absent_since on a row a complete load did not carry, and clears it when
-- the row returns. A stopped, failed or empty load moves nothing, so dates age exactly as before
-- and the 48-hour and 3-day rules still stop judging.
--
-- Safe with today's loader, which goes on moving last_seen_at on every row it sees. The loader
-- change must follow only after this is live: the one-time dating below reads the old dates.
-- prepack_detail needs no marker: the load deletes the lines ColdLion dropped.
--
-- The two functions are their newest bodies with only the presence conditions changed. No
-- limit, merchandise-group meaning, code, view column or grant changes.
-- Rollback: revert the loader change first and let one nightly load re-date every row; then a
-- forward migration restoring the previous function and view bodies.

set lock_timeout = '5s';

alter table coldlion.item_header add column if not exists absent_since timestamptz;
alter table coldlion.item_detail add column if not exists absent_since timestamptz;

comment on column coldlion.item_header.absent_since is
  'Null while ColdLion still lists the item. Otherwise the first complete load that did not carry it (#8158).';
comment on column coldlion.item_detail.absent_since is
  'Null while ColdLion still lists the SKU. Otherwise the first complete load that did not carry it (#8158).';
comment on column coldlion.item_header.last_seen_at is
  'An old date is not proof of absence (#8158): the loader may leave it unchanged while the item is unchanged. When absent_since is null the item was also seen at coldlion.complete_load.items_at. plm.coldlion_item_header gives the combined date.';
comment on column coldlion.item_detail.last_seen_at is
  'An old date is not proof of absence (#8158): the loader may leave it unchanged while the SKU is unchanged. When absent_since is null the SKU was also seen at coldlion.complete_load.item_details_at. plm.coldlion_item_detail gives the combined date.';
comment on column coldlion.item_merch_group.last_seen_at is
  'Not proof of presence (#8158): the loader may leave it unchanged while the slot is unchanged. A slot is present when its parent is: the item when item_pkey is null, else the SKU. plm.coldlion_item_merch_group gives the date.';

-- One row per company: when the newest complete, successful, non-empty load finished. The item
-- sweep also writes /itemDetails runs, but only for single new items, so it never counts.
-- Owner rights, like the plm.coldlion_* views that read it: signed-in users have no access to
-- coldlion.sync_run, and are given none to this view either.
create or replace view coldlion.complete_load
with (security_invoker = false, security_barrier = true) as
select r.company_code,
       max(r.finished_at) filter (where r.endpoint = '/items') as items_at,
       max(r.finished_at) filter (where r.endpoint = '/itemDetails') as item_details_at,
       max(r.finished_at) filter (where r.endpoint = '/prepackDetail') as prepack_detail_at
  from coldlion.sync_run r
 where r.endpoint in ('/items', '/itemDetails', '/prepackDetail')
   and r.requested_by in ('coldlion-landing sync-masters', 'coldlion-landing sync-prepack-detail')
   and r.status = 'succeeded'
   and r.rows_fetched > 0
   and r.request_params ->> 'fullSnapshot' = 'true'
 group by r.company_code;
comment on view coldlion.complete_load is
  'When the newest complete, successful, non-empty ColdLion load of items, SKUs and prepack lines finished, per company (#8158).';
revoke all on coldlion.complete_load from public, anon, authenticated;
grant select on coldlion.complete_load to service_role, ai_readonly_reader;

-- Rows that stopped arriving before this change: dated from the first complete load without them.
update coldlion.item_header h
   set absent_since = (select min(r.finished_at) from coldlion.sync_run r
                        where r.endpoint = '/items' and r.requested_by = 'coldlion-landing sync-masters'
                          and r.status = 'succeeded' and r.rows_fetched > 0
                          and r.request_params ->> 'fullSnapshot' = 'true'
                          and r.company_code = h.company_code and r.finished_at > h.last_seen_at)
  from coldlion.complete_load c
 where c.company_code = h.company_code and h.last_seen_at < c.items_at and h.absent_since is null;

update coldlion.item_detail d
   set absent_since = (select min(r.finished_at) from coldlion.sync_run r
                        where r.endpoint = '/itemDetails' and r.requested_by = 'coldlion-landing sync-masters'
                          and r.status = 'succeeded' and r.rows_fetched > 0
                          and r.request_params ->> 'fullSnapshot' = 'true'
                          and r.company_code = d.company_code and r.finished_at > d.last_seen_at)
  from coldlion.complete_load c
 where c.company_code = d.company_code and d.last_seen_at < c.item_details_at and d.absent_since is null;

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
  -- Carried by the newest complete load, or last seen, under 48 hours ago (#8158).
  select count(*) into v_detail
    from coldlion.item_header h left join coldlion.complete_load c on c.company_code = h.company_code
   where greatest(h.last_seen_at, case when h.absent_since is null then c.items_at end) > now() - interval '48 hours';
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
                       left join coldlion.complete_load c on c.company_code = h.company_code
                      where h.company_code = split_part(i.source_id, '|', 1)
                        and h.division_code = split_part(i.source_id, '|', 2)
                        and h.item_no = split_part(i.source_id, '|', 3)
                        and greatest(h.last_seen_at, case when h.absent_since is null then c.items_at end)
                              > now() - interval '48 hours')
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

  if p_enabled is not true or v_count = 0 then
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
      'retired_with_linked_work: ' || v_count || ' item(s) ColdLion deleted were made inactive. Items with linked work: '
        || 'order lines ' || (v_open ->> 'order_lines') || ', quotes ' || (v_open ->> 'quotes')
        || ', samples ' || (v_open ->> 'samples') || ', licensing steps ' || (v_open ->> 'licensing_steps')
        || '. The item list is in app.db_data_admin_audit_event, operation ' || p_sweep_id,
      null, null, (now() at time zone 'utc')::date, false,
      jsonb_build_object('reason', 'retired_with_linked_work', 'linked', v_open, 'human_response_owner', 'Albert Hazan',
        'first_response', 'Linked work can already be finished or cancelled. Check each, and tell whoever holds one that is still open.'));
  end if;

  return jsonb_build_object('judged', true, 'enabled', true, 'candidates', v_count, 'retired', v_count, 'linked', v_open);
end
$function$;

revoke all on function plm.retire_coldlion_absent_items(uuid, integer, boolean, boolean) from public, anon, authenticated;
grant execute on function plm.retire_coldlion_absent_items(uuid, integer, boolean, boolean) to service_role;

create or replace function plm.sync_core_merch_group_from_coldlion(p_apply boolean default false)
returns jsonb
language plpgsql security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $function$
declare
  inserted_l1_l3 bigint := 0;
  inserted_l4 bigint := 0;
  updated_l4 bigint := 0;
  n bigint;
  v_run_id uuid;
  v_proof boolean := false;
  v_would_retire bigint := 0;
  v_retired bigint := 0;
  v_skipped_cells bigint := 0;
  v_retire_keys jsonb := '[]'::jsonb;
  v_kept jsonb := '[]'::jsonb;
  v_held jsonb := '[]'::jsonb;
begin
  if to_regclass('coldlion.merch_group_detail') is null or not exists (
    select 1 from coldlion.merch_group_detail where last_seen_at > now() - interval '3 days'
  ) then
    return jsonb_build_object('entity','merch_group','note','no fresh ColdLion merch_group_detail landing; nothing to do','applied',p_apply);
  end if;

  -- Rows the newest successful pull no longer carries keep an older run_id; they
  -- must not be copied again for the rest of the 3-day window.
  select r.id into v_run_id from coldlion.sync_run r
   where r.endpoint='/merchGroupDetails' and r.company_code='EDGEHOME' and r.status='succeeded'
   order by r.started_at desc limit 1;

  if p_apply then
    insert into core.merch_group(parent_id,code,name,level,metadata)
    select distinct null::uuid, f.division_code, f.division_code, 1,
      jsonb_build_object('source','coldlion.merch_group_detail','source_identity','L1|'||f.division_code)
    from coldlion.merch_group_detail f
    where f.last_seen_at > now()-interval '3 days' and f.company_code='EDGEHOME' and f.division_code<>'EP001'
    on conflict do nothing;
    get diagnostics n = row_count; inserted_l1_l3 := inserted_l1_l3+n;

    insert into core.merch_group(parent_id,code,name,level,metadata)
    select distinct p.id, f.mg_type_code, f.mg_type_code, 2,
      jsonb_build_object('source','coldlion.merch_group_detail','source_identity','L2|'||f.division_code||'|'||f.mg_type_code)
    from coldlion.merch_group_detail f
    join core.merch_group p on p.metadata->>'source_identity'='L1|'||f.division_code
    where f.last_seen_at > now()-interval '3 days' and f.company_code='EDGEHOME' and f.division_code<>'EP001'
    on conflict do nothing;
    get diagnostics n = row_count; inserted_l1_l3 := inserted_l1_l3+n;

    insert into core.merch_group(parent_id,code,name,level,metadata)
    select distinct p.id, f.mg_category, f.mg_category, 3,
      jsonb_build_object('source','coldlion.merch_group_detail','source_identity','L3|'||f.division_code||'|'||f.mg_type_code||'|'||f.mg_category)
    from coldlion.merch_group_detail f
    join core.merch_group p on p.metadata->>'source_identity'='L2|'||f.division_code||'|'||f.mg_type_code
    where f.last_seen_at > now()-interval '3 days' and f.company_code='EDGEHOME' and f.division_code<>'EP001'
    on conflict do nothing;
    get diagnostics n = row_count; inserted_l1_l3 := inserted_l1_l3+n;

    insert into core.merch_group(parent_id,code,name,level,metadata)
    select p.id, f.mg_code, coalesce(nullif(btrim(f.mg_desc),''),f.mg_code), 4,
      jsonb_build_object('source','coldlion.merch_group_detail',
        'source_identity','L4|'||f.company_code||'|'||f.division_code||'|'||f.mg_type_code||'|'||f.mg_category||'|'||f.mg_code,
        'company_code',f.company_code,'division_code',f.division_code,'mg_type_code',f.mg_type_code,
        'mg_category',f.mg_category,'active',case when upper(btrim(coalesce(f.active,'')))='N' then 'N' else 'Y' end)
    from coldlion.merch_group_detail f
    join core.merch_group p on p.metadata->>'source_identity'='L3|'||f.division_code||'|'||f.mg_type_code||'|'||f.mg_category
    where f.last_seen_at > now()-interval '3 days' and f.company_code='EDGEHOME' and f.division_code<>'EP001'
      and f.run_id = coalesce(v_run_id, f.run_id)
    on conflict do nothing;
    get diagnostics inserted_l4 = row_count;

    update core.merch_group g
       set name=coalesce(nullif(btrim(f.mg_desc),''),f.mg_code),
           metadata=(g.metadata - 'retired_reason' - 'retired_at' - 'retired_run_id')||jsonb_build_object('active',case when upper(btrim(coalesce(f.active,'')))='N' then 'N' else 'Y' end,
             'company_code',f.company_code,'division_code',f.division_code,'mg_type_code',f.mg_type_code,
             'mg_category',f.mg_category),
           updated_at=now()
      from coldlion.merch_group_detail f
     where f.last_seen_at > now()-interval '3 days' and f.company_code='EDGEHOME' and f.division_code<>'EP001'
       and f.run_id = coalesce(v_run_id, f.run_id)
       and g.level=4 and g.metadata->>'source_identity'='L4|'||f.company_code||'|'||f.division_code||'|'||f.mg_type_code||'|'||f.mg_category||'|'||f.mg_code
       and (g.name is distinct from coalesce(nullif(btrim(f.mg_desc),''),f.mg_code)
         or g.metadata->>'active' is distinct from case when upper(btrim(coalesce(f.active,'')))='N' then 'N' else 'Y' end
         or g.metadata ? 'retired_reason');
    get diagnostics updated_l4 = row_count;
  else
    with feed as (select distinct * from coldlion.merch_group_detail f where f.last_seen_at>now()-interval '3 days' and f.company_code='EDGEHOME' and f.division_code<>'EP001'), identities as (
      select 'L1|'||division_code identity,division_code code,null::uuid parent,1 level from feed
      union select 'L2|'||division_code||'|'||mg_type_code,mg_type_code,
        (select id from core.merch_group p where p.metadata->>'source_identity'='L1|'||feed.division_code),2 from feed
      union select 'L3|'||division_code||'|'||mg_type_code||'|'||mg_category,mg_category,
        (select id from core.merch_group p where p.metadata->>'source_identity'='L2|'||feed.division_code||'|'||feed.mg_type_code),3 from feed
    ) select count(*) into inserted_l1_l3 from identities i
      where not exists(select 1 from core.merch_group g where g.metadata->>'source_identity'=i.identity)
        and (i.parent is null or not exists(select 1 from core.merch_group g where g.parent_id=i.parent and g.code=i.code));
    select count(*) into inserted_l4 from coldlion.merch_group_detail f
      join core.merch_group p on p.metadata->>'source_identity'='L3|'||f.division_code||'|'||f.mg_type_code||'|'||f.mg_category
      where f.last_seen_at>now()-interval '3 days' and f.company_code='EDGEHOME' and f.division_code<>'EP001'
        and f.run_id = coalesce(v_run_id, f.run_id)
        and not exists(select 1 from core.merch_group g where g.metadata->>'source_identity'='L4|'||f.company_code||'|'||f.division_code||'|'||f.mg_type_code||'|'||f.mg_category||'|'||f.mg_code)
        and not exists(select 1 from core.merch_group g where g.parent_id=p.id and g.code=f.mg_code);
    select count(*) into updated_l4 from coldlion.merch_group_detail f join core.merch_group g
      on g.level=4 and g.metadata->>'source_identity'='L4|'||f.company_code||'|'||f.division_code||'|'||f.mg_type_code||'|'||f.mg_category||'|'||f.mg_code
      where f.last_seen_at>now()-interval '3 days' and f.company_code='EDGEHOME' and f.division_code<>'EP001'
        and f.run_id = coalesce(v_run_id, f.run_id)
        and (g.name is distinct from coalesce(nullif(btrim(f.mg_desc),''),f.mg_code)
         or g.metadata->>'active' is distinct from case when upper(btrim(coalesce(f.active,'')))='N' then 'N' else 'Y' end
         or g.metadata ? 'retired_reason');
  end if;

  -- Switch off values ColdLion no longer has (#7835; owner ruling 2026-12-21).
  -- One statement, so a load committing meanwhile cannot mix two snapshots.
  -- Nothing is switched off unless the newest pull is proven complete and under
  -- 48 hours old; a division and type that lost more than 10% of its values (and
  -- more than one) is left alone, and more than 25 candidates in all changes
  -- nothing. MG05/MG06 (licensor, property) are never touched here.
  with run as (
    select r.id
    from (select * from coldlion.sync_run s
          where s.endpoint='/merchGroupDetails' and s.company_code='EDGEHOME'
          order by s.started_at desc limit 1) r
    where r.status='succeeded'
      and r.finished_at > now()-interval '48 hours'
      and r.http_status=200
      and r.request_params->>'fullSnapshot'='true'
      -- any request filter beyond the company means a partial list
      and not exists(select 1 from jsonb_array_elements(r.request_params->'requests') q
                     where q - 'companyCode' <> '{}'::jsonb)
      -- every row that run landed is here
      and r.rows_inserted+r.rows_updated+r.rows_unchanged =
          (select count(*) from coldlion.merch_group_detail d where d.run_id=r.id)
      and (select count(distinct d.division_code) from coldlion.merch_group_detail d
           where d.run_id=r.id and d.division_code in ('CW001','EH001','SP001'))=3
      -- the item list that decides what is carried is not a short one
      and (select i.rows_fetched from coldlion.sync_run i
           where i.endpoint='/items' and i.company_code='EDGEHOME' and i.status='succeeded'
             and i.finished_at > now()-interval '48 hours'
           order by i.started_at desc limit 1)
          >= 0.9 * (select max(i.rows_fetched) from coldlion.sync_run i
                    where i.endpoint='/items' and i.company_code='EDGEHOME' and i.status='succeeded'
                      and i.started_at > now()-interval '30 days')
  ), snap as materialized (
    select d.division_code dv, d.mg_type_code mt, d.mg_category cat, d.mg_code code,
           upper(btrim(coalesce(d.active,'')))<>'N' is_on
    from coldlion.merch_group_detail d join run on d.run_id=run.id
    where d.company_code='EDGEHOME'
  ), ours as materialized (
    select g.id,
           split_part(g.metadata->>'source_identity','|',3) dv, split_part(g.metadata->>'source_identity','|',4) mt,
           split_part(g.metadata->>'source_identity','|',5) cat, split_part(g.metadata->>'source_identity','|',6) code
    from core.merch_group g
    where g.level=4 and g.metadata->>'source_identity' like 'L4|EDGEHOME|%'
      and g.metadata->>'active' is distinct from 'N' and exists(select 1 from run)
      and split_part(g.metadata->>'source_identity','|',4) not in ('05','06')
  ), absent as materialized (
    select o.* from ours o
    where not exists(select 1 from snap s where s.dv=o.dv and s.mt=o.mt and s.cat=o.cat and s.code=o.code)
  ), cell as materialized (
    select o.dv, o.mt,
           (select count(*) from absent a where a.dv=o.dv and a.mt=o.mt) missing,
           not (exists(select 1 from snap s where s.dv=o.dv and s.mt=o.mt)
                and (select count(*) from absent a where a.dv=o.dv and a.mt=o.mt)
                    <= greatest(1, floor(count(*)*0.1))) short
    from ours o group by o.dv, o.mt
  ), gone as materialized (
    select a.* from absent a join cell c on c.dv=a.dv and c.mt=a.mt where not c.short
  ), twin as materialized (
    select g.id, m.mg_id, m.is_active
    from gone g join dflow_prod."merchGroup" m
      on m."divisionCode_fk"=g.dv and lpad(btrim(m."mgTypeCode"),2,'0')=g.mt
     and upper(btrim(coalesce(m."mgCategory",'')))=upper(btrim(g.cat)) and btrim(m.mg_code)=g.code
     and coalesce(m."companyCode_fk",'EDGEHOME')='EDGEHOME'
  ), df_item as materialized (
    select v.mt, v.mg_id, h.div_code dv, btrim(v.code) code
    from dflow_prod."itemHeader" h
    cross join lateral (values
      ('01',h.udf_merchgroup01_id,h.udf_merchgroup01), ('02',h.udf_merchgroup02_id,h.udf_merchgroup02),
      ('03',h.udf_merchgroup03_id,h.udf_merchgroup03), ('04',h.udf_merchgroup04_id,h.udf_merchgroup04),
      ('05',h.udf_merchgroup05_fk_id,h.udf_merchgroup05_fk), ('06',h.udf_merchgroup06_fk_id,h.udf_merchgroup06_fk),
      ('07',h.udf_merchgroup07_fk_id,h.udf_merchgroup07_fk), ('08',h.udf_merchgroup08_fk_id,h.udf_merchgroup08_fk),
      ('09',h.udf_merchgroup09_fk_id,h.udf_merchgroup09_fk), ('10',h.udf_merchgroup10_fk_id,h.udf_merchgroup10_fk)
    ) v(mt,mg_id,code)
    where exists(select 1 from gone g where g.mt=v.mt)
  ), cl_item as materialized (
    select distinct s.division_code dv, lpad(s.slot_no::text,2,'0') mt, btrim(s.mg_code) code,
           upper(btrim(coalesce(h.mg_category,''))) cat
    from coldlion.item_merch_group s
    left join coldlion.item_header h
      on h.company_code=s.company_code and h.division_code=s.division_code and h.item_no=s.item_no
    left join coldlion.item_detail d
      on d.company_code=s.company_code and d.division_code=s.division_code and d.item_no=s.item_no and d.item_pkey=s.item_pkey
    left join coldlion.complete_load c on c.company_code=s.company_code
    where s.company_code='EDGEHOME'
      -- presence belongs to the item row the slot sits on, never to the slot (#8158)
      and case when s.item_pkey is null
               then greatest(h.last_seen_at, case when h.absent_since is null then c.items_at end)
               else greatest(d.last_seen_at, case when d.absent_since is null then c.item_details_at end)
          end > now()-interval '3 days'
      and exists(select 1 from gone g where g.dv=s.division_code and g.mt=lpad(s.slot_no::text,2,'0') and g.code=btrim(s.mg_code))
  ), verdict as materialized (
    select g.id, g.dv||'/'||g.mt||'/'||g.cat||'/'||g.code as key, case
      when exists(select 1 from plm.item_merch_group x where x.merch_group_id=g.id)
        or exists(select 1 from plm.item x where x.merch_group_id=g.id) then 'item-linked'
      when exists(select 1 from twin t join df_item i on i.mg_id=t.mg_id and i.mt=g.mt where t.id=g.id)
        then 'designflow-item-linked'
      -- DesignFlow's own copy decides MG01-MG03 (items, values under it); agree with it.
      when g.mt in ('01','02','03') and exists(select 1 from twin t where t.id=g.id and t.is_active)
        then 'still-on-in-designflow'
      when exists(select 1 from cl_item i where i.dv=g.dv and i.mt=g.mt and i.code=g.code and i.cat=upper(btrim(g.cat)))
        then 'coldlion-item-of-this-category'
      -- the code is on nowhere in this division and type, yet items still carry it
      when not exists(select 1 from snap s where s.dv=g.dv and s.mt=g.mt and s.code=g.code and s.is_on)
        and (exists(select 1 from cl_item i where i.dv=g.dv and i.mt=g.mt and i.code=g.code)
          or exists(select 1 from df_item i where i.dv=g.dv and i.mt=g.mt and i.code=g.code))
        then 'code-still-carried'
      end as keep_reason
    from gone g
  ), retired as (
    update core.merch_group g
       set metadata=g.metadata||jsonb_build_object('active','N','retired_reason','absent_from_coldlion',
             'retired_at',now(),'retired_run_id',(select id from run)),
           updated_at=now()
      from verdict v
     where p_apply and g.id=v.id and v.keep_reason is null
       and (select count(*) from verdict x where x.keep_reason is null) <= 25
    returning g.id
  ), held as (
    select a.dv||'/'||a.mt||'/'||a.cat||'/'||a.code as key
    from absent a join cell c on c.dv=a.dv and c.mt=a.mt where c.short
    union
    select key from verdict
    where keep_reason is null and (select count(*) from verdict x where x.keep_reason is null) > 25
  )
  select exists(select 1 from run),
         (select count(*) from verdict where keep_reason is null),
         (select count(*) from retired),
         (select count(*) from cell where short and missing>0),
         (select coalesce(jsonb_agg(key order by key),'[]'::jsonb) from verdict where keep_reason is null),
         (select coalesce(jsonb_agg(jsonb_build_object('key',key,'reason',keep_reason) order by key),'[]'::jsonb)
            from verdict where keep_reason is not null),
         (select coalesce(jsonb_agg(key order by key),'[]'::jsonb) from held)
    into v_proof, v_would_retire, v_retired, v_skipped_cells, v_retire_keys, v_kept, v_held;

  -- A limit held something back: say so once per set of values.
  if p_apply and v_held<>'[]'::jsonb and not exists(
    select 1 from plm.taxonomy_sync_alert a
    where a.source_name='coldlion_core_merch_group_sync' and a.acknowledged_at is null
      and a.payload->'codes'=v_held
  ) then
    perform plm.record_taxonomy_sync_alert(
      'warning', 'coldlion_core_merch_group_sync',
      'retire_limit: '||jsonb_array_length(v_held)||' merch-group value(s) absent from ColdLion were NOT switched off because a safety limit was passed',
      null, null, (now() at time zone 'utc')::date, false,
      jsonb_build_object('codes',v_held,'reason','retire_limit','coldlion_run_id',v_run_id,
        'human_response_owner','Albert Hazan',
        'first_response','Check ColdLion is complete for these values; never switch them off by hand to silence this.'));
  end if;

  return jsonb_build_object('entity','merch_group','applied',p_apply,'inserted_l1_l3',inserted_l1_l3,'inserted_l4',inserted_l4,'updated_l4',updated_l4,
    'complete_pull',v_proof,'would_retire',v_would_retire,'retired',v_retired,'retire_held',v_would_retire>25,
    'skipped_short_cells',v_skipped_cells,'held_keys',v_held,'retire_keys',v_retire_keys,'kept',v_kept);
end
$function$;

revoke all on function plm.sync_core_merch_group_from_coldlion(boolean) from public, anon, authenticated;
grant execute on function plm.sync_core_merch_group_from_coldlion(boolean) to service_role;

create or replace view plm.coldlion_item_header
with (security_invoker = false, security_barrier = true) as
select
  h.company_code,
  h.division_code,
  h.item_no,
  h.item_desc,
  h.item_display_desc,
  h.item_status,
  h.season_code,
  h.design_no,
  h.product_manager,
  h.brand_assurance_no,
  h.movie_art,
  h.character_likeness,
  h.character_list,
  h.royalty_code,
  h.royalty_code2,
  h.hts_number,
  h.hts_number2,
  h.origin_country,
  h.mg_category,
  h.retail_price,
  h.selling_price,
  h.compare_price,
  h.item_cost,
  h.item_price_a,
  h.item_price_b,
  h.item_price_c,
  h.item_price_d,
  h.item_length,
  h.item_width,
  h.item_height,
  h.item_weight,
  h.item_volume,
  h.carton_qty,
  h.carton_length,
  h.carton_width,
  h.carton_height,
  h.carton_weight,
  h.inner_pack_qty,
  h.po_lead_time,
  h.mfg_lead_time,
  h.sales_person_code1,
  h.sales_person_code2,
  h.active,
  h.item_available,
  h.item_discontinued,
  h.non_inventory_item,
  h.has_image,
  h.contract_sample_sent_date,
  h.contract_sample_date,
  h.annual_sample_sent_date,
  h.annual_sample_date,
  h.contract_sample_qty,
  h.annual_sample_qty,
  h.prepro_approved,
  h.prepro_approved_date,
  h.created_time as erp_created_at,
  h.mod_time    as erp_updated_at,
  greatest(h.last_seen_at, case when h.absent_since is null then c.items_at end) as last_seen_at
from coldlion.item_header h
left join coldlion.complete_load c on c.company_code = h.company_code;

create or replace view plm.coldlion_item_detail
with (security_invoker = false, security_barrier = true) as
select
  d.company_code,
  d.division_code,
  d.item_no,
  d.item_pkey,
  d.label_code,
  d.pre_pack_code,
  d.upc,
  d.item_status,
  d.season_code,
  d.active,
  d.item_available,
  d.item_discontinued,
  d.retail_price,
  d.item_cost,
  d.selling_price,
  d.item_price_a,
  d.item_price_b,
  d.item_price_c,
  d.item_price_d,
  d.carton_qty,
  d.nmfc_code,
  d.actual_dims,
  d.item_length,
  d.item_width,
  d.item_height,
  d.item_weight,
  d.item_volume,
  d.carton_length,
  d.carton_width,
  d.carton_height,
  d.carton_weight,
  d.inner_pack_qty,
  d.hts_number,
  d.royalty_code,
  d.royalty_code2,
  d.sales_person_code1,
  d.sales_person_code2,
  d.created_time as erp_created_at,
  d.mod_time    as erp_updated_at,
  greatest(d.last_seen_at, case when d.absent_since is null then c.item_details_at end) as last_seen_at
from coldlion.item_detail d
left join coldlion.complete_load c on c.company_code = d.company_code;

create or replace view plm.coldlion_item_merch_group
with (security_invoker = false, security_barrier = true) as
select
  g.company_code,
  g.division_code,
  g.item_no,
  g.slot_no,
  g.mg_code,
  case when g.item_pkey is null
       then greatest(h.last_seen_at, case when h.absent_since is null then c.items_at end)
       else greatest(d.last_seen_at, case when d.absent_since is null then c.item_details_at end)
  end as last_seen_at,
  g.id,
  g.item_pkey
from coldlion.item_merch_group g
left join coldlion.item_header h
  on h.company_code = g.company_code and h.division_code = g.division_code and h.item_no = g.item_no
left join coldlion.item_detail d
  on d.company_code = g.company_code and d.division_code = g.division_code and d.item_no = g.item_no
 and d.item_pkey = g.item_pkey
left join coldlion.complete_load c on c.company_code = g.company_code;

-- A prepack line ColdLion drops is deleted by the load, so a line that is here was in it.
create or replace view plm.coldlion_prepack_detail
with (security_invoker = false, security_barrier = true) as
select
  p.company_code,
  p.prepack_code,
  p.sequence_no,
  p.division_code,
  p.item_no,
  p.color_code,
  p.size_code,
  p.dim_code,
  p.label_code,
  p.quantity,
  p.detail_prepack,
  p.item_cost,
  p.item_price,
  p.item_price_capitalized,
  p.created_time as erp_created_at,
  p.mod_time    as erp_updated_at,
  greatest(p.last_seen_at, c.prepack_detail_at) as last_seen_at
from coldlion.prepack_detail p
left join coldlion.complete_load c on c.company_code = p.company_code;
