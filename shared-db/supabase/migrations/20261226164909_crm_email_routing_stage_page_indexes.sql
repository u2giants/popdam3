-- Every Email Routing page sorted the whole email table (popcre/shared-db#8236, claim #8271).
-- derived-from: 20261027182138
--
-- api.crm_email_routing_stage_page orders by "received_at desc nulls last, id". The only matching
-- index was (received_at desc, id), which puts empty dates FIRST, so Postgres could not use it.
--
-- Production readings, December 24, 2026 (28,307 emails; planner cost with simulated indexes):
--   tab                emails   first 250, before        cost at 1,000 rows, before -> after
--   all                28,307   56-87 ms, 3,412 blocks    5,344 -> 284
--   needs_department    8,741   39-42 ms, 3,382 blocks    4,259 -> 661
--   needs_program       7,327   25-33 ms, 2,800 blocks    3,052 -> 2,060
--   skipped            12,228   40-78 ms, 2,947 blocks    4,404 -> 484
--   needs_company          11   13-20 ms, 2,729 blocks    4,023 -> 655
--   routed                  0   0.1 ms, 2 blocks              9 -> 8
--
-- Why the two partial indexes: the ordered index alone makes "needs_company" worse. Postgres
-- expects 6,274 such emails, there are 11, and it would walk every email looking for more.
-- Their conditions copy the function's own stage conditions; if a stage rule changes there,
-- change the index with it.
--
-- Why plan_cache_mode: a partial index matches only when the tab name is known at planning time.
-- After five calls on a connection Postgres may keep one general plan for all tabs. Its cost here
-- is 1,169, below a full needs_program page (2,060), so it could be chosen, and it reads every
-- email for needs_company. Planning each call afresh avoids that.
--
-- Why the old index goes: no application query, view or function sorts by (received_at desc, id)
-- with empty dates first. The CRM worker's per-program reads sort by received_at alone, which
-- crm_email_message_received_at_idx still serves.
--
-- The migration runner is transactional, so CONCURRENTLY is not available. The table is 26 MB, so
-- the builds are brief, and lock_timeout refuses to queue behind writers.
--
-- No row, grant, stage rule or order changes. Rollback: a forward migration that recreates
-- crm_email_message_received_id_idx on (received_at desc, id), drops the three new indexes and
-- resets plan_cache_mode on the function.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

create index if not exists crm_email_message_received_nulls_last_id_idx
  on crm.email_message (received_at desc nulls last, id);

create index if not exists crm_email_message_needs_company_page_idx
  on crm.email_message (received_at desc nulls last, id)
  where opportunity_id is null and routing_status is distinct from 'SKIPPED' and company_id is null;

create index if not exists crm_email_message_routed_page_idx
  on crm.email_message (received_at desc nulls last, id)
  where opportunity_id is not null;

drop index if exists crm.crm_email_message_received_id_idx;

alter function api.crm_email_routing_stage_page(text, integer, integer)
  set plan_cache_mode = force_custom_plan;

commit;
