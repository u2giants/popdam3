-- Issue #7658 (u2giants/theoracle#768 B4). Read-only access for The Oracle to
-- DesignFlow RFQ costing, so its item journey can cite the costing stage.
-- derived-from: none
--
-- Owner approval (Albert Hazan, 2026-12-02 8:34 PM EST), exact words:
-- "yes, give it read access to DesignFlow." Costing source named by him on
-- 2026-12-13: "costing is in RFQ (part of designflow)".
--
-- WHAT THIS DOES: SELECT plus one SELECT-only row policy for the existing
-- role oracle_directory_reader on exactly two plm tables (RFQ items and vendor
-- quotes). No writes, no other role changes. Guarded per table; skipped where
-- a table or the role is absent.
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
  if to_regclass('plm."RFQItem"') is not null then
    grant select on plm."RFQItem" to oracle_directory_reader;
    drop policy if exists oracle_directory_reader_read on plm."RFQItem";
    create policy oracle_directory_reader_read on plm."RFQItem"
      for select to oracle_directory_reader using (true);
  end if;
  if to_regclass('plm."RFQVendor"') is not null then
    grant select on plm."RFQVendor" to oracle_directory_reader;
    drop policy if exists oracle_directory_reader_read on plm."RFQVendor";
    create policy oracle_directory_reader_read on plm."RFQVendor"
      for select to oracle_directory_reader using (true);
  end if;
end $$;

commit;
