-- App-scoped model route resolvers (#7625). Ends in ROLLBACK; values invented.
begin;

do $t$
begin
  insert into core.ai_model_endpoint_route (scope, model_id, provider_endpoint)
  values ('*', 'zzscope-global', 'openrouter'),
         ('oracle', 'zzscope-oracle', 'straitly-direct'),
         ('designflow', 'zzscope-dflow', 'openai-direct');

  if not core.get_oracle_ai_model_routes() @> '[{"model_id":"zzscope-oracle"},{"model_id":"zzscope-global"}]'
     or core.get_oracle_ai_model_routes() @> '[{"model_id":"zzscope-dflow"}]' then
    raise exception 'FAIL: oracle resolver scope wrong';
  end if;
  if not core.get_designflow_ai_model_routes() @> '[{"model_id":"zzscope-dflow"},{"model_id":"zzscope-global"}]'
     or core.get_designflow_ai_model_routes() @> '[{"model_id":"zzscope-oracle"}]' then
    raise exception 'FAIL: designflow resolver scope wrong';
  end if;

  if has_function_privilege('oracle_ai_routing_runtime', 'core.get_ai_model_routes(text)', 'execute')
     or has_function_privilege('designflow_prod_backend_runtime', 'core.get_ai_model_routes(text)', 'execute') then
    raise exception 'FAIL: runtime role can pass another app slug';
  end if;
  if not has_function_privilege('oracle_ai_routing_runtime', 'core.get_oracle_ai_model_routes()', 'execute')
     or has_function_privilege('oracle_ai_routing_runtime', 'core.get_designflow_ai_model_routes()', 'execute')
     or not has_function_privilege('designflow_prod_item_master_runtime', 'core.get_designflow_ai_model_routes()', 'execute')
     or has_function_privilege('designflow_prod_backend_runtime', 'core.get_oracle_ai_model_routes()', 'execute') then
    raise exception 'FAIL: resolver grants wrong';
  end if;
end $t$;

rollback;
