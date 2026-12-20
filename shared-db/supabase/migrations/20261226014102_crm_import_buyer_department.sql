-- Atomic buyer department import RPC (u2giants/popcrm-web#91, popcre/ai-devops#3625).
-- Claim: popcre/shared-db#7884 (refs/db-claims/20261226014102).
-- derived-from: none
--
-- Business rule source:
--   docs/business-rules/customers-contacts-and-organizations.md#contacts-and-departments
--   (Buyer eligibility — Settled by Albert Hazan, 2026-12-17):
--   - Include: contacts linked to a company currently labeled ACTIVE_CUSTOMER
--     or POTENTIAL_CUSTOMER, assigning a department that belongs to that same
--     qualifying company.
--   - Exclude: unlinked, archived, OTHER, UNASSIGNED, missing/unknown company
--     statuses, inactive departments, and cross-company departments.
--   - Recheck eligibility atomically inside the write transaction so a company
--     status change, relink, archive, or concurrent department edit between
--     export/confirmation and save cannot write an invalid assignment.

create or replace function api.crm_import_buyer_department(
  p_contact_id uuid,
  p_company_id uuid,
  p_department_id uuid,
  p_expected_department_id uuid default null
)
returns core.contact
language plpgsql
security definer
set search_path to 'app', 'core', 'crm', 'public'
as $function$
declare
  v_contact core.contact;
  v_cc_id uuid;
  v_cc_dept_id uuid;
  v_contact_archived_at timestamptz;
  v_company_archived_at timestamptz;
  v_customer_status text;
  v_dept_company_id uuid;
  v_dept_active boolean;
begin
  if not app.has_app_access('crm'::app.app_name) then
    raise exception 'crm: not authorized' using errcode = 'insufficient_privilege';
  end if;

  if p_contact_id is null or p_company_id is null or p_department_id is null then
    raise exception 'crm: contact, company, and department are required'
      using errcode = 'invalid_parameter_value';
  end if;

  select ct.* into v_contact
  from core.contact ct
  where ct.id = p_contact_id
  for update;

  if not found then
    raise exception 'crm: contact % not found', p_contact_id
      using errcode = 'no_data_found';
  end if;

  select xe.archived_at into v_contact_archived_at
  from crm.contact_ext xe
  where xe.contact_id = p_contact_id
  limit 1
  for share;

  if v_contact_archived_at is not null then
    raise exception 'crm: contact % is archived', p_contact_id
      using errcode = 'check_violation';
  end if;

  -- Evaluate the requested company relationship separately (Albert Hazan, 2026-12-17).
  select x.id, x.crm_department_id
    into v_cc_id, v_cc_dept_id
  from core.contact_company x
  where x.contact_id = p_contact_id
    and x.company_id = p_company_id
  order by x.is_primary desc nulls last, x.id
  limit 1
  for update;

  if v_cc_id is null then
    raise exception 'crm: contact % is not linked to company %', p_contact_id, p_company_id
      using errcode = 'check_violation';
  end if;

  if v_cc_dept_id is distinct from p_expected_department_id then
    raise exception 'crm: buyer department changed before save'
      using errcode = 'serialization_failure';
  end if;

  select c.customer_status into v_customer_status
  from core.customer c
  where c.id = p_company_id
  for share;

  select xe.archived_at into v_company_archived_at
  from crm.customer_ext xe
  where xe.customer_id = p_company_id
  limit 1
  for share;

  if v_company_archived_at is not null then
    raise exception 'crm: company % is archived', p_company_id
      using errcode = 'check_violation';
  end if;

  if v_customer_status is null
     or v_customer_status not in ('ACTIVE_CUSTOMER', 'POTENTIAL_CUSTOMER') then
    raise exception 'crm: company % is not an eligible customer', p_company_id
      using errcode = 'check_violation';
  end if;

  select d.company_id, coalesce(d.is_active, true)
    into v_dept_company_id, v_dept_active
  from crm.department d
  where d.id = p_department_id
  for share;

  if v_dept_company_id is null then
    raise exception 'crm: department % not found', p_department_id
      using errcode = 'no_data_found';
  end if;

  if not v_dept_active then
    raise exception 'crm: department % is inactive', p_department_id
      using errcode = 'check_violation';
  end if;

  if v_dept_company_id <> p_company_id then
    raise exception 'crm: department % belongs to a different company', p_department_id
      using errcode = 'foreign_key_violation';
  end if;

  update core.contact_company cc
  set crm_department_id = p_department_id,
      scope = 'DEPARTMENT'
  where cc.id = v_cc_id;

  return v_contact;
end;
$function$;

revoke all on function api.crm_import_buyer_department(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function api.crm_import_buyer_department(uuid, uuid, uuid, uuid) to authenticated;

comment on function api.crm_import_buyer_department(uuid, uuid, uuid, uuid) is
  'Atomically rechecks buyer eligibility (ACTIVE_CUSTOMER/POTENTIAL_CUSTOMER), active contact/company link, same-company active department, and expected prior department before updating core.contact_company.crm_department_id (popcrm-web#91).';
