-- Contract tests for api.crm_import_buyer_department (u2giants/popcrm-web#91,
-- claim popcre/shared-db#7884, migration 20261226014102).
-- Pins docs/business-rules/customers-contacts-and-organizations.md#contacts-and-departments:
--   1. Metadata: SECURITY DEFINER, pinned search_path, authenticated-only execute.
--   2. Caller without CRM app access rejected with SQLSTATE 42501.
--   3. ACTIVE_CUSTOMER buyer succeeds (NULL -> dept1, then dept1 -> dept2) and sets scope = DEPARTMENT.
--   4. POTENTIAL_CUSTOMER buyer succeeds.
--   5. Ineligible statuses (OTHER, UNASSIGNED, NULL, lowercase 'active') and archived companies rejected with 23514 and zero writes.
--   6. Unlinked contact rejected with 23514; eligible secondary company relationship succeeds separately.
--   7. CRM-archived contact rejected with 23514 and zero writes.
--   8. Cross-company department rejected with 23503 and inactive department rejected with 23514, zero writes.
--   9. Stale p_expected_department_id rejected with PT409 and zero writes.
-- All fixture changes are transaction-bound and rolled back.

begin;

do $$
declare
  v_runner_role text;
  v_profile uuid;
  v_auth uuid;
  v_sales_role uuid;
  v_fn regprocedure := 'api.crm_import_buyer_department(uuid,uuid,uuid,uuid)'::regprocedure;
  v_active_co uuid;
  v_potential_co uuid;
  v_other_co uuid;
  v_unassigned_co uuid;
  v_null_co uuid;
  v_bad_status_co uuid;
  v_archived_co uuid;
  v_dept_a1 uuid;
  v_dept_a2 uuid;
  v_dept_a_inactive uuid;
  v_dept_p1 uuid;
  v_dept_o1 uuid;
  v_dept_arch_co uuid;
  v_ct_active uuid;
  v_ct_potential uuid;
  v_ct_other uuid;
  v_ct_unassigned uuid;
  v_ct_null uuid;
  v_ct_bad_status uuid;
  v_ct_archived_co uuid;
  v_ct_unlinked uuid;
  v_ct_secondary uuid;
  v_ct_archived uuid;
  v_err text;
begin
  -- 1. Metadata & ACL.
  if not exists (
    select 1 from pg_proc p
    where p.oid = v_fn
      and p.prosecdef
      and 'search_path=app, core, crm, public' = any(coalesce(p.proconfig, array[]::text[]))
  ) then
    raise exception 'crm_import_buyer_department metadata drift (security definer / search_path)';
  end if;
  if has_function_privilege('anon', v_fn, 'EXECUTE')
     or has_function_privilege('public', v_fn, 'EXECUTE')
     or not has_function_privilege('authenticated', v_fn, 'EXECUTE') then
    raise exception 'crm_import_buyer_department ACL drift';
  end if;

  -- Fixture profile (starts without CRM access for test 2).
  select p.id, p.auth_user_id into v_profile, v_auth
  from app.profile p
  where p.status = 'active' and p.auth_user_id is not null
    and not exists (select 1 from app.user_role ur where ur.profile_id = p.id and ur.revoked_at is null)
  order by p.created_at, p.id limit 1;
  if v_profile is null then
    raise exception 'fixture requires one role-less active authenticated profile';
  end if;
  select id into v_sales_role from app.role where slug = 'sales';
  if v_sales_role is null then
    raise exception 'fixture requires the sales role';
  end if;

  select current_user into v_runner_role;

  -- Customers covering eligible and excluded statuses.
  insert into core.customer (name, company_type, status, customer_status)
    values ('7884 Active Co', 'customer', 'active', 'ACTIVE_CUSTOMER') returning id into v_active_co;
  insert into core.customer (name, company_type, status, customer_status)
    values ('7884 Potential Co', 'customer', 'active', 'POTENTIAL_CUSTOMER') returning id into v_potential_co;
  insert into core.customer (name, company_type, status, customer_status)
    values ('7884 Other Co', 'customer', 'active', 'OTHER') returning id into v_other_co;
  insert into core.customer (name, company_type, status, customer_status)
    values ('7884 Unassigned Co', 'customer', 'active', 'UNASSIGNED') returning id into v_unassigned_co;
  insert into core.customer (name, company_type, status, customer_status)
    values ('7884 Null Co', 'customer', 'active', null) returning id into v_null_co;
  insert into core.customer (name, company_type, status, customer_status)
    values ('7884 Bad Status Co', 'customer', 'active', 'active') returning id into v_bad_status_co;
  insert into core.customer (name, company_type, status, customer_status)
    values ('7884 Archived Co', 'customer', 'active', 'ACTIVE_CUSTOMER') returning id into v_archived_co;
  insert into crm.customer_ext (customer_id, archived_at) values (v_archived_co, now());

  -- Departments.
  insert into crm.department (company_id, name, is_active) values (v_active_co, 'Dept A1', true) returning id into v_dept_a1;
  insert into crm.department (company_id, name, is_active) values (v_active_co, 'Dept A2', true) returning id into v_dept_a2;
  insert into crm.department (company_id, name, is_active) values (v_active_co, 'Dept Inactive', false) returning id into v_dept_a_inactive;
  insert into crm.department (company_id, name, is_active) values (v_potential_co, 'Dept P1', true) returning id into v_dept_p1;
  insert into crm.department (company_id, name, is_active) values (v_other_co, 'Dept O1', true) returning id into v_dept_o1;
  insert into crm.department (company_id, name, is_active) values (v_archived_co, 'Dept ArchCo', true) returning id into v_dept_arch_co;

  -- Contacts & links.
  insert into core.contact (full_name) values ('7884 Active Buyer') returning id into v_ct_active;
  insert into core.contact_company (contact_id, company_id, relationship_type, is_primary) values (v_ct_active, v_active_co, 'buyer', true);

  insert into core.contact (full_name) values ('7884 Potential Buyer') returning id into v_ct_potential;
  insert into core.contact_company (contact_id, company_id, relationship_type, is_primary) values (v_ct_potential, v_potential_co, 'buyer', true);

  insert into core.contact (full_name) values ('7884 Other Contact') returning id into v_ct_other;
  insert into core.contact_company (contact_id, company_id, relationship_type, is_primary) values (v_ct_other, v_other_co, 'buyer', true);

  insert into core.contact (full_name) values ('7884 Unassigned Contact') returning id into v_ct_unassigned;
  insert into core.contact_company (contact_id, company_id, relationship_type, is_primary) values (v_ct_unassigned, v_unassigned_co, 'buyer', true);

  insert into core.contact (full_name) values ('7884 Null Status Contact') returning id into v_ct_null;
  insert into core.contact_company (contact_id, company_id, relationship_type, is_primary) values (v_ct_null, v_null_co, 'buyer', true);

  insert into core.contact (full_name) values ('7884 Bad Status Contact') returning id into v_ct_bad_status;
  insert into core.contact_company (contact_id, company_id, relationship_type, is_primary) values (v_ct_bad_status, v_bad_status_co, 'buyer', true);

  insert into core.contact (full_name) values ('7884 Archived Co Contact') returning id into v_ct_archived_co;
  insert into core.contact_company (contact_id, company_id, relationship_type, is_primary) values (v_ct_archived_co, v_archived_co, 'buyer', true);

  insert into core.contact (full_name) values ('7884 Unlinked Contact') returning id into v_ct_unlinked;

  insert into core.contact (full_name) values ('7884 Secondary Eligible Contact') returning id into v_ct_secondary;
  insert into core.contact_company (contact_id, company_id, relationship_type, is_primary) values (v_ct_secondary, v_other_co, 'buyer', true);
  insert into core.contact_company (contact_id, company_id, relationship_type, is_primary) values (v_ct_secondary, v_active_co, 'buyer', false);

  insert into core.contact (full_name) values ('7884 Archived Contact') returning id into v_ct_archived;
  insert into core.contact_company (contact_id, company_id, relationship_type, is_primary) values (v_ct_archived, v_active_co, 'buyer', true);
  insert into crm.contact_ext (contact_id, archived_at) values (v_ct_archived, now());

  -- 2. Unauthorized caller (no CRM app access) fails with 42501.
  delete from app.app_access where profile_id = v_profile and app = 'crm';
  delete from app.user_role where profile_id = v_profile;
  perform set_config('request.jwt.claim.sub', v_auth::text, true);
  perform set_config('role', 'authenticated', true);
  v_err := null;
  begin
    perform api.crm_import_buyer_department(v_ct_active, v_active_co, v_dept_a1, null);
  exception when others then
    v_err := sqlstate;
  end;
  if v_err is distinct from '42501' then
    raise exception 'expected 42501 without crm access, got %', coalesce(v_err, 'SUCCESS');
  end if;

  -- Grant CRM access for remaining tests.
  perform set_config('role', v_runner_role, true);
  insert into app.user_role (profile_id, role_id) values (v_profile, v_sales_role);
  insert into app.app_access (profile_id, app) values (v_profile, 'crm');
  perform set_config('role', 'authenticated', true);

  -- 3. ACTIVE_CUSTOMER: NULL -> A1, then A1 -> A2.
  perform api.crm_import_buyer_department(v_ct_active, v_active_co, v_dept_a1, null);
  if not exists (
    select 1 from core.contact_company
    where contact_id = v_ct_active and company_id = v_active_co
      and crm_department_id = v_dept_a1 and scope = 'DEPARTMENT'
  ) then
    raise exception 'ACTIVE_CUSTOMER NULL -> dept A1 did not persist';
  end if;
  perform api.crm_import_buyer_department(v_ct_active, v_active_co, v_dept_a2, v_dept_a1);
  if not exists (
    select 1 from core.contact_company
    where contact_id = v_ct_active and company_id = v_active_co
      and crm_department_id = v_dept_a2 and scope = 'DEPARTMENT'
  ) then
    raise exception 'ACTIVE_CUSTOMER dept A1 -> dept A2 did not persist';
  end if;

  -- 4. POTENTIAL_CUSTOMER succeeds.
  perform api.crm_import_buyer_department(v_ct_potential, v_potential_co, v_dept_p1, null);
  if not exists (
    select 1 from core.contact_company
    where contact_id = v_ct_potential and company_id = v_potential_co
      and crm_department_id = v_dept_p1 and scope = 'DEPARTMENT'
  ) then
    raise exception 'POTENTIAL_CUSTOMER NULL -> dept P1 did not persist';
  end if;

  -- 5. Ineligible statuses rejected with 23514 and zero writes.
  v_err := null;
  begin perform api.crm_import_buyer_department(v_ct_other, v_other_co, v_dept_o1, null); exception when others then v_err := sqlstate; end;
  if v_err is distinct from '23514' then raise exception 'expected 23514 for OTHER, got %', coalesce(v_err, 'SUCCESS'); end if;

  v_err := null;
  begin perform api.crm_import_buyer_department(v_ct_unassigned, v_unassigned_co, v_dept_o1, null); exception when others then v_err := sqlstate; end;
  if v_err is distinct from '23514' then raise exception 'expected 23514 for UNASSIGNED, got %', coalesce(v_err, 'SUCCESS'); end if;

  v_err := null;
  begin perform api.crm_import_buyer_department(v_ct_null, v_null_co, v_dept_o1, null); exception when others then v_err := sqlstate; end;
  if v_err is distinct from '23514' then raise exception 'expected 23514 for NULL status, got %', coalesce(v_err, 'SUCCESS'); end if;

  v_err := null;
  begin perform api.crm_import_buyer_department(v_ct_bad_status, v_bad_status_co, v_dept_o1, null); exception when others then v_err := sqlstate; end;
  if v_err is distinct from '23514' then raise exception 'expected 23514 for lowercase active, got %', coalesce(v_err, 'SUCCESS'); end if;

  v_err := null;
  begin perform api.crm_import_buyer_department(v_ct_archived_co, v_archived_co, v_dept_arch_co, null); exception when others then v_err := sqlstate; end;
  if v_err is distinct from '23514' then raise exception 'expected 23514 for archived company, got %', coalesce(v_err, 'SUCCESS'); end if;

  -- 6. Unlinked contact rejected with 23514; eligible secondary company succeeds independently.
  v_err := null;
  begin perform api.crm_import_buyer_department(v_ct_unlinked, v_active_co, v_dept_a1, null); exception when others then v_err := sqlstate; end;
  if v_err is distinct from '23514' then raise exception 'expected 23514 for unlinked contact, got %', coalesce(v_err, 'SUCCESS'); end if;

  perform api.crm_import_buyer_department(v_ct_secondary, v_active_co, v_dept_a1, null);
  if not exists (
    select 1 from core.contact_company
    where contact_id = v_ct_secondary and company_id = v_active_co
      and crm_department_id = v_dept_a1 and scope = 'DEPARTMENT'
  ) then
    raise exception 'eligible secondary company relationship did not update';
  end if;
  v_err := null;
  begin perform api.crm_import_buyer_department(v_ct_secondary, v_other_co, v_dept_o1, null); exception when others then v_err := sqlstate; end;
  if v_err is distinct from '23514' then raise exception 'expected 23514 for ineligible primary company link on secondary-eligible contact, got %', coalesce(v_err, 'SUCCESS'); end if;
  if exists (
    select 1 from core.contact_company
    where contact_id = v_ct_secondary and company_id = v_other_co
      and crm_department_id is not null
  ) then
    raise exception 'ineligible primary company link on v_ct_secondary was mutated';
  end if;

  -- 7. Archived contact rejected with 23514.
  v_err := null;
  begin perform api.crm_import_buyer_department(v_ct_archived, v_active_co, v_dept_a1, null); exception when others then v_err := sqlstate; end;
  if v_err is distinct from '23514' then raise exception 'expected 23514 for archived contact, got %', coalesce(v_err, 'SUCCESS'); end if;

  -- 8. Cross-company department rejected with 23503; inactive department rejected with 23514.
  v_err := null;
  begin perform api.crm_import_buyer_department(v_ct_active, v_active_co, v_dept_p1, v_dept_a2); exception when others then v_err := sqlstate; end;
  if v_err is distinct from '23503' then raise exception 'expected 23503 for cross-company dept, got %', coalesce(v_err, 'SUCCESS'); end if;

  v_err := null;
  begin perform api.crm_import_buyer_department(v_ct_active, v_active_co, v_dept_a_inactive, v_dept_a2); exception when others then v_err := sqlstate; end;
  if v_err is distinct from '23514' then raise exception 'expected 23514 for inactive dept, got %', coalesce(v_err, 'SUCCESS'); end if;

  -- 9. Stale expected_department_id rejected with PT409 and zero writes.
  v_err := null;
  begin perform api.crm_import_buyer_department(v_ct_active, v_active_co, v_dept_a1, null); exception when others then v_err := sqlstate; end;
  if v_err is distinct from 'PT409' then raise exception 'expected PT409 for stale expected dept, got %', coalesce(v_err, 'SUCCESS'); end if;

  -- Confirm none of the rejected calls mutated any row.
  perform set_config('role', v_runner_role, true);
  if exists (
    select 1 from core.contact_company
    where contact_id in (v_ct_other, v_ct_unassigned, v_ct_null, v_ct_bad_status, v_ct_archived_co, v_ct_archived)
      and crm_department_id is not null
  ) then
    raise exception 'a rejected call modified crm_department_id';
  end if;
  if not exists (
    select 1 from core.contact_company
    where contact_id = v_ct_active and company_id = v_active_co and crm_department_id = v_dept_a2
  ) then
    raise exception 'a rejected call modified v_ct_active away from v_dept_a2';
  end if;
end;
$$;

rollback;
