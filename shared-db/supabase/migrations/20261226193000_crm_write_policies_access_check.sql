-- derived-from: 20261226170401
-- popcre/shared-db#8477: align the crm_write policy on 14 crm tables with the CRM access
-- check. Each table keeps its role list, its grants and its crm_read policy. Each check is
-- a scalar sub-select, so it runs once per query. The three multi-record commands on the
-- same tables are aligned with it too.
-- Tests: supabase/tests/crm_write_policies_contracts.sql and
-- supabase/tests/crm_atomic_multi_record_commands_contracts.sql.
-- Rollback: a new migration with the previous expressions and function bodies.

-- Take every table lock together, waiting at most one second at a time so that ordinary
-- reads are never held up for longer than that.
do $lock$
declare v_try int;
begin
  perform set_config('lock_timeout', '1s', true);
  for v_try in 1..20 loop
    begin
      lock table crm.ai_model_config, crm.contact_ext, crm.customer_ext, crm.department, crm.email_message,
        crm.factory_ext, crm.ignore_rule, crm.ingested_domain, crm.licensor_approval_thread,
        crm.meeting_note, crm.note, crm.opportunity, crm.opportunity_product, crm.task
        in access exclusive mode;
      exit;
    exception when lock_not_available or deadlock_detected then
      if v_try = 20 then raise; end if;
      perform pg_sleep(2);
    end;
  end loop;
end $lock$;

-- Stop unless all 14 policies are exactly the ones this file was written against.
do $before$
declare v_same int;
begin
  select count(*) into v_same from pg_policies p
  where p.schemaname = 'crm' and p.policyname = 'crm_write'
    and p.cmd = 'ALL' and p.permissive = 'PERMISSIVE' and p.roles = array['authenticated']::name[]
    and p.with_check = p.qual
    and p.qual = case when p.tablename = 'contact_ext'
      then '(app.has_role(''administrator''::app.app_role) OR app.has_any_role(ARRAY[''sales''::app.app_role]))'
      else '(app.has_role(''administrator''::app.app_role) OR app.has_any_role(ARRAY[''sales''::app.app_role, ''licensing''::app.app_role]))' end;
  if v_same <> 14 or (select count(*) from pg_policies where schemaname = 'crm' and policyname = 'crm_write') <> 14 then
    raise exception '8477: the crm_write policies are not the expected 14; nothing was applied';
  end if;
end $before$;

alter policy crm_write on crm.ai_model_config
  using ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])))
  with check ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])));
alter policy crm_write on crm.contact_ext
  using ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales']::app.app_role[])))
  with check ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales']::app.app_role[])));
alter policy crm_write on crm.customer_ext
  using ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])))
  with check ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])));
alter policy crm_write on crm.department
  using ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])))
  with check ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])));
alter policy crm_write on crm.email_message
  using ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])))
  with check ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])));
alter policy crm_write on crm.factory_ext
  using ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])))
  with check ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])));
alter policy crm_write on crm.ignore_rule
  using ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])))
  with check ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])));
alter policy crm_write on crm.ingested_domain
  using ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])))
  with check ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])));
alter policy crm_write on crm.licensor_approval_thread
  using ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])))
  with check ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])));
alter policy crm_write on crm.meeting_note
  using ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])))
  with check ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])));
alter policy crm_write on crm.note
  using ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])))
  with check ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])));
alter policy crm_write on crm.opportunity
  using ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])))
  with check ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])));
alter policy crm_write on crm.opportunity_product
  using ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])))
  with check ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])));
alter policy crm_write on crm.task
  using ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])))
  with check ((select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','licensing']::app.app_role[])));

-- The three multi-record commands that write these tables use the same check. Each is
-- recreated from its current definition with only its authorization check aligned. The
-- guard refuses any other starting body. CREATE OR REPLACE keeps the owner and the grants.
do $guard$
declare
  v_drift text;
begin
  select string_agg(e.sig, ', ') into v_drift
  from (values
    ('api.crm_route_sender_backlog(uuid, uuid)', 'e307b2ac1339cf50f95ebd80240ff3fc'),
    ('api.crm_rename_division(text, text)', '220d06966f1d73f651a272b268c651db'),
    ('api.crm_delete_department(uuid)', '2d8ec403178ae63db46e792b59f17c60')
  ) as e(sig, body_md5)
  left join pg_catalog.pg_proc p on p.oid = to_regprocedure(e.sig)
  where md5(p.prosrc) is distinct from e.body_md5;
  if v_drift is not null then
    raise exception 'missing or differs from the reviewed body: %; reconcile rather than overwrite', v_drift;
  end if;
end $guard$;

create or replace function api.crm_route_sender_backlog(p_message_id uuid, p_department_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_company_id uuid;
  v_sender text;
  v_department_company_id uuid;
  v_message integer;
  v_others integer := 0;
begin
  if not (coalesce(app.has_app_access('crm'::app.app_name), false)
          and coalesce(app.has_role('administrator'::app.app_role)
                       or app.has_any_role(array['sales', 'licensing']::app.app_role[]), false)) then
    raise exception 'crm: not authorized' using errcode = 'insufficient_privilege';
  end if;
  if p_message_id is null or p_department_id is null then
    raise exception 'crm: message and department are required' using errcode = 'invalid_parameter_value';
  end if;

  select d.company_id into v_department_company_id
  from crm.department d
  where d.id = p_department_id
  for key share;
  if not found then
    raise exception 'crm: department % not found', p_department_id using errcode = 'no_data_found';
  end if;

  select e.company_id, e.sender into v_company_id, v_sender
  from crm.email_message e
  where e.id = p_message_id
  for update;
  if not found then
    raise exception 'crm: message % not found', p_message_id using errcode = 'no_data_found';
  end if;
  if v_company_id is distinct from v_department_company_id then
    raise exception 'crm: department % does not belong to the customer of this message', p_department_id
      using errcode = 'check_violation';
  end if;

  -- A new department clears the program, which belonged to the old one.
  update crm.email_message e
  set department_id = p_department_id,
      opportunity_id = null,
      routing_status = 'COMPANY_DEPT',
      routing_method = 'MANUAL'
  where e.id = p_message_id
    and e.department_id is distinct from p_department_id;
  get diagnostics v_message = row_count;

  if btrim(v_sender) <> '' then
    update crm.email_message e
    set department_id = p_department_id,
        routing_status = 'COMPANY_DEPT',
        routing_method = 'MANUAL'
    where e.company_id = v_company_id
      and lower(e.sender) = lower(v_sender)
      and e.department_id is null
      and e.opportunity_id is null
      and e.routing_status is distinct from 'SKIPPED'
      and e.id <> p_message_id;
    get diagnostics v_others = row_count;
  end if;

  return jsonb_build_object('message', v_message, 'others', v_others);
end;
$function$;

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
          and coalesce(app.has_role('administrator'::app.app_role)
                       or app.has_any_role(array['sales', 'licensing']::app.app_role[]), false)) then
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
          and coalesce(app.has_role('administrator'::app.app_role)
                       or app.has_any_role(array['sales', 'licensing']::app.app_role[]), false)) then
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
