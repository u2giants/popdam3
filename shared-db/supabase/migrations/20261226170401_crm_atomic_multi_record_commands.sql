-- Three POP CRM changes that touch many records, each as one command that
-- finishes completely or changes nothing (u2giants/popcrm-web#104, #8445).
-- The browser used to send one request per record.
-- derived-from: none
--
-- Each command runs as its owner, so it checks the caller itself, with the same
-- rule as the crm_write policy on the tables it changes.

-- File one message in a department, together with the same sender's unfiled
-- messages for that customer. A person's choice is saved as MANUAL, so the
-- re-routing job keeps it (u2giants/popcrm-web#100). Customer and sender come
-- from the saved message, never from what the browser last loaded.
create function api.crm_route_sender_backlog(p_message_id uuid, p_department_id uuid)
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
  if not coalesce(app.has_role('administrator'::app.app_role)
                  or app.has_any_role(array['sales', 'licensing']::app.app_role[]), false) then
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

revoke all on function api.crm_route_sender_backlog(uuid, uuid) from public, anon, authenticated;
grant execute on function api.crm_route_sender_backlog(uuid, uuid) to authenticated;

comment on function api.crm_route_sender_backlog(uuid, uuid) is
  'Files one email in a department, and the same sender''s emails for that customer that have no department or program and are not skipped. All or nothing. Returns {message, others}: how many were changed.';

create function api.crm_rename_division(p_from text, p_to text)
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
  if not coalesce(app.has_role('administrator'::app.app_role)
                  or app.has_any_role(array['sales', 'licensing']::app.app_role[]), false) then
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

revoke all on function api.crm_rename_division(text, text) from public, anon, authenticated;
grant execute on function api.crm_rename_division(text, text) to authenticated;

comment on function api.crm_rename_division(text, text) is
  'Renames a division on every department and program that has it, archived programs included. All or nothing. Returns {departments, programs}: how many were changed.';

-- All six links to a department are ON DELETE SET NULL, so an unguarded delete
-- silently empties them. The row lock makes a record being linked at the same
-- moment either finish first and be counted, or wait and be refused.
create function api.crm_delete_department(p_department_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_counts jsonb;
begin
  if not coalesce(app.has_role('administrator'::app.app_role)
                  or app.has_any_role(array['sales', 'licensing']::app.app_role[]), false) then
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

revoke all on function api.crm_delete_department(uuid) from public, anon, authenticated;
grant execute on function api.crm_delete_department(uuid) to authenticated;

comment on function api.crm_delete_department(uuid) is
  'Deletes a department only when no contact, program, email, meeting, note or task refers to it. Otherwise raises 23503 with the six counts as JSON in the error detail.';
