-- derived-from: none
-- catalog-verification: no-op data only, moves one existing tracker row; the block raises unless exactly one Generic row results.
-- #7835: move the Style Tracker row for EHT8RCASU01 from Licensed to Generic.
-- Owner, Albert Hazan, chat, 2026-12-18: "EHT8RCASU01 is an isolated case where we
-- originally designed it to be Subaru licensed (CW001) but in the end took the logo
-- off and sold as generic (EH001)." The grid has no way to move a row between tabs.
--
-- One existing row changes tab and takes the next free Generic row number. Its id,
-- history and item link stay. The Generic tab reads the customer text from
-- special_customer, so the existing text is copied there; nothing is removed.
-- Where the row does not exist or was already moved, nothing happens.
-- Rollback (forward fix): set tracker_type 'licensed', source_sheet 'License.Style',
-- source_row_number 12328 on the same id and drop the special_customer key.

do $move$
declare
  v_row public.style_tracker_rows%rowtype;
begin
  perform set_config('lock_timeout', '5s', true);
  select * into v_row from public.style_tracker_rows
   where id = '8186bafc-5613-4877-8d04-71b7186cd8de' for update;
  if not found or v_row.tracker_type = 'generic' then
    raise notice '#7835: EHT8RCASU01 tracker row absent or already Generic; nothing to do';
    return;
  end if;
  if (v_row.sku, v_row.tracker_type, v_row.source_sheet, v_row.licensor)
     is distinct from ('EHT8RCASU01', 'licensed', 'License.Style', null::text) then
    raise exception '#7835: EHT8RCASU01 tracker row changed since 2026-12-23; review before running';
  end if;

  update public.style_tracker_rows r
     set tracker_type = 'generic',
         source_sheet = 'Generic.Style',
         source_row_number = (select coalesce(max(g.source_row_number), 2) + 1
                                from public.style_tracker_rows g
                               where g.source_workbook_id = v_row.source_workbook_id
                                 and g.source_sheet = 'Generic.Style'),
         row_data = coalesce(r.row_data, '{}'::jsonb)
                    || jsonb_strip_nulls(jsonb_build_object('special_customer', v_row.customer))
   where r.id = v_row.id;

  if (select count(*) from public.style_tracker_rows
       where upper(btrim(sku)) = 'EHT8RCASU01' and tracker_type = 'generic') <> 1
     or exists (select 1 from public.style_tracker_rows
                 where upper(btrim(sku)) = 'EHT8RCASU01' and tracker_type = 'licensed') then
    raise exception '#7835: EHT8RCASU01 is not exactly one Generic row after the move';
  end if;
end $move$;
