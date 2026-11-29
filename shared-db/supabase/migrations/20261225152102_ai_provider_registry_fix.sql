-- Issue #7245, review finding #7247. Fix forward for 20261225152001.
-- derived-from: 20261225152001
--
-- 1. core.upsert_ai_provider_rule kept no existing facts: a status-only call
--    wiped capabilities, tips, notes and evidence. It now keeps every stored
--    value whose parameter is NULL (pass a value to change it).
-- 2. provider_slug must be `family/endpoint` or `family/*` (lower case), so
--    wildcard matching is well defined.
-- 3. The rollup view matched wildcards with an unescaped LIKE; it now uses a
--    plain prefix test.
--
-- ROLLBACK (forward fix): re-create the 20261225152001 function and view.

begin;
set lock_timeout = '5s';
set statement_timeout = '2min';

alter table core.ai_provider_registry
  add constraint ai_provider_registry_slug_shape
  check (provider_slug ~ '^[a-z0-9._-]+/([a-z0-9._-]+|\*)$');

drop function core.upsert_ai_provider_rule(text,text,text,text,text,boolean,boolean,boolean,boolean,integer,jsonb,text,text,timestamptz);

create function core.upsert_ai_provider_rule(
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
  values (p_model_id, p_provider_slug, coalesce(p_task_scope, '*'), p_status, p_reporting_app,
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

revoke all on function core.upsert_ai_provider_rule(text,text,text,text,text,boolean,boolean,boolean,boolean,integer,jsonb,text,text,timestamptz) from public, anon, authenticated;
grant execute on function core.upsert_ai_provider_rule(text,text,text,text,text,boolean,boolean,boolean,boolean,integer,jsonb,text,text,timestamptz) to service_role;

create or replace view core.ai_provider_registry_effective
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

commit;
