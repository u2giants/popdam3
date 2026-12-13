-- Model endpoint route contract tests (#7623).
-- Runs in one transaction and ends in ROLLBACK. Every value is invented.
begin;

do $t$
declare v jsonb;
begin
  insert into core.ai_model_endpoint_route (scope, model_id, provider_endpoint)
  values ('*', 'zztest-luna', 'openai-direct'),
         ('zzapp', 'zztest-luna', 'straitly-direct'),
         ('*', 'zztest-other', 'openrouter');

  v := core.get_ai_model_routes('zzapp');
  if v is distinct from '[
    {"model_id":"zztest-luna","provider_endpoint":"straitly-direct","fallback_endpoint":null,"scope":"zzapp"},
    {"model_id":"zztest-other","provider_endpoint":"openrouter","fallback_endpoint":null,"scope":"*"}]'::jsonb then
    raise exception 'FAIL: app override not applied: %', v;
  end if;

  v := core.get_ai_model_routes('zzelse');
  if v -> 0 ->> 'provider_endpoint' is distinct from 'openai-direct' then
    raise exception 'FAIL: global route not applied: %', v;
  end if;

  begin
    insert into core.ai_model_endpoint_route (scope, model_id, provider_endpoint)
    values ('*', 'openai/zztest', 'openrouter');
    raise exception 'FAIL: prefixed model id accepted';
  exception when check_violation then null;
  end;

  begin
    insert into core.ai_model_endpoint_route (scope, model_id, provider_endpoint)
    values ('*', 'zztest-x', 'nowhere');
    raise exception 'FAIL: unknown endpoint accepted';
  exception when check_violation then null;
  end;

  -- #7649: ordered fallback endpoint.
  update core.ai_model_endpoint_route set fallback_endpoint = 'straitly-direct'
   where scope = '*' and model_id = 'zztest-luna';
  v := core.get_ai_model_routes('zzelse');
  if v -> 0 ->> 'fallback_endpoint' is distinct from 'straitly-direct' then
    raise exception 'FAIL: fallback endpoint not returned: %', v;
  end if;

  begin
    update core.ai_model_endpoint_route set fallback_endpoint = 'openai-direct'
     where scope = '*' and model_id = 'zztest-luna';
    raise exception 'FAIL: fallback equal to primary accepted';
  exception when check_violation then null;
  end;
end $t$;

rollback;
