-- Issue #7815: Oracle stage-timing advice (u2giants/theoracle#768, R1.7) reads the
-- live DesignFlow stage plan. plm.prod_order_milestone_schedule already grants the
-- reader but stays empty until the #4251 move is promoted; live rows are in dflow_prod.
-- Read-only: SELECT and an RLS read policy on one table. Same pattern as 20261225172447.
-- Rollback: drop the policy and revoke the SELECT grant.

begin;
set lock_timeout = '5s';
set statement_timeout = '5min';

do $$
begin
  if to_regclass('dflow_prod.prod_order_milestone_schedule') is null then
    return;
  end if;

  grant usage on schema dflow_prod to oracle_directory_reader;
  grant select on dflow_prod.prod_order_milestone_schedule to oracle_directory_reader;

  drop policy if exists oracle_directory_reader_read on dflow_prod.prod_order_milestone_schedule;
  create policy oracle_directory_reader_read on dflow_prod.prod_order_milestone_schedule
    for select to oracle_directory_reader using (true);
end $$;

commit;
