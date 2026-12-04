-- Contract tests for Phase 1 migration 20261225152608_shared_admin_ai_and_roles.sql
-- (u2giants/popdam3#1552 | popcre/shared-db#7281).
-- Self-contained inside one transaction; all fixture and test writes roll back.
-- Uses invented zztest rows and existing 020_test_fixture_seed.sql profiles.

begin;

do $t$
declare
  v_admin_role uuid;
  v_admin_profile uuid;
  v_admin_auth uuid;
  v_user_profile uuid;
  v_user_auth uuid;
  v_priv text;
  v_cfg jsonb;
  v_provider_rules jsonb;
  v_obj jsonb;
  v_rule_id bigint;
  v_refused boolean;
  v_call text;
  v_app text;
  v_expected_count bigint;
begin
  -- Select two active authenticated fixture profiles deterministically.
  select p.id, p.auth_user_id
    into v_admin_profile, v_admin_auth
  from app.profile p
  where p.status = 'active' and p.auth_user_id is not null
  order by p.created_at, p.id
  limit 1 offset 0;

  select p.id, p.auth_user_id
    into v_user_profile, v_user_auth
  from app.profile p
  where p.status = 'active' and p.auth_user_id is not null
  order by p.created_at, p.id
  limit 1 offset 1;

  if v_admin_profile is null or v_user_profile is null then
    raise exception 'fixture requires two active authenticated profiles';
  end if;

  -- Setup: make v_admin_profile the sole active administrator with 'admin' app_access,
  -- and clear active roles/app_access on v_user_profile inside this rolled-back tx.
  select id into v_admin_role from app.role where slug = 'administrator';
  if v_admin_role is null then
    raise exception 'administrator role missing from app.role';
  end if;

  update app.user_role ur
     set revoked_at = now()
    from app.role r
   where r.id = ur.role_id
     and r.slug = 'administrator'
     and ur.revoked_at is null
     and ur.profile_id <> v_admin_profile;

  insert into app.user_role (profile_id, role_id, granted_by_profile_id, granted_at, revoked_at)
  values (v_admin_profile, v_admin_role, v_admin_profile, now(), null)
  on conflict (profile_id, role_id) do update
    set revoked_at = null,
        granted_at = now();

  insert into app.app_access (profile_id, app, granted_by_profile_id, granted_at, revoked_at)
  values (v_admin_profile, 'admin'::app.app_name, v_admin_profile, now(), null)
  on conflict (profile_id, app) do update
    set revoked_at = null,
        granted_at = now();

  update app.user_role
     set revoked_at = now()
   where profile_id = v_user_profile
     and revoked_at is null;

  update app.app_access
     set revoked_at = now()
   where profile_id = v_user_profile
     and revoked_at is null;

  -- ---------------------------------------------------------------------------
  -- (a) anon and authenticated have zero table privileges on
  --     core.ai_app_provider_key and zero execute privilege on
  --     core.get_app_ai_runtime_config(text).
  -- ---------------------------------------------------------------------------
  foreach v_priv in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
    if has_table_privilege('anon', 'core.ai_app_provider_key', v_priv) then
      raise exception '(a) anon must not have % on core.ai_app_provider_key', v_priv;
    end if;
    if has_table_privilege('authenticated', 'core.ai_app_provider_key', v_priv) then
      raise exception '(a) authenticated must not have % on core.ai_app_provider_key', v_priv;
    end if;
  end loop;

  if has_function_privilege('anon', 'core.get_app_ai_runtime_config(text)', 'EXECUTE') then
    raise exception '(a) anon must not have EXECUTE on core.get_app_ai_runtime_config(text)';
  end if;
  if has_function_privilege('authenticated', 'core.get_app_ai_runtime_config(text)', 'EXECUTE') then
    raise exception '(a) authenticated must not have EXECUTE on core.get_app_ai_runtime_config(text)';
  end if;

  -- ---------------------------------------------------------------------------
  -- (b) test_cross_app_key_isolation
  -- ---------------------------------------------------------------------------
  insert into core.ai_app_provider_key (
    app_slug, provider_id, ciphertext_b64, iv_b64, auth_tag_b64, key_version, key_hint, configured_by
  ) values
    ('popdam', 'zztest_provider_popdam', 'zztest-ct-popdam', 'zztest-iv-popdam', 'zztest-tag-popdam', 1, 'zz-pop', v_admin_profile),
    ('designflow', 'zztest_provider_designflow', 'zztest-ct-designflow', 'zztest-iv-designflow', 'zztest-tag-designflow', 1, 'zz-dflow', v_admin_profile)
  on conflict (app_slug, provider_id) do update
    set ciphertext_b64 = excluded.ciphertext_b64,
        iv_b64 = excluded.iv_b64,
        auth_tag_b64 = excluded.auth_tag_b64,
        key_version = excluded.key_version,
        key_hint = excluded.key_hint,
        configured_by = excluded.configured_by;

  insert into core.ai_app_model_pool (
    app_slug, provider_endpoint, allowed_model_ids, use_all, updated_by
  ) values
    ('popdam', 'zztest/ep-popdam', array['zztest/model-popdam'], false, v_admin_profile),
    ('designflow', 'zztest/ep-designflow', array['zztest/model-designflow'], false, v_admin_profile)
  on conflict (app_slug, provider_endpoint) do update
    set allowed_model_ids = excluded.allowed_model_ids,
        use_all = excluded.use_all,
        updated_by = excluded.updated_by;

  insert into core.ai_app_feature_registry (
    app_slug, feature_key, area, label, description, mode,
    requires_vision, requires_tools, requires_structured_output, brief, default_model, active
  ) values
    ('popdam', 'zztest_feature_popdam', 'zztest_area', 'ZZTest Popdam Feature', 'zztest popdam desc', 'vision', true, false, true, 'zztest brief', 'zztest/model-popdam', true),
    ('designflow', 'zztest_feature_designflow', 'zztest_area', 'ZZTest Designflow Feature', 'zztest designflow desc', 'text', false, true, false, 'zztest brief', 'zztest/model-designflow', true)
  on conflict (app_slug, feature_key) do update
    set area = excluded.area,
        label = excluded.label,
        description = excluded.description,
        mode = excluded.mode,
        active = excluded.active;

  insert into core.ai_app_feature_assignment (
    app_slug, feature_key, primary_model, fallback_model, provider_pin, display_name, updated_by
  ) values
    ('popdam', 'zztest_feature_popdam', 'zztest/model-popdam', 'zztest/fallback-popdam', 'zzhost/fp8', 'ZZ Popdam Primary', v_admin_profile),
    ('designflow', 'zztest_feature_designflow', 'zztest/model-designflow', 'zztest/fallback-designflow', 'zzhost/fp8', 'ZZ Designflow Primary', v_admin_profile)
  on conflict (app_slug, feature_key) do update
    set primary_model = excluded.primary_model,
        fallback_model = excluded.fallback_model,
        provider_pin = excluded.provider_pin,
        display_name = excluded.display_name,
        updated_by = excluded.updated_by;

  select coalesce(
    jsonb_agg(to_jsonb(rule) order by rule.model_id, rule.provider_slug, rule.task_scope),
    '[]'::jsonb
  )
  into v_provider_rules
  from core.ai_provider_registry_effective rule;

  if not (v_provider_rules @> '[{"model_id":"z-ai/glm-5.3-flash","provider_slug":"relace/fp4"}]') then
    raise exception '(b) expected the seeded OpenRouter provider rule';
  end if;

  set local role service_role;
  v_cfg := core.get_app_ai_runtime_config('oracle');
  reset role;
  if v_cfg->'provider_rules' is distinct from v_provider_rules
     or not (v_cfg ?& array['app_slug', 'fetched_at', 'assignments', 'pool', 'keys']) then
    raise exception '(b) service_role runtime config is missing provider rules or existing keys';
  end if;

  v_cfg := core.get_app_ai_runtime_config('popdam');
  if v_cfg->>'app_slug' <> 'popdam' then
    raise exception '(b) expected app_slug popdam, got %', v_cfg->>'app_slug';
  end if;

  if exists (
    select 1 from jsonb_array_elements(v_cfg->'assignments') e
    where e->>'app_slug' <> 'popdam'
  ) or not exists (
    select 1 from jsonb_array_elements(v_cfg->'assignments') e
    where e->>'feature_key' = 'zztest_feature_popdam'
  ) or exists (
    select 1 from jsonb_array_elements(v_cfg->'assignments') e
    where e->>'feature_key' = 'zztest_feature_designflow'
  ) then
    raise exception '(b) popdam assignments leaked or missing: %', v_cfg->'assignments';
  end if;

  if exists (
    select 1 from jsonb_array_elements(v_cfg->'pool') e
    where e->>'app_slug' <> 'popdam'
  ) or not exists (
    select 1 from jsonb_array_elements(v_cfg->'pool') e
    where e->>'provider_endpoint' = 'zztest/ep-popdam'
  ) or exists (
    select 1 from jsonb_array_elements(v_cfg->'pool') e
    where e->>'provider_endpoint' = 'zztest/ep-designflow'
  ) then
    raise exception '(b) popdam pool leaked or missing: %', v_cfg->'pool';
  end if;

  select count(*) into v_expected_count
  from core.ai_app_provider_key k
  where k.app_slug = 'popdam';

  if jsonb_array_length(v_cfg->'keys') <> v_expected_count
     or not exists (
       select 1 from jsonb_array_elements(v_cfg->'keys') e
       where e->>'provider_id' = 'zztest_provider_popdam'
         and e->>'ciphertext_b64' = 'zztest-ct-popdam'
     )
     or exists (
       select 1 from jsonb_array_elements(v_cfg->'keys') e
       where e->>'provider_id' = 'zztest_provider_designflow'
     ) then
    raise exception '(b) popdam keys leaked or missing: %', v_cfg->'keys';
  end if;

  if not pg_has_role(current_user, 'designflow_prod_backend_runtime', 'SET') then
    execute format('grant designflow_prod_backend_runtime to %I with set true', current_user);
  end if;
  set local role designflow_prod_backend_runtime;

  v_refused := false;
  begin
    perform core.get_app_ai_runtime_config('popdam');
  exception when insufficient_privilege then
    v_refused := true;
  end;
  if not v_refused then
    raise exception '(b) designflow_prod_backend_runtime must be refused for popdam';
  end if;

  v_cfg := core.get_app_ai_runtime_config('designflow');
  if v_cfg->>'app_slug' <> 'designflow'
     or v_cfg->'provider_rules' is distinct from v_provider_rules
     or not exists (
       select 1 from jsonb_array_elements(v_cfg->'assignments') e
       where e->>'feature_key' = 'zztest_feature_designflow'
     )
     or exists (
       select 1 from jsonb_array_elements(v_cfg->'assignments') e
       where e->>'app_slug' <> 'designflow'
     )
     or not exists (
       select 1 from jsonb_array_elements(v_cfg->'pool') e
       where e->>'provider_endpoint' = 'zztest/ep-designflow'
     )
     or exists (
       select 1 from jsonb_array_elements(v_cfg->'pool') e
       where e->>'app_slug' <> 'designflow'
     )
     or not exists (
       select 1 from jsonb_array_elements(v_cfg->'keys') e
       where e->>'provider_id' = 'zztest_provider_designflow'
     )
     or exists (
       select 1 from jsonb_array_elements(v_cfg->'keys') e
       where e->>'provider_id' = 'zztest_provider_popdam'
     ) then
    raise exception '(b) designflow_prod_backend_runtime config for designflow wrong: %', v_cfg;
  end if;

  reset role;

  -- ---------------------------------------------------------------------------
  -- (c) & (f) test_non_admin_rpc_denied (including core.admin_upsert_ai_provider_rule)
  -- ---------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_user_auth::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_auth, 'role', 'authenticated')::text, true);
  set local role authenticated;

  foreach v_call in array array[
    'select app.admin_list_users_access()',
    format('select app.admin_set_user_app_access(%L::uuid, ''oracle''::app.app_name, true)', v_user_profile),
    format('select app.admin_set_user_role(%L::uuid, ''viewer'')', v_user_profile),
    'select core.admin_upsert_ai_provider_rule(''zztest/model'', ''zzhost/fp8'', ''vision_tagging'', ''allow'', ''admin-portal'')'
  ] loop
    v_refused := false;
    begin
      execute v_call;
    exception when insufficient_privilege then
      v_refused := true;
    end;
    if not v_refused then
      raise exception '(c)/(f) non-admin was not refused: %', v_call;
    end if;
  end loop;

  -- Explicit non-admin check for core.admin_upsert_ai_provider_rule (f).
  v_refused := false;
  begin
    perform core.admin_upsert_ai_provider_rule(
      'zztest/model', 'zzhost/fp8', 'vision_tagging', 'allow', 'admin-portal'
    );
  exception when insufficient_privilege then
    v_refused := true;
  end;
  if not v_refused then
    raise exception '(f) non-admin was not refused on core.admin_upsert_ai_provider_rule';
  end if;

  -- ---------------------------------------------------------------------------
  -- (d) test_last_admin_cannot_lock_out
  -- ---------------------------------------------------------------------------
  reset role;
  perform set_config('request.jwt.claim.sub', v_admin_auth::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin_auth, 'role', 'authenticated')::text, true);
  set local role authenticated;

  v_refused := false;
  begin
    perform app.admin_set_user_role(v_admin_profile, 'viewer');
  exception when check_violation then
    v_refused := true;
  end;
  if not v_refused then
    raise exception '(d) last admin role downgrade to viewer was not refused';
  end if;

  v_refused := false;
  begin
    perform app.admin_set_user_role(v_admin_profile, 'none');
  exception when check_violation then
    v_refused := true;
  end;
  if not v_refused then
    raise exception '(d) last admin role revocation (none) was not refused';
  end if;

  v_refused := false;
  begin
    perform app.admin_set_user_app_access(v_admin_profile, 'admin'::app.app_name, false);
  exception when check_violation then
    v_refused := true;
  end;
  if not v_refused then
    raise exception '(d) last admin admin app_access revocation was not refused';
  end if;

  -- ---------------------------------------------------------------------------
  -- (e) Admin assigns 'designer', then 'none', and grants 'oracle', 'sg', 'dflow',
  --     asserting updated JSONB and matching app.activity rows.
  -- ---------------------------------------------------------------------------
  v_obj := app.admin_set_user_role(v_user_profile, 'designer');
  if v_obj is null
     or v_obj->'roles' <> '["designer"]'::jsonb
     or (v_obj->>'is_administrator')::boolean is not false then
    raise exception '(e) assign designer role JSONB mismatch: %', v_obj;
  end if;
  reset role;
  if not exists (
    select 1 from app.activity a
    where a.target_schema = 'app'
      and a.target_table = 'user_role'
      and a.target_id = v_user_profile
      and a.action = 'admin_set_user_role'
      and a.actor_profile_id = v_admin_profile
      and a.source_system = 'admin_portal'
      and a.payload->>'role_slug' = 'designer'
  ) then
    raise exception '(e) missing app.activity row for designer role assignment';
  end if;

  set local role authenticated;
  v_obj := app.admin_set_user_role(v_user_profile, 'none');
  if v_obj is null
     or v_obj->'roles' <> '[]'::jsonb
     or (v_obj->>'is_administrator')::boolean is not false then
    raise exception '(e) revoke role (none) JSONB mismatch: %', v_obj;
  end if;
  reset role;
  if not exists (
    select 1 from app.activity a
    where a.target_schema = 'app'
      and a.target_table = 'user_role'
      and a.target_id = v_user_profile
      and a.action = 'admin_set_user_role'
      and a.actor_profile_id = v_admin_profile
      and a.source_system = 'admin_portal'
      and a.payload->>'role_slug' = 'none'
  ) then
    raise exception '(e) missing app.activity row for none role revocation';
  end if;

  set local role authenticated;
  v_obj := app.admin_set_user_app_access(v_user_profile, 'oracle'::app.app_name, true);
  v_obj := app.admin_set_user_app_access(v_user_profile, 'sg'::app.app_name, true);
  v_obj := app.admin_set_user_app_access(v_user_profile, 'dflow'::app.app_name, true);
  if v_obj is null
     or v_obj->'apps' <> '["dflow","oracle","sg"]'::jsonb then
    raise exception '(e) granted apps JSONB mismatch: %', v_obj;
  end if;

  reset role;
  foreach v_app in array array['oracle', 'sg', 'dflow'] loop
    if not exists (
      select 1 from app.activity a
      where a.target_schema = 'app'
        and a.target_table = 'app_access'
        and a.target_id = v_user_profile
        and a.action = 'admin_grant_app_access'
        and a.actor_profile_id = v_admin_profile
        and a.source_system = 'admin_portal'
        and a.payload->>'app' = v_app
        and (a.payload->>'grant')::boolean is true
    ) then
      raise exception '(e) missing app.activity row for app access grant %', v_app;
    end if;
  end loop;

  -- (e2) #7286: re-granting active access and re-revoking revoked access are
  --      no-ops and must not write audit rows.
  set local role authenticated;
  v_obj := app.admin_set_user_app_access(v_user_profile, 'sg'::app.app_name, false);
  reset role;
  select count(*) into v_expected_count from app.activity a
   where a.target_table = 'app_access' and a.target_id = v_user_profile;
  set local role authenticated;
  v_obj := app.admin_set_user_app_access(v_user_profile, 'oracle'::app.app_name, true);
  v_obj := app.admin_set_user_app_access(v_user_profile, 'sg'::app.app_name, false);
  if v_obj is null or v_obj->'apps' <> '["dflow","oracle"]'::jsonb then
    raise exception '(e2) no-op calls changed JSONB: %', v_obj;
  end if;
  reset role;
  if (select count(*) from app.activity a
       where a.target_table = 'app_access' and a.target_id = v_user_profile)
     <> v_expected_count then
    raise exception '(e2) no-op grant/revoke wrote app.activity rows';
  end if;
  set local role authenticated;
  v_obj := app.admin_set_user_app_access(v_user_profile, 'sg'::app.app_name, true);
  reset role;

  -- (i) #7286: administrator reads the four admin_read tables through RLS.
  perform set_config('request.jwt.claim.sub', v_admin_auth::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin_auth, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if not exists (select 1 from core.ai_app_model_pool where provider_endpoint = 'zztest/ep-popdam')
     or not exists (select 1 from core.ai_app_feature_registry where feature_key = 'zztest_feature_popdam')
     or not exists (select 1 from core.ai_app_feature_assignment where feature_key = 'zztest_feature_popdam') then
    raise exception '(i) administrator cannot read admin_read AI config tables';
  end if;
  perform 1 from core.ai_provider_catalog_cache limit 1;
  reset role;

  -- (j) #7286: ai_readonly_reader (BYPASSRLS by design, see its contract) may
  --     read the four non-secret config tables but never provider keys.
  foreach v_priv in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
    if has_table_privilege('ai_readonly_reader', 'core.ai_app_provider_key', v_priv) then
      raise exception '(j) ai_readonly_reader must not have % on core.ai_app_provider_key', v_priv;
    end if;
  end loop;
  foreach v_call in array array['core.ai_provider_catalog_cache','core.ai_app_model_pool',
                                'core.ai_app_feature_registry','core.ai_app_feature_assignment'] loop
    if not has_table_privilege('ai_readonly_reader', v_call, 'SELECT')
       or has_table_privilege('ai_readonly_reader', v_call, 'INSERT')
       or has_table_privilege('ai_readonly_reader', v_call, 'UPDATE')
       or has_table_privilege('ai_readonly_reader', v_call, 'DELETE') then
      raise exception '(j) ai_readonly_reader must have read-only access to %', v_call;
    end if;
  end loop;

  perform set_config('request.jwt.claim.sub', v_admin_auth::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin_auth, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- ---------------------------------------------------------------------------
  -- (g) Admin calling core.admin_upsert_ai_provider_rule with 'Bad Slug' raises
  --     check_violation, and bare model ID 'z-ai/glm-5.3-flash' for model
  --     'z-ai/glm-5.3-flash' raises invalid_parameter_value.
  -- ---------------------------------------------------------------------------
  v_refused := false;
  begin
    perform core.admin_upsert_ai_provider_rule(
      'zztest/model', 'Bad Slug', 'vision_tagging', 'allow', 'admin-portal'
    );
  exception when check_violation then
    if sqlerrm not like '%ai_provider_registry_slug_shape%' then
      raise;
    end if;
    v_refused := true;
  end;
  if not v_refused then
    raise exception '(g) Bad Slug was not refused with check_violation';
  end if;

  v_refused := false;
  begin
    perform core.admin_upsert_ai_provider_rule(
      'z-ai/glm-5.3-flash', 'z-ai/glm-5.3-flash', 'vision_tagging', 'allow', 'admin-portal'
    );
  exception when invalid_parameter_value then
    v_refused := true;
  end;
  if not v_refused then
    raise exception '(g) bare model ID as provider_slug was not refused with invalid_parameter_value';
  end if;

  -- ---------------------------------------------------------------------------
  -- (h) Valid core.admin_upsert_ai_provider_rule writes core.ai_provider_registry
  --     and app.activity.
  -- ---------------------------------------------------------------------------
  v_rule_id := core.admin_upsert_ai_provider_rule(
    'zztest/model', 'zzhost/fp8', 'vision_tagging', 'prefer', 'admin-portal',
    p_image_input => true, p_notes => 'ok'
  );
  if v_rule_id is null then
    raise exception '(h) admin_upsert_ai_provider_rule returned null';
  end if;

  reset role;
  if not exists (
    select 1 from core.ai_provider_registry r
    where r.id = v_rule_id
      and r.model_id = 'zztest/model'
      and r.provider_slug = 'zzhost/fp8'
      and r.task_scope = 'vision_tagging'
      and r.status = 'validated'  -- legacy 'prefer' maps to 'validated' (#7499)
      and r.reporting_app = 'admin-portal'
      and r.image_input is true
      and r.notes = 'ok'
  ) then
    raise exception '(h) core.ai_provider_registry row missing or mismatched for id %', v_rule_id;
  end if;

  if not exists (
    select 1 from app.activity a
    where a.target_schema = 'core'
      and a.target_table = 'ai_provider_registry'
      and a.target_id = md5('core.ai_provider_registry:' || v_rule_id::text)::uuid
      and a.action = 'admin_upsert_ai_provider_rule'
      and a.actor_profile_id = v_admin_profile
      and a.source_system = 'admin_portal'
      and a.source_id = v_rule_id::text
  ) then
    raise exception '(h) app.activity row missing or mismatched for rule_id %', v_rule_id;
  end if;

  reset role;

  raise notice 'shared_admin_ai_and_roles_contracts: PASS';
end;
$t$;

rollback;
