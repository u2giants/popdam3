-- Rehearse the migration against existing settings, then simulate a later save.
begin;

drop trigger if exists designflow_claude_haiku_only on core.ai_app_model_pool;
drop trigger if exists designflow_claude_haiku_only on core.ai_app_feature_registry;
drop trigger if exists designflow_claude_haiku_only on core.ai_app_feature_assignment;

insert into core.ai_app_model_pool (app_slug, provider_endpoint, allowed_model_ids, use_all)
values
  ('designflow', 'anthropic-direct', array['anthropic-direct/claude-opus-5-5'], false),
  ('popdam', 'anthropic-direct', array['anthropic-direct/claude-opus-5-5'], true)
on conflict (app_slug, provider_endpoint) do update
set allowed_model_ids = excluded.allowed_model_ids, use_all = excluded.use_all;

insert into core.ai_app_feature_registry
  (app_slug, feature_key, area, label, description, mode, default_model)
values
  ('designflow', 'zztest_haiku_only', 'test', 'Test', 'Test', 'text', 'anthropic/claude-haiku-4-5');

insert into core.ai_app_feature_assignment (app_slug, feature_key, primary_model, fallback_model)
values ('designflow', 'zztest_haiku_only', 'anthropic/claude-sonnet-4-5', 'anthropic-direct/claude-opus-5-5');

savepoint opus_only;
\ir ../migrations/20261225171739_designflow_claude_haiku_only.sql

do $$
begin
  if not exists (
    select 1 from core.ai_app_model_pool
    where app_slug = 'designflow' and provider_endpoint = 'anthropic-direct'
      and allowed_model_ids = array['anthropic-direct/claude-haiku-5-5'] and not use_all
  ) then
    raise exception 'DesignFlow Opus-only pool did not migrate to Haiku 5.5';
  end if;
end;
$$;

rollback to savepoint opus_only;

update core.ai_app_model_pool
set use_all = true, allowed_model_ids = array['anthropic-direct/claude-haiku-4-5']
where app_slug = 'designflow' and provider_endpoint = 'anthropic-direct';

\ir ../migrations/20261225171739_designflow_claude_haiku_only.sql

do $$
declare
  haiku constant text := 'anthropic-direct/claude-haiku-5-5';
  expected_pool jsonb := jsonb_build_array(jsonb_build_object(
    'provider_endpoint', 'anthropic-direct', 'allowed_model_ids', array[haiku], 'use_all', false));
  expected_assignment jsonb := jsonb_build_array(jsonb_build_object(
    'feature_key', 'zztest_haiku_only', 'default_model', haiku, 'primary_model', haiku, 'fallback_model', haiku));
  cfg jsonb := core.get_app_ai_runtime_config('designflow');
begin
  if not exists (
    select 1 from core.ai_app_model_pool
    where app_slug = 'designflow' and provider_endpoint = 'anthropic-direct'
      and allowed_model_ids = array[haiku] and not use_all
  ) then
    raise exception 'DesignFlow use_all pool did not migrate to Haiku 5.5';
  end if;
  if not exists (
    select 1 from core.ai_app_model_pool
    where app_slug = 'popdam' and provider_endpoint = 'anthropic-direct'
      and allowed_model_ids = array['anthropic-direct/claude-opus-5-5'] and use_all
  ) then
    raise exception 'Migration changed the other app''s direct-Anthropic pool';
  end if;
  if not (cfg->'assignments' @> expected_assignment) then
    raise exception 'Migration did not normalize all three Claude model selections';
  end if;

  update core.ai_app_feature_registry set default_model = 'anthropic/claude-opus-5-5'
  where app_slug = 'designflow' and feature_key = 'zztest_haiku_only';
  update core.ai_app_feature_assignment
  set primary_model = 'anthropic/claude-opus-5-5', fallback_model = 'anthropic-direct/claude-opus-5-5'
  where app_slug = 'designflow' and feature_key = 'zztest_haiku_only';
  update core.ai_app_model_pool set use_all = true, allowed_model_ids = array['anthropic-direct/claude-opus-5-5']
  where app_slug = 'designflow' and provider_endpoint = 'anthropic-direct';

  cfg := core.get_app_ai_runtime_config('designflow');
  if not (cfg->'assignments' @> expected_assignment and cfg->'pool' @> expected_pool) then
    raise exception 'A later save bypassed the Haiku 5.5 rule';
  end if;
end;
$$;

rollback;
