-- #7835 slice 2a: current-item readers leave out EP001 rows and rows that are
-- inactive and no longer on ColdLion's item list; nothing is removed and
-- ColdLion's own inactive items stay. Rollback-only, synthetic rows.
begin;
do $contract$
declare
  p text := 'ZZ7835R';
  v_live uuid; v_clinactive uuid; v_gone uuid; v_ep uuid; v_ghost uuid; v_moved uuid; v_legacy uuid;
  v_rows bigint;
  v_before integer;
  v_after integer;
begin
  insert into coldlion.sync_run (endpoint, company_code, requested_by, status, finished_at)
  values ('/itemDetails', 'ZZCO', 'coldlion-landing sync-masters', 'succeeded', now());
  select eligible_count into v_before
  from public.sync_new_items_into_style_tracker(true, '2026-11-30'::timestamptz);

  insert into plm.item (item_number, style_number, name, status, source_system, source_id, raw, created_at)
  values (p || 'LIVE', null, p || 'LIVE', 'active', 'coldlion', 'ZZCO|CW001|' || p || 'LIVE',
          '{"companyCode":"ZZCO","divisionCode":"CW001"}', '2026-12-01') returning id into v_live;
  insert into plm.item (item_number, style_number, name, status, source_system, source_id, raw, created_at)
  values (p || 'CLOFF', null, p || 'CLOFF', 'inactive', 'coldlion', 'ZZCO|CW001|' || p || 'CLOFF',
          '{"companyCode":"ZZCO","divisionCode":"CW001"}', '2026-12-01') returning id into v_clinactive;
  insert into plm.item (item_number, style_number, name, status, source_system, source_id, raw, created_at)
  values (p || 'GONE', null, p || 'GONE', 'inactive', 'coldlion', 'ZZCO|CW001|' || p || 'GONE',
          '{"companyCode":"ZZCO","divisionCode":"CW001"}', '2026-12-01') returning id into v_gone;
  insert into plm.item (item_number, style_number, name, status, source_system, source_id, raw, created_at)
  values (p || 'EP', null, p || 'EP', 'active', 'coldlion', 'ZZCO|EP001|' || p || 'EP',
          '{"companyCode":"ZZCO","divisionCode":"EP001"}', '2026-12-01') returning id into v_ep;
  -- The same number: an old-division row ColdLion no longer lists, and the live one.
  insert into plm.item (item_number, name, status, source_system, source_id, raw)
  values (p || 'MOVE', p || 'MOVE', 'inactive', 'coldlion', 'ZZCO|CW001|' || p || 'MOVE',
          '{"companyCode":"ZZCO","divisionCode":"CW001"}') returning id into v_ghost;
  insert into plm.item (item_number, name, status, source_system, source_id, raw)
  values (p || 'MOVE', p || 'MOVE', 'active', 'coldlion', 'ZZCO|SP001|' || p || 'MOVE',
          '{"companyCode":"ZZCO","divisionCode":"SP001"}') returning id into v_moved;
  insert into plm.legacy_erp_item_identity (id, external_id)
  values (gen_random_uuid(), p || 'MOVE') returning id into v_legacy;

  insert into plm.item_import (company_code, division_code, item_no, raw, item_id)
  select 'ZZCO', raw ->> 'divisionCode', item_number, '{}', id
  from plm.item where id in (v_live, v_clinactive, v_ep, v_moved);

  if (select string_agg(i.name, ',' order by i.name, i.source_id)
      from plm.item_not_current n join plm.item i on i.id = n.id
      where i.name like p || '%')
     is distinct from p || 'EP,' || p || 'GONE,' || p || 'MOVE' then
    raise exception 'the hidden set is wrong';
  end if;

  if (select count(*) from api.plm_item_list where source_id like p || '%') <> 6
     or (select string_agg(source_id || ':' || division_code, ',' order by source_id, division_code)
         from api.plm_item_list where source_id like p || '%' and is_current)
        is distinct from p || 'CLOFF:CW001,' || p || 'LIVE:CW001,' || p || 'MOVE:SP001' then
    raise exception 'api.plm_item_list is_current is wrong';
  end if;
  if (select id from api.plm_item_list where source_id = p || 'MOVE' and division_code = 'SP001')
     is distinct from v_legacy then
    raise exception 'the legacy id did not go to the live row';
  end if;
  if (select count(*) from api.pim_item_picker where item_number like p || '%') <> 6
     or (select count(*) from api.pim_item_picker where item_number like p || '%' and is_current) <> 3 then
    raise exception 'api.pim_item_picker is_current is wrong';
  end if;
  if (select count(*) from api.global_search where entity_type = 'plm_item' and title like p || '%') <> 3 then
    raise exception 'api.global_search still returns hidden items';
  end if;
  if exists (select 1 from plm.item_missing_attribution
             where id in (v_gone, v_ep, v_ghost))
     or not exists (select 1 from plm.item_missing_attribution where id = v_live) then
    raise exception 'plm.item_missing_attribution is wrong';
  end if;

  -- New-item auto-add offers LIVE, CLOFF and the live MOVE row; never the hidden three.
  select eligible_count into v_after
  from public.sync_new_items_into_style_tracker(true, '2026-11-30'::timestamptz);
  if v_after - v_before <> 3 then
    raise exception 'auto-add offers % new rows, expected 3', v_after - v_before;
  end if;

  -- History: a tracker row already linked to a hidden item keeps its link, and a
  -- new row for a moved number links to the live item.
  insert into public.style_tracker_rows (source_workbook_id, source_sheet, source_row_number, tracker_type, sku)
  values (p, 'License.Style', 1, 'licensed', p || 'GONE'),
         (p, 'License.Style', 2, 'licensed', p || 'MOVE'),
         (p, 'License.Style', 3, 'licensed', p || 'GONE');
  insert into plm.style_tracker_item_bridge (style_tracker_row_id, source_workbook_id, source_sheet, tracker_type, plm_item_id)
  select id, p, source_sheet, tracker_type, v_gone from public.style_tracker_rows where source_workbook_id = p and source_row_number = 1;
  -- Saved SKU matches still pointing at hidden items: never taken up by a new
  -- row, and an existing link (to the hidden item or to another) is kept.
  insert into plm.style_tracker_value_resolution
    (field_key, raw_value, normalized_value, resolution_type, target_schema, target_table, target_id, target_label)
  select 'sku', s.sku, plm.normalize_style_tracker_value('sku', s.sku), 'canonical', 'plm', 'item', s.item, 'zz'
  from (values (p || 'GONE', v_gone), (p || 'MOVE', v_ghost)) as s(sku, item);
  insert into public.style_tracker_rows (source_workbook_id, source_sheet, source_row_number, tracker_type, sku)
  values (p, 'License.Style', 4, 'licensed', p || 'GONE');
  insert into plm.style_tracker_item_bridge (style_tracker_row_id, source_workbook_id, source_sheet, tracker_type, plm_item_id)
  select id, p, source_sheet, tracker_type, v_live from public.style_tracker_rows where source_workbook_id = p and source_row_number = 4;
  -- Legacy ERP records of hidden numbers: automatic (GONE) and saved (EP).
  insert into plm.legacy_erp_item_identity (id, external_id, style_number)
  values (gen_random_uuid(), p || 'GONE', p || 'GONE'), (gen_random_uuid(), p || 'EP', p || 'EP');
  insert into plm.style_tracker_value_resolution
    (field_key, raw_value, normalized_value, resolution_type, target_schema, target_table, target_id, target_label)
  select 'sku', p || 'EP', plm.normalize_style_tracker_value('sku', p || 'EP'), 'canonical', 'public', 'erp_items_current', l.id, 'zz'
  from plm.legacy_erp_item_identity l where l.external_id = p || 'EP';
  insert into public.style_tracker_rows (source_workbook_id, source_sheet, source_row_number, tracker_type, sku)
  values (p, 'License.Style', 5, 'licensed', p || 'EP');
  perform plm.refresh_style_tracker_item_bridge();
  select count(*) into v_rows
  from public.style_tracker_rows r join plm.style_tracker_item_bridge b on b.style_tracker_row_id = r.id
  where r.source_workbook_id = p
    and ((r.sku = p || 'GONE' and b.plm_item_id = v_gone and b.match_status = 'matched')
      or (r.sku = p || 'MOVE' and b.plm_item_id = v_moved));
  if v_rows <> 2 then
    raise exception 'tracker linking is wrong (% of 2)', v_rows;
  end if;
  -- Another row's link never makes a hidden item a candidate for a new row.
  if exists (select 1 from public.style_tracker_rows r
             join plm.style_tracker_item_bridge b on b.style_tracker_row_id = r.id
             where r.source_workbook_id = p and r.source_row_number = 3 and b.plm_item_id is not null) then
    raise exception 'a new tracker row was linked to a hidden item';
  end if;
  if not exists (select 1 from public.style_tracker_rows r
                 join plm.style_tracker_item_bridge b on b.style_tracker_row_id = r.id
                 where r.source_workbook_id = p and r.source_row_number = 4 and b.plm_item_id = v_live) then
    raise exception 'a saved match to a hidden item replaced an existing link';
  end if;
  if exists (select 1 from public.style_tracker_rows r
             join plm.style_tracker_item_bridge b on b.style_tracker_row_id = r.id
             where r.source_workbook_id = p and r.source_row_number in (3, 5)
               and (b.plm_item_id is not null or b.erp_item_id is not null or b.match_status = 'matched')) then
    raise exception 'a new tracker row was matched to a hidden legacy record';
  end if;
  -- History keeps its legacy record too.
  if not exists (select 1 from public.style_tracker_rows r
                 join plm.style_tracker_item_bridge b on b.style_tracker_row_id = r.id
                 join plm.legacy_erp_item_identity l on l.id = b.erp_item_id
                 where r.source_workbook_id = p and r.source_row_number = 1 and l.external_id = p || 'GONE') then
    raise exception 'a row linked to a hidden item lost its legacy match';
  end if;
end
$contract$;

-- Signed-in users can read the two filtered views through their own rights.
set local role authenticated;
select count(*) > -1 from api.pim_item_picker;
select count(*) > -1 from api.global_search;
select count(*) > -1 from api.plm_item_list;
reset role;
rollback;
