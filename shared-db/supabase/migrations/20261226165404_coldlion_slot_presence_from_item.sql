-- A merchandise-group slot takes its "last seen" date from the item row it sits on
-- (popcre/shared-db#8158).
-- derived-from: 20261226015818
--
-- The nightly ColdLion load rewrites all 254,822 rows of coldlion.item_merch_group to move
-- last_seen_at, though almost none changed. Before the loader can stop doing that, the two
-- readers of that date must stop needing it:
--
--   * plm.sync_core_merch_group_from_coldlion keeps a value ColdLion dropped while an item
--     seen in the last 3 days still carries it. With a slot date that stands still, that
--     protection would end 3 days later and codes on live items would be switched off.
--   * plm.coldlion_item_merch_group exposes the date to the applications.
--
-- Both now read the parent: coldlion.item_header for an item-level slot, coldlion.item_detail
-- for a SKU-level slot. The load deletes a slot whenever its parent was read without it, so a
-- slot is present exactly when its parent is. Production, December 24, 2026: slot date =
-- parent date on 254,822 of 254,822 rows, and the 3-day answer differs on none.
--
-- The function is the 20261226015818 body (same hash in production) with only the cl_item
-- predicate changed. No merchandise-group meaning, code, row, column or grant changes.
-- Rollback: a forward migration restoring the 20261226015818 body and the 20261011224904 view,
-- after the loader again updates every slot row.

set lock_timeout = '5s';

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
    where s.company_code='EDGEHOME'
      -- presence belongs to the item row the slot sits on, never to the slot (#8158)
      and case when s.item_pkey is null then h.last_seen_at else d.last_seen_at end > now()-interval '3 days'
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

create or replace view plm.coldlion_item_merch_group
with (security_invoker = false, security_barrier = true) as
select
  g.company_code,
  g.division_code,
  g.item_no,
  g.slot_no,
  g.mg_code,
  case when g.item_pkey is null then h.last_seen_at else d.last_seen_at end as last_seen_at,
  g.id,
  g.item_pkey
from coldlion.item_merch_group g
left join coldlion.item_header h
  on h.company_code = g.company_code and h.division_code = g.division_code and h.item_no = g.item_no
left join coldlion.item_detail d
  on d.company_code = g.company_code and d.division_code = g.division_code and d.item_no = g.item_no
 and d.item_pkey = g.item_pkey;

comment on column coldlion.item_merch_group.last_seen_at is
  'Not proof of presence (#8158): the loader may leave it unchanged while the slot is unchanged. A slot is present when its parent is: read coldlion.item_header.last_seen_at when item_pkey is null, else coldlion.item_detail.last_seen_at.';
