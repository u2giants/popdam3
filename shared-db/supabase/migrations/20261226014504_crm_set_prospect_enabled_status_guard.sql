-- The prospect switch refuses active, archived and deleted customers
-- (popcre/shared-db#7899, review of 20261226014403; owner ruling 2026-12-20,
-- popcre/designflow-data-syncing#356).
-- derived-from: 20261226014403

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

  -- The switch only moves between off (inactive) and potential. The label is
  -- editable by any CRM user, so it cannot protect an active customer, and
  -- archived or deleted records stay an administrator's decision.
  if v_result.status not in ('inactive', 'potential') then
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
  'CRM: switch a POTENTIAL_CUSTOMER on (status potential, offered in shared pickers) or off (status inactive). Active, archived and deleted records are refused. Any CRM user; records who and when in metadata.prospect_switch.';

notify pgrst, 'reload schema';
