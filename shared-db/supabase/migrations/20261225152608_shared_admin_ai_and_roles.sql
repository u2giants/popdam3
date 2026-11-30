-- derived-from: none
-- Claim issue: popcre/shared-db#7281 | Epic: u2giants/popdam3#1551 | Phase 1: u2giants/popdam3#1552
--
-- Unified POP Admin Portal shared database contracts:
--   1. Idempotently extend app.app_name enum ('admin', 'sg', 'oracle', 'dflow')
--      and ensure every app.app_role enum value has an app.role row.
--   2. Add core.ai_app_provider_key, core.ai_provider_catalog_cache,
--      core.ai_app_model_pool, core.ai_app_feature_registry, and
--      core.ai_app_feature_assignment with strict RLS and grants.
--   3. Add core.get_app_ai_runtime_config(p_app_slug text) (runtime-role only)
--      and core.admin_upsert_ai_provider_rule(...) (active administrator only).
--   4. Add app.admin_list_users_access(), app.admin_set_user_app_access(...),
--      and app.admin_set_user_role(...) with last-admin lockout guards and
--      app.activity audit rows.
--
-- ROLLBACK (forward fix): drop new functions and tables; enum additions remain additive.

-- 1. Extend app.app_name enum (new values are not referenced as literals below).
alter type app.app_name add value if not exists 'admin';
alter type app.app_name add value if not exists 'sg';
alter type app.app_name add value if not exists 'oracle';
alter type app.app_name add value if not exists 'dflow';

insert into app.role (slug, name)
select e.slug, initcap(replace(e.slug::text, '_', ' '))
from unnest(enum_range(null::app.app_role)) as e(slug)
on conflict (slug) do nothing;

-- 2. Shared AI config tables.

-- Per-app AES-256-GCM sealed provider keys. Zero access for anon/authenticated.
create table core.ai_app_provider_key (
  id uuid primary key default gen_random_uuid(),
  app_slug text not null check (app_slug <> '' and app_slug = lower(trim(app_slug))),
  provider_id text not null check (provider_id <> '' and provider_id = lower(trim(provider_id))),
  ciphertext_b64 text not null check (ciphertext_b64 <> ''),
  iv_b64 text not null check (iv_b64 <> ''),
  auth_tag_b64 text not null check (auth_tag_b64 <> ''),
  key_version integer not null default 1 check (key_version >= 1),
  key_hint text,
  configured_by uuid references app.profile(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (app_slug, provider_id)
);

comment on table core.ai_app_provider_key is
  'Per-app AES-256-GCM encrypted AI provider API keys (#7281, popdam3#1552). Zero direct access for anon/authenticated.';

alter table core.ai_app_provider_key enable row level security;
revoke all on core.ai_app_provider_key from public, anon, authenticated;
grant all on core.ai_app_provider_key to service_role;

create trigger set_updated_at
  before update on core.ai_app_provider_key
  for each row execute function app.set_updated_at();

-- Shared live provider catalog cache (last-good preserved on upstream errors).
create table core.ai_provider_catalog_cache (
  provider_id text primary key check (provider_id <> '' and provider_id = lower(trim(provider_id))),
  models_json jsonb not null default '[]'::jsonb check (jsonb_typeof(models_json) = 'array'),
  pricing_json jsonb not null default '{}'::jsonb check (jsonb_typeof(pricing_json) = 'object'),
  fetched_at timestamptz,
  last_error text,
  warning text
);

comment on table core.ai_provider_catalog_cache is
  'Company-wide cached provider model catalogs and pricing (#7281, popdam3#1552).';

alter table core.ai_provider_catalog_cache enable row level security;
create policy ai_provider_catalog_cache_admin_read
  on core.ai_provider_catalog_cache
  for select
  to authenticated
  using ((select app.has_role('administrator')));

revoke all on core.ai_provider_catalog_cache from public, anon;
grant all on core.ai_provider_catalog_cache to service_role;
grant select on core.ai_provider_catalog_cache to authenticated, ai_readonly_reader;

-- Per-app Step 1 model pool selections.
create table core.ai_app_model_pool (
  app_slug text not null check (app_slug <> '' and app_slug = lower(trim(app_slug))),
  provider_endpoint text not null check (provider_endpoint <> '' and provider_endpoint = lower(trim(provider_endpoint))),
  allowed_model_ids text[] not null default '{}',
  use_all boolean not null default true,
  updated_by uuid references app.profile(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (app_slug, provider_endpoint)
);

comment on table core.ai_app_model_pool is
  'Per-app Step 1 allowed AI model pools (#7281, popdam3#1552).';

alter table core.ai_app_model_pool enable row level security;
create policy ai_app_model_pool_admin_read
  on core.ai_app_model_pool
  for select
  to authenticated
  using ((select app.has_role('administrator')));

revoke all on core.ai_app_model_pool from public, anon;
grant all on core.ai_app_model_pool to service_role;
grant select on core.ai_app_model_pool to authenticated, ai_readonly_reader;

create trigger set_updated_at
  before update on core.ai_app_model_pool
  for each row execute function app.set_updated_at();

-- Per-app Step 2 AI feature registry.
create table core.ai_app_feature_registry (
  app_slug text not null check (app_slug <> '' and app_slug = lower(trim(app_slug))),
  feature_key text not null check (feature_key <> ''),
  area text not null check (area <> ''),
  label text not null check (label <> ''),
  description text not null,
  mode text not null check (mode <> ''),
  requires_vision boolean not null default false,
  requires_tools boolean not null default false,
  requires_structured_output boolean not null default false,
  brief text,
  default_model text,
  active boolean not null default true,
  primary key (app_slug, feature_key)
);

comment on table core.ai_app_feature_registry is
  'Registry of AI features per product application and their capability requirements (#7281, popdam3#1552).';

alter table core.ai_app_feature_registry enable row level security;
create policy ai_app_feature_registry_admin_read
  on core.ai_app_feature_registry
  for select
  to authenticated
  using ((select app.has_role('administrator')));

revoke all on core.ai_app_feature_registry from public, anon;
grant all on core.ai_app_feature_registry to service_role;
grant select on core.ai_app_feature_registry to authenticated, ai_readonly_reader;

-- Per-app Step 2 AI feature model assignments.
create table core.ai_app_feature_assignment (
  app_slug text not null,
  feature_key text not null,
  primary_model text,
  fallback_model text,
  provider_pin text,
  display_name text,
  updated_by uuid references app.profile(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (app_slug, feature_key),
  foreign key (app_slug, feature_key)
    references core.ai_app_feature_registry(app_slug, feature_key)
    on delete cascade
);

comment on table core.ai_app_feature_assignment is
  'Per-app Step 2 model assignments per registered AI feature (#7281, popdam3#1552).';

alter table core.ai_app_feature_assignment enable row level security;
create policy ai_app_feature_assignment_admin_read
  on core.ai_app_feature_assignment
  for select
  to authenticated
  using ((select app.has_role('administrator')));

revoke all on core.ai_app_feature_assignment from public, anon;
grant all on core.ai_app_feature_assignment to service_role;
grant select on core.ai_app_feature_assignment to authenticated, ai_readonly_reader;

create trigger set_updated_at
  before update on core.ai_app_feature_assignment
  for each row execute function app.set_updated_at();

-- 3. Runtime config RPC & OpenRouter provider registry admin RPC.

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
    'keys', v_keys
  );
end;
$$;

comment on function core.get_app_ai_runtime_config(text) is
  'Scoped runtime RPC returning active Step 2 assignments, Step 1 pool rules, and encrypted keys strictly for p_app_slug. Restricted to service_role and scoped runtime roles.';

revoke all on function core.get_app_ai_runtime_config(text) from public, anon, authenticated;
grant execute on function core.get_app_ai_runtime_config(text) to service_role, designflow_prod_backend_runtime;

create or replace function core.admin_upsert_ai_provider_rule(
  p_model_id text,
  p_provider_slug text,
  p_task_scope text,
  p_status text,
  p_reporting_app text default 'admin-portal',
  p_image_input boolean default null,
  p_json_schema boolean default null,
  p_json_object boolean default null,
  p_tools boolean default null,
  p_max_output integer default null,
  p_request_tips jsonb default null,
  p_notes text default null,
  p_evidence_url text default null,
  p_observed_at timestamptz default null
) returns bigint
language plpgsql
volatile
security definer
set search_path = core, app, pg_catalog
as $$
declare
  v_actor_profile_id uuid;
  v_model_id text := trim(coalesce(p_model_id, ''));
  v_provider_slug text := trim(coalesce(p_provider_slug, ''));
  v_task_scope text := coalesce(nullif(trim(coalesce(p_task_scope, '')), ''), '*');
  v_status text := trim(coalesce(p_status, ''));
  v_reporting_app text := coalesce(nullif(trim(coalesce(p_reporting_app, '')), ''), 'admin-portal');
  v_rule_id bigint;
begin
  select p.id into v_actor_profile_id
  from app.profile p
  join app.user_role ur on ur.profile_id = p.id and ur.revoked_at is null
  join app.role r on r.id = ur.role_id and r.slug = 'administrator'
  where p.auth_user_id = auth.uid()
    and p.status = 'active'
  limit 1;

  if v_actor_profile_id is null then
    raise exception 'admin: active administrator role required'
      using errcode = 'insufficient_privilege';
  end if;

  if v_model_id = '' then
    raise exception 'core: model_id must not be blank'
      using errcode = 'invalid_parameter_value';
  end if;

  if v_provider_slug = '' then
    raise exception 'core: provider_slug must not be blank'
      using errcode = 'invalid_parameter_value';
  end if;

  if v_status not in ('allow', 'block', 'prefer') then
    raise exception 'core: status must be allow, block, or prefer'
      using errcode = 'invalid_parameter_value';
  end if;

  if v_provider_slug !~ '^[a-z0-9._-]+(/([a-z0-9._-]+|\*))?$' then
    raise exception 'core: invalid provider_slug shape (ai_provider_registry_slug_shape): %', v_provider_slug
      using errcode = 'check_violation';
  end if;

  -- Prevent copying a bare OpenRouter model ID into provider_slug (popdam3#1541).
  if lower(v_provider_slug) = lower(split_part(v_model_id, ':', 1))
     or v_provider_slug ~ '^(openai|anthropic|google|meta-llama|z-ai|deepseek|qwen|mistralai|x-ai)/(gpt|claude|gemini|llama|glm|deepseek|qwen|mistral|grok)' then
    raise exception 'core: provider_slug must be an OpenRouter host slug, not a model ID (%)' , v_provider_slug
      using errcode = 'invalid_parameter_value';
  end if;

  if p_request_tips is not null and jsonb_typeof(p_request_tips) <> 'object' then
    raise exception 'core: request_tips must be a JSON object'
      using errcode = 'invalid_parameter_value';
  end if;

  v_rule_id := core.upsert_ai_provider_rule(
    v_model_id,
    v_provider_slug,
    v_task_scope,
    v_status,
    v_reporting_app,
    p_image_input,
    p_json_schema,
    p_json_object,
    p_tools,
    p_max_output,
    p_request_tips,
    p_notes,
    p_evidence_url,
    p_observed_at
  );

  insert into app.activity (
    target_schema,
    target_table,
    target_id,
    action,
    summary,
    payload,
    actor_profile_id,
    source_system,
    source_id
  ) values (
    'core',
    'ai_provider_registry',
    md5('core.ai_provider_registry:' || v_rule_id::text)::uuid,
    'admin_upsert_ai_provider_rule',
    format('Set OpenRouter provider rule %s for %s (%s) to %s', v_provider_slug, v_model_id, v_task_scope, v_status),
    jsonb_build_object(
      'rule_id', v_rule_id,
      'model_id', v_model_id,
      'provider_slug', v_provider_slug,
      'task_scope', v_task_scope,
      'status', v_status,
      'reporting_app', v_reporting_app
    ),
    v_actor_profile_id,
    'admin_portal',
    v_rule_id::text
  );

  return v_rule_id;
end;
$$;

comment on function core.admin_upsert_ai_provider_rule(text,text,text,text,text,boolean,boolean,boolean,boolean,integer,jsonb,text,text,timestamptz) is
  'Admin-only OpenRouter provider registry upsert with slug-shape + model-ID guard and app.activity audit row.';

revoke all on function core.admin_upsert_ai_provider_rule(text,text,text,text,text,boolean,boolean,boolean,boolean,integer,jsonb,text,text,timestamptz) from public, anon;
grant execute on function core.admin_upsert_ai_provider_rule(text,text,text,text,text,boolean,boolean,boolean,boolean,integer,jsonb,text,text,timestamptz) to authenticated, service_role;

-- 4. Centralized Users & Roles Admin RPCs.

create or replace function app.admin_list_users_access()
returns jsonb
language plpgsql
stable
security definer
set search_path = app, pg_catalog
as $$
declare
  v_actor_profile_id uuid;
  v_result jsonb;
begin
  select p.id into v_actor_profile_id
  from app.profile p
  join app.user_role ur on ur.profile_id = p.id and ur.revoked_at is null
  join app.role r on r.id = ur.role_id and r.slug = 'administrator'
  where p.auth_user_id = auth.uid()
    and p.status = 'active'
  limit 1;

  if v_actor_profile_id is null then
    raise exception 'admin: active administrator role required'
      using errcode = 'insufficient_privilege';
  end if;

  select coalesce(jsonb_agg(to_jsonb(u) order by lower(coalesce(u.display_name, u.email)), u.id), '[]'::jsonb)
  into v_result
  from (
    select
      p.id,
      p.auth_user_id,
      p.email::text as email,
      p.display_name,
      p.avatar_url,
      p.status::text as status,
      p.created_at,
      p.updated_at,
      au.last_sign_in_at,
      coalesce((
        select array_agg(r.slug::text order by r.slug::text)
        from app.user_role ur
        join app.role r on r.id = ur.role_id
        where ur.profile_id = p.id and ur.revoked_at is null
      ), array[]::text[]) as roles,
      coalesce((
        select array_agg(aa.app::text order by aa.app::text)
        from app.app_access aa
        where aa.profile_id = p.id and aa.revoked_at is null
      ), array[]::text[]) as apps,
      exists (
        select 1
        from app.user_role ur
        join app.role r on r.id = ur.role_id
        where ur.profile_id = p.id
          and ur.revoked_at is null
          and r.slug = 'administrator'
      ) as is_administrator
    from app.profile p
    left join auth.users au on au.id = p.auth_user_id
    where p.status <> 'deleted'
  ) u;

  return v_result;
end;
$$;

comment on function app.admin_list_users_access() is
  'Admin-only directory of non-deleted app.profile records with active roles and active app.app_access rows.';

revoke all on function app.admin_list_users_access() from public, anon;
grant execute on function app.admin_list_users_access() to authenticated, service_role;

create or replace function app.admin_set_user_app_access(
  p_profile_id uuid,
  p_app app.app_name,
  p_grant boolean
) returns jsonb
language plpgsql
volatile
security definer
set search_path = app, pg_catalog
as $$
declare
  v_actor_profile_id uuid;
  v_target_is_admin boolean;
begin
  select p.id into v_actor_profile_id
  from app.profile p
  join app.user_role ur on ur.profile_id = p.id and ur.revoked_at is null
  join app.role r on r.id = ur.role_id and r.slug = 'administrator'
  where p.auth_user_id = auth.uid()
    and p.status = 'active'
  limit 1;

  if v_actor_profile_id is null then
    raise exception 'admin: active administrator role required'
      using errcode = 'insufficient_privilege';
  end if;

  if p_profile_id is null or p_app is null or p_grant is null then
    raise exception 'admin: profile_id, app, and grant flag are required'
      using errcode = 'invalid_parameter_value';
  end if;

  if not exists (
    select 1 from app.profile p where p.id = p_profile_id and p.status <> 'deleted'
  ) then
    raise exception 'admin: profile not found'
      using errcode = 'no_data_found';
  end if;

  perform pg_advisory_xact_lock(hashtext('api.crm_admin_access_invariant'));

  if p_grant then
    insert into app.app_access (profile_id, app, granted_by_profile_id, granted_at, revoked_at)
    values (p_profile_id, p_app, v_actor_profile_id, now(), null)
    on conflict (profile_id, app) do update
      set revoked_at = null,
          granted_at = now(),
          granted_by_profile_id = excluded.granted_by_profile_id
      where app.app_access.revoked_at is not null;
  else
    if p_app = 'admin'::app.app_name then
      select exists (
        select 1
        from app.user_role ur
        join app.role r on r.id = ur.role_id
        join app.profile p on p.id = ur.profile_id
        where p.id = p_profile_id
          and p.status = 'active'
          and r.slug = 'administrator'
          and ur.revoked_at is null
      ) into v_target_is_admin;

      if v_target_is_admin and not exists (
        select 1
        from app.user_role ur
        join app.role r on r.id = ur.role_id
        join app.profile p on p.id = ur.profile_id
        join app.app_access aa on aa.profile_id = p.id
        where r.slug = 'administrator'
          and ur.revoked_at is null
          and p.status = 'active'
          and p.id <> p_profile_id
          and aa.app = 'admin'::app.app_name
          and aa.revoked_at is null
      ) then
        raise exception 'admin: cannot revoke admin app access from the last active administrator'
          using errcode = 'check_violation';
      end if;
    end if;

    update app.app_access aa
       set revoked_at = now()
     where aa.profile_id = p_profile_id
       and aa.app = p_app
       and aa.revoked_at is null;
  end if;

  insert into app.activity (
    target_schema,
    target_table,
    target_id,
    action,
    summary,
    payload,
    actor_profile_id,
    source_system
  ) values (
    'app',
    'app_access',
    p_profile_id,
    case when p_grant then 'admin_grant_app_access' else 'admin_revoke_app_access' end,
    format('%s %s app access', case when p_grant then 'Granted' else 'Revoked' end, p_app::text),
    jsonb_build_object(
      'profile_id', p_profile_id,
      'app', p_app::text,
      'grant', p_grant
    ),
    v_actor_profile_id,
    'admin_portal'
  );

  return (
    select e
    from jsonb_array_elements(app.admin_list_users_access()) e
    where e->>'id' = p_profile_id::text
  );
end;
$$;

comment on function app.admin_set_user_app_access(uuid, app.app_name, boolean) is
  'Admin-only grant/revoke on app.app_access with last-admin lockout protection and app.activity audit logging.';

revoke all on function app.admin_set_user_app_access(uuid, app.app_name, boolean) from public, anon;
grant execute on function app.admin_set_user_app_access(uuid, app.app_name, boolean) to authenticated, service_role;

create or replace function app.admin_set_user_role(
  p_profile_id uuid,
  p_role_slug text
) returns jsonb
language plpgsql
volatile
security definer
set search_path = app, pg_catalog
as $$
declare
  v_actor_profile_id uuid;
  v_slug text := lower(trim(coalesce(p_role_slug, 'none')));
  v_role_id uuid;
begin
  select p.id into v_actor_profile_id
  from app.profile p
  join app.user_role ur on ur.profile_id = p.id and ur.revoked_at is null
  join app.role r on r.id = ur.role_id and r.slug = 'administrator'
  where p.auth_user_id = auth.uid()
    and p.status = 'active'
  limit 1;

  if v_actor_profile_id is null then
    raise exception 'admin: active administrator role required'
      using errcode = 'insufficient_privilege';
  end if;

  if p_profile_id is null or not exists (
    select 1 from app.profile p where p.id = p_profile_id and p.status <> 'deleted'
  ) then
    raise exception 'admin: profile not found'
      using errcode = 'no_data_found';
  end if;

  if v_slug = '' then
    v_slug := 'none';
  end if;

  perform pg_advisory_xact_lock(hashtext('api.crm_admin_access_invariant'));

  if v_slug = 'none' then
    update app.user_role ur
       set revoked_at = now()
     where ur.profile_id = p_profile_id
       and ur.revoked_at is null;
  else
    select r.id into v_role_id
    from app.role r
    where r.slug::text = v_slug;

    if v_role_id is null then
      raise exception 'admin: unknown role slug %', v_slug
        using errcode = 'invalid_parameter_value';
    end if;

    update app.user_role ur
       set revoked_at = now()
     where ur.profile_id = p_profile_id
       and ur.revoked_at is null
       and ur.role_id <> v_role_id;

    insert into app.user_role (profile_id, role_id, granted_by_profile_id, granted_at, revoked_at)
    values (p_profile_id, v_role_id, v_actor_profile_id, now(), null)
    on conflict (profile_id, role_id) do update
      set revoked_at = null,
          granted_at = now(),
          granted_by_profile_id = excluded.granted_by_profile_id
      where app.user_role.revoked_at is not null;
  end if;

  if not exists (
    select 1
    from app.user_role ur
    join app.role r on r.id = ur.role_id
    join app.profile p on p.id = ur.profile_id
    where r.slug = 'administrator'
      and ur.revoked_at is null
      and p.status = 'active'
  ) then
    raise exception 'admin: at least one active administrator is required'
      using errcode = 'check_violation';
  end if;

  insert into app.activity (
    target_schema,
    target_table,
    target_id,
    action,
    summary,
    payload,
    actor_profile_id,
    source_system
  ) values (
    'app',
    'user_role',
    p_profile_id,
    'admin_set_user_role',
    format('Set user role to %s', v_slug),
    jsonb_build_object(
      'profile_id', p_profile_id,
      'role_slug', v_slug
    ),
    v_actor_profile_id,
    'admin_portal'
  );

  return (
    select e
    from jsonb_array_elements(app.admin_list_users_access()) e
    where e->>'id' = p_profile_id::text
  );
end;
$$;

comment on function app.admin_set_user_role(uuid, text) is
  'Admin-only single-role assignment (or ''none'' revocation) on app.user_role with last-admin lockout guard and app.activity audit logging.';

revoke all on function app.admin_set_user_role(uuid, text) from public, anon;
grant execute on function app.admin_set_user_role(uuid, text) to authenticated, service_role;
