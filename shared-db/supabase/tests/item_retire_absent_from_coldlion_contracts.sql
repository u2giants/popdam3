-- #7835 slice 2b: retirement of items ColdLion deleted. Everything rolls back.
\set ON_ERROR_STOP on

begin;

insert into ingest.sync_run (id, source_system, source_name, status, started_at, metadata) values
  ('7835b000-0000-0000-0000-000000000001', 'coldlion', 'item_taxonomy_resolver', 'succeeded', now() - interval '6 hours', '{"absence_judged":true}'),
  ('7835b000-0000-0000-0000-000000000002', 'coldlion', 'item_taxonomy_resolver', 'succeeded', now(), '{}');
insert into coldlion.sync_run (id, endpoint, requested_by)
values ('7835b000-0000-0000-0000-000000000009', '/itemDetails', 'coldlion-item-sweep');

delete from plm.item_import;
delete from coldlion.item_header;

-- Ten listed items stand for the rest of the catalog, in both reads.
insert into plm.item_import (company_code, division_code, item_no, merch_groups, raw)
select 'EDGEHOME', 'ZZ7835', 'LISTED' || g, '{}', '{}' from generate_series(1, 10) g;
insert into coldlion.item_header (company_code, division_code, item_no, run_id, source_hash, fetched_at, first_seen_at, last_seen_at)
select 'EDGEHOME', 'ZZ7835', 'LISTED' || g, '7835b000-0000-0000-0000-000000000009', repeat('a', 64), now(), now(), now()
  from generate_series(1, 10) g;

insert into plm.item (item_number, status, source_system, source_id, coldlion_missing_since) values
  ('GONE', 'active', 'coldlion', 'EDGEHOME|ZZ7835|GONE', now() - interval '6 hours'),
  ('NEVERSEEN', 'active', 'coldlion', 'EDGEHOME|ZZ7835|NEVERSEEN', now() - interval '6 hours'),
  ('INDETAIL', 'active', 'coldlion', 'EDGEHOME|ZZ7835|INDETAIL', now() - interval '6 hours'),
  ('ONLYDETAIL', 'active', 'coldlion', 'EDGEHOME|ZZ7835|ONLYDETAIL', now() - interval '6 hours'),
  ('FIRSTMISS', 'active', 'coldlion', 'EDGEHOME|ZZ7835|FIRSTMISS', null),
  ('TOOSOON', 'active', 'coldlion', 'EDGEHOME|ZZ7835|TOOSOON', now() - interval '1 hour'),
  ('OLDDIV', 'active', 'coldlion', 'EDGEHOME|EP001|OLDDIV', now() - interval '6 hours'),
  ('LISTED1', 'active', 'coldlion', 'EDGEHOME|ZZ7835|LISTED1', now() - interval '6 hours');

insert into ingest.raw_record (sync_run_id, source_system, source_table, source_id, record_hash, payload)
select '7835b000-0000-0000-0000-000000000001', 'coldlion', 'items', 'EDGEHOME|' || d || '|' || n, 'x', '{}'
  from (values ('ZZ7835', 'GONE'), ('ZZ7835', 'INDETAIL'), ('ZZ7835', 'FIRSTMISS'), ('ZZ7835', 'TOOSOON'), ('EP001', 'OLDDIV'), ('ZZ7835', 'ONLYDETAIL')) v(d, n);
-- Missed by both list reads but still returned by the item-detail read, which
-- names it on its run instead of landing it.
update coldlion.sync_run
   set company_code = 'EDGEHOME', started_at = now(),
       request_params = '{"orphanedWithoutItemHeader":[{"divisionCode":"ZZ7835","itemNo":"ONLYDETAIL","itemPkey":"1"}]}'
 where id = '7835b000-0000-0000-0000-000000000009';

-- The held item qualifies in every way GONE does; only the hold keeps it active.
insert into plm.item (item_number, status, source_system, source_id)
select 'VSZ66NBNX01', 'active', 'coldlion', 'EDGEHOME|CW001|VSZ66NBNX01'
 where not exists (select 1 from plm.item where source_id = 'EDGEHOME|CW001|VSZ66NBNX01');
update plm.item set status = 'active', coldlion_missing_since = now() - interval '6 hours'
 where source_id = 'EDGEHOME|CW001|VSZ66NBNX01';
insert into ingest.raw_record (sync_run_id, source_system, source_table, source_id, record_hash, payload)
values ('7835b000-0000-0000-0000-000000000001', 'coldlion', 'items', 'EDGEHOME|CW001|VSZ66NBNX01', 'x', '{}');
insert into coldlion.item_header (company_code, division_code, item_no, run_id, source_hash, fetched_at, first_seen_at, last_seen_at)
values ('EDGEHOME', 'ZZ7835', 'INDETAIL', '7835b000-0000-0000-0000-000000000009', repeat('a', 64), now(), now(), now());

do $test$
declare
  c_run constant uuid := '7835b000-0000-0000-0000-000000000002';
  v jsonb;
  v_gone text;
begin
  -- An incomplete list changes nothing, whether flagged or short.
  v := plm.retire_coldlion_absent_items(c_run, 10, false, true);
  assert not (v ->> 'judged')::boolean, 'flagged incomplete read was judged';
  v := plm.retire_coldlion_absent_items(c_run, 11, true, true);
  assert not (v ->> 'judged')::boolean, 'short read was judged';
  assert (select status from plm.item where item_number = 'GONE') = 'active', 'incomplete read retired an item';

  -- Observe mode reports but changes no status.
  v := plm.retire_coldlion_absent_items(c_run, 10, true, false);
  assert (v ->> 'candidates')::int = 1, format('observe candidates %s', v);
  assert (select status from plm.item where item_number = 'GONE') = 'active', 'observe mode retired an item';

  -- A null enable value is off.
  v := plm.retire_coldlion_absent_items(c_run, 10, true, null);
  assert (v ->> 'retired')::int = 0, format('null enable retired: %s', v);
  assert (select status from plm.item where item_number = 'GONE') = 'active', 'null enable retired an item';

  v := plm.retire_coldlion_absent_items(c_run, 10, true, true);
  assert (v ->> 'retired')::int = 1, format('expected one retirement, got %s', v);
  select status into v_gone from plm.item where item_number = 'GONE';
  assert v_gone = 'inactive', 'the deleted item stayed active';
  assert (select status from plm.item where source_id = 'EDGEHOME|CW001|VSZ66NBNX01') = 'active',
         'the held item was switched off';
  assert (select count(*) from plm.item where item_number in ('NEVERSEEN', 'INDETAIL', 'ONLYDETAIL', 'FIRSTMISS', 'TOOSOON', 'OLDDIV', 'LISTED1')
                                           and status = 'active') = 7, 'a protected item was retired';
  assert (select coldlion_missing_since from plm.item where item_number = 'FIRSTMISS') is not null, 'first miss not recorded';
  assert (select coldlion_missing_since from plm.item where item_number = 'LISTED1') is null, 'listed item stayed marked';
  assert exists (select 1 from app.db_data_admin_audit_event
                  where action = 'retired_absent_from_coldlion' and operation_id = c_run), 'no retirement record';
  assert not exists (select 1 from plm.taxonomy_sync_alert where source_name = 'coldlion_item_retirement'),
         'alert without linked work';

  -- Listed again: ColdLion's own active flag decides.
  insert into plm.item (item_number, status, source_system, source_id) values
    ('BACKOFF', 'inactive', 'coldlion', 'EDGEHOME|ZZ7835|BACKOFF');
  perform plm.import_item_master_data(jsonb_build_object('sweepId', '7835b000-0000-0000-0000-000000000003',
    'terminalReached', true, 'items',
    (select jsonb_agg(jsonb_build_object('companyCode', 'EDGEHOME', 'divisionCode', 'ZZ7835', 'itemNo', n, 'active', a))
       from (select 'LISTED' || g as n, 'Y' as a from generate_series(1, 10) g
             union all values ('GONE', 'Y'), ('BACKOFF', 'N')) x)));
  assert (select status from plm.item where item_number = 'GONE') = 'active', 'a returned active item stayed off';
  assert (select status from plm.item where item_number = 'BACKOFF') = 'inactive', 'a returned inactive item was switched on';
  delete from plm.item_import where item_no in ('GONE', 'BACKOFF');
  update plm.item set coldlion_missing_since = null, status = 'inactive' where item_number in ('GONE', 'BACKOFF');

  -- Over the limit: none, one alert per day, again the next day.
  insert into plm.item (item_number, status, source_system, source_id, coldlion_missing_since)
  select 'BULK' || g, 'active', 'coldlion', 'EDGEHOME|ZZ7835|BULK' || g, now() - interval '6 hours' from generate_series(1, 51) g;
  insert into ingest.raw_record (sync_run_id, source_system, source_table, source_id, record_hash, payload)
  select '7835b000-0000-0000-0000-000000000001', 'coldlion', 'items', 'EDGEHOME|ZZ7835|BULK' || g, 'x', '{}' from generate_series(1, 51) g;
  v := plm.retire_coldlion_absent_items(c_run, 10, true, true);
  assert (v ->> 'retired')::int = 0 and (v ->> 'candidates')::int = 51, format('limit not held: %s', v);
  v := plm.retire_coldlion_absent_items(c_run, 10, true, true);
  assert (select count(*) from plm.taxonomy_sync_alert where source_name = 'coldlion_item_retirement') = 1, 'alert not once a day';
  update plm.taxonomy_sync_alert set fired_at = now() - interval '25 hours' where source_name = 'coldlion_item_retirement';
  v := plm.retire_coldlion_absent_items(c_run, 10, true, true);
  assert (select count(*) from plm.taxonomy_sync_alert where source_name = 'coldlion_item_retirement') = 2, 'alert did not repeat';

  -- A gap over 48 hours starts the count again.
  update ingest.sync_run set started_at = now() - interval '50 hours' where id = '7835b000-0000-0000-0000-000000000001';
  v := plm.retire_coldlion_absent_items(c_run, 10, true, true);
  assert (v ->> 'candidates')::int = 0, format('stale chain still counted: %s', v);

  -- No complete read for 72 hours raises its own alert.
  update ingest.sync_run set started_at = now() - interval '80 hours', metadata = '{"absence_judged":true}'
   where id = '7835b000-0000-0000-0000-000000000001';
  update ingest.sync_run set metadata = '{}' where id = c_run;
  v := plm.retire_coldlion_absent_items(c_run, 11, true, true);
  assert exists (select 1 from plm.taxonomy_sync_alert
                  where source_name = 'coldlion_item_retirement' and payload ->> 'reason' = 'no_complete_read'),
         'no 72-hour alert';
end
$test$;

rollback;
