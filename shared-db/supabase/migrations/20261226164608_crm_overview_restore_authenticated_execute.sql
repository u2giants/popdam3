-- #8152: signed-in users can run the seven PopCRM Overview functions again.
-- 20261225010205 (#6457) revoked them after a caller scan found no literal
-- .rpc() call; PopCRM calls them through a wrapper that takes the name as a
-- variable, so the live Overview page was refused.
-- Each function checks app.has_app_access('crm') before returning anything.
-- anon and PUBLIC stay closed. Grants are idempotent; no data is touched.
-- derived-from: none
-- Rollback (forward fix): revoke execute on the same seven signatures from authenticated.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

grant execute on function api.crm_overview_counts() to authenticated;
grant execute on function api.crm_overview_email_counts() to authenticated;
grant execute on function api.crm_overview_email_volume(integer) to authenticated;
grant execute on function api.crm_overview_pending_approvals(integer) to authenticated;
grant execute on function api.crm_overview_pipeline_stages() to authenticated;
grant execute on function api.crm_overview_recent_meetings(integer) to authenticated;
grant execute on function api.crm_overview_recent_unrouted(integer) to authenticated;

commit;
