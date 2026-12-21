-- #7908: imported prospects can have active picker status. The prospect flag
-- defaults to true even for some active customers, so remember a relabel
-- across subsequent edits, including a detour through OTHER.
-- derived-from: 20261226014504

create or replace function crm.remember_active_customer()
returns trigger
language plpgsql
set search_path = pg_catalog
as $fn$
begin
  new.metadata := coalesce(new.metadata, '{}'::jsonb)
                  || jsonb_build_object('was_active_customer', true);
  return new;
end;
$fn$;

revoke all on function crm.remember_active_customer() from public, anon, authenticated;

create trigger remember_active_customer
before update of customer_status on core.customer
for each row when (
  old.status = 'active' and old.customer_status = 'ACTIVE_CUSTOMER'
  and new.customer_status is distinct from old.customer_status
)
execute function crm.remember_active_customer();

create or replace function api.crm_set_prospect_enabled(
  p_customer_id uuid,
  p_enabled boolean
)
returns core.customer
language plpgsql
security definer
set search_path to 'app', 'core', 'crm', 'public'
as $function$
declare
  v_status app.entity_status;
  v_result core.customer;
begin
  if not coalesce(app.has_app_access('crm'::app.app_name), false) then
    raise exception 'crm: not authorized' using errcode = 'insufficient_privilege';
  end if;

  if p_customer_id is null or p_enabled is null then
    raise exception 'crm: customer and on/off value are required'
      using errcode = 'invalid_parameter_value';
  end if;

  select c.* into v_result from core.customer c where c.id = p_customer_id for update;
  if not found then
    raise exception 'crm: customer % not found', p_customer_id using errcode = 'no_data_found';
  end if;

  if v_result.customer_status is distinct from 'POTENTIAL_CUSTOMER' then
    raise exception 'crm: only a potential customer can be switched on or off'
      using errcode = 'check_violation';
  end if;

  v_status := case when p_enabled then 'potential' else 'inactive' end;

  -- Already on (potential or active) or already off: nothing to write.
  if (p_enabled and v_result.status in ('active', 'potential'))
     or (not p_enabled and v_result.status = 'inactive') then
    return v_result;
  end if;

  -- Only unconfirmed prospects may move from active to inactive.
  if v_result.status not in ('inactive', 'potential', 'active')
     or (v_result.status = 'active' and (
       v_result.is_potential is not true
       or v_result.metadata ->> 'was_active_customer' is not null
     )) then
    raise exception 'crm: a customer with status % cannot be switched here', v_result.status
      using errcode = 'check_violation';
  end if;

  update core.customer c
  set status = v_status,
      metadata = coalesce(c.metadata, '{}'::jsonb) || jsonb_build_object(
        'prospect_switch', jsonb_build_object(
          'enabled', p_enabled, 'at', now(), 'by', app.current_profile_id()))
  where c.id = p_customer_id
  returning c.* into v_result;

  return v_result;
end;
$function$;

revoke all on function api.crm_set_prospect_enabled(uuid, boolean) from public, anon, authenticated;
grant execute on function api.crm_set_prospect_enabled(uuid, boolean) to authenticated;

comment on function api.crm_set_prospect_enabled(uuid, boolean) is
  'CRM: switch a POTENTIAL_CUSTOMER on (status potential, offered in shared pickers) or off (status inactive). Active rows require an unconfirmed prospect with no active customer history. Archived and deleted records are refused. Any CRM user; records who and when in metadata.prospect_switch.';

notify pgrst, 'reload schema';
