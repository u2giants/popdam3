-- Stop three lookups from re-reading whole tables on every call (u2giants/popdam3#804).
-- derived-from: 20261225163002
--
-- Production readings, December 24, 2026 (statistics since December 14):
--   1. core.ai_provider_registry_effective, read by core.get_app_ai_runtime_config about
--      5,800 times a day, scanned the last week of observations once per rule: 58,000
--      pages and ~360 ms a call, ~2,200 s of database time a day. It now counts once.
--   2. The tagger's "new style guide files" check had no usable index and was the largest
--      disk reader in the database: 169 GB of about 1,000 GB.
--   3. plm.item_not_current read every item to answer a one-item api.plm_item_list lookup:
--      ~300 ms, ~780 s a day. The index holds only the rows that view can return.
--
-- No column, row, grant or meaning changes. Rollback: drop the three indexes and restore
-- the view body from 20261225163002.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '5min';

create index if not exists ai_provider_observation_recent_idx
  on core.ai_provider_observation (observed_at)
  include (model_id, provider_slug, task_scope, outcome);

create index if not exists idx_sgf_live_preview_created
  on public.style_guide_files (created_at desc)
  include (id)
  where is_active and thumbnail_url is not null;

create index if not exists item_not_current_candidates_idx
  on plm.item (id)
  where source_system = 'coldlion'
    and (coalesce(raw ->> 'divisionCode', '') = 'EP001' or status = 'inactive');

-- Last, so AI settings reads never wait for the index builds.
create or replace view core.ai_provider_registry_effective
with (security_invoker = true) as
with recent as materialized (
  select ob.model_id, ob.provider_slug, ob.task_scope,
         count(*) as calls,
         count(*) filter (where ob.outcome <> 'ok') as failures
  from core.ai_provider_observation ob
  where ob.observed_at > now() - interval '7 days'
  group by ob.model_id, ob.provider_slug, ob.task_scope
)
select r.*,
       coalesce(o.calls_7d, 0)    as calls_7d,
       coalesce(o.failures_7d, 0) as failures_7d,
       case when coalesce(o.calls_7d, 0) = 0 then null
            else round(o.failures_7d::numeric / o.calls_7d, 3) end as failure_rate_7d
from core.ai_provider_registry r
left join lateral (
  select sum(ob.calls)::bigint as calls_7d,
         sum(ob.failures)::bigint as failures_7d
  from recent ob
  where ob.model_id = r.model_id
    and (ob.provider_slug = r.provider_slug
         or (right(r.provider_slug, 2) = '/*'
             and starts_with(ob.provider_slug, left(r.provider_slug, -1))))
    and (r.task_scope = '*' or ob.task_scope = r.task_scope)
) o on true;

commit;
