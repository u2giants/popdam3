begin;

do $test$
declare
  monitor constant text := 'monitor_ai_routing_runtime';
  reviewer constant text := 'ai_devops_provider_reporter';
  monitor_report constant text := 'core.report_monitor_ai_provider_observation(text,text,text,text)';
  reviewer_report constant text := 'core.report_ai_devops_provider_observation(text,text,text,text)';
  generic_report constant text := 'core.report_ai_provider_observation(text,text,text,text,text,text)';
  runtime text;
  policy_columns name[];
begin
  select array_agg(a.attname order by a.attname) into policy_columns
  from pg_attribute a
  where a.attrelid = 'core.ai_provider_registry'::regclass
    and a.attnum > 0 and not a.attisdropped
    and has_column_privilege(monitor, a.attrelid, a.attnum, 'SELECT');

  if policy_columns is distinct from array[
       'model_id', 'price_checked_at', 'price_completion', 'price_prompt',
    'provider_slug', 'request_tips', 'status', 'task_scope'  -- price fields: #7499
     ]::name[]
     or has_table_privilege(monitor, 'core.ai_provider_registry', 'SELECT')
     or has_any_column_privilege(reviewer, 'core.ai_provider_registry', 'SELECT')
     or not has_function_privilege(monitor, monitor_report, 'EXECUTE')
     or not has_function_privilege(reviewer, reviewer_report, 'EXECUTE')
     or has_function_privilege(monitor, reviewer_report, 'EXECUTE')
     or has_function_privilege(reviewer, monitor_report, 'EXECUTE') then
    raise exception 'Monitor or reviewer registry access differs from its exact contract';
  end if;

  foreach runtime in array array[monitor, reviewer] loop
    if not has_schema_privilege(runtime, 'core', 'USAGE')
       or has_table_privilege(runtime, 'core.ai_provider_registry_effective', 'SELECT')
       or has_table_privilege(runtime, 'core.ai_provider_observation', 'SELECT,INSERT,UPDATE,DELETE')
       or has_function_privilege(runtime, 'core.get_app_ai_runtime_config(text)', 'EXECUTE')
       or has_function_privilege(runtime, generic_report, 'EXECUTE') then
      raise exception 'Provider runtime % has privileges outside its contract', runtime;
    end if;
  end loop;

  foreach runtime in array array['anon', 'authenticated', 'ai_readonly_reader'] loop
    if has_function_privilege(runtime, monitor_report, 'EXECUTE')
       or has_function_privilege(runtime, reviewer_report, 'EXECUTE') then
      raise exception 'Provider reporting is exposed to %', runtime;
    end if;
  end loop;
end;
$test$;

do $test$
declare
  monitor_http bigint;
  monitor_private bigint;
  reviewer_http bigint;
  reviewer_bad_http bigint;
begin
  monitor_http := core.report_monitor_ai_provider_observation(
    'test/model', 'example/fp4/us', 'ok', 'http=503'
  );
  monitor_private := core.report_monitor_ai_provider_observation(
    'test/model', 'example/fp4/us', 'other', 'discarded synthetic private detail'
  );
  reviewer_http := core.report_ai_devops_provider_observation(
    'test/model', 'example/fp4/us', 'ok', 'http=500'
  );
  reviewer_bad_http := core.report_ai_devops_provider_observation(
    'test/model', 'example/fp4/us', 'other', 'http=999'
  );

  if not exists (select from core.ai_provider_observation where id = monitor_http
       and reporting_app = 'monitor' and task_scope = 'text'
       and outcome = 'http_error' and detail = 'http=503')
     or not exists (select from core.ai_provider_observation where id = monitor_private
       and reporting_app = 'monitor' and task_scope = 'text' and detail is null)
     or not exists (select from core.ai_provider_observation where id = reviewer_http
       and reporting_app = 'ai-devops' and task_scope = 'text'
       and outcome = 'http_error' and detail = 'http=500')
     or not exists (select from core.ai_provider_observation where id = reviewer_bad_http
       and reporting_app = 'ai-devops' and task_scope = 'text' and detail is null) then
    raise exception 'Provider observation attribution or technical detail is incorrect';
  end if;
end;
$test$;

rollback;
