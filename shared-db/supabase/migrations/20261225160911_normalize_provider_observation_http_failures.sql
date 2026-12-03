-- #7468: Keep contradictory HTTP failure reports out of the success rollup.
-- derived-from: 20261225160811

set lock_timeout = '5s';
set statement_timeout = '2min';

create or replace function core.report_monitor_ai_provider_observation(
  p_model_id text, p_provider_slug text, p_outcome text, p_detail text
)
returns bigint
language sql
security definer
set search_path = ''
as $function$
  select core.report_ai_provider_observation(
    left(p_model_id, 200), left(p_provider_slug, 200), 'text', 'monitor',
    case when p_outcome = 'ok' and p_detail ~ '^http=[45][0-9]{2}$'
      then 'http_error' else p_outcome end,
    case when p_detail ~ '^http=[1-5][0-9]{2}$' then p_detail end
  );
$function$;

create or replace function core.report_ai_devops_provider_observation(
  p_model_id text, p_provider_slug text, p_outcome text, p_detail text
)
returns bigint
language sql
security definer
set search_path = ''
as $function$
  select core.report_ai_provider_observation(
    left(p_model_id, 200), left(p_provider_slug, 200), 'text', 'ai-devops',
    case when p_outcome = 'ok' and p_detail ~ '^http=[45][0-9]{2}$'
      then 'http_error' else p_outcome end,
    case when p_detail ~ '^http=[1-5][0-9]{2}$' then p_detail end
  );
$function$;
