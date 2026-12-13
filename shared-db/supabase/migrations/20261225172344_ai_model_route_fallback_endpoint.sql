-- #7649: ordered fallback endpoint for each AI model route.
-- Owner ruling (Albert, 2026-12-11): Claude and OpenAI calls go to the direct
-- API first (free monthly allotment); only when that fails (credit or quota
-- exhausted) do they retry on the fallback (Straitly). Set once in POP Admin.
--
-- Adds nullable core.ai_model_endpoint_route.fallback_endpoint and returns it
-- from core.get_ai_model_routes(text); the per-app wrappers
-- (core.get_oracle_ai_model_routes, core.get_designflow_ai_model_routes) call
-- it, so they return the new key with no change.
--
-- ROLLBACK (forward fix): new migration restoring the #7623 function body and
-- dropping the column.

begin;
set lock_timeout = '5s';
set statement_timeout = '2min';

alter table core.ai_model_endpoint_route
  add column fallback_endpoint text
    check (fallback_endpoint is null or (
      fallback_endpoint in (
        'openrouter', 'openai-direct', 'anthropic-direct', 'google-direct', 'meta-direct',
        'subq-direct', 'straitly-direct', 'zai-coding', 'scaledown'
      )
      and fallback_endpoint <> provider_endpoint
    ));

comment on column core.ai_model_endpoint_route.fallback_endpoint is
  'Endpoint retried when provider_endpoint fails (e.g. direct credit exhausted -> straitly-direct). Null = no fallback (#7649).';

create or replace function core.get_ai_model_routes(p_app_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'model_id', x.model_id,
    'provider_endpoint', x.provider_endpoint,
    'fallback_endpoint', x.fallback_endpoint,
    'scope', x.scope
  ) order by x.model_id), '[]'::jsonb)
  from (
    select distinct on (r.model_id) r.model_id, r.provider_endpoint, r.fallback_endpoint, r.scope
    from core.ai_model_endpoint_route r
    where r.scope in ('*', lower(trim(p_app_slug)))
    order by r.model_id, (r.scope = '*')
  ) x;
$function$;

commit;
