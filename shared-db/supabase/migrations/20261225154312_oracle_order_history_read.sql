-- Issue #7378 (u2giants/theoracle#768). Read-only access for The Oracle to
-- sales order history, production orders, milestone schedules and licensing
-- status, so Oracle can build its order process log.
-- derived-from: none
--
-- Owner approval (Albert Hazan, 2026-12-02 8:15 AM EST), exact words:
-- "Yes, grant read access".
--
-- WHAT THIS DOES: gives the existing role oracle_directory_reader (#5776)
-- schema USAGE on coldlion and plm, and SELECT on exactly seven tables.
-- No writes, no functions, no other tables. The role keeps
-- default_transaction_read_only = on and its 30s statement timeout.
--
-- Grants are guarded per relation: a table absent on a target (for example
-- the from-empty replay) is skipped, never created.
-- ROLLBACK (forward fix): revoke the same grants from oracle_directory_reader.

begin;
set lock_timeout = '5s';
set statement_timeout = '5min';

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'oracle_directory_reader') then
    raise notice 'oracle_directory_reader absent on this target; skipping';
    return;
  end if;
  if exists (select 1 from pg_namespace where nspname = 'coldlion') then
    grant usage on schema coldlion to oracle_directory_reader;
  end if;
  if exists (select 1 from pg_namespace where nspname = 'plm') then
    grant usage on schema plm to oracle_directory_reader;
  end if;
  if to_regclass('coldlion.order_history_line') is not null then
    grant select on coldlion.order_history_line to oracle_directory_reader;
  end if;
  if to_regclass('coldlion.order_history_pick_ticket_ref') is not null then
    grant select on coldlion.order_history_pick_ticket_ref to oracle_directory_reader;
  end if;
  if to_regclass('coldlion.order_history_invoice_ref') is not null then
    grant select on coldlion.order_history_invoice_ref to oracle_directory_reader;
  end if;
  if to_regclass('plm.production_order') is not null then
    grant select on plm.production_order to oracle_directory_reader;
  end if;
  if to_regclass('plm.production_order_line') is not null then
    grant select on plm.production_order_line to oracle_directory_reader;
  end if;
  if to_regclass('plm.prod_order_milestone_schedule') is not null then
    grant select on plm.prod_order_milestone_schedule to oracle_directory_reader;
  end if;
  if to_regclass('plm.licensing_status') is not null then
    grant select on plm.licensing_status to oracle_directory_reader;
  end if;
end $$;

commit;
