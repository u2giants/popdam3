-- #7625 (review finding on #7623): bind model-route lookups to the caller's app.
-- core.get_ai_model_routes(text) stays service_role-only (POP Admin server);
-- each runtime role gets a no-argument resolver for its own app, keeping the
-- global (*) fallback. DesignFlow Item Master gets the DesignFlow resolver.
--
-- ROLLBACK (forward fix): new migration dropping the two wrapper functions and
-- re-granting core.get_ai_model_routes(text).

begin;
set lock_timeout = '5s';
set statement_timeout = '2min';

revoke execute on function core.get_ai_model_routes(text)
  from oracle_ai_routing_runtime, designflow_prod_backend_runtime;

create function core.get_oracle_ai_model_routes()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select core.get_ai_model_routes('oracle');
$function$;

create function core.get_designflow_ai_model_routes()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select core.get_ai_model_routes('designflow');
$function$;

revoke all on function core.get_oracle_ai_model_routes() from public, anon, authenticated;
revoke all on function core.get_designflow_ai_model_routes() from public, anon, authenticated;
grant execute on function core.get_oracle_ai_model_routes()
  to service_role, oracle_ai_routing_runtime;
grant execute on function core.get_designflow_ai_model_routes()
  to service_role, designflow_prod_backend_runtime, designflow_prod_item_master_runtime;

commit;
