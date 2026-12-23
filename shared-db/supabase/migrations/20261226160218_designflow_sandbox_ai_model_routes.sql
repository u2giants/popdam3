-- derived-from: none
-- #7998: the central AI model routes on the DesignFlow NON-PRODUCTION project
-- (sandbox and develop share it), where 20261225172041, 20261225172141 and
-- 20261225172344 were never applied. This is their finished result in one step.
--
-- Differences from production, all deliberate:
--   * No grants to the Oracle and item-master runtime roles: they do not exist here.
--     The DesignFlow apps connect as the owner, which can already execute both functions.
--   * No Oracle resolver: Oracle does not use this project.
--   * The two global routes production holds (read 2026-12-23) are inserted, since
--     Central Admin writes only to production.
-- Rollback (forward fix): drop the two functions and the table.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

do $pre$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#7998/20261226160218 self-check: schema dflow_prod exists here; DesignFlow non-production only'
      using errcode = 'feature_not_supported';
  end if;
end $pre$;

create table core.ai_model_endpoint_route (
  scope text not null check (scope <> '' and scope = lower(trim(scope))),
  model_id text not null check (model_id <> '' and model_id = lower(trim(model_id)) and position('/' in model_id) = 0),
  provider_endpoint text not null check (provider_endpoint in (
    'openrouter', 'openai-direct', 'anthropic-direct', 'google-direct', 'meta-direct',
    'subq-direct', 'straitly-direct', 'zai-coding', 'scaledown'
  )),
  updated_by uuid references app.profile(id) on delete set null,
  updated_at timestamptz not null default now(),
  fallback_endpoint text check (fallback_endpoint is null or (
    fallback_endpoint in (
      'openrouter', 'openai-direct', 'anthropic-direct', 'google-direct', 'meta-direct',
      'subq-direct', 'straitly-direct', 'zai-coding', 'scaledown'
    )
    and fallback_endpoint <> provider_endpoint
  )),
  primary key (scope, model_id)
);
comment on table core.ai_model_endpoint_route is
  'Endpoint (provider route) per AI model: scope ''*'' = all apps, else one app slug overriding the global row (#7623).';
comment on column core.ai_model_endpoint_route.fallback_endpoint is
  'Endpoint retried when provider_endpoint fails (e.g. direct credit exhausted -> straitly-direct). Null = no fallback (#7649).';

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
comment on function core.get_ai_model_routes(text) is
  'Effective endpoint per AI model for one app: the app row, else the global (*) row (#7623).';
revoke all on function core.get_ai_model_routes(text) from public, anon, authenticated;
grant execute on function core.get_ai_model_routes(text) to service_role;

create function core.get_designflow_ai_model_routes()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select core.get_ai_model_routes('designflow');
$function$;
revoke all on function core.get_designflow_ai_model_routes() from public, anon, authenticated;
grant execute on function core.get_designflow_ai_model_routes()
  to service_role, designflow_prod_backend_runtime;

insert into core.ai_model_endpoint_route (scope, model_id, provider_endpoint, fallback_endpoint)
values ('*', 'claude-haiku-5-5', 'anthropic-direct', 'straitly-direct'),
       ('*', 'gpt-6-luna', 'openai-direct', 'straitly-direct');

do $post$
begin
  if jsonb_array_length(core.get_designflow_ai_model_routes()) <> 2 then
    raise exception '#7998: the DesignFlow resolver does not return both global routes';
  end if;
end $post$;

commit;
