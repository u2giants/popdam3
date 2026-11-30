begin;
do $test$
declare
  role_name constant text := 'designflow_prod_item_master_runtime';
  allowed_column text;
begin
  foreach allowed_column in array array['model_id','provider_slug','task_scope','status','request_tips']
  loop
    if not has_column_privilege(role_name, 'core.ai_provider_registry', allowed_column, 'SELECT') then
      raise exception 'item-master runtime cannot read the rule column %', allowed_column;
    end if;
  end loop;

  if not has_schema_privilege(role_name, 'core', 'USAGE')
     or not has_function_privilege(role_name,
       'core.report_ai_provider_observation(text,text,text,text,text,text)', 'EXECUTE') then
    raise exception 'item-master runtime cannot read rules or report outcomes';
  end if;

  if has_function_privilege(role_name, 'core.get_app_ai_runtime_config(text)', 'EXECUTE')
     or has_table_privilege(role_name, 'core.ai_app_provider_key', 'SELECT')
     or has_table_privilege(role_name, 'core.ai_provider_observation', 'SELECT')
     or has_table_privilege(role_name, 'core.ai_provider_registry', 'UPDATE')
     or has_column_privilege(role_name, 'core.ai_provider_registry', 'notes', 'SELECT') then
    raise exception 'item-master runtime has permissions beyond the rules-and-reporting contract';
  end if;
end;
$test$;
rollback;
