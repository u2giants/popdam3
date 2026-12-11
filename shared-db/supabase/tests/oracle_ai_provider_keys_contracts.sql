-- Oracle sealed key reader is Oracle-only. Ends in ROLLBACK; values invented.
begin;

do $t$
declare v jsonb;
begin
  insert into core.ai_app_provider_key (app_slug, provider_id, ciphertext_b64, iv_b64, auth_tag_b64)
  values ('oracle', 'zzprov', 'Y2lwaGVy', 'aXY=', 'dGFn'),
         ('zzother', 'zzprov', 'b3RoZXI=', 'aXY=', 'dGFn');
  v := core.get_oracle_ai_provider_keys();
  if not v @> '[{"provider_id":"zzprov","ciphertext_b64":"Y2lwaGVy"}]'
     or v @> '[{"ciphertext_b64":"b3RoZXI="}]' then
    raise exception 'FAIL: oracle key reader scope wrong: %', v;
  end if;
  if not has_function_privilege('oracle_ai_routing_runtime', 'core.get_oracle_ai_provider_keys()', 'execute')
     or has_function_privilege('authenticated', 'core.get_oracle_ai_provider_keys()', 'execute') then
    raise exception 'FAIL: grants wrong';
  end if;
end $t$;

rollback;
