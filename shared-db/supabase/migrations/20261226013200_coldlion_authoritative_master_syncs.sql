-- derived-from: 20261028025244
begin;
set local lock_timeout = '5s';

CREATE OR REPLACE FUNCTION plm.import_item_master_data(import_payload jsonb)
 RETURNS TABLE(sync_run_id uuid, rows_seen integer, rows_inserted integer, rows_updated integer, rows_resolved integer, rows_partially_resolved integer, rows_ambiguous integer, rows_unresolved integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'app', 'core', 'ingest', 'plm', 'extensions', 'public'
AS $function$
declare
  sync_id uuid := coalesce(nullif(import_payload ->> 'sweepId', '')::uuid, gen_random_uuid());
  items jsonb := coalesce(import_payload -> 'items', '[]'::jsonb);
  terminal_reached boolean := coalesce((import_payload ->> 'terminalReached')::boolean, false);
  sanity_ratio numeric := coalesce(nullif(import_payload ->> 'minimumSilverRatio', '')::numeric, 0.80);
  seen_count integer := 0;
  inserted_count integer := 0;
  updated_count integer := 0;
  existing_count integer := 0;
  resolved_count integer := 0;
  partial_count integer := 0;
  ambiguous_count integer := 0;
  unresolved_count integer := 0;
begin
  if jsonb_typeof(items) <> 'array' then raise exception 'import_payload.items must be a JSON array'; end if;
  if sanity_ratio <= 0 or sanity_ratio > 1 then raise exception 'minimumSilverRatio must be greater than 0 and at most 1'; end if;

  insert into ingest.sync_run(id, source_system, source_name, status, started_at, metadata)
  values (sync_id, 'coldlion', 'item_taxonomy_resolver', 'running', now(),
    jsonb_build_object('endpoint','/items','terminal_reached',terminal_reached,'minimum_silver_ratio',sanity_ratio));

  if not terminal_reached then raise exception 'item sweep did not reach a terminal or empty page; silver was not promoted'; end if;

  delete from plm.item_import_staging where sweep_id=sync_id;
  insert into plm.item_import_staging(
    sweep_id, company_code, division_code, item_no, item_description, style_number, status,
    merch_group_01, merch_group_02, merch_group_03, merch_group_04, merch_group_05, merch_group_06,
    merch_groups, raw)
  select sync_id,
    nullif(btrim(x->>'companyCode'),''), nullif(btrim(x->>'divisionCode'),''), nullif(btrim(x->>'itemNo'),''),
    nullif(x->>'itemDesc',''), nullif(coalesce(x->>'styleNumber',x->>'styleNo'),''), coalesce(
      nullif(btrim(x->>'status'), ''),
      case
        when upper(btrim(coalesce(x->>'active', ''))) = 'N' then 'inactive'
        when x ? 'active' then 'active'
      end
    ),
    nullif(x->>'merchGroup01',''), nullif(x->>'merchGroup02',''), nullif(x->>'merchGroup03',''),
    nullif(x->>'merchGroup04',''), nullif(x->>'merchGroup05',''), nullif(x->>'merchGroup06',''),
    jsonb_build_object('01',x->>'merchGroup01','02',x->>'merchGroup02','03',x->>'merchGroup03',
      '04',x->>'merchGroup04','05',x->>'merchGroup05','06',x->>'merchGroup06'), x
  from jsonb_array_elements(items) x;

  if exists(select 1 from plm.item_import_staging where sweep_id=sync_id and
    (company_code is null or division_code is null or item_no is null)) then
    raise exception 'items payload contains a row missing companyCode, divisionCode, or itemNo';
  end if;

  select count(*) into seen_count from plm.item_import_staging where sweep_id=sync_id;
  if seen_count=0 then raise exception 'item sweep is empty; silver was not promoted'; end if;
  if exists(select 1 from (select division_code, count(*) c from plm.item_import_staging where sweep_id=sync_id group by division_code) d where c=0) then
    raise exception 'item sweep contains a zero-row division; silver was not promoted';
  end if;
  select count(*) into existing_count from plm.item_import;
  -- A retiring EDGEHOME/EP001 (absent from this sweep) does not count against the band.
  if existing_count>0 and seen_count < ceil(sanity_ratio * (existing_count - case
       when exists(select 1 from plm.item_import_staging st where st.sweep_id=sync_id
                   and st.company_code='EDGEHOME' and st.division_code='EP001') then 0
       else (select count(*) from plm.item_import where company_code='EDGEHOME' and division_code='EP001') end)) then
    raise exception 'item sweep row count % is below sanity band % of current silver %', seen_count, sanity_ratio, existing_count;
  end if;
  if existing_count>0 and exists(
    select 1 from (select distinct company_code, division_code from plm.item_import) current_division
    -- EDGEHOME/EP001 is permanently out of scope (owner ruling 2026-08-28): its absence
    -- from a sweep is a retirement, pruned below by the full-sweep promotion and
    -- recorded in this run's metadata as retired_divisions, not a failure.
    where (current_division.company_code, current_division.division_code) <> ('EDGEHOME', 'EP001')
      and not exists(select 1 from plm.item_import_staging staged
      where staged.sweep_id=sync_id and staged.company_code=current_division.company_code
        and staged.division_code=current_division.division_code)
  ) then
    raise exception 'item sweep omitted a division present in current silver; silver was not promoted';
  end if;
  -- Retiring EP001 cascades its quarantine and disagreement rows; never let that
  -- silently discard a human reviewed/dismissed disagreement decision.
  if exists(select 1 from plm.item_taxonomy_disagreement d
            where d.company_code='EDGEHOME' and d.division_code='EP001' and d.status <> 'open')
     and not exists(select 1 from plm.item_import_staging st where st.sweep_id=sync_id
                    and st.company_code='EDGEHOME' and st.division_code='EP001') then
    raise exception 'retiring EDGEHOME/EP001 would delete reviewed disagreement decisions; silver was not promoted';
  end if;

  select count(*) into inserted_count from plm.item_import_staging s left join plm.item_import i
    using(company_code,division_code,item_no) where s.sweep_id=sync_id and i.item_no is null;
  drop table if exists item_taxonomy_changed_rows;
  create temporary table item_taxonomy_changed_rows (
    company_code text not null,
    division_code text not null,
    item_no text not null,
    primary key(company_code,division_code,item_no)
  ) on commit drop;
  insert into item_taxonomy_changed_rows
  select s.company_code,s.division_code,s.item_no from plm.item_import_staging s join plm.item_import i
    using(company_code,division_code,item_no) where s.sweep_id=sync_id and
    (i.item_description,i.style_number,i.status,i.merch_group_01,i.merch_group_02,i.merch_group_03,
     i.merch_group_04,i.merch_group_05,i.merch_group_06,i.merch_groups,i.raw) is distinct from
    (s.item_description,s.style_number,s.status,s.merch_group_01,s.merch_group_02,s.merch_group_03,
     s.merch_group_04,s.merch_group_05,s.merch_group_06,s.merch_groups,s.raw);

  insert into ingest.raw_record(sync_run_id,source_system,source_table,source_id,record_hash,payload,imported_at)
  select sync_id,'coldlion','items',company_code||'|'||division_code||'|'||item_no,md5(raw::text),raw,now()
  from plm.item_import_staging where sweep_id=sync_id
  on conflict(source_system,source_table,source_id) do update set sync_run_id=excluded.sync_run_id,
    record_hash=excluded.record_hash,payload=excluded.payload,imported_at=excluded.imported_at
  -- unchanged payloads are not rewritten; sync_run_id then names the run that last changed it
  where ingest.raw_record.record_hash is distinct from excluded.record_hash;

  insert into plm.item_import(company_code,division_code,item_no,item_description,style_number,status,
    merch_group_01,merch_group_02,merch_group_03,merch_group_04,merch_group_05,merch_group_06,merch_groups,raw,imported_at)
  select company_code,division_code,item_no,item_description,style_number,status,merch_group_01,merch_group_02,
    merch_group_03,merch_group_04,merch_group_05,merch_group_06,merch_groups,raw,now()
  from plm.item_import_staging where sweep_id=sync_id
  on conflict(company_code,division_code,item_no) do update set item_description=excluded.item_description,
    style_number=excluded.style_number,status=excluded.status,merch_group_01=excluded.merch_group_01,
    merch_group_02=excluded.merch_group_02,merch_group_03=excluded.merch_group_03,
    merch_group_04=excluded.merch_group_04,merch_group_05=excluded.merch_group_05,
    merch_group_06=excluded.merch_group_06,merch_groups=excluded.merch_groups,raw=excluded.raw,imported_at=excluded.imported_at
  where (plm.item_import.item_description,plm.item_import.style_number,plm.item_import.status,
         plm.item_import.merch_group_01,plm.item_import.merch_group_02,plm.item_import.merch_group_03,
         plm.item_import.merch_group_04,plm.item_import.merch_group_05,plm.item_import.merch_group_06,
         plm.item_import.merch_groups,plm.item_import.raw)
    is distinct from
        (excluded.item_description,excluded.style_number,excluded.status,excluded.merch_group_01,
         excluded.merch_group_02,excluded.merch_group_03,excluded.merch_group_04,excluded.merch_group_05,
         excluded.merch_group_06,excluded.merch_groups,excluded.raw);

  update ingest.sync_run set metadata=metadata || jsonb_build_object('retired_divisions',
    coalesce((select jsonb_agg(distinct i.company_code||'|'||i.division_code) from plm.item_import i
      where not exists(select 1 from plm.item_import_staging s where s.sweep_id=sync_id
        and s.company_code=i.company_code and s.division_code=i.division_code)),'[]'::jsonb))
  where id=sync_id;

  -- A full-sweep promotion makes silver an exact last-good snapshot.
  delete from plm.item_import i where not exists(select 1 from plm.item_import_staging s where s.sweep_id=sync_id
    and (s.company_code,s.division_code,s.item_no)=(i.company_code,i.division_code,i.item_no));

  drop table if exists item_taxonomy_resolution;
  create temporary table item_taxonomy_resolution on commit drop as
  with base as (
    select i.*,
      lower(btrim(h5.mg_type_desc)) meaning_05, lower(btrim(h6.mg_type_desc)) meaning_06
    from plm.item_import i
    left join plm.merch_group_header h5 on h5.company_code=i.company_code and h5.division_code=i.division_code and h5.mg_type_code='05'
    left join plm.merch_group_header h6 on h6.company_code=i.company_code and h6.division_code=i.division_code and h6.mg_type_code='06'
  ), candidates as (
    select b.*,
      lc.candidate_count lic_count, lc.candidate_id slot_licensor_id,
      pc.candidate_count property_count, pc.candidate_id sole_property_id, pc.parent_id sole_property_licensor_id,
      sp.candidate_count scoped_property_count, sp.candidate_id scoped_property_id, sp.parent_id scoped_property_licensor_id
    from base b
    left join lateral (select count(*)::int candidate_count, (array_agg(id order by id))[1] candidate_id from core.licensor where code=case when b.merch_group_05 in ('DC','HP') then 'WB' else b.merch_group_05 end) lc on true
    left join lateral (select count(*)::int candidate_count, (array_agg(id order by id))[1] candidate_id,
      (array_agg(licensor_id order by id))[1] parent_id from core.property where code=b.merch_group_06) pc on true
    left join lateral (select count(*)::int candidate_count, (array_agg(id order by id))[1] candidate_id,
      (array_agg(licensor_id order by id))[1] parent_id from core.property
      where code=b.merch_group_06 and licensor_id=lc.candidate_id) sp on true
  )
  select c.*,
    case when not (lic_count>1 or (meaning_06='property' and scoped_property_count=0 and property_count>1))
      and meaning_05='licensor' and lic_count=1 then slot_licensor_id end resolved_slot_licensor_id,
    case when not (lic_count>1 or (meaning_06='property' and scoped_property_count=0 and property_count>1)) then
      case when meaning_06='property' and scoped_property_count=1 then scoped_property_id
           when meaning_06='property' and property_count=1 then sole_property_id end end resolved_property_id,
    case when not (lic_count>1 or (meaning_06='property' and scoped_property_count=0 and property_count>1)) then
      case when meaning_06='property' and scoped_property_count=1 then scoped_property_licensor_id
           when meaning_06='property' and property_count=1 then sole_property_licensor_id
           when meaning_05='licensor' and lic_count=1 then slot_licensor_id end end resolved_licensor_id,
    case
      when (meaning_05='licensor' and lic_count>1) or
           (meaning_06='property' and scoped_property_count=0 and property_count>1) then 'ambiguous'
      when meaning_05='licensor' and meaning_06='property' and lic_count=1 and
           (scoped_property_count=1 or property_count=1) then 'resolved'
      when (meaning_05='licensor' and lic_count=1) or
           (meaning_06='property' and (scoped_property_count=1 or property_count=1)) then 'partially-resolved'
      else 'unresolved'
    end outcome
  from candidates c;

  -- plm.item receives only the two locked taxonomy FKs. product_type_id and
  -- merch_group_id remain untouched because their canonical tables are empty.
  insert into item_taxonomy_changed_rows(company_code,division_code,item_no)
  select r.company_code,r.division_code,r.item_no
  from item_taxonomy_resolution r
  join plm.item p on p.source_system='coldlion' and p.source_id=r.company_code||'|'||r.division_code||'|'||r.item_no
  where (p.item_number,p.name,p.description,p.licensor_id,p.property_id,p.status,p.raw) is distinct from
    (r.item_no,r.style_number,r.item_description,r.resolved_licensor_id,r.resolved_property_id,r.status,r.raw)
  on conflict do nothing;
  select count(*) into updated_count from item_taxonomy_changed_rows;

  insert into plm.item(item_number,name,description,licensor_id,property_id,status,source_system,source_id,raw)
  select item_no,style_number,item_description,resolved_licensor_id,resolved_property_id,status,'coldlion',
    company_code||'|'||division_code||'|'||item_no,raw from item_taxonomy_resolution
  on conflict(source_system,source_id) do update set item_number=excluded.item_number,name=excluded.name,
    description=excluded.description,licensor_id=excluded.licensor_id,property_id=excluded.property_id,
    status=excluded.status,raw=excluded.raw,updated_at=now()
  -- Only real changes bump updated_at; an unchanged nightly sweep writes nothing (#3910).
  where (plm.item.item_number,plm.item.name,plm.item.description,plm.item.licensor_id,
         plm.item.property_id,plm.item.status,plm.item.raw)
    is distinct from
        (excluded.item_number,excluded.name,excluded.description,excluded.licensor_id,
         excluded.property_id,excluded.status,excluded.raw);

  update plm.item_import i set item_id=p.id,resolution_outcome=r.outcome
  from item_taxonomy_resolution r join plm.item p on p.source_system='coldlion' and
    p.source_id=r.company_code||'|'||r.division_code||'|'||r.item_no
  where (i.company_code,i.division_code,i.item_no)=(r.company_code,r.division_code,r.item_no)
    and (i.item_id,i.resolution_outcome) is distinct from (p.id,r.outcome);

  -- Rebuild the current quarantine for this sweep. This deliberately clears a
  -- formerly unresolved (item, slot) when the same slot resolves on re-run.
  delete from plm.item_import_unresolved u using item_taxonomy_resolution r
  where (u.company_code,u.division_code,u.item_no)=(r.company_code,r.division_code,r.item_no);

  insert into plm.item_import_unresolved(company_code,division_code,item_no,slot_code,slot_meaning,
    source_code,outcome,reason,candidate_count,tiebreak,last_seen_at,sync_run_id)
  select company_code,division_code,item_no,slot_code,slot_meaning,source_code,
    case when outcome='resolved' then 'partially-resolved' else outcome end,
    reason,candidate_count,'none; ambiguous candidates are quarantined',now(),sync_id
  from item_taxonomy_resolution r
  cross join lateral (values
    ('05',r.meaning_05,r.merch_group_05,
      case when r.meaning_05 is null then 'unknown division-scoped slot meaning'
           when r.meaning_05<>'licensor' then 'slot is '||r.meaning_05||', not licensor'
           when r.merch_group_05 is null then 'licensor slot is empty'
           when r.lic_count=0 then 'licensor code did not match core.licensor.code'
           when r.lic_count>1 then 'licensor code matched multiple candidates'
      end,r.lic_count),
    ('06',r.meaning_06,r.merch_group_06,
      case when r.meaning_06 is null then 'unknown division-scoped slot meaning'
           when r.meaning_06<>'property' then 'slot is '||r.meaning_06||', not property'
           when r.merch_group_06 is null then 'property slot is empty'
           when r.scoped_property_count=0 and r.property_count=0 then 'property code did not match core.property.code'
           when r.scoped_property_count=0 and r.property_count>1 then 'property code is ambiguous outside the resolved licensor'
      end,r.property_count)
  ) q(slot_code,slot_meaning,source_code,reason,candidate_count)
  where reason is not null;

  insert into plm.item_taxonomy_disagreement(company_code,division_code,item_no,licensor_slot_code,
    property_slot_code,slot_licensor_id,property_id,property_licensor_id,reason,last_seen_at,sync_run_id)
  select company_code,division_code,item_no,merch_group_05,merch_group_06,resolved_slot_licensor_id,
    resolved_property_id,resolved_licensor_id,'property parent wins: property.licensor_id disagrees with the item licensor slot',now(),sync_id
  from item_taxonomy_resolution where resolved_property_id is not null and resolved_slot_licensor_id is not null
    and resolved_slot_licensor_id is distinct from resolved_licensor_id
  on conflict(company_code,division_code,item_no) do update set licensor_slot_code=excluded.licensor_slot_code,
    property_slot_code=excluded.property_slot_code,slot_licensor_id=excluded.slot_licensor_id,
    property_id=excluded.property_id,property_licensor_id=excluded.property_licensor_id,
    reason=excluded.reason,last_seen_at=excluded.last_seen_at,sync_run_id=excluded.sync_run_id,
    -- a reviewed/dismissed decision is re-opened only when the disagreement itself changed
    status=case when (plm.item_taxonomy_disagreement.licensor_slot_code,plm.item_taxonomy_disagreement.property_slot_code,
                      plm.item_taxonomy_disagreement.slot_licensor_id,plm.item_taxonomy_disagreement.property_id,
                      plm.item_taxonomy_disagreement.property_licensor_id)
                     is distinct from
                     (excluded.licensor_slot_code,excluded.property_slot_code,excluded.slot_licensor_id,
                      excluded.property_id,excluded.property_licensor_id)
                then 'open' else plm.item_taxonomy_disagreement.status end;

  delete from plm.item_taxonomy_disagreement d using item_taxonomy_resolution r
  where (d.company_code,d.division_code,d.item_no)=(r.company_code,r.division_code,r.item_no)
    and not (r.resolved_property_id is not null and r.resolved_slot_licensor_id is not null
      and r.resolved_slot_licensor_id is distinct from r.resolved_licensor_id);

  delete from plm.item_import_staging where sweep_id=sync_id;

  select count(*) filter(where outcome='resolved'),count(*) filter(where outcome='partially-resolved'),
    count(*) filter(where outcome='ambiguous'),count(*) filter(where outcome='unresolved')
  into resolved_count,partial_count,ambiguous_count,unresolved_count from item_taxonomy_resolution;

  update ingest.sync_run set status='succeeded',finished_at=now(),rows_seen=seen_count,
    rows_inserted=inserted_count,rows_updated=updated_count,rows_failed=ambiguous_count+unresolved_count,
    metadata=metadata || jsonb_build_object(
      'outcomes',jsonb_build_object('resolved',resolved_count,'partially_resolved',partial_count,'ambiguous',ambiguous_count,'unresolved',unresolved_count),
      'per_division_per_outcome',coalesce((select jsonb_object_agg(division_code,counts) from
        (select division_code,jsonb_object_agg(outcome,row_count) counts from
          (select division_code,outcome,count(*) row_count from item_taxonomy_resolution group by division_code,outcome) x
         group by division_code) y),'{}'::jsonb),
      'per_division_per_type',coalesce((select jsonb_object_agg(division_code,counts) from
        (select division_code,jsonb_build_object(
          'items',count(*),
          'licensor_resolved',count(*) filter(where resolved_licensor_id is not null),
          'property_resolved',count(*) filter(where resolved_property_id is not null),
          'licensor_quarantined',count(*) filter(where meaning_05 is distinct from 'licensor' or resolved_licensor_id is null),
          'property_quarantined',count(*) filter(where meaning_06 is distinct from 'property' or resolved_property_id is null)
        ) counts from item_taxonomy_resolution group by division_code) z),'{}'::jsonb))
  where id=sync_id;

  -- #4941: live Master Data auto-flow. Runs inside the same transaction as the
  -- item upserts above, so the Licensed tracker row for every new item is created
  -- and linked before this sweep commits (owner direction 2026-10-27: live, not a
  -- scheduled copy). Idempotent per-SKU; a sweep with zero new items costs one
  -- count query and skips the bridge refresh entirely. The nested block isolates
  -- the flow: a sync fault must never fail the item landing itself; the row then
  -- appears via the nightly 05:50 UTC backstop instead.
  begin
    perform * from public.sync_new_items_into_style_tracker(p_dry_run => false);
  exception when others then
    raise warning 'master data live auto-flow deferred to the nightly backstop: %', sqlerrm;
  end;

  return query select sync_id,seen_count,inserted_count,updated_count,resolved_count,partial_count,ambiguous_count,unresolved_count;
end;
$function$;

revoke all on function plm.import_item_master_data(jsonb) from public, anon, authenticated;
grant execute on function plm.import_item_master_data(jsonb) to service_role;

do $backfill$
begin
  if to_regclass('plm.item_import') is not null then
    update plm.item_import
       set status = case when upper(btrim(coalesce(raw->>'active',''))) = 'N' then 'inactive' else 'active' end
     where status is null and raw ? 'active';
  end if;
  if to_regclass('plm.item') is not null then
    update plm.item
       set status = case when upper(btrim(coalesce(raw->>'active',''))) = 'N' then 'inactive' else 'active' end
     where status is null and raw ? 'active';
  end if;
end
$backfill$;

-- ColdLion MG05 is the only Licensor source, and only CW001/SP001 use that meaning.
do $seed$
begin
  if to_regclass('coldlion.merch_group_header') is not null then
    insert into plm.merch_group_header(
      company_code, division_code, mg_type_code, mg_type_desc, raw, imported_at, updated_at,
      source_hash, last_seen_at
    )
    select h.company_code, h.division_code, h.mg_type_code, h.mg_type_desc, to_jsonb(h),
      h.last_seen_at, now(), h.source_hash, h.last_seen_at
    from coldlion.merch_group_header h
    where h.company_code = 'EDGEHOME'
      and h.division_code in ('CW001','SP001')
      and h.mg_type_code = '05'
      and lower(btrim(h.mg_type_desc)) = 'licensor'
    on conflict (company_code, division_code, mg_type_code) do update
      set mg_type_desc = excluded.mg_type_desc, raw = excluded.raw,
          source_hash = excluded.source_hash, last_seen_at = excluded.last_seen_at,
          imported_at = excluded.imported_at, updated_at = now()
      where plm.merch_group_header.mg_type_desc is distinct from excluded.mg_type_desc
         or plm.merch_group_header.last_seen_at is distinct from excluded.last_seen_at;
  end if;
end
$seed$;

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
begin
  if to_regclass('coldlion.merch_group_detail') is null or not exists (
    select 1 from coldlion.merch_group_detail where last_seen_at > now() - interval '3 days'
  ) then
    return jsonb_build_object('entity','merch_group','note','no fresh ColdLion merch_group_detail landing; nothing to do','applied',p_apply);
  end if;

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
    on conflict do nothing;
    get diagnostics inserted_l4 = row_count;

    update core.merch_group g
       set name=coalesce(nullif(btrim(f.mg_desc),''),f.mg_code),
           metadata=g.metadata||jsonb_build_object('active',case when upper(btrim(coalesce(f.active,'')))='N' then 'N' else 'Y' end,
             'company_code',f.company_code,'division_code',f.division_code,'mg_type_code',f.mg_type_code,
             'mg_category',f.mg_category),
           updated_at=now()
      from coldlion.merch_group_detail f
     where f.last_seen_at > now()-interval '3 days' and f.company_code='EDGEHOME' and f.division_code<>'EP001'
       and g.level=4 and g.metadata->>'source_identity'='L4|'||f.company_code||'|'||f.division_code||'|'||f.mg_type_code||'|'||f.mg_category||'|'||f.mg_code
       and (g.name is distinct from coalesce(nullif(btrim(f.mg_desc),''),f.mg_code)
         or g.metadata->>'active' is distinct from case when upper(btrim(coalesce(f.active,'')))='N' then 'N' else 'Y' end);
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
        and not exists(select 1 from core.merch_group g where g.metadata->>'source_identity'='L4|'||f.company_code||'|'||f.division_code||'|'||f.mg_type_code||'|'||f.mg_category||'|'||f.mg_code)
        and not exists(select 1 from core.merch_group g where g.parent_id=p.id and g.code=f.mg_code);
    select count(*) into updated_l4 from coldlion.merch_group_detail f join core.merch_group g
      on g.level=4 and g.metadata->>'source_identity'='L4|'||f.company_code||'|'||f.division_code||'|'||f.mg_type_code||'|'||f.mg_category||'|'||f.mg_code
      where f.last_seen_at>now()-interval '3 days' and f.company_code='EDGEHOME' and f.division_code<>'EP001'
        and (g.name is distinct from coalesce(nullif(btrim(f.mg_desc),''),f.mg_code)
         or g.metadata->>'active' is distinct from case when upper(btrim(coalesce(f.active,'')))='N' then 'N' else 'Y' end);
  end if;
  return jsonb_build_object('entity','merch_group','applied',p_apply,'inserted_l1_l3',inserted_l1_l3,'inserted_l4',inserted_l4,'updated_l4',updated_l4);
end
$function$;

revoke all on function plm.sync_core_merch_group_from_coldlion(boolean) from public, anon, authenticated;
grant execute on function plm.sync_core_merch_group_from_coldlion(boolean) to service_role;

create or replace function plm.sync_core_product_size_from_coldlion(p_apply boolean default false)
returns jsonb
language plpgsql security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $function$
declare
  source_count bigint;
  division_count bigint;
  would_retire bigint;
  inserted_count bigint := 0;
  retired_count bigint := 0;
begin
  if to_regclass('coldlion.merch_group_detail') is null then
    return jsonb_build_object('entity','product_size','note','ColdLion merch_group_detail landing is absent','applied',p_apply);
  end if;
  select count(*),count(distinct division_code) into source_count,division_count
  from coldlion.merch_group_detail f
  where f.company_code='EDGEHOME' and f.mg_type_code='04' and f.division_code in ('CW001','EH001','SP001')
    and f.last_seen_at>now()-interval '3 days' and nullif(btrim(f.mg_code),'') is not null and nullif(btrim(f.mg_desc),'') is not null;
  if source_count not between 500 and 1200 or division_count<>3 then
    return jsonb_build_object('entity','product_size','skipped',true,'note','fresh MG04 landing outside the 500-1200 row and three-division safety band','rows',source_count,'divisions',division_count,'applied',p_apply);
  end if;
  select count(*) into would_retire from core.product_size s
  where s.company_code='EDGEHOME' and s.division_code in ('CW001','EH001','SP001') and s.mg_type_code='04' and s.status='active'
    and not exists(select 1 from coldlion.merch_group_detail f where f.company_code=s.company_code and f.division_code=s.division_code
      and f.mg_type_code='04' and f.mg_code=s.code and f.last_seen_at>now()-interval '3 days'
      and nullif(btrim(f.mg_code),'') is not null and nullif(btrim(f.mg_desc),'') is not null
      and upper(btrim(coalesce(f.active,'')))<>'N');
  if would_retire>25 then
    return jsonb_build_object('entity','product_size','skipped',true,'note','more than 25 active sizes would become inactive','would_retire',would_retire,'applied',p_apply);
  end if;
  if p_apply then
    insert into core.product_size(company_code,division_code,mg_type_code,code,label,label_source,status,retired_at,last_seen_in_source_at,updated_at)
    select distinct on (f.company_code,f.division_code,f.mg_type_code,f.mg_code)
      f.company_code,f.division_code,f.mg_type_code,f.mg_code,f.mg_desc,'coldlion','active',null,now(),now()
    from coldlion.merch_group_detail f
    where f.company_code='EDGEHOME' and f.mg_type_code='04' and f.division_code in ('CW001','EH001','SP001')
      and f.last_seen_at>now()-interval '3 days' and nullif(btrim(f.mg_code),'') is not null and nullif(btrim(f.mg_desc),'') is not null
      and upper(btrim(coalesce(f.active,'')))<>'N'
    order by f.company_code,f.division_code,f.mg_type_code,f.mg_code,f.mod_time desc nulls last,f.mg_category
    on conflict(company_code,division_code,mg_type_code,code) do update set label=excluded.label,label_source='coldlion',status='active',retired_at=null,last_seen_in_source_at=now(),updated_at=now();
    get diagnostics inserted_count=row_count;

    update core.product_size s set status='inactive',retired_at=coalesce(s.retired_at,now()),updated_at=now()
    where s.company_code='EDGEHOME' and s.division_code in ('CW001','EH001','SP001') and s.mg_type_code='04' and s.status='active'
      and not exists(select 1 from coldlion.merch_group_detail f where f.company_code=s.company_code and f.division_code=s.division_code
        and f.mg_type_code='04' and f.mg_code=s.code and f.last_seen_at>now()-interval '3 days'
        and nullif(btrim(f.mg_code),'') is not null and nullif(btrim(f.mg_desc),'') is not null and upper(btrim(coalesce(f.active,'')))<>'N');
    get diagnostics retired_count=row_count;

    insert into core.product_size_source_ref(product_size_id,source_system,source_table,source_id,source_code,source_label,source_is_active,captured_at,metadata)
    select distinct on (f.company_code,f.division_code,f.mg_type_code,f.mg_code)
      s.id,'coldlion','merch_group_detail',f.company_code||'|'||f.division_code||'|'||f.mg_type_code||'|'||f.mg_code,
      f.mg_code,f.mg_desc,upper(btrim(coalesce(f.active,'')))<>'N',now(),jsonb_build_object('source_hash',f.source_hash)
    from coldlion.merch_group_detail f join core.product_size s on (s.company_code,s.division_code,s.mg_type_code,s.code)=(f.company_code,f.division_code,f.mg_type_code,f.mg_code)
    where f.company_code='EDGEHOME' and f.mg_type_code='04' and f.division_code in ('CW001','EH001','SP001')
      and f.last_seen_at>now()-interval '3 days' and nullif(btrim(f.mg_code),'') is not null and nullif(btrim(f.mg_desc),'') is not null
    order by f.company_code,f.division_code,f.mg_type_code,f.mg_code,(upper(btrim(coalesce(f.active,'')))<>'N') desc,f.mod_time desc nulls last,f.mg_category
    on conflict(source_system,source_table,source_id) do update set product_size_id=excluded.product_size_id,source_code=excluded.source_code,
      source_label=excluded.source_label,source_is_active=excluded.source_is_active,captured_at=excluded.captured_at,metadata=excluded.metadata;
  end if;
  return jsonb_build_object('entity','product_size','applied',p_apply,'rows',source_count,'divisions',division_count,'would_retire',would_retire,'upserted',inserted_count,'retired',retired_count);
end
$function$;

revoke all on function plm.sync_core_product_size_from_coldlion(boolean) from public, anon, authenticated;
grant execute on function plm.sync_core_product_size_from_coldlion(boolean) to service_role;

create or replace function plm.sync_erp_vendor_from_landing(p_apply boolean default false)
returns jsonb
language plpgsql security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $function$
declare
  v record;
  factory_uuid uuid;
  match_count bigint;
  linked_count bigint := 0;
  vendor_count bigint := 0;
  is_excluded boolean;
begin
  if to_regclass('coldlion.vendor') is null or not exists(
    select 1 from coldlion.vendor where company_code='EDGEHOME' and last_seen_at>now()-interval '3 days'
  ) then
    return jsonb_build_object('entity','erp_vendor','note','no fresh ColdLion vendor landing; nothing to do','applied',p_apply);
  end if;
  if not p_apply then
    select count(*) into vendor_count from coldlion.vendor where company_code='EDGEHOME' and last_seen_at>now()-interval '3 days';
    return jsonb_build_object('entity','erp_vendor','applied',false,'rows',vendor_count);
  end if;

  for v in select * from coldlion.vendor where company_code='EDGEHOME' and last_seen_at>now()-interval '3 days' order by vendor_code loop
    factory_uuid := null;
    select exists(select 1 from plm.vendor_exclusion e where e.source_system='coldlion' and e.source_table='vendors' and e.source_id=v.vendor_code) into is_excluded;
    if not is_excluded and nullif(btrim(v.vendor_desc),'') is not null then
      select r.factory_id into factory_uuid from core.factory_source_ref r
       where r.source_system='coldlion' and r.source_table='vendors' and r.source_id=v.vendor_code;
      if factory_uuid is null then
        select f.id into factory_uuid from core.factory f where f.code=v.vendor_code;
      end if;
      if factory_uuid is null then
        select count(*),(array_agg(f.id order by f.id))[1] into match_count,factory_uuid from core.factory f
        where upper(regexp_replace(f.name,'[^A-Za-z0-9]','','g'))=upper(regexp_replace(v.vendor_desc,'[^A-Za-z0-9]','','g'))
          and regexp_replace(v.vendor_desc,'[^A-Za-z0-9]','','g')<>'';
        if match_count<>1 then factory_uuid:=null; end if;
      end if;
      if factory_uuid is null and upper(btrim(coalesce(v.active,'')))='Y' then
        insert into core.factory(name,code,status,country,metadata)
        values(v.vendor_desc,v.vendor_code,'active',v.country_code,
          jsonb_build_object('coldlion_vendor_code',v.vendor_code,'coldlion_import_source','coldlion'))
        on conflict(code) do nothing returning id into factory_uuid;
        if factory_uuid is null then select id into factory_uuid from core.factory where code=v.vendor_code; end if;
      end if;
      if factory_uuid is not null then
        update core.factory f set country=coalesce(f.country,v.country_code),
          code=case when coalesce((f.metadata->>'code_is_designflow_placeholder')::boolean,false)
              and not exists(select 1 from core.factory other where other.code=v.vendor_code and other.id<>f.id)
            then v.vendor_code else f.code end,
          metadata=case when coalesce((f.metadata->>'code_is_designflow_placeholder')::boolean,false)
              and not exists(select 1 from core.factory other where other.code=v.vendor_code and other.id<>f.id)
            then coalesce(f.metadata,'{}'::jsonb)||jsonb_build_object('coldlion_vendor_code',v.vendor_code,
              'coldlion_import_source','coldlion','previous_placeholder_code',f.code,'code_is_designflow_placeholder',false)
            else coalesce(f.metadata,'{}'::jsonb)||jsonb_build_object('coldlion_vendor_code',v.vendor_code,'coldlion_import_source','coldlion') end,
          updated_at=now()
        where f.id=factory_uuid;
        insert into core.factory_source_ref(factory_id,source_system,source_table,source_id,source_code,confidence,raw)
        values(factory_uuid,'coldlion','vendors',v.vendor_code,v.vendor_code,'verified',to_jsonb(v))
        on conflict(source_system,source_table,source_id) do update set factory_id=excluded.factory_id,
          source_code=excluded.source_code,confidence=excluded.confidence,raw=excluded.raw;
        linked_count:=linked_count+1;
      end if;
    end if;

    insert into plm.erp_vendor(vendor_code,company_code,factory_id,name,active,country_code,erp_created_at,erp_updated_at,raw,imported_at)
    values(v.vendor_code,v.company_code,factory_uuid,coalesce(v.vendor_desc,''),upper(btrim(coalesce(v.active,'')))='Y',v.country_code,v.created_time,v.mod_time,to_jsonb(v),now())
    on conflict(vendor_code) do update set company_code=excluded.company_code,
      factory_id=coalesce(excluded.factory_id,plm.erp_vendor.factory_id),name=excluded.name,active=excluded.active,
      country_code=excluded.country_code,erp_created_at=excluded.erp_created_at,erp_updated_at=excluded.erp_updated_at,
      raw=excluded.raw,imported_at=excluded.imported_at,updated_at=now();
    vendor_count:=vendor_count+1;
  end loop;

  update core.factory f set status='inactive',updated_at=now()
  where f.id in (
    select r.factory_id from core.factory_source_ref r join coldlion.vendor cv
      on cv.vendor_code=r.source_id and cv.company_code='EDGEHOME' and cv.last_seen_at>now()-interval '3 days'
    where r.source_system='coldlion' and r.source_table='vendors'
      and not exists(select 1 from plm.vendor_exclusion e where e.source_system='coldlion' and e.source_table='vendors' and e.source_id=cv.vendor_code)
    group by r.factory_id having bool_or(upper(btrim(coalesce(cv.active,'')))='Y')=false
  ) and f.status is distinct from 'inactive';
  return jsonb_build_object('entity','erp_vendor','applied',true,'rows',vendor_count,'linked',linked_count);
end
$function$;

revoke all on function plm.sync_erp_vendor_from_landing(boolean) from public, anon, authenticated;
grant execute on function plm.sync_erp_vendor_from_landing(boolean) to service_role;

do $unit6$
begin
  if to_regclass('coldlion.salesperson') is not null and exists(select 1 from coldlion.salesperson) then
    perform * from plm.import_coldlion_salespersons();
  end if;
  if to_regclass('coldlion.season') is not null and exists(select 1 from coldlion.season) then
    perform * from plm.import_coldlion_seasons();
  end if;
end
$unit6$;

do $run_syncs$
begin
  perform plm.sync_core_merch_group_from_coldlion(true);
  perform plm.sync_core_product_size_from_coldlion(true);
  perform plm.sync_erp_vendor_from_landing(true);
end
$run_syncs$;

do $cron$
begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname='coldlion-core-property-sync';
    perform cron.schedule('coldlion-core-property-sync','30 15 * * *',
      $job$ select plm.sync_core_licensor_from_coldlion(true);
select plm.sync_core_property_from_coldlion(true);
select plm.sync_core_merch_group_from_coldlion(true);
select plm.sync_core_product_size_from_coldlion(true);
select plm.sync_erp_vendor_from_landing(true);
select * from plm.import_coldlion_salespersons();
select * from plm.import_coldlion_seasons(); $job$);
    perform cron.unschedule(jobid) from cron.job where jobname='coldlion-nightly-masters-sync';
    perform cron.schedule('coldlion-nightly-masters-sync','30 6 * * *',
      $job$ select plm.sync_core_licensor_from_coldlion(true);
select plm.sync_core_property_from_coldlion(true);
select plm.sync_core_merch_group_from_coldlion(true);
select plm.sync_core_product_size_from_coldlion(true);
select plm.sync_erp_vendor_from_landing(true);
select * from plm.import_coldlion_salespersons();
select * from plm.import_coldlion_seasons(); $job$);
  end if;
end
$cron$;

commit;

