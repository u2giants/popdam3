-- derived-from: 20261226193000
-- popcre/shared-db#8579: Data Admin and the admin settings in CRM are for administrators
-- (docs/business-rules/customers-contacts-and-organizations.md, "Who may use Data Admin and the
-- admin settings in CRM"). This covers the not-customer rules, the AI model settings, deleting a
-- department and renaming a division. The CRM access check stays in every one of them. Adding and
-- editing a department, and every crm_read policy, keep their present rules.
-- Tests: supabase/tests/crm_write_policies_contracts.sql and
-- supabase/tests/crm_atomic_multi_record_commands_contracts.sql.
-- Rollback: a new migration with the previous expressions and function bodies.

-- Take the table locks together, waiting at most one second at a time so that ordinary reads are
-- never held up for longer than that.
do $lock$
declare v_try int;
begin
  perform set_config('lock_timeout', '1s', true);
  for v_try in 1..20 loop
    begin
      lock table crm.ai_model_config, crm.department, crm.ignore_rule in access exclusive mode;
      exit;
    exception when lock_not_available or deadlock_detected then
      if v_try = 20 then raise; end if;
      perform pg_sleep(2);
    end;
  end loop;
end $lock$;

-- Stop unless the policies and function bodies are the reviewed ones, or already this file's own.
do $before$
declare v_drift text;
begin
  select string_agg(t.name, ', ') into v_drift
  from unnest(array['ai_model_config', 'department', 'ignore_rule']) as t(name)
  where not exists (select 1 from pg_policies p
    where p.schemaname = 'crm' and p.tablename = t.name and p.policyname = 'crm_write'
      and p.cmd = 'ALL' and p.permissive = 'PERMISSIVE' and p.roles = array['authenticated']::name[]
      and p.with_check = p.qual
      and (p.qual = '(( SELECT app.has_app_access(''crm''::app.app_name) AS has_app_access) AND ( SELECT app.has_any_role(ARRAY[''administrator''::app.app_role, ''sales''::app.app_role, ''licensing''::app.app_role]) AS has_any_role))'
        or (t.name <> 'department' and p.qual = '(( SELECT app.has_app_access(''crm''::app.app_name) AS has_app_access) AND ( SELECT app.has_any_role(ARRAY[''administrator''::app.app_role]) AS has_any_role))')));
  if v_drift is not null then
    raise exception 'crm_write is not the reviewed policy on: %; nothing was applied', v_drift;
  end if;

  select string_agg(e.sig, ', ') into v_drift
  from (values
    ('api.crm_rename_division(text, text)', 'f7b4cdf4637f823cde851fb3a8b29fed', '27e7cd25f06ef88a5f6901dda7994840'),
    ('api.crm_delete_department(uuid)', 'cb6ca9263ee56f883b0184255ba17bff', 'd8630e530cb57acf4a166bb24f223082')
  ) as e(sig, before_md5, after_md5)
  left join pg_catalog.pg_proc p on p.oid = to_regprocedure(e.sig)
  where md5(p.prosrc) is null or md5(p.prosrc) not in (e.before_md5, e.after_md5);
  if v_drift is not null then
    raise exception 'missing or differs from the reviewed body: %; reconcile rather than overwrite', v_drift;
  end if;
end $before$;

alter policy crm_write on crm.ai_model_config
  using ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator']::app.app_role[])))
  with check ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator']::app.app_role[])));
alter policy crm_write on crm.ignore_rule
  using ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator']::app.app_role[])))
  with check ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator']::app.app_role[])));

-- A restrictive rule narrows crm_write for deletes only, so adding and editing are untouched.
drop policy if exists crm_admin_delete on crm.department;
create policy crm_admin_delete on crm.department
  as restrictive for delete to authenticated
  using ((select app.has_any_role(array['administrator']::app.app_role[])));

-- Each command is recreated from its current definition with only its role check aligned.
-- CREATE OR REPLACE keeps the owner and the grants.
create or replace function api.crm_rename_division(p_from text, p_to text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_to text := btrim(p_to);
  v_departments integer;
  v_programs integer;
begin
  if not (coalesce(app.has_app_access('crm'::app.app_name), false)
          and coalesce(app.has_role('administrator'::app.app_role), false)) then
    raise exception 'crm: not authorized' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(btrim(p_from), '') = '' or coalesce(v_to, '') = '' then
    raise exception 'crm: the current and the new division name are required'
      using errcode = 'invalid_parameter_value';
  end if;
  if p_from = v_to then
    raise exception 'crm: the new division name is the same as the current one'
      using errcode = 'invalid_parameter_value';
  end if;

  update crm.department d set division = v_to where d.division = p_from;
  get diagnostics v_departments = row_count;
  update crm.opportunity o set division = v_to where o.division = p_from;
  get diagnostics v_programs = row_count;

  return jsonb_build_object('departments', v_departments, 'programs', v_programs);
end;
$function$;

create or replace function api.crm_delete_department(p_department_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_counts jsonb;
begin
  if not (coalesce(app.has_app_access('crm'::app.app_name), false)
          and coalesce(app.has_role('administrator'::app.app_role), false)) then
    raise exception 'crm: not authorized' using errcode = 'insufficient_privilege';
  end if;

  perform 1 from crm.department d where d.id = p_department_id for update;
  if not found then
    raise exception 'crm: department % not found', p_department_id using errcode = 'no_data_found';
  end if;

  select jsonb_build_object(
    'contacts', (select count(distinct x.contact_id) from core.contact_company x where x.crm_department_id = p_department_id),
    'programs', (select count(*) from crm.opportunity x where x.department_id = p_department_id),
    'emails', (select count(*) from crm.email_message x where x.department_id = p_department_id),
    'meetings', (select count(*) from crm.meeting_note x where x.department_id = p_department_id),
    'notes', (select count(*) from crm.note x where x.department_id = p_department_id),
    'tasks', (select count(*) from crm.task x where x.department_id = p_department_id)
  ) into v_counts;

  if exists (select 1 from jsonb_each_text(v_counts) c where c.value::bigint > 0) then
    raise exception 'crm: department is still in use'
      using errcode = 'foreign_key_violation', detail = v_counts::text;
  end if;

  delete from crm.department d where d.id = p_department_id;
end;
$function$;
