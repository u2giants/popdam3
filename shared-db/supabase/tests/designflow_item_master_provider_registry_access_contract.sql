begin;
do $test$
declare
  role_name constant text := 'designflow_prod_item_master_runtime';
  allowed_columns name[];
begin
  select array_agg(a.attname order by a.attname) into allowed_columns
  from pg_attribute a
  where a.attrelid = 'core.ai_provider_registry'::regclass
    and a.attnum > 0 and not a.attisdropped
    and has_column_privilege(role_name, a.attrelid, a.attnum, 'SELECT');

  if allowed_columns is distinct from array[
    'model_id', 'price_checked_at', 'price_completion', 'price_prompt',
    'provider_slug', 'request_tips', 'status', 'task_scope'  -- price fields: #7499
  ]::name[] then
    raise exception 'item-master runtime rule columns differ from the exact contract: %', allowed_columns;
  end if;

  if not has_schema_privilege(role_name, 'core', 'USAGE')
     or not has_function_privilege(role_name,
       'core.report_ai_provider_observation(text,text,text,text,text,text)', 'EXECUTE') then
    raise exception 'item-master runtime cannot read rules or report outcomes';
  end if;

  if has_function_privilege(role_name, 'core.get_app_ai_runtime_config(text)', 'EXECUTE')
     or has_table_privilege(role_name, 'core.ai_app_provider_key', 'SELECT')
     or has_table_privilege(role_name, 'core.ai_provider_observation', 'SELECT')
     or has_any_column_privilege(role_name, 'core.ai_provider_registry', 'INSERT,UPDATE,REFERENCES')
     or has_table_privilege(role_name, 'core.ai_provider_registry', 'DELETE,TRUNCATE') then
    raise exception 'item-master runtime has permissions beyond the rules-and-reporting contract';
  end if;
end;
$test$;
-- The managed migration account may lack SET ROLE. The exact catalog
-- contract above always runs, and an authorized test account probes the call.
do $test$
begin
  if not pg_has_role(current_user, 'designflow_prod_item_master_runtime', 'SET') then
    return;
  end if;

  set local role designflow_prod_item_master_runtime;
  if not exists (
    select 1 from core.ai_provider_registry
    where model_id = 'z-ai/glm-5.3-flash' and provider_slug = 'relace/fp4' and status = 'block'
  ) then
    raise exception 'item-master runtime cannot read the seeded rule';
  end if;
  perform core.report_ai_provider_observation(
    'example/model', 'fixture-7294/fp4', 'text', 'designflow', 'timeout', 'temporary fixture'
  );
  begin
    perform notes from core.ai_provider_registry;
    raise exception 'item-master runtime can read private notes';
  exception when insufficient_privilege then
    null;
  end;
  reset role;
end;
$test$;
rollback;
