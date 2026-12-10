-- Owner rule (Albert Hazan, 2026-12-09): only Haiku 5.5 is allowed for
-- DesignFlow's Claude API calls.

create or replace function core.enforce_designflow_claude_haiku_only()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
declare
  haiku constant text := 'anthropic-direct/claude-haiku-5-5';
begin
  if tg_table_name = 'ai_app_model_pool' then
    new.allowed_model_ids := array[haiku];
    new.use_all := false;
  elsif tg_table_name = 'ai_app_feature_registry' then
    if new.default_model ~* '(^|/)claude-' then
      new.default_model := haiku;
    end if;
  else
    if new.primary_model ~* '(^|/)claude-' then
      new.primary_model := haiku;
    end if;
    if new.fallback_model ~* '(^|/)claude-' then
      new.fallback_model := haiku;
    end if;
  end if;
  return new;
end;
$$;

create or replace trigger designflow_claude_haiku_only
  before insert or update on core.ai_app_model_pool
  for each row
  when (new.app_slug = 'designflow' and new.provider_endpoint = 'anthropic-direct')
  execute function core.enforce_designflow_claude_haiku_only();

create or replace trigger designflow_claude_haiku_only
  before insert or update on core.ai_app_feature_registry
  for each row when (new.app_slug = 'designflow')
  execute function core.enforce_designflow_claude_haiku_only();

create or replace trigger designflow_claude_haiku_only
  before insert or update on core.ai_app_feature_assignment
  for each row when (new.app_slug = 'designflow')
  execute function core.enforce_designflow_claude_haiku_only();

-- Run the same normalization on existing settings as on future saves.
update core.ai_app_feature_registry
   set default_model = default_model
 where app_slug = 'designflow'
   and default_model ~* '(^|/)claude-'
   and default_model <> 'anthropic-direct/claude-haiku-5-5';

update core.ai_app_feature_assignment
   set primary_model = primary_model, fallback_model = fallback_model
 where app_slug = 'designflow'
   and ((primary_model ~* '(^|/)claude-' and primary_model <> 'anthropic-direct/claude-haiku-5-5')
     or (fallback_model ~* '(^|/)claude-' and fallback_model <> 'anthropic-direct/claude-haiku-5-5'));

insert into core.ai_app_model_pool (app_slug, provider_endpoint)
values ('designflow', 'anthropic-direct')
on conflict (app_slug, provider_endpoint) do update
   set allowed_model_ids = excluded.allowed_model_ids, use_all = excluded.use_all
 where core.ai_app_model_pool.allowed_model_ids is distinct from excluded.allowed_model_ids
    or core.ai_app_model_pool.use_all is distinct from excluded.use_all;
