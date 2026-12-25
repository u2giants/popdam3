-- Issue #8164 (claim #8313). Time, lock, idle-transaction and connection limits
-- for the twelve application logins that had none of their own.
-- derived-from: none
--
-- WHY. The only bound on these logins was the server default of two minutes per
-- statement, which the platform owns and can change. Nothing bounded a wait for a
-- lock or a transaction left open and idle, and four customs-search logins could
-- take every connection the server has.
--
-- HOW THE VALUES WERE CHOSEN (production, 10 days to December 24, 2026).
--   statement_timeout: at least three times the longest repeated statement.
--     DesignFlow services 7.5 s; data sync 4.5 s; picture embeddings 10.0 s;
--     customs search 37.9 s to 58.4 s; provider reporters 0.1 s.
--   lock_timeout: the picture-embedding login waits up to 10.0 s for a lock in
--     normal work, so 10 s would have cancelled it. 30 s for services that answer
--     staff, 60 s for workers, 10 s for the reporters.
--   idle_in_transaction_session_timeout: ten minutes, longer than any request or
--     batch. The data sync feed lock sets its own five minutes and keeps it.
--   connection limit: twice the ten that the busiest of the four was seen using;
--     ten for the rarely used sandbox login. The other eight logins keep theirs.
--
-- LONG JOBS. Item master import, ColdLion loads, snapshot refreshes and index
-- builds run as `postgres`, which this file does not touch. A longer job under
-- one of these logins says so inside its own transaction with
-- `set local statement_timeout`, which overrides the login's value.
--
-- EFFECT. New sessions only; pooled connections pick it up as they recycle.
-- ALTER ROLE has no IF EXISTS on purpose: a missing login must fail the apply.
--
-- ROLLBACK (forward fix), per login:
--   alter role <login> reset statement_timeout;
--   alter role <login> reset lock_timeout;
--   alter role <login> reset idle_in_transaction_session_timeout;
--   alter role <login> connection limit -1;   -- the four customs-search logins

begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

alter role designflow_prod_backend_runtime set statement_timeout = '60s';
alter role designflow_prod_backend_runtime set lock_timeout = '30s';
alter role designflow_prod_backend_runtime set idle_in_transaction_session_timeout = '10min';

alter role designflow_prod_item_master_runtime set statement_timeout = '60s';
alter role designflow_prod_item_master_runtime set lock_timeout = '30s';
alter role designflow_prod_item_master_runtime set idle_in_transaction_session_timeout = '10min';

alter role designflow_prod_tracking_runtime set statement_timeout = '60s';
alter role designflow_prod_tracking_runtime set lock_timeout = '30s';
alter role designflow_prod_tracking_runtime set idle_in_transaction_session_timeout = '10min';

alter role designflow_prod_data_sync_runtime set statement_timeout = '2min';
alter role designflow_prod_data_sync_runtime set lock_timeout = '60s';
alter role designflow_prod_data_sync_runtime set idle_in_transaction_session_timeout = '10min';

alter role dam_image_embed_login set statement_timeout = '60s';
alter role dam_image_embed_login set lock_timeout = '60s';
alter role dam_image_embed_login set idle_in_transaction_session_timeout = '10min';

alter role designflow_hts_prod_runtime set statement_timeout = '3min';
alter role designflow_hts_prod_runtime set lock_timeout = '60s';
alter role designflow_hts_prod_runtime set idle_in_transaction_session_timeout = '10min';
alter role designflow_hts_prod_runtime connection limit 20;

alter role designflow_hts_prod_worker set statement_timeout = '3min';
alter role designflow_hts_prod_worker set lock_timeout = '60s';
alter role designflow_hts_prod_worker set idle_in_transaction_session_timeout = '10min';
alter role designflow_hts_prod_worker connection limit 20;

alter role designflow_hts_alsand_runtime set statement_timeout = '3min';
alter role designflow_hts_alsand_runtime set lock_timeout = '60s';
alter role designflow_hts_alsand_runtime set idle_in_transaction_session_timeout = '10min';
alter role designflow_hts_alsand_runtime connection limit 10;

alter role designflow_hts_alsand_worker set statement_timeout = '2min';
alter role designflow_hts_alsand_worker set lock_timeout = '60s';
alter role designflow_hts_alsand_worker set idle_in_transaction_session_timeout = '10min';

alter role designflow_hts_evaluation_reader set statement_timeout = '2min';
alter role designflow_hts_evaluation_reader set lock_timeout = '60s';
alter role designflow_hts_evaluation_reader set idle_in_transaction_session_timeout = '10min';
alter role designflow_hts_evaluation_reader connection limit 20;

alter role ai_devops_provider_reporter set statement_timeout = '30s';
alter role ai_devops_provider_reporter set lock_timeout = '10s';
alter role ai_devops_provider_reporter set idle_in_transaction_session_timeout = '10min';

alter role monitor_ai_routing_runtime set statement_timeout = '30s';
alter role monitor_ai_routing_runtime set lock_timeout = '10s';
alter role monitor_ai_routing_runtime set idle_in_transaction_session_timeout = '10min';

commit;
