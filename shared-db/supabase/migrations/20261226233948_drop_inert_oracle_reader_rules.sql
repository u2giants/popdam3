-- derived-from: none
-- #8171: remove twelve access rules that have no effect.
--
-- Each of these DesignFlow tables carries one rule for Oracle's read-only login, but row
-- security is off on the table, so Postgres ignores the rule. Access comes only from the
-- ordinary read permissions, and this migration does not touch those: every login keeps
-- exactly the rights it has.
--
-- If row security is on for any of these tables, the rule is active and removing it would
-- change access, so the whole migration stops and nothing is dropped. The check runs after
-- the drops, while this transaction holds the tables, so row security cannot be switched on
-- between the check and the commit.
--
-- A table missing from the target is skipped by IF EXISTS. One DO statement, so it is atomic
-- by itself and can be replayed inside a contract test.
--
-- ROLLBACK: a forward migration that recreates, on each table below,
--   create policy oracle_directory_reader_read on <table>
--     for select to oracle_directory_reader using (true);

do $$
declare
  v_active text;
begin
  perform set_config('lock_timeout', '5s', true);

  drop policy if exists oracle_directory_reader_read on plm."RFQItem";
  drop policy if exists oracle_directory_reader_read on plm."RFQVendor";
  drop policy if exists oracle_directory_reader_read on dflow_prod."licensingFeedbackReply";
  drop policy if exists oracle_directory_reader_read on dflow_prod."licensingMilestone";
  drop policy if exists oracle_directory_reader_read on dflow_prod."licensingStatus";
  drop policy if exists oracle_directory_reader_read on dflow_prod.prod_order_milestone_schedule;
  drop policy if exists oracle_directory_reader_read on dflow_prod."merchGroup";
  drop policy if exists oracle_directory_reader_read on dflow_prod."ProdOrderDetail";
  drop policy if exists oracle_directory_reader_read on dflow_prod."ProdOrderHeader";
  drop policy if exists oracle_directory_reader_read on dflow_prod."RFQVendor";
  drop policy if exists oracle_directory_reader_read on dflow_prod."RFQItem";
  drop policy if exists oracle_directory_reader_read on dflow_prod."itemHeader";

  select string_agg(c.oid::regclass::text, ', ' order by c.oid::regclass::text)
    into v_active
    from pg_class c
   where c.relrowsecurity
     and c.oid in (
       to_regclass('plm."RFQItem"'),
       to_regclass('plm."RFQVendor"'),
       to_regclass('dflow_prod."licensingFeedbackReply"'),
       to_regclass('dflow_prod."licensingMilestone"'),
       to_regclass('dflow_prod."licensingStatus"'),
       to_regclass('dflow_prod.prod_order_milestone_schedule'),
       to_regclass('dflow_prod."merchGroup"'),
       to_regclass('dflow_prod."ProdOrderDetail"'),
       to_regclass('dflow_prod."ProdOrderHeader"'),
       to_regclass('dflow_prod."RFQVendor"'),
       to_regclass('dflow_prod."RFQItem"'),
       to_regclass('dflow_prod."itemHeader"'));
  if v_active is not null then
    raise exception '#8171: row security is on, so the rule is active and must stay: %', v_active;
  end if;
end $$;
