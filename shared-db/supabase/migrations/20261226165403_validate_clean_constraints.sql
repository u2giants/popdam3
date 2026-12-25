-- derived-from: none
-- Verify seven data rules that were added NOT VALID and never checked (#8165, step 2).
--
-- Production was recounted read-only on 2026-12-24: no row breaks any of these.
-- VALIDATE CONSTRAINT changes no row. It takes SHARE UPDATE EXCLUSIVE on the table
-- (plus ROW SHARE on a foreign key's parent), so reads and writes continue. On a
-- database where a rule is already verified, the statement does nothing.
--
-- The three rules with bad rows are not here. They follow in a separate migration,
-- after those rows are repaired.
--
-- Rollback: none needed. A rule can be replaced by a new NOT VALID one if required.
set lock_timeout = '5s';
set statement_timeout = '2min';

alter table dam.asset validate constraint dam_asset_seen_order;
alter table dam.asset validate constraint dam_asset_missing_after_first_seen;
alter table core.taxonomy_source_ref validate constraint taxonomy_source_ref_seen_order;
alter table core.taxonomy_source_ref validate constraint taxonomy_source_ref_missing_after_first_seen;
alter table plm.wb_capture validate constraint wb_capture_target_chk;
alter table app.user_notification validate constraint user_notification_workflow_action_id_fkey;
alter table dflow_prod.sample_box validate constraint sample_box_owner_factory_fkey;

reset statement_timeout;
reset lock_timeout;
