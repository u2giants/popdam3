---
summary: How to rotate PopDAM's AI provider keys (Anthropic, OpenAI, OpenRouter, Google, Meta, ScaleDown), which live only in the POP Admin Portal central store.
kind: ops
status: current
read-when: rotating, replacing or revoking any PopDAM AI provider key, or debugging CENTRAL_AI_KEY_UNAVAILABLE
---

# AI provider key rotation (PopDAM)

Since 2026-12-10 PopDAM reads its AI provider keys — Anthropic, OpenAI,
OpenRouter, Google, Meta, ScaleDown, SubQ, Straitly and Z.ai Coding (`zai`) —
**only** from the POP Admin Portal
sealed store (`core.ai_app_provider_key`, read through
`core.get_app_ai_runtime_config('popdam')` and unsealed with
`AI_KEY_ENCRYPTION_SECRET`). There is no copy in `public.admin_config` and no
Railway env var for them. `admin-api set-config` refuses those names.
SubQ, Straitly and Z.ai Coding are "key-only" providers in the Portal: it stores
their keys but has no model catalog for them. Their non-secret settings
(`STRAITLY_ROUTING` — `"off"` since 2026-12-10, see [decision](../decisions/2026-12-10-straitly-not-used.md) — `ZAI_CODING_CONCURRENCY`, `ZAI_CODING_ONLY`) stay in
`admin_config`. Image tagging has a second Meta key, "Meta Muse (second key)"
(`meta-backup`), used when Meta refuses the first
([ruling](../decisions/2026-12-24-image-tagging-order-when-meta-refuses.md)); since
2026-12-24 it is a copy of DesignFlow's Meta key, so rotate both together. DeepSeek models run through OpenRouter; there is no DeepSeek key.

Not AI provider accounts, so not in the Portal: `TEXT_EMBED_KEY` (PopDAM's own
embedding server) and the non-AI service keys (ColdLion, Spaces, Brevo, Seafile).

## Readers

| Runtime | Reader | Picks up a new key |
|---|---|---|
| Edge functions (`agent-api` heartbeat + PopSG PDF, `admin-api` grid helper + Jev ranking + get-config) | `supabase/functions/_shared/shared-ai-config.ts` `loadCentralPopdamKeys` | Next request |
| Railway worker | `apps/worker/src/shared-ai-config.ts` snapshot | Within 5 minutes (`SHARED_AI_CONFIG_REFRESH_MS`), or on restart |
| Bridge / Windows agents (all but Meta, which stays in `agent-api`) | heartbeat `config.ai.*_api_key` + `key_status` | Next heartbeat (~30 s) |

A missing or undecryptable key fails loudly with
`CENTRAL_AI_KEY_UNAVAILABLE: <NAME> (<provider>) — <reason>`; the heartbeat
also carries `ai.key_status` (`ok | missing | unseal_failed | no_secret |
rpc_failed`) and `ai.key_errors`, and agents clear a stale key when a current
server reports it unavailable.

## Rotate

1. Create the new key at the provider. Store it in 1Password `vibe_coding`
   (load `secrets-to-1password`).
2. Save it in the POP Admin Portal: <https://admin.designflow.app/ai-settings?app=popdam>
   → Step 1 · Model Pool → the provider's API key.
3. Wait up to 5 minutes (worker refresh) or restart the Railway worker.
4. Verify without printing the key: run a probe through `op_run` that calls
   `get_app_ai_runtime_config('popdam')`, unseals the provider row and calls a
   cheap provider endpoint (models list); compare SHA-256 prefixes with the
   1Password value. Also run one live job on each runtime that uses the key
   (worker tagging, agent PDF sample, grid helper, Jev ranking, PopSG PDF).
5. Revoke the old key at the provider.

## Debug

- `no_secret`: `AI_KEY_ENCRYPTION_SECRET` is missing on that runtime (Railway
  worker env or Supabase edge function secrets). Value: 1Password
  `POP Admin Portal - Key Encryption (production)`.
- `unseal_failed`: the runtime's `AI_KEY_ENCRYPTION_SECRET` differs from the
  portal's; fix the secret, never re-add a plaintext copy.
- `missing`: no PopDAM row for that provider in the portal; save it there.
- `rpc_failed`: `core.get_app_ai_runtime_config` errored; the worker keeps its
  last-good snapshot meanwhile.
