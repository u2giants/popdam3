-- derived-from: none
-- Claim: version 20261226164910. Work issue popcre/shared-db#8272.
-- email_log_id pointed at app.email_logs. The live DesignFlow service writes its
-- email log to dflow_prod.email_logs (develop and sandbox use app.email_logs),
-- so every live link was refused and stayed empty.
--
-- No single table is right everywhere, and a core table must not depend on the
-- retiring dflow_prod schema. The app writes the id it was just given, the same
-- way merch_group_id already works in these tables. No rows change; the columns,
-- indexes and grants stay.
--
-- Rollback: a new migration that empties email_log_id values missing from
-- app.email_logs and re-adds both foreign keys to app.email_logs (id).

begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

alter table core."mgCodeRequest"
  drop constraint "mgCodeRequest_email_log_id_fkey";

alter table core."mgCodeRequestComment"
  drop constraint "mgCodeRequestComment_email_log_id_fkey";

comment on column core."mgCodeRequest".email_log_id is
  'Id of the submit email in the DesignFlow service''s own email log: dflow_prod.email_logs in production, app.email_logs elsewhere. No foreign key on purpose (#8272).';

comment on column core."mgCodeRequestComment".email_log_id is
  'Id of the email this step sent, in the DesignFlow service''s own email log: dflow_prod.email_logs in production, app.email_logs elsewhere. No foreign key on purpose (#8272).';

commit;
