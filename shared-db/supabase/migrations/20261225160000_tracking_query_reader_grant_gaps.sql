-- popcre/shared-db#7051 (review finding on #7050). Close three gaps in the
-- read-only tracking_query_reader role created by 20261225120000.
-- derived-from: none
--
-- 1. Production sales-order anchor: grant dflow_prod.v_prod_order_sales_order_link
--    (the plm.* view is the sandbox copy; 20261022221940:4-15).
-- 2. Both link views are security_invoker and read coldlion.prod_history_line as
--    well as order_history_line; grant the missing prod_history_line.
-- 3. coldlion history tables and plm stage tables run RLS with no policy for
--    this role, so SELECT returned zero rows. Add SELECT-only policies scoped to
--    tracking_query_reader (same pattern as 20261022221940:289-292).
--
-- Every step is guarded: absent relations (from-empty replay) are skipped.
-- No writes, no login change, no other role touched.
-- ROLLBACK (forward fix): drop the policies named tracking_query_reader_read and
-- revoke the two grants below.

begin;
set lock_timeout = '5s';
set statement_timeout = '5min';

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'tracking_query_reader') then
    raise exception 'ABORT #7051: role tracking_query_reader missing';
  end if;

  if to_regclass('dflow_prod.v_prod_order_sales_order_link') is not null then
    grant select on dflow_prod.v_prod_order_sales_order_link to tracking_query_reader;
  end if;
  if to_regclass('coldlion.prod_history_line') is not null then
    grant select on coldlion.prod_history_line to tracking_query_reader;
  end if;

  if to_regclass('coldlion.order_history_line') is not null then
    drop policy if exists tracking_query_reader_read on coldlion.order_history_line;
    create policy tracking_query_reader_read on coldlion.order_history_line for select to tracking_query_reader using (true);
  end if;
  if to_regclass('coldlion.prod_history_line') is not null then
    drop policy if exists tracking_query_reader_read on coldlion.prod_history_line;
    create policy tracking_query_reader_read on coldlion.prod_history_line for select to tracking_query_reader using (true);
  end if;
  if to_regclass('plm.stage') is not null then
    drop policy if exists tracking_query_reader_read on plm.stage;
    create policy tracking_query_reader_read on plm.stage for select to tracking_query_reader using (true);
  end if;
  if to_regclass('plm.stage_duration') is not null then
    drop policy if exists tracking_query_reader_read on plm.stage_duration;
    create policy tracking_query_reader_read on plm.stage_duration for select to tracking_query_reader using (true);
  end if;
  if to_regclass('plm.prod_stage_progress') is not null then
    drop policy if exists tracking_query_reader_read on plm.prod_stage_progress;
    create policy tracking_query_reader_read on plm.prod_stage_progress for select to tracking_query_reader using (true);
  end if;
  if to_regclass('plm.prod_stage_option') is not null then
    drop policy if exists tracking_query_reader_read on plm.prod_stage_option;
    create policy tracking_query_reader_read on plm.prod_stage_option for select to tracking_query_reader using (true);
  end if;
end $$;

commit;
