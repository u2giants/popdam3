-- #7294: Oracle uses a separate shared settings connection.
-- derived-from: 20261225152809
-- Oracle's document database and its storage credentials stay separate.
-- Provision the password outside Git only after this NOLOGIN role is verified.

set lock_timeout = '5s';
set statement_timeout = '2min';

create role oracle_ai_routing_runtime nologin noinherit nosuperuser
  nocreatedb nocreaterole noreplication nobypassrls connection limit 5;

alter role oracle_ai_routing_runtime set statement_timeout = '7s';
alter role oracle_ai_routing_runtime set idle_in_transaction_session_timeout = '10s';

comment on role oracle_ai_routing_runtime is
  'Oracle Brain shared routing. Reads Oracle seat assignments and provider rules. Appends attribution-locked Oracle provider observations. No table access.';

create function core.get_oracle_ai_routing()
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
        'request_tips', r.request_tips
      ) order by r.model_id, r.provider_slug, r.task_scope)
      from core.ai_provider_registry_effective r
    ), '[]'::jsonb)
  );
$function$;

create function core.report_oracle_ai_provider_observation(
  p_model_id text,
  p_provider_slug text,
  p_task_scope text,
  p_outcome text,
  p_detail text
)
returns bigint
language sql
security definer
set search_path = ''
as $function$
  select core.report_ai_provider_observation(
    left(p_model_id, 200),
    left(p_provider_slug, 200),
    left(p_task_scope, 100),
    'oracle',
    p_outcome,
    left(p_detail, 500)
  );
$function$;

revoke all on function core.get_oracle_ai_routing()
  from public, anon, authenticated, service_role;
revoke all on function core.report_oracle_ai_provider_observation(text, text, text, text, text)
  from public, anon, authenticated, service_role;

grant usage on schema core to oracle_ai_routing_runtime;
grant execute on function core.get_oracle_ai_routing()
  to oracle_ai_routing_runtime;
grant execute on function core.report_oracle_ai_provider_observation(text, text, text, text, text)
  to oracle_ai_routing_runtime;
