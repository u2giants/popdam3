-- derived-from: 20260621151155
-- popcre/shared-db#8160, u2giants/popcrm-web#207: evaluate CRM email read
-- access once per query. Both helpers are stable and take constant arguments.
-- Tests: supabase/tests/rls_request_constant_exposed_contracts.sql.
-- Rollback: restore the two direct helper calls in a forward migration.
begin;
set local lock_timeout = '1s';
lock table crm.email_message in access exclusive mode;

do $before$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'crm' and tablename = 'email_message' and policyname = 'crm_read'
      and cmd = 'SELECT' and permissive = 'PERMISSIVE'
      and roles = array['authenticated']::name[] and with_check is null
      and qual = $qual$(app.has_app_access('crm'::app.app_name) OR app.has_role('administrator'::app.app_role))$qual$
  ) then
    raise exception 'CRM email read policy differs from the reviewed expression';
  end if;

  if (
    select count(*) from pg_proc
    where oid in ('app.has_app_access(app.app_name)'::regprocedure, 'app.has_role(app.app_role)'::regprocedure)
      and provolatile = 's'
  ) <> 2 then
    raise exception 'CRM email read policy helpers must be stable';
  end if;
end $before$;

alter policy crm_read on crm.email_message
  using ((select app.has_app_access('crm'::app.app_name))
    or (select app.has_role('administrator'::app.app_role)));
commit;
