-- #7294: Permit Item Master's service identity to read only the rule fields
-- used for routing and to report outcomes. It does not use the app config RPC.
grant select (model_id, provider_slug, task_scope, status, request_tips)
  on core.ai_provider_registry to designflow_prod_item_master_runtime;

grant execute on function core.report_ai_provider_observation(text, text, text, text, text, text)
  to designflow_prod_item_master_runtime;
