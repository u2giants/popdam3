-- Oracle reads its own sealed provider keys from POP Admin (AI Settings).
-- Albert, 2026-12-11: "remove the hardcoded defaults so the screen is the only
-- place the code looks for models, endpoints, and keys".
-- Keys stay AES-256-GCM sealed; Oracle unseals them with AI_KEY_ENCRYPTION_SECRET.
-- Scoped to app 'oracle' only; no argument, so the runtime role cannot read
-- another app's keys.
--
-- ROLLBACK (forward fix): new migration dropping the function.

begin;
set lock_timeout = '5s';
set statement_timeout = '2min';

create function core.get_oracle_ai_provider_keys()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'provider_id', k.provider_id,
    'ciphertext_b64', k.ciphertext_b64,
    'iv_b64', k.iv_b64,
    'auth_tag_b64', k.auth_tag_b64,
    'key_version', k.key_version
  ) order by k.provider_id), '[]'::jsonb)
  from core.ai_app_provider_key k
  where k.app_slug = 'oracle';
$function$;

comment on function core.get_oracle_ai_provider_keys() is
  'Oracle''s sealed provider keys from POP Admin AI Settings (app oracle only).';

revoke all on function core.get_oracle_ai_provider_keys() from public, anon, authenticated;
grant execute on function core.get_oracle_ai_provider_keys()
  to service_role, oracle_ai_routing_runtime;

commit;
