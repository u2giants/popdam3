-- Work issue #8147.
-- derived-from: 20260721143000, 20261225091103
--
-- 1. u2giants/popdam3#1858: choosing or clearing a Master Data Depth is written to the
--    cell audit log (column DEPTH) with the user and time. Everything else in
--    log_style_tracker_row_audit is unchanged.
-- 2. u2giants/popdam3#1032: clear_dam_buy_sheet_import refuses an upload that is no
--    longer the caller's latest, under the import lock it already takes. Everything
--    else in the function is unchanged.

create or replace function public.log_style_tracker_row_audit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $function$
declare
  v_key text;
  v_old_depth text;
  v_new_depth text;
  v_context text;
begin
  if tg_op = 'INSERT' then
    insert into public.style_tracker_audit_log (
      event_type, style_tracker_row_id, source_sheet, source_row_number, metadata, changed_by
    ) values (
      'row_added', new.id, new.source_sheet, new.source_row_number,
      jsonb_build_object('tracker_type', new.tracker_type), auth.uid()
    );
    return new;
  end if;

  for v_key in
    select distinct key
    from (
      select jsonb_object_keys(coalesce(old.row_data, '{}'::jsonb)) as key
      union
      select jsonb_object_keys(coalesce(new.row_data, '{}'::jsonb)) as key
    ) keys
    where key ~ '^[A-Z]{1,2}$'
    order by key
  loop
    if (old.row_data -> v_key) is distinct from (new.row_data -> v_key) then
      insert into public.style_tracker_audit_log (
        event_type, style_tracker_row_id, source_sheet, source_row_number,
        column_letter, old_value, new_value, metadata, changed_by
      ) values (
        'cell_update', new.id, new.source_sheet, new.source_row_number,
        v_key, old.row_data -> v_key, new.row_data -> v_key,
        jsonb_build_object('tracker_type', new.tracker_type), auth.uid()
      );
    end if;
  end loop;

  if old.customer_id is distinct from new.customer_id then
    insert into public.style_tracker_audit_log (
      event_type, style_tracker_row_id, source_sheet, source_row_number,
      field_key, column_letter, old_value, new_value, metadata, changed_by
    ) values (
      'cell_update', new.id, new.source_sheet, new.source_row_number,
      'customer', 'E', to_jsonb(old.customer_id), to_jsonb(new.customer_id),
      jsonb_build_object('tracker_type', new.tracker_type, 'value_type', 'core.customer.id'), auth.uid()
    );
  end if;

  -- A Depth choice lives in its own column, not row_data. The transfer function
  -- clears it once the linked DesignFlow item holds the same Depth; only a clear made
  -- by that function (read from the call stack) is marked, so the history does not
  -- read as someone removing the Depth.
  if old.staged_product_depth_id is distinct from new.staged_product_depth_id then
    select d.label into v_old_depth from core.product_depth d where d.id = old.staged_product_depth_id;
    select d.label into v_new_depth from core.product_depth d where d.id = new.staged_product_depth_id;
    get diagnostics v_context = pg_context;
    insert into public.style_tracker_audit_log (
      event_type, style_tracker_row_id, source_sheet, source_row_number,
      field_key, column_letter, old_value, new_value, metadata, changed_by
    ) values (
      'cell_update', new.id, new.source_sheet, new.source_row_number,
      'product_depth', 'DEPTH', to_jsonb(v_old_depth), to_jsonb(v_new_depth),
      jsonb_build_object('tracker_type', new.tracker_type, 'copied_to_designflow',
        new.staged_product_depth_id is null and strpos(v_context, 'transfer_style_tracker_staged_depth(') > 0), auth.uid()
    );
  end if;

  return new;
end;
$function$;

create or replace trigger trg_style_tracker_row_audit
  after insert or update of row_data, customer_id, staged_product_depth_id on public.style_tracker_rows
  for each row execute function public.log_style_tracker_row_audit();

CREATE OR REPLACE FUNCTION public.clear_dam_buy_sheet_import(p_import_id uuid DEFAULT NULL::uuid, p_apply boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'plm', 'public', 'core', 'dam', 'pg_temp'
AS $function$
declare
  v_actor    uuid := auth.uid();
  v_imp      dam.order_buy_sheet_import%rowtype;
  v_created  uuid[];
  v_updated  jsonb;
  v_orders   uuid[];
  v_empty    uuid[];
  v_r        jsonb;
begin
  if v_actor is null then
    raise exception 'clear_dam_buy_sheet_import: authentication required' using errcode = '42501';
  end if;
  -- #6520 sandbox-only guard: refuses everywhere the enable row is absent
  -- (production); the preview/sandbox database carries it as data.
  if not exists (
    select 1 from public.admin_config
     where key = 'SANDBOX_ENABLED_TOOLS'
       and value @> '["clear_dam_buy_sheet_import"]'::jsonb
  ) then
    raise exception 'clear_dam_buy_sheet_import: sandbox-only tool, not enabled on this database (admin_config.SANDBOX_ENABLED_TOOLS)'
      using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('import_dam_buy_sheet'));
  if p_import_id is null then
    select * into v_imp from dam.order_buy_sheet_import
     where imported_by = v_actor order by imported_at desc, id desc limit 1;
  else
    select * into v_imp from dam.order_buy_sheet_import where id = p_import_id;
  end if;
  if v_imp.id is null then
    raise exception 'clear_dam_buy_sheet_import: no buy-sheet import to clear' using errcode = 'P0002';
  end if;
  if v_imp.imported_by is distinct from v_actor then
    raise exception 'clear_dam_buy_sheet_import: only the person who uploaded this buy sheet can clear it' using errcode = '42501';
  end if;
  -- Uploads are undone newest first: an older undo would restore quantities a newer upload set.
  if exists (
    select 1 from dam.order_buy_sheet_import n
     where n.imported_by = v_actor
       and (n.imported_at, n.id) > (v_imp.imported_at, v_imp.id)
  ) then
    raise exception 'clear_dam_buy_sheet_import: you have uploaded another buy sheet since; close this and open Clear again' using errcode = 'P0001';
  end if;

  -- Lines this import created: still carrying its own popdam_buy_sheet ref.
  select coalesce(array_agg(distinct l.id), '{}') into v_created
    from jsonb_array_elements(v_imp.result) r
    join plm.production_order_line l on l.id = (r ->> 'line_id')::uuid
   where r ->> 'outcome' = 'new' and l.source_system = 'popdam_buy_sheet'
     and exists (select 1 from plm.production_order_line_source_ref s
                  where s.production_order_line_id = l.id and s.source_system = 'popdam_buy_sheet'
                    and s.source_id = coalesce(r ->> 'source_ref', l.source_id));
  -- Lines this import updated, with what to restore.
  select coalesce(jsonb_agg(r), '[]'::jsonb) into v_updated
    from jsonb_array_elements(v_imp.result) r
   where r ->> 'outcome' = 'updated' and r ->> 'line_id' is not null
     and exists (select 1 from plm.production_order_line l where l.id = (r ->> 'line_id')::uuid);
  select coalesce(array_agg(distinct production_order_id), '{}') into v_orders
    from plm.production_order_line where id = any (v_created);
  -- Orders the import created that would be left with no lines.
  select coalesce(array_agg(o.id), '{}') into v_empty
    from plm.production_order o
   where o.id = any (v_orders) and o.source_system = 'popdam_buy_sheet'
     and o.metadata ->> 'created_via' = 'popdam_buy_sheet'
     and not exists (select 1 from plm.production_order_line l
                      where l.production_order_id = o.id and not (l.id = any (v_created)));

  if exists (select 1 from plm.production_order_line_source_ref s
              where s.source_system = 'coldlion'
                and (s.production_order_line_id = any (v_created)
                     or s.production_order_line_id in (select (u ->> 'line_id')::uuid from jsonb_array_elements(v_updated) u))) then
    raise exception 'clear_dam_buy_sheet_import: a line from this buy sheet is now linked to ColdLion; nothing was cleared' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(v_imp.result) r
               join plm.production_order_line l on l.id = (r ->> 'line_id')::uuid
               join plm.production_order o on o.id = l.production_order_id
              where l.id = any (v_created) and nullif(btrim(coalesce(r ->> 'order_number', '')), '') is null
                and btrim(o.production_order_number) <> '') then
    raise exception 'clear_dam_buy_sheet_import: a real PO number has since been put on an order from this buy sheet; nothing was cleared' using errcode = 'P0001';
  end if;

  if p_apply then
    delete from plm.production_order_line_source_ref where production_order_line_id = any (v_created);
    delete from plm.production_order_line where id = any (v_created);
    for v_r in select * from jsonb_array_elements(v_updated)
    loop
      update plm.production_order_line
         set quantity_ordered = (v_r ->> 'previous_quantity')::numeric,
             metadata = coalesce(metadata, '{}'::jsonb) - 'buy_sheet',
             assortment_id = case when coalesce((v_r ->> 'assortment_set')::boolean, false)
                                  then v_r ->> 'previous_assortment_id' else assortment_id end,
             case_pack = case when v_r ? 'previous_case_pack' then (v_r ->> 'previous_case_pack')::numeric else case_pack end,
             item_id = case when v_r ? 'previous_item_id' then (v_r ->> 'previous_item_id')::uuid else item_id end,
             master_data_match_status = case when v_r ? 'previous_match_status'
                                             then v_r ->> 'previous_match_status' else master_data_match_status end,
             updated_at = now()
       where id = (v_r ->> 'line_id')::uuid;
      delete from plm.production_order_line_source_ref
       where production_order_line_id = (v_r ->> 'line_id')::uuid and source_system = 'popdam_buy_sheet'
         and (v_r ->> 'source_ref' is null or source_id = v_r ->> 'source_ref');
    end loop;
    delete from plm.production_order_source_ref where production_order_id = any (v_empty);
    delete from dam.order_tracking_ext where order_id = any (v_empty);
    delete from plm.production_order where id = any (v_empty);
    delete from dam.order_buy_sheet_import where id = v_imp.id;
  end if;

  return jsonb_build_object(
    'applied', p_apply, 'import_id', v_imp.id, 'file_name', v_imp.file_name,
    'imported_at', v_imp.imported_at,
    'lines_to_delete', cardinality(v_created),
    'lines_to_restore', jsonb_array_length(v_updated),
    'orders_to_delete', cardinality(v_empty));
end;
$function$;
