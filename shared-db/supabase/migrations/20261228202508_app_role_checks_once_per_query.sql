-- derived-from: none
-- popcre/shared-db#8160: run the role check in 8 app access rules once per query
-- instead of once per row. Each helper call with constant arguments is placed in a
-- scalar sub-select; roles, commands, grants and the logic of every rule stay the same.
-- Generated from the live rules by scripts/rls-request-constant-wrap.mjs. No rule in
-- app passes a row's column to a helper, so none had to be left out for that reason.
-- Proof that nobody's access changes: supabase/tests/rls_request_constant_exposed_contracts.sql.
-- Rollback: a new migration with the same statements without the sub-selects.

-- Take every table lock together, waiting at most one second at a time so that
-- ordinary reads are never held up for longer than that.
do $lock$
declare v_try int;
begin
  perform set_config('lock_timeout', '1s', true);
  for v_try in 1..20 loop
    begin
      lock table app.app_access, app.notification, app.profile, app.user_role
        in access exclusive mode;
      exit;
    exception when lock_not_available or deadlock_detected then
      if v_try = 20 then raise; end if;
      perform pg_sleep(2);
    end;
  end loop;
end $lock$;

-- Remember every rule on these tables with any wrapping removed.
do $before$
declare
  v_wrapped constant text := '\( SELECT (app\.(has_role|has_any_role|has_app_access|current_profile_id)\([^()]*\)) AS \2\)';
begin
  perform set_config('pop.rls_8160', (
    select jsonb_object_agg(p.polrelid::regclass::text || '/' || p.polname, jsonb_build_array(p.polcmd, p.polpermissive, p.polroles::text,
          regexp_replace(pg_get_expr(p.polqual, p.polrelid), v_wrapped, '\1', 'g'),
          regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), v_wrapped, '\1', 'g')))::text
    from pg_policy p where p.polrelid = any (array[
      'app.app_access', 'app.notification', 'app.profile', 'app.user_role']::regclass[])), true);
end $before$;

alter policy admin_only on app.app_access
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy notification_insert_own on app.notification
  with check (((profile_id = (select app.current_profile_id())) OR (select app.has_role('administrator'::app.app_role))));
alter policy notification_select_own on app.notification
  using (((profile_id = (select app.current_profile_id())) OR (select app.has_role('administrator'::app.app_role))));
alter policy notification_update_own_read_state on app.notification
  using (((profile_id = (select app.current_profile_id())) OR (select app.has_role('administrator'::app.app_role))))
  with check (((profile_id = (select app.current_profile_id())) OR (select app.has_role('administrator'::app.app_role))));
alter policy profile_admin_write on app.profile
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy profile_select_self_or_admin on app.profile
  using (((id = (select app.current_profile_id())) OR (select app.has_role('administrator'::app.app_role))));
alter policy profile_select_staff on app.profile
  using ((select app.has_any_role(ARRAY['administrator'::app.app_role, 'sales'::app.app_role, 'licensing'::app.app_role, 'designer'::app.app_role, 'viewer'::app.app_role, 'vendor'::app.app_role])));
alter policy admin_only on app.user_role
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));

-- Stop, and undo everything above, unless wrapping is the only difference.
do $after$
declare
  v_wrapped constant text := '\( SELECT (app\.(has_role|has_any_role|has_app_access|current_profile_id)\([^()]*\)) AS \2\)';
  v_now jsonb;
begin
  select jsonb_object_agg(p.polrelid::regclass::text || '/' || p.polname, jsonb_build_array(p.polcmd, p.polpermissive, p.polroles::text,
        regexp_replace(pg_get_expr(p.polqual, p.polrelid), v_wrapped, '\1', 'g'),
        regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), v_wrapped, '\1', 'g'))) into v_now
    from pg_policy p where p.polrelid = any (array[
      'app.app_access', 'app.notification', 'app.profile', 'app.user_role']::regclass[]);
  if v_now is distinct from current_setting('pop.rls_8160')::jsonb then
    raise exception '8160: an access rule changed by more than its wrapping; nothing was applied';
  end if;
end $after$;
