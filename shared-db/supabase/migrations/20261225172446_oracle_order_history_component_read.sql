-- Issue #7661 (claim) for u2giants/theoracle#768 B4. Read-only access for The Oracle
-- to Coldlion sales-order-line components, so its item journey can show
-- shipped quantity per order line (dispatch evidence).
-- derived-from: none
--
-- Owner approval (Albert Hazan, 2026-12-02 8:15 AM EST), exact words:
-- "Yes, grant read access".
--
-- WHAT THIS DOES: SELECT plus one SELECT-only row policy for the existing role
-- oracle_directory_reader on exactly one table, coldlion.order_history_component.
-- No writes, no other role changes. Guarded; skipped where the table or the
-- role is absent. Schema usage on coldlion was granted by 20261225154312.
-- ROLLBACK (forward fix): drop the policy and revoke the grant.

begin;
set lock_timeout = '5s';
set statement_timeout = '5min';

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'oracle_directory_reader') then
    raise notice 'oracle_directory_reader absent on this target; skipping';
    return;
  end if;
  if to_regclass('coldlion.order_history_component') is not null then
    grant select on coldlion.order_history_component to oracle_directory_reader;
    drop policy if exists oracle_directory_reader_read on coldlion.order_history_component;
    create policy oracle_directory_reader_read on coldlion.order_history_component
      for select to oracle_directory_reader using (true);
  end if;
end $$;

commit;
