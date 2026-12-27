-- derived-from: none
-- popcre/shared-db#8160: run the role check in 8 pim access rules once per query
-- instead of once per row. Each helper call with constant arguments is placed in a
-- scalar sub-select; roles, commands, grants and the logic of every rule stay the same.
-- Generated from the live rules by scripts/rls-request-constant-wrap.mjs. No rule in
-- pim passes a row's column to a helper, so none had to be left out for that reason.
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
      lock table pim.ai_activity_triage, pim.ai_activity_triage_eligibility, pim.customer_ext,
        pim.factory_ext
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
      'pim.ai_activity_triage', 'pim.ai_activity_triage_eligibility', 'pim.customer_ext',
      'pim.factory_ext']::regclass[])), true);
end $before$;

alter policy pm_ai_activity_triage_admin_audit on pim.ai_activity_triage
  using ((select app.has_role('administrator'::app.app_role)));
alter policy pm_ai_activity_triage_select_own on pim.ai_activity_triage
  using ((requester_profile_id = (select app.current_profile_id())));
alter policy pm_ai_activity_triage_eligibility_admin_audit on pim.ai_activity_triage_eligibility
  using ((select app.has_role('administrator'::app.app_role)));
alter policy pm_ai_activity_triage_eligibility_select_own on pim.ai_activity_triage_eligibility
  using ((requester_profile_id = (select app.current_profile_id())));
alter policy pm_read on pim.customer_ext
  using (((select app.has_app_access('pm'::app.app_name)) OR (select app.has_role('administrator'::app.app_role))));
alter policy pm_write on pim.customer_ext
  using (((select app.has_role('administrator'::app.app_role)) OR (select app.has_any_role(ARRAY['licensing'::app.app_role, 'designer'::app.app_role, 'sales'::app.app_role]))))
  with check (((select app.has_role('administrator'::app.app_role)) OR (select app.has_any_role(ARRAY['licensing'::app.app_role, 'designer'::app.app_role, 'sales'::app.app_role]))));
alter policy pm_read on pim.factory_ext
  using (((select app.has_app_access('pm'::app.app_name)) OR (select app.has_role('administrator'::app.app_role))));
alter policy pm_write on pim.factory_ext
  using (((select app.has_role('administrator'::app.app_role)) OR (select app.has_any_role(ARRAY['licensing'::app.app_role, 'designer'::app.app_role, 'sales'::app.app_role]))))
  with check (((select app.has_role('administrator'::app.app_role)) OR (select app.has_any_role(ARRAY['licensing'::app.app_role, 'designer'::app.app_role, 'sales'::app.app_role]))));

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
      'pim.ai_activity_triage', 'pim.ai_activity_triage_eligibility', 'pim.customer_ext',
      'pim.factory_ext']::regclass[]);
  if v_now is distinct from current_setting('pop.rls_8160')::jsonb then
    raise exception '8160: an access rule changed by more than its wrapping; nothing was applied';
  end if;
end $after$;
