-- #7294: Include company-wide OpenRouter provider rules in app runtime config.
-- derived-from: 20261225152608

create or replace function core.get_app_ai_runtime_config(p_app_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = core, pg_catalog
as $$
declare
  v_slug text := lower(trim(coalesce(p_app_slug, '')));
  v_caller_role text := coalesce(nullif(nullif(current_setting('role', true), ''), 'none'), session_user::text);
  v_assignments jsonb;
  v_pool jsonb;
  v_keys jsonb;
begin
  if v_slug = '' then
    raise exception 'core: app_slug must not be blank'
      using errcode = 'invalid_parameter_value';
  end if;

  if (v_caller_role = 'designflow_prod_backend_runtime' or session_user::text = 'designflow_prod_backend_runtime')
     and v_slug <> 'designflow' then
    raise exception 'core: runtime role % is not authorized for app_slug %', v_caller_role, v_slug
      using errcode = 'insufficient_privilege';
  end if;

  if v_caller_role not in ('service_role', 'postgres', 'supabase_admin', 'designflow_prod_backend_runtime') then
    raise exception 'core: runtime role % is not authorized for app_slug %', v_caller_role, v_slug
      using errcode = 'insufficient_privilege';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'app_slug', r.app_slug,
    'feature_key', r.feature_key,
    'area', r.area,
    'label', r.label,
    'mode', r.mode,
    'requires_vision', r.requires_vision,
    'requires_tools', r.requires_tools,
    'requires_structured_output', r.requires_structured_output,
    'default_model', r.default_model,
    'primary_model', a.primary_model,
    'fallback_model', a.fallback_model,
    'provider_pin', a.provider_pin,
    'display_name', a.display_name,
    'updated_at', a.updated_at
  ) order by r.area, r.feature_key), '[]'::jsonb)
  into v_assignments
  from core.ai_app_feature_registry r
  left join core.ai_app_feature_assignment a
    on a.app_slug = r.app_slug and a.feature_key = r.feature_key
  where r.app_slug = v_slug
    and r.active = true;

  select coalesce(jsonb_agg(jsonb_build_object(
    'app_slug', p.app_slug,
    'provider_endpoint', p.provider_endpoint,
    'allowed_model_ids', p.allowed_model_ids,
    'use_all', p.use_all,
    'updated_at', p.updated_at
  ) order by p.provider_endpoint), '[]'::jsonb)
  into v_pool
  from core.ai_app_model_pool p
  where p.app_slug = v_slug;

  select coalesce(jsonb_agg(jsonb_build_object(
    'provider_id', k.provider_id,
    'ciphertext_b64', k.ciphertext_b64,
    'iv_b64', k.iv_b64,
    'auth_tag_b64', k.auth_tag_b64,
    'key_version', k.key_version,
    'key_hint', k.key_hint,
    'updated_at', k.updated_at
  ) order by k.provider_id), '[]'::jsonb)
  into v_keys
  from core.ai_app_provider_key k
  where k.app_slug = v_slug;

  return jsonb_build_object(
    'app_slug', v_slug,
    'fetched_at', now(),
    'assignments', v_assignments,
    'pool', v_pool,
    'keys', v_keys,
    'provider_rules', coalesce((
      select jsonb_agg(to_jsonb(rule) order by rule.model_id, rule.provider_slug, rule.task_scope)
      from core.ai_provider_registry_effective rule
    ), '[]'::jsonb)
  );
end;
$$;

comment on function core.get_app_ai_runtime_config(text) is
  'Scoped runtime RPC returning active Step 2 assignments, Step 1 pool rules, and encrypted keys strictly for p_app_slug, plus shared OpenRouter provider rules. Restricted to service_role and scoped runtime roles.';

revoke all on function core.get_app_ai_runtime_config(text) from public, anon, authenticated;
grant execute on function core.get_app_ai_runtime_config(text) to service_role, designflow_prod_backend_runtime;
