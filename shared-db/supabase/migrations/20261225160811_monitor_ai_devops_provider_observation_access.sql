-- #7464: Separate report-only and routing identities for two OpenRouter consumers.
-- Provision login credentials outside Git after the role grants are promoted.

set lock_timeout = '5s';
set statement_timeout = '2min';

create role monitor_ai_routing_runtime nologin noinherit nosuperuser
  nocreatedb nocreaterole noreplication nobypassrls connection limit 5;
create role ai_devops_provider_reporter nologin noinherit nosuperuser
  nocreatedb nocreaterole noreplication nobypassrls connection limit 5;

grant usage on schema core to monitor_ai_routing_runtime, ai_devops_provider_reporter;

grant select (model_id, provider_slug, task_scope, status, request_tips)
  on core.ai_provider_registry to monitor_ai_routing_runtime;

create function core.report_monitor_ai_provider_observation(
  p_model_id text, p_provider_slug text, p_outcome text, p_detail text
)
returns bigint
language sql
security definer
set search_path = ''
as $function$
  select core.report_ai_provider_observation(
    left(p_model_id, 200), left(p_provider_slug, 200), 'text', 'monitor', p_outcome,
    case when p_detail ~ '^http=[1-5][0-9]{2}$' then p_detail end
  );
$function$;

create function core.report_ai_devops_provider_observation(
  p_model_id text, p_provider_slug text, p_outcome text, p_detail text
)
returns bigint
language sql
security definer
set search_path = ''
as $function$
  select core.report_ai_provider_observation(
    left(p_model_id, 200), left(p_provider_slug, 200), 'text', 'ai-devops', p_outcome,
    case when p_detail ~ '^http=[1-5][0-9]{2}$' then p_detail end
  );
$function$;

revoke all on function core.report_monitor_ai_provider_observation(text, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function core.report_ai_devops_provider_observation(text, text, text, text)
  from public, anon, authenticated, service_role;

grant execute on function core.report_monitor_ai_provider_observation(text, text, text, text)
  to monitor_ai_routing_runtime;
grant execute on function core.report_ai_devops_provider_observation(text, text, text, text)
  to ai_devops_provider_reporter;
