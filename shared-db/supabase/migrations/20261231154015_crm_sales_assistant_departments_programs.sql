-- =====================================================================================
-- Allow sales assistants to create or change a department, and to create, archive or
-- change the stage of a program, in POP CRM.
-- Work issue popcre/shared-db#8776, claim #8777.
-- derived-from: 20260621151359, 20261106144600, 20261106212400, 20261226193000
--
-- Owner rule (Albert Hazan, 2026-12-28, Questions for Albert Q167):
-- "sales assistants should be able to" Create or change a department; Create programs,
-- archive them or change their stage.
-- Recorded in docs/business-rules/customers-contacts-and-organizations.md
-- ("Who may add and change customers and contacts in CRM").
--
-- - The three program functions are recreated from their current live definitions with
--   only sales_assistant added to the role check.
-- - crm.department (crm_write policy): sales_assistant added. The restrictive
--   crm_admin_delete policy is untouched, so deleting stays with administrators.
-- - crm.opportunity keeps its policy: a sales assistant cannot make any other direct
--   change to a program. api.crm_rename_division stays with administrators.
-- - CRM access is still required as well as the role.
--
-- ROLLBACK (forward fix): a new migration restoring the three functions and the
-- crm.department crm_write policy from the versions named in derived-from.
-- =====================================================================================
begin;
set local lock_timeout = '2s';
set local statement_timeout = '60s';

-- Acquire the table lock with a bounded wait so ordinary CRM reads are never held up.
do $lock$
declare v_try int;
begin
  perform set_config('lock_timeout', '1s', true);
  for v_try in 1..20 loop
    begin
      lock table crm.department in access exclusive mode;
      exit;
    exception when lock_not_available or deadlock_detected then
      if v_try = 20 then raise; end if;
      perform pg_sleep(2);
    end;
  end loop;
  perform set_config('lock_timeout', '2s', true);
end $lock$;

-- Refuse to apply if a starting object drifted from its reviewed live definition.
do $guard$
declare
  v_bad text;
begin
  select string_agg(x.fn, ', ') into v_bad
  from (values
    ('api.crm_set_opportunity_stage(uuid, text)', 'a4f2b37fe2dad0091d17d4f8b99aef35'),
    ('api.crm_archive_opportunity(uuid)', '087ca7ebed49aa5eec529ff328b741ba'),
    ('api.crm_create_opportunity(text, uuid, uuid, uuid, text, numeric, date)', '3949515ce2423c4e6d6f1bd4791f34a2')
  ) as x(fn, body_md5)
  left join pg_catalog.pg_proc p on p.oid = to_regprocedure(x.fn)
  where md5(p.prosrc) is distinct from x.body_md5;
  if v_bad is not null then
    raise exception '8776: missing or different from the reviewed body: %; reconcile rather than overwrite', v_bad;
  end if;

  if not exists (
    select 1 from pg_policies p
    where p.schemaname = 'crm'
      and p.tablename = 'department'
      and p.policyname = 'crm_write'
      and p.cmd = 'ALL'
      and p.permissive = 'PERMISSIVE'
      and p.roles = array['authenticated']::name[]
      and p.qual = '(( SELECT app.has_app_access(''crm''::app.app_name) AS has_app_access) AND ( SELECT app.has_any_role(ARRAY[''administrator''::app.app_role, ''sales''::app.app_role, ''licensing''::app.app_role]) AS has_any_role))'
      and p.with_check = p.qual
  ) then
    raise exception '8776: crm.department policy crm_write differs from its reviewed definition; nothing was applied';
  end if;

  if not exists (
    select 1 from pg_policies p
    where p.schemaname = 'crm' and p.tablename = 'department' and p.policyname = 'crm_admin_delete'
      and p.cmd = 'DELETE' and p.permissive = 'RESTRICTIVE'
  ) then
    raise exception '8776: crm.department has no crm_admin_delete policy; nothing was applied';
  end if;
end $guard$;

alter policy crm_write on crm.department
  using (
    (select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator', 'sales', 'sales_assistant', 'licensing']::app.app_role[]))
  )
  with check (
    (select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator', 'sales', 'sales_assistant', 'licensing']::app.app_role[]))
  );

create or replace function api.crm_set_opportunity_stage(
  p_opportunity_id uuid,
  p_stage text
)
returns crm.opportunity
language plpgsql
security definer
set search_path = app, crm, public
as $$
declare
  result crm.opportunity;
begin
  if not (app.has_app_access('crm')
          and (app.has_role('administrator') or app.has_any_role(array['sales','sales_assistant','licensing']::app.app_role[]))) then
    raise exception 'crm: not authorized' using errcode = 'insufficient_privilege';
  end if;

  update crm.opportunity o
  set stage = p_stage
  where o.id = p_opportunity_id
  returning o.* into result;

  if not found then
    raise exception 'crm: opportunity % not found', p_opportunity_id using errcode = 'no_data_found';
  end if;

  return result;
end;
$$;

create or replace function api.crm_archive_opportunity(p_opportunity_id uuid) returns void
language plpgsql
security definer
set search_path to 'app', 'core', 'crm', 'public'
as $fn$
begin
  if not (coalesce(app.has_app_access('crm'), false)
          and (app.has_role('administrator') or app.has_any_role(array['sales','sales_assistant','licensing']::app.app_role[]))) then
    raise exception 'crm: not authorized' using errcode = 'insufficient_privilege';
  end if;

  if not exists (select 1 from crm.opportunity o where o.id = p_opportunity_id) then
    raise exception 'crm: program % not found', p_opportunity_id using errcode = 'no_data_found';
  end if;

  update crm.opportunity set status = 'archived', updated_at = now()
  where id = p_opportunity_id;
end;
$fn$;

create or replace function api.crm_create_opportunity(
  p_name text,
  p_company_id uuid,
  p_contact_id uuid default null,
  p_department_id uuid default null,
  p_stage text default null,
  p_estimated_value numeric default null,
  p_close_date date default null
) returns crm.opportunity
language plpgsql
security definer
set search_path to 'app', 'core', 'crm', 'public'
as $fn$
declare
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  result crm.opportunity;
begin
  if not (coalesce(app.has_app_access('crm'), false)
          and (app.has_role('administrator') or app.has_any_role(array['sales','sales_assistant','licensing']::app.app_role[]))) then
    raise exception 'crm: not authorized' using errcode = 'insufficient_privilege';
  end if;

  if v_name is null then
    raise exception 'crm: program name required' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from core.customer c where c.id = p_company_id) then
    raise exception 'crm: customer % not found', p_company_id using errcode = 'no_data_found';
  end if;
  if exists (select 1 from crm.customer_ext xe
             where xe.customer_id = p_company_id and xe.archived_at is not null) then
    raise exception 'crm: customer is archived; restore it before adding a program'
      using errcode = 'check_violation';
  end if;
  if p_contact_id is not null
     and not exists (select 1 from core.contact ct where ct.id = p_contact_id) then
    raise exception 'crm: contact % not found', p_contact_id using errcode = 'no_data_found';
  end if;
  if p_department_id is not null
     and not exists (select 1 from crm.department d where d.id = p_department_id) then
    raise exception 'crm: department % not found', p_department_id using errcode = 'no_data_found';
  end if;
  if p_estimated_value is not null and p_estimated_value < 0 then
    raise exception 'crm: program amount cannot be negative' using errcode = 'check_violation';
  end if;

  insert into crm.opportunity
    (name, company_id, contact_id, department_id, stage, estimated_value, close_date,
     external_source, external_id)
  values (v_name, p_company_id, p_contact_id, p_department_id, p_stage, p_estimated_value, p_close_date,
          'crm', 'crm-' || gen_random_uuid()::text)
  returning * into result;

  return result;
end;
$fn$;

commit;
