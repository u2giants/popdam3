-- Contract tests for api.crm_set_prospect_enabled (migrations 20261226014403, 20261226014504).
-- Pins the owner ruling of 2026-12-20: CRM users can switch a potential
-- customer on or off. All fixture changes are rolled back.

begin;

do $$
declare
  v_runner_role text := current_user;
  v_profile uuid;
  v_auth uuid;
  v_fn regprocedure := 'api.crm_set_prospect_enabled(uuid,boolean)'::regprocedure;
  v_off uuid;
  v_live uuid;
  v_active_co uuid;
  v_other uuid;
  v_row core.customer;
  v_err text;
  v_status app.entity_status;
  v_on boolean;
begin
  if not exists (select 1 from pg_proc p where p.oid = v_fn and p.prosecdef
      and 'search_path=app, core, crm, public' = any(coalesce(p.proconfig, array[]::text[]))) then
    raise exception 'crm_set_prospect_enabled metadata drift';
  end if;
  if has_function_privilege('anon', v_fn, 'EXECUTE')
     or has_function_privilege('public', v_fn, 'EXECUTE')
     or not has_function_privilege('authenticated', v_fn, 'EXECUTE') then
    raise exception 'crm_set_prospect_enabled ACL drift';
  end if;

  select p.id, p.auth_user_id into v_profile, v_auth
  from app.profile p
  where p.status = 'active' and p.auth_user_id is not null
    and not exists (select 1 from app.user_role ur where ur.profile_id = p.id and ur.revoked_at is null)
  order by p.created_at, p.id limit 1;
  if v_profile is null then
    raise exception 'fixture requires one role-less active authenticated profile';
  end if;

  insert into core.customer (name, company_type, status, customer_status, is_potential)
    values ('356 Off Prospect', 'customer', 'inactive', 'POTENTIAL_CUSTOMER', false) returning id into v_off;
  insert into core.customer (name, company_type, status, customer_status)
    values ('356 Live Prospect', 'customer', 'active', 'POTENTIAL_CUSTOMER') returning id into v_live;
  insert into core.customer (name, company_type, status, customer_status)
    values ('356 Active Co', 'customer', 'active', 'ACTIVE_CUSTOMER') returning id into v_active_co;
  insert into core.customer (name, company_type, status, customer_status)
    values ('356 Other Co', 'customer', 'inactive', 'OTHER') returning id into v_other;

  -- No CRM access: refused, nothing written.
  delete from app.app_access where profile_id = v_profile and app = 'crm';
  perform set_config('request.jwt.claim.sub', v_auth::text, true);
  perform set_config('role', 'authenticated', true);
  v_err := null;
  begin
    perform api.crm_set_prospect_enabled(v_off, true);
  exception when others then v_err := sqlstate;
  end;
  perform set_config('role', v_runner_role, true);
  if v_err is distinct from '42501' then
    raise exception 'expected 42501 without crm access, got %', coalesce(v_err, 'SUCCESS');
  end if;
  if (select status from core.customer where id = v_off) <> 'inactive' then
    raise exception 'refused call changed the customer';
  end if;

  -- CRM access without any role is enough (sales assistants hold no shared role).
  insert into app.app_access (profile_id, app) values (v_profile, 'crm');
  perform set_config('role', 'authenticated', true);

  v_row := api.crm_set_prospect_enabled(v_off, true);
  if v_row.status <> 'potential' or v_row.customer_status <> 'POTENTIAL_CUSTOMER' or v_row.is_potential
     or v_row.metadata #>> '{prospect_switch,by}' is distinct from v_profile::text then
    raise exception 'switch on wrote the wrong values';
  end if;
  v_row := api.crm_set_prospect_enabled(v_off, false);
  if v_row.status <> 'inactive' then raise exception 'switch off did not persist'; end if;

  -- Switching on a prospect already usable leaves its status alone.
  v_row := api.crm_set_prospect_enabled(v_live, true);
  if v_row.status <> 'active' then raise exception 'already-on prospect was rewritten'; end if;

  -- Active customers and non-customers cannot be switched here.
  v_err := null;
  begin
    perform api.crm_set_prospect_enabled(v_active_co, false);
  exception when others then v_err := sqlstate;
  end;
  if v_err is distinct from '23514' then raise exception 'active customer was switchable: %', coalesce(v_err, 'SUCCESS'); end if;
  v_err := null;
  begin
    perform api.crm_set_prospect_enabled(v_other, true);
  exception when others then v_err := sqlstate;
  end;
  if v_err is distinct from '23514' then raise exception 'non-customer was switchable: %', coalesce(v_err, 'SUCCESS'); end if;

  -- An active customer relabelled as a prospect still cannot be switched off.
  perform api.crm_update_customer(p_customer_id => v_active_co, p_customer_status => 'POTENTIAL_CUSTOMER');
  v_err := null;
  begin
    perform api.crm_set_prospect_enabled(v_active_co, false);
  exception when others then v_err := sqlstate;
  end;
  if v_err is distinct from '23514' then raise exception 'relabelled active customer was switchable: %', coalesce(v_err, 'SUCCESS'); end if;

  -- Archived and deleted prospects cannot be brought back or switched off.
  foreach v_status in array array['archived', 'deleted']::app.entity_status[] loop
    perform set_config('role', v_runner_role, true);
    update core.customer set status = v_status where id = v_off;
    perform set_config('role', 'authenticated', true);
    foreach v_on in array array[true, false] loop
      v_err := null;
      begin
        perform api.crm_set_prospect_enabled(v_off, v_on);
      exception when others then v_err := sqlstate;
      end;
      if v_err is distinct from '23514' then
        raise exception '% prospect was switchable: %', v_status, coalesce(v_err, 'SUCCESS');
      end if;
    end loop;
  end loop;

  perform set_config('role', v_runner_role, true);
  if (select status from core.customer where id = v_active_co) <> 'active'
     or (select status from core.customer where id = v_off) <> 'deleted' then
    raise exception 'a refused switch changed the customer';
  end if;
end $$;

rollback;
