-- Issue #7499. OpenRouter registry: 'validated performance' status and a
-- central price snapshot.
-- derived-from: 20261225152102, 20261225152608, 20261225153008
--
-- WHY. Owner request (Albert Hazan, 2026-12-04 4:06 PM EST): rename the
-- 'preferred' list to 'validated performance', always order it cheapest first
-- by the latest price, and ignore it when no price analysis ran in the last 8
-- hours (send OpenRouter's price sort over the full unblocked list instead).
-- One central prober (central_admin) writes prices and decisions; every app
-- follows docs/ai-provider-registry.md rule 3.
--
-- WHAT.
--   * core.ai_provider_registry: price_prompt, price_completion (USD per
--     token, from OpenRouter /models/<model>/endpoints) and price_checked_at
--     (the model's last price analysis, same on every row of the model).
--     Status 'validated' allowed; every 'prefer' row becomes 'validated'.
--     'prefer' stays accepted by the check only so a stale writer cannot fail
--     mid-transition; both write functions map it to 'validated'.
--   * core.upsert_ai_provider_rule / core.admin_upsert_ai_provider_rule:
--     map 'prefer' -> 'validated'.
--   * core.record_ai_provider_prices(model, prices jsonb, checked_at): new,
--     service_role only; the central prober's price writer.
--   * core.ai_provider_registry_effective re-created so r.* includes the new
--     columns (it has no dependent views); get_app_ai_runtime_config already
--     emits to_jsonb(rule) of the view, so its output gains the fields.
--   * core.get_oracle_ai_routing emits the three new fields.
--   * Column grants for the five-field runtime readers (Item Master, Monitor)
--     extended to the three new columns.
--
-- ROLLBACK (forward fix): new migration restoring the previous function
-- bodies; the added columns are nullable and harmless to older readers.

begin;
set lock_timeout = '5s';
set statement_timeout = '2min';

alter table core.ai_provider_registry
  add column price_prompt     numeric check (price_prompt is null or price_prompt >= 0),
  add column price_completion numeric check (price_completion is null or price_completion >= 0),
  add column price_checked_at timestamptz;

comment on column core.ai_provider_registry.price_prompt is
  'USD per prompt token for this exact endpoint, from OpenRouter /models/<model>/endpoints. Written only by core.record_ai_provider_prices (#7499).';
comment on column core.ai_provider_registry.price_completion is
  'USD per completion token for this exact endpoint. Written only by core.record_ai_provider_prices (#7499).';
comment on column core.ai_provider_registry.price_checked_at is
  'Time of the model''s last central price analysis (same on every row of the model). Older than 8 hours or null = stale: apps ignore the validated order and send provider.sort=price (#7499).';

alter table core.ai_provider_registry drop constraint ai_provider_registry_status_check;
alter table core.ai_provider_registry
  add constraint ai_provider_registry_status_check
  check (status in ('allow', 'block', 'validated', 'prefer'));

update core.ai_provider_registry
   set status = 'validated', updated_at = now()
 where status = 'prefer';

create or replace function core.upsert_ai_provider_rule(
  p_model_id text, p_provider_slug text, p_task_scope text, p_status text,
  p_reporting_app text,
  p_image_input boolean default null, p_json_schema boolean default null,
  p_json_object boolean default null, p_tools boolean default null,
  p_max_output integer default null, p_request_tips jsonb default null,
  p_notes text default null, p_evidence_url text default null,
  p_observed_at timestamptz default null
) returns bigint
language sql security definer set search_path = '' as $$
  insert into core.ai_provider_registry as r
    (model_id, provider_slug, task_scope, status, reporting_app, image_input, json_schema,
     json_object, tools, max_output, request_tips, notes, evidence_url, observed_at)
  values (p_model_id, p_provider_slug, coalesce(p_task_scope, '*'),
          case when p_status = 'prefer' then 'validated' else p_status end,
          p_reporting_app,
          p_image_input, p_json_schema, p_json_object, p_tools, p_max_output,
          coalesce(p_request_tips, '{}'::jsonb), p_notes, p_evidence_url, coalesce(p_observed_at, now()))
  on conflict (model_id, provider_slug, task_scope) do update set
    status        = excluded.status,
    reporting_app = excluded.reporting_app,
    image_input   = coalesce(p_image_input, r.image_input),
    json_schema   = coalesce(p_json_schema, r.json_schema),
    json_object   = coalesce(p_json_object, r.json_object),
    tools         = coalesce(p_tools, r.tools),
    max_output    = coalesce(p_max_output, r.max_output),
    request_tips  = coalesce(p_request_tips, r.request_tips),
    notes         = coalesce(p_notes, r.notes),
    evidence_url  = coalesce(p_evidence_url, r.evidence_url),
    observed_at   = coalesce(p_observed_at, now()),
    updated_at    = now()
  returning r.id;
$$;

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

  if v_status = 'prefer' then
    v_status := 'validated';
  end if;

  if v_status not in ('allow', 'block', 'validated') then
    raise exception 'core: status must be allow, block, or validated'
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

-- Central prober price writer. p_prices: {"<endpoint tag>": {"prompt": n, "completion": n}}.
-- Sets prices on exact-slug rows of the model and stamps price_checked_at on
-- every row of the model, so the snapshot age is per model.
create function core.record_ai_provider_prices(
  p_model_id text,
  p_prices jsonb,
  p_checked_at timestamptz default null
) returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_model text := trim(coalesce(p_model_id, ''));
  v_at timestamptz := coalesce(p_checked_at, now());
  v_count integer;
begin
  if v_model = '' then
    raise exception 'core: model_id must not be blank'
      using errcode = 'invalid_parameter_value';
  end if;
  if p_prices is null or jsonb_typeof(p_prices) <> 'object' then
    raise exception 'core: prices must be a JSON object keyed by endpoint tag'
      using errcode = 'invalid_parameter_value';
  end if;
  if v_at > now() + interval '5 minutes' then
    raise exception 'core: checked_at must not be in the future'
      using errcode = 'invalid_parameter_value';
  end if;

  update core.ai_provider_registry r
     set price_prompt = case when p.value ? 'prompt'
                               and jsonb_typeof(p.value -> 'prompt') in ('number', 'string')
                             then nullif(p.value ->> 'prompt', '')::numeric else r.price_prompt end,
         price_completion = case when p.value ? 'completion'
                                   and jsonb_typeof(p.value -> 'completion') in ('number', 'string')
                                 then nullif(p.value ->> 'completion', '')::numeric else r.price_completion end
    from jsonb_each(p_prices) p
   where r.model_id = v_model
     and r.provider_slug = p.key
     and jsonb_typeof(p.value) = 'object';

  update core.ai_provider_registry r
     set price_checked_at = v_at
   where r.model_id = v_model;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

comment on function core.record_ai_provider_prices(text, jsonb, timestamptz) is
  'Central prober price writer (#7499): sets per-endpoint prices and the model''s price_checked_at. service_role only.';

drop view core.ai_provider_registry_effective;
create view core.ai_provider_registry_effective
with (security_invoker = true) as
select r.*,
       coalesce(o.calls_7d, 0)    as calls_7d,
       coalesce(o.failures_7d, 0) as failures_7d,
       case when coalesce(o.calls_7d, 0) = 0 then null
            else round(o.failures_7d::numeric / o.calls_7d, 3) end as failure_rate_7d
from core.ai_provider_registry r
left join lateral (
  select count(*) as calls_7d,
         count(*) filter (where ob.outcome <> 'ok') as failures_7d
  from core.ai_provider_observation ob
  where ob.model_id = r.model_id
    and ob.observed_at > now() - interval '7 days'
    and (ob.provider_slug = r.provider_slug
         or (right(r.provider_slug, 2) = '/*'
             and starts_with(ob.provider_slug, left(r.provider_slug, -1))))
    and (r.task_scope = '*' or ob.task_scope = r.task_scope)
) o on true;

revoke all on core.ai_provider_registry_effective from public, anon;
grant all on core.ai_provider_registry_effective to service_role;
grant select on core.ai_provider_registry_effective
  to authenticated, ai_readonly_reader, designflow_prod_backend_runtime;

create or replace function core.get_oracle_ai_routing()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select jsonb_build_object(
    'assignments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'feature_key', r.feature_key,
        'primary_model', a.primary_model
      ) order by r.feature_key)
      from core.ai_app_feature_registry r
      join core.ai_app_feature_assignment a
        on a.app_slug = r.app_slug and a.feature_key = r.feature_key
      where r.app_slug = 'oracle' and r.active
    ), '[]'::jsonb),
    'provider_rules', coalesce((
      select jsonb_agg(jsonb_build_object(
        'model_id', r.model_id,
        'provider_slug', r.provider_slug,
        'task_scope', r.task_scope,
        'status', r.status,
        'request_tips', r.request_tips,
        'price_prompt', r.price_prompt,
        'price_completion', r.price_completion,
        'price_checked_at', r.price_checked_at
      ) order by r.model_id, r.provider_slug, r.task_scope)
      from core.ai_provider_registry_effective r
    ), '[]'::jsonb)
  );
$function$;

revoke all on function core.record_ai_provider_prices(text, jsonb, timestamptz)
  from public, anon, authenticated;
grant execute on function core.record_ai_provider_prices(text, jsonb, timestamptz)
  to service_role;

grant select (price_prompt, price_completion, price_checked_at)
  on core.ai_provider_registry
  to designflow_prod_item_master_runtime, monitor_ai_routing_runtime;

commit;
