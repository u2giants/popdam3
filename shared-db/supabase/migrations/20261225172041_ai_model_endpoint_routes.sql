-- #7623: per-app and global endpoint (provider route) choice for each AI model.
-- Owner request (Albert, 2026-12-11): "let me choose the endpoint for each
-- model by app, and an option to change it globally".
--
-- core.ai_model_endpoint_route holds one row per (scope, model). scope '*' is
-- the global choice; an app slug overrides it for that app. model_id is the
-- bare model id with no provider prefix (e.g. gpt-6-luna). provider_endpoint
-- uses the AI Settings endpoint names (openrouter, openai-direct,
-- anthropic-direct, google-direct, meta-direct, subq-direct, straitly-direct,
-- zai-coding, scaledown).
--
-- core.get_ai_model_routes(p_app_slug) returns the effective route per model
-- for one app (app row, else global row).
--
-- ROLLBACK (forward fix): new migration dropping the function and table; no
-- existing object changes.

begin;
set lock_timeout = '5s';
set statement_timeout = '2min';

create table core.ai_model_endpoint_route (
  scope text not null check (scope <> '' and scope = lower(trim(scope))),
  model_id text not null check (model_id <> '' and model_id = lower(trim(model_id)) and position('/' in model_id) = 0),
  provider_endpoint text not null check (provider_endpoint in (
    'openrouter', 'openai-direct', 'anthropic-direct', 'google-direct', 'meta-direct',
    'subq-direct', 'straitly-direct', 'zai-coding', 'scaledown'
  )),
  updated_by uuid references app.profile(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (scope, model_id)
);

comment on table core.ai_model_endpoint_route is
  'Endpoint (provider route) per AI model: scope ''*'' = all apps, else one app slug overriding the global row (#7623).';

alter table core.ai_model_endpoint_route enable row level security;
create policy ai_model_endpoint_route_admin_read
  on core.ai_model_endpoint_route
  for select
  to authenticated
  using ((select app.has_role('administrator')));

revoke all on core.ai_model_endpoint_route from public, anon;
grant all on core.ai_model_endpoint_route to service_role;
grant select on core.ai_model_endpoint_route to authenticated, ai_readonly_reader;

create trigger set_updated_at
  before update on core.ai_model_endpoint_route
  for each row execute function app.set_updated_at();

create function core.get_ai_model_routes(p_app_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'model_id', x.model_id,
    'provider_endpoint', x.provider_endpoint,
    'scope', x.scope
  ) order by x.model_id), '[]'::jsonb)
  from (
    select distinct on (r.model_id) r.model_id, r.provider_endpoint, r.scope
    from core.ai_model_endpoint_route r
    where r.scope in ('*', lower(trim(p_app_slug)))
    order by r.model_id, (r.scope = '*')
  ) x;
$function$;

comment on function core.get_ai_model_routes(text) is
  'Effective endpoint per AI model for one app: the app row, else the global (*) row (#7623).';

revoke all on function core.get_ai_model_routes(text) from public, anon, authenticated;
grant execute on function core.get_ai_model_routes(text)
  to service_role, oracle_ai_routing_runtime, designflow_prod_backend_runtime;

commit;
