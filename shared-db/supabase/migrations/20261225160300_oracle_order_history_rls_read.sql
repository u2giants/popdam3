-- Issue #7378 (u2giants/theoracle#768). Row-level read policies for The Oracle's
-- reader login on the seven order tables granted by 20261225154312.
-- derived-from: none
--
-- Owner approval (Albert Hazan, 2026-12-02 8:15 AM EST), exact words:
-- "Yes, grant read access".
--
-- WHY: the earlier migration granted SELECT, but these tables have row-level
-- security on and no policy names oracle_directory_reader, so it saw 0 rows.
-- WHAT THIS DOES: one SELECT-only policy per table, for oracle_directory_reader
-- only, using (true). No writes, no other role's policies change.
-- Guarded per relation; skipped where the table or role is absent.
-- ROLLBACK (forward fix): drop policy oracle_directory_reader_read on each table.

begin;
set lock_timeout = '5s';
set statement_timeout = '5min';

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'oracle_directory_reader') then
    raise notice 'oracle_directory_reader absent on this target; skipping';
    return;
  end if;
  if to_regclass('coldlion.order_history_line') is not null then
    drop policy if exists oracle_directory_reader_read on coldlion.order_history_line;
    create policy oracle_directory_reader_read on coldlion.order_history_line
      for select to oracle_directory_reader using (true);
  end if;
  if to_regclass('coldlion.order_history_pick_ticket_ref') is not null then
    drop policy if exists oracle_directory_reader_read on coldlion.order_history_pick_ticket_ref;
    create policy oracle_directory_reader_read on coldlion.order_history_pick_ticket_ref
      for select to oracle_directory_reader using (true);
  end if;
  if to_regclass('coldlion.order_history_invoice_ref') is not null then
    drop policy if exists oracle_directory_reader_read on coldlion.order_history_invoice_ref;
    create policy oracle_directory_reader_read on coldlion.order_history_invoice_ref
      for select to oracle_directory_reader using (true);
  end if;
  if to_regclass('plm.production_order') is not null then
    drop policy if exists oracle_directory_reader_read on plm.production_order;
    create policy oracle_directory_reader_read on plm.production_order
      for select to oracle_directory_reader using (true);
  end if;
  if to_regclass('plm.production_order_line') is not null then
    drop policy if exists oracle_directory_reader_read on plm.production_order_line;
    create policy oracle_directory_reader_read on plm.production_order_line
      for select to oracle_directory_reader using (true);
  end if;
  if to_regclass('plm.prod_order_milestone_schedule') is not null then
    drop policy if exists oracle_directory_reader_read on plm.prod_order_milestone_schedule;
    create policy oracle_directory_reader_read on plm.prod_order_milestone_schedule
      for select to oracle_directory_reader using (true);
  end if;
  if to_regclass('plm.licensing_status') is not null then
    drop policy if exists oracle_directory_reader_read on plm.licensing_status;
    create policy oracle_directory_reader_read on plm.licensing_status
      for select to oracle_directory_reader using (true);
  end if;
end $$;

commit;
