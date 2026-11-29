-- Issue #7245. Company-wide OpenRouter provider registry.
-- derived-from: none
--
-- WHY. On 2026-11-29 PopSG picture-tagger tests (u2giants/popdam3#1505) showed
-- that cheap OpenRouter hosts for one model silently differ: some cannot take
-- images, some return broken structured output. Owner (Albert Hazan) wants ONE
-- company-wide allow / block / prefer list, per model and per task, that every
-- POP Creations app calling OpenRouter reads and obeys (not a per-app list).
--
-- WHAT THIS CREATES (all additive, new objects only).
--   * core.ai_provider_registry   one rule per (model_id, provider_slug, task_scope).
--   * core.ai_provider_observation append-only call outcomes any app may report.
--   * core.ai_provider_registry_effective  view: rules + 7-day failure rollup.
--   * core.upsert_ai_provider_rule(...)        SECURITY DEFINER write RPC.
--   * core.report_ai_provider_observation(...) SECURITY DEFINER append RPC.
-- Contract for apps: docs/ai-provider-registry.md.
--
-- GRANTS. SELECT for authenticated, service_role, ai_readonly_reader and the
-- designflow_prod_backend_runtime (other logins: grant when they adopt). No direct table writes for anyone
-- but service_role; apps write through the two RPCs (EXECUTE for
-- service_role and the DesignFlow backend runtime).
--
-- ROLLBACK (forward fix): drop the view, the two functions, then the two tables.

begin;
set lock_timeout = '5s';
set statement_timeout = '2min';

create table core.ai_provider_registry (
  id              bigint generated always as identity primary key,
  model_id        text not null check (model_id <> ''),
  provider_slug   text not null check (provider_slug <> ''),
  task_scope      text not null default '*' check (task_scope <> ''),
  status          text not null check (status in ('allow','block','prefer')),
  image_input     boolean,
  json_schema     boolean,
  json_object     boolean,
  tools           boolean,
  max_output      integer check (max_output is null or max_output > 0),
  request_tips    jsonb not null default '{}'::jsonb check (jsonb_typeof(request_tips) = 'object'),
  notes           text,
  evidence_url    text,
  reporting_app   text not null check (reporting_app <> ''),
  observed_at     timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (model_id, provider_slug, task_scope)
);

comment on table core.ai_provider_registry is
  'Company-wide OpenRouter provider rules (#7245). provider_slug is the OpenRouter endpoint tag (e.g. relace/fp4) or a family wildcard ending in /* (e.g. sail-research/*). task_scope is a task name (vision_tagging, structured_vision_tagging, text) or *. Most specific rule wins: exact slug over family, exact task over *. Contract: docs/ai-provider-registry.md.';
comment on column core.ai_provider_registry.request_tips is
  'Structured request hints, e.g. {"image_as_base64":true,"no_strict_schema":true,"max_tokens_cap":4000}.';

create table core.ai_provider_observation (
  id             bigint generated always as identity primary key,
  model_id       text not null,
  provider_slug  text not null,
  task_scope     text not null default '*',
  reporting_app  text not null,
  outcome        text not null check (outcome in ('ok','schema_invalid','no_image_support','http_error','timeout','other')),
  detail         text check (detail is null or length(detail) <= 500),
  observed_at    timestamptz not null default now()
);
create index ai_provider_observation_lookup_idx
  on core.ai_provider_observation (model_id, provider_slug, task_scope, observed_at desc);

comment on table core.ai_provider_observation is
  'Append-only OpenRouter call outcomes reported by apps (#7245). Never put licensed names, prompts or secrets in detail.';

alter table core.ai_provider_registry enable row level security;
alter table core.ai_provider_observation enable row level security;
create policy ai_provider_registry_read on core.ai_provider_registry for select using (true);
create policy ai_provider_observation_read on core.ai_provider_observation for select using (true);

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
         or (r.provider_slug like '%/*' and ob.provider_slug like replace(r.provider_slug, '*', '%')))
    and (r.task_scope = '*' or ob.task_scope = r.task_scope)
) o on true;

create function core.upsert_ai_provider_rule(
  p_model_id text, p_provider_slug text, p_task_scope text, p_status text,
  p_reporting_app text,
  p_image_input boolean default null, p_json_schema boolean default null,
  p_json_object boolean default null, p_tools boolean default null,
  p_max_output integer default null, p_request_tips jsonb default '{}'::jsonb,
  p_notes text default null, p_evidence_url text default null,
  p_observed_at timestamptz default now()
) returns bigint
language sql security definer set search_path = '' as $$
  insert into core.ai_provider_registry as r
    (model_id, provider_slug, task_scope, status, reporting_app, image_input, json_schema,
     json_object, tools, max_output, request_tips, notes, evidence_url, observed_at)
  values (p_model_id, p_provider_slug, coalesce(p_task_scope, '*'), p_status, p_reporting_app,
          p_image_input, p_json_schema, p_json_object, p_tools, p_max_output,
          coalesce(p_request_tips, '{}'::jsonb), p_notes, p_evidence_url, coalesce(p_observed_at, now()))
  on conflict (model_id, provider_slug, task_scope) do update set
    status = excluded.status, reporting_app = excluded.reporting_app,
    image_input = excluded.image_input, json_schema = excluded.json_schema,
    json_object = excluded.json_object, tools = excluded.tools,
    max_output = excluded.max_output, request_tips = excluded.request_tips,
    notes = excluded.notes, evidence_url = excluded.evidence_url,
    observed_at = excluded.observed_at, updated_at = now()
  returning r.id;
$$;

create function core.report_ai_provider_observation(
  p_model_id text, p_provider_slug text, p_task_scope text, p_reporting_app text,
  p_outcome text, p_detail text default null
) returns bigint
language sql security definer set search_path = '' as $$
  insert into core.ai_provider_observation
    (model_id, provider_slug, task_scope, reporting_app, outcome, detail)
  values (p_model_id, p_provider_slug, coalesce(p_task_scope, '*'), p_reporting_app,
          p_outcome, left(p_detail, 500))
  returning id;
$$;

revoke all on core.ai_provider_registry, core.ai_provider_observation, core.ai_provider_registry_effective from public, anon;
revoke all on function core.upsert_ai_provider_rule(text,text,text,text,text,boolean,boolean,boolean,boolean,integer,jsonb,text,text,timestamptz) from public, anon, authenticated;
revoke all on function core.report_ai_provider_observation(text,text,text,text,text,text) from public, anon, authenticated;
grant all on core.ai_provider_registry, core.ai_provider_observation, core.ai_provider_registry_effective to service_role;
grant select on core.ai_provider_registry, core.ai_provider_observation, core.ai_provider_registry_effective to authenticated;
grant execute on function core.upsert_ai_provider_rule(text,text,text,text,text,boolean,boolean,boolean,boolean,integer,jsonb,text,text,timestamptz) to service_role;
grant execute on function core.report_ai_provider_observation(text,text,text,text,text,text) to service_role;

grant usage on schema core to ai_readonly_reader, designflow_prod_backend_runtime;
grant select on core.ai_provider_registry, core.ai_provider_observation, core.ai_provider_registry_effective
  to ai_readonly_reader, designflow_prod_backend_runtime;
grant execute on function core.report_ai_provider_observation(text,text,text,text,text,text) to designflow_prod_backend_runtime;

-- Seed: z-ai/glm-5.3-flash, PopSG tagger tests 2026-11-29 (u2giants/popdam3#1505).
insert into core.ai_provider_registry
  (model_id, provider_slug, task_scope, status, image_input, json_schema, notes, evidence_url, reporting_app, observed_at)
values
  ('z-ai/glm-5.3-flash','relace/fp4','vision_tagging','block', false, null,
   'Text-only on OpenRouter: every image request removed by the image-support filter (404), whatever the format. Text-only requests work.',
   'https://github.com/u2giants/popdam3/issues/1505','popdam3','2026-11-29 14:35-05'),
  ('z-ai/glm-5.3-flash','sail-research/*','vision_tagging','block', false, null,
   'sail-research/us and sail-research/fp4 removed by the image-support filter (404) for image requests.',
   'https://github.com/u2giants/popdam3/issues/1505','popdam3','2026-11-29 14:35-05'),
  ('z-ai/glm-5.3-flash','pareto-inference/nvfp4','structured_vision_tagging','block', true, true,
   'Takes images and passes small json_schema prompts, but with the full tagger prompt 3 of 5 answers failed validation (too few tags, missing required fields). Cheapest image host; retries wipe out the saving.',
   'https://github.com/u2giants/popdam3/issues/1505','popdam3','2026-11-29 15:30-05'),
  ('z-ai/glm-5.3-flash','wafer/us','vision_tagging','allow', true, true,
   'Good: full tagger prompt valid on first try (2 of 2), small-prompt json_schema strict valid 5 of 5.',
   'https://github.com/u2giants/popdam3/issues/1505','popdam3','2026-11-29 15:30-05');

commit;
