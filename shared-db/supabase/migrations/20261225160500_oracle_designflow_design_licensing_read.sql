-- Issue #7422 (u2giants/theoracle#768). Read-only access for The Oracle to
-- DesignFlow design and licensing records, so its item journey can cite them.
-- derived-from: none
--
-- Owner approval (Albert Hazan, 2026-12-02 8:34 PM EST), exact words:
-- "yes, give it read access to DesignFlow."
--
-- WHAT THIS DOES: SELECT plus one SELECT-only row policy for the existing
-- role oracle_directory_reader on exactly four plm tables. Row security is on
-- for these tables, so the grant alone would return 0 rows. No writes, no
-- other role changes. Guarded per table; skipped where a table or the role is
-- absent. Schema usage on plm was granted by 20261225154312.
-- ROLLBACK (forward fix): drop the policies and revoke the grants.

begin;
set lock_timeout = '5s';
set statement_timeout = '5min';

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'oracle_directory_reader') then
    raise notice 'oracle_directory_reader absent on this target; skipping';
    return;
  end if;
  if exists (select 1 from pg_namespace where nspname = 'plm') then
    grant usage on schema plm to oracle_directory_reader;
  end if;
  if to_regclass('plm.item') is not null then
    grant select on plm.item to oracle_directory_reader;
    drop policy if exists oracle_directory_reader_read on plm.item;
    create policy oracle_directory_reader_read on plm.item
      for select to oracle_directory_reader using (true);
  end if;
  if to_regclass('plm.designflow_item') is not null then
    grant select on plm.designflow_item to oracle_directory_reader;
    drop policy if exists oracle_directory_reader_read on plm.designflow_item;
    create policy oracle_directory_reader_read on plm.designflow_item
      for select to oracle_directory_reader using (true);
  end if;
  if to_regclass('plm.licensing_feedback') is not null then
    grant select on plm.licensing_feedback to oracle_directory_reader;
    drop policy if exists oracle_directory_reader_read on plm.licensing_feedback;
    create policy oracle_directory_reader_read on plm.licensing_feedback
      for select to oracle_directory_reader using (true);
  end if;
  if to_regclass('plm."licensingMilestone"') is not null then
    grant select on plm."licensingMilestone" to oracle_directory_reader;
    drop policy if exists oracle_directory_reader_read on plm."licensingMilestone";
    create policy oracle_directory_reader_read on plm."licensingMilestone"
      for select to oracle_directory_reader using (true);
  end if;
end $$;

commit;
