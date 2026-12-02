---
summary: "Plan: make every centrally managed POP app obey the company-wide OpenRouter provider list (allow / block / prefer / request tips) on every call."
kind: plan
status: open
read-when: making DesignFlow, The Oracle, POP CRM or POP PIM obey core.ai_provider_registry; changing core.get_app_ai_runtime_config
---

# Plan — apps obey the central OpenRouter provider list

Tracking issue: [#7294](https://github.com/popcre/shared-db/issues/7294). Handoff for this plan: [HANDOFF.d/20261130T140400Z-edge-dev3-claude-provider-registry-adoption-plan.md](HANDOFF.d/20261130T140400Z-edge-dev3-claude-provider-registry-adoption-plan.md)

## STATUS (read first)

| Step | What | State | Evidence |
|---|---|---|---|
| 0 | Contract + registry live (`core.ai_provider_registry*`) | ✅ done 2026-11-29 | migrations `20261225152001`, `…152102`, `…152202` on `main`; `docs/ai-provider-registry.md` |
| 0b | PopDAM worker uses central routing | ✅ done 2026-11-30 | [#1596](https://github.com/u2giants/popdam3/pull/1596) shipped the first-load guard. [Production proof](https://github.com/u2giants/popdam3/issues/1577#issuecomment-7293151147) verified the live worker and 33 successful calls with zero blocked-provider matches. |
| 0c | Central admin edits it | ✅ done | `u2giants/central_admin` `src/modules/ai-settings/OpenRouterProvidersTab.tsx`, `server/src/supabaseAdmin.ts` `listOpenRouterProviders` |
| 1 | Runtime config RPC returns provider rules | ✅ done 2026-11-30 | [#7299](https://github.com/popcre/shared-db/pull/7299) merged and [production apply](https://github.com/popcre/shared-db/actions/runs/46466902025) passed. All five app settings responses returned the original fields and the same five rules, including the existing block. |
| 2 | Shared test vectors (cross-language truth) | ✅ done 2026-11-30 | [#7300](https://github.com/popcre/shared-db/pull/7300) merged. The 14 valid vectors matched PopDAM. [PopDAM #1577](https://github.com/u2giants/popdam3/issues/1577) closed after the malformed input checks shipped. Do not recreate the vectors. |
| 3 | DesignFlow backend + item-master obey | 🟡 partial 2026-11-30 | [Production backend image test](https://github.com/popcre/designflow-backend/issues/677#issuecomment-7293151368) passed through the real gateway. [#7306](https://github.com/popcre/shared-db/pull/7306) delivered the scoped Item Master grant. [Item Master #338](https://github.com/popcre/designflow-item-master/pull/338) passed 1,385 tests. Its required first sandbox is occupied by [#335](https://github.com/popcre/designflow-item-master/pull/335), and the supplemental release proof was refused. |
| 4 | The Oracle obeys | 🟡 partial 2026-11-30 | [#745](https://github.com/u2giants/theoracle/pull/745) merged and its Brain image built. [#7310](https://github.com/popcre/shared-db/pull/7310) delivered the scoped role and grant. [Production credential activation was refused](https://github.com/u2giants/theoracle/issues/734#issuecomment-7293423446). The connection and live routing proof remain open. |
| 5 | POP CRM worker obeys | 🟡 partial 2026-11-30 | [#80](https://github.com/u2giants/popcrm-web/pull/80) passed 487 tests. The worker release gate refused the generic path, the OpenRouter key is disabled, and Fireflies returns 503. [Production blockers](https://github.com/u2giants/popcrm-web/issues/78#issuecomment-7293423414). |
| 6 | POP PIM — confirm no OpenRouter calls | ✅ done 2026-11-30 | Default branch `ce4efb277440487d3ecf46924c2c7b7e050d3068` searched. [Evidence in CRM #78](https://github.com/u2giants/popcrm-web/issues/78). Do not add an adapter. |
| 7 | Live proof per app + close issues | ⬜ open | [#7294](https://github.com/popcre/shared-db/issues/7294) remains the delivery issue until the production database and app checks pass. |

**Resume with the three blocked app releases.** See the [production handoff](https://github.com/popcre/shared-db/pull/7330) and the [current rollout evidence](https://github.com/popcre/shared-db/issues/7294#issuecomment-7293439138) before re-running any checks.


---

## Part 1 — Why

### 1. The ultimate goal

Albert keeps **one** list of OpenRouter providers in the central admin app: providers that are
**blocked** (never use), **preferred** (try first), **allowed** (known good), plus **tips** on how a
provider must be called (e.g. "send pictures as embedded data, not links", "no strict JSON schema",
"cap the answer length"). When he blocks a provider there, **every POP app stops using it within an
hour, with no code change and no redeploy**, and every app follows the tips automatically. At the start of this rollout,
only PopDAM did this. DesignFlow, The Oracle and POP CRM ignored the list, so a provider blocked for
breaking picture tagging is still used by them, and the money/quality lesson has to be relearned
app by app.

**If a step in this plan conflicts with this goal, the goal wins — stop and flag it on the issue.**

### 2. What these applications are

| App | What it does | Repo / branch | Runtime | AI calls |
|---|---|---|---|---|
| Central admin | One admin portal; every app embeds its AI-settings page | `u2giants/central_admin` `main` | Coolify | none (edits settings) |
| PopDAM | Picture/asset library + AI tagger | `u2giants/popdam3` `main` | Railway worker | **already obeys** — the reference implementation |
| DesignFlow (PLM) | Product lifecycle app; AI for HTS customs codes, item descriptions, embeddings | `popcre/designflow-backend`, `popcre/designflow-item-master` — work on `sandbox-albert` → PR to `develop` → `main` (see each repo's `GATEKEEPER.md`) | Google Cloud Run (`cloudbuild.yaml`) | many, Node.js |
| The Oracle | Company knowledge/"brain" service | `u2giants/theoracle` `main`, Python under `apps/brain/brain/` | Coolify (`apps/brain/deploy/compose.coolify.yaml`) | Python, one shared chat call |
| POP CRM | CRM web app + background worker | `u2giants/popcrm-web` `main`, worker `workers/crm-worker-supabase.mjs` | hetz host worker (`/home/ai/.crm-worker.env`) | Node.js, one shared chat call |
| POP PIM | Product information app | `u2giants/poppim-web` `main` | Coolify | none found (verify, step 6) |

All five centrally managed apps (`designflow`, `oracle`, `popcrm`, `popdam`, `poppim`) already
read their AI settings from the shared database through
**`core.get_app_ai_runtime_config(p_app_slug)`** (migration
`supabase/migrations/20261225152608_shared_admin_ai_and_roles.sql`), which returns the app's
feature→model assignments, model pool and sealed API keys. Before step 1, it did not return provider rules. The merged additive change is verified in shared preview. See the status above for production.

The shared database is the POP Supabase project `qsllyeztdwjgirsysgai`; all structure changes go
through this repo (`popcre/shared-db`) and reach production only through its automatic promotion
workflow.

### 3. What triggered this

2026-11-29 (PopDAM issue `u2giants/popdam3#1505`, tagging ~220k style-guide pictures with
`z-ai/glm-5.3-flash`): tests showed cheap OpenRouter hosts silently differ — `relace/fp4` and
`sail-research/*` cannot take pictures at all (OpenRouter 404 "Filter by Image Support removed…"),
`pareto-inference/nvfp4` returned schema-invalid tags ~3 of 5 times with the full tagger prompt.
Albert asked for one company-wide allow/block/tips list that all apps obey. The registry was built
(`popcre/shared-db#7245`/#7246), PopDAM adopted it (`u2giants/popdam3#1541`, PR #1544), and AI
settings were then centralised into `central_admin`. On 2026-11-30 Albert asked whether the
central refactor made the apps obey the list. At that point the central page edited the list, and
only PopDAM read it at call time (checked 2026-11-30 9:00 AM EST: no
`ai_provider_registry` reference on the default branch of theoracle, popcrm-web, poppim-web,
designflow-backend/item-master application code).

Adoption issues already open (use them; do not open new ones): `popcre/designflow-backend#677`,
`u2giants/theoracle#734`, and `u2giants/popcrm-web#78`.

### 4. Scope

**In:** step 1 RPC change; step 2 shared test vectors; DesignFlow backend + item-master, The
Oracle, POP CRM worker obeying block/prefer/tips and reporting failures; POP PIM verification.

**NOT in this plan:**
- Synology monitor (`u2giants/synology-monitor#47`) and ai-devops (`popcre/ai-devops#2925`) — not
  centrally managed apps; their own issues stay open, separate work.
- PopDAM already used soft preferences. Its first-load guard now follows L3 and was verified in production. See step 0b.
- Central admin UI changes (it already edits rules).
- Automatic blocking from failure rates (report only; humans/AI decide blocks via evidence).
- Changing which models any app uses.
- Direct (non-OpenRouter) provider calls (OpenAI direct, DeepSeek route, Gemini direct): the list
  is about OpenRouter endpoint hosts only. Leave those paths unchanged.

---

## Part 2 — What we already know

### 5. Pre-adoption code baseline, 2026-11-30

Use the status table for current delivery evidence. The baseline below explains the original integration points.

- **Registry (live):** `core.ai_provider_registry` (rules), `core.ai_provider_observation`
  (append-only outcomes), view `core.ai_provider_registry_effective` (rules + 7-day
  calls/failures/failure_rate), RPCs `core.upsert_ai_provider_rule`,
  `core.admin_upsert_ai_provider_rule` (used by central admin),
  `core.report_ai_provider_observation`. Read grants: `authenticated`, `service_role`,
  `ai_readonly_reader`, `designflow_prod_backend_runtime`. Contract: `docs/ai-provider-registry.md`
  (rules 1–6 — read them; this plan implements them).
- **Seeded rules (2026-11-29)** for `z-ai/glm-5.3-flash`: `relace/fp4` block (vision),
  `sail-research/*` block (vision), `pareto-inference/nvfp4` block (structured_vision_tagging),
  `wafer/*` allow. Read them: `select * from core.ai_provider_registry_effective;`.
- **Reference implementation** `u2giants/popdam3` `apps/worker/src/provider-registry.ts`
  (617 lines): `getProviderRegistryRules` (cache 60 s, keep last good copy, 30 s back-off on read
  failure, previously continued if never loaded), `getModelEndpointTags` (OpenRouter
  `/api/v1/models/<model>/endpoints`, cache 10 min, expands `family/*`),
  `resolveProviderRegistryDirective` (block wins > prefer > allow; returns `ignore`, `order`,
  `requestTips`), `mergeProviderWithRegistry`, `isHardProviderPin` (a caller's explicit
  `allow_fallbacks:false` pin is respected), `applyMaxTokensCap`, `ensureBase64ImageMessages`,
  `extractProviderSlug`, `classifyObservationOutcome`, `buildSafeObservationDetail` (never names,
  prompts, images, secrets; ≤500 chars), `reportProviderObservation`. Port its **behaviour**, not
  its TypeScript.
- **DesignFlow backend** (`popcre/designflow-backend`, branch `develop`): every OpenRouter chat
  call funnels through `helpers/openrouter.js` `chatCompletionViaOpenRouter` (line ~141), which
  calls `providerAllowlist.applyToBody(body)` from **`helpers/openrouter-provider-allowlist.js`** —
  a hard-coded per-model host allowlist (`z-ai/glm-5.3-flash` → `morph/fp8`, `wafer/us`,
  `wafer/nvfp4`, `deepinfra/fp4`) with env override `OPENROUTER_PROVIDER_ALLOWLIST`, added for
  popdam3#1493 on owner instruction 2026-11-28 6:50 PM EST "fix the allowlist leak".
  `helpers/hts-rag/model-providers.js` also requires that allowlist. Other OpenRouter callers to
  check: `helpers/hts-rag/openrouter-batch.js`, `openrouter-decisions.js`, `product-embeddings.js`,
  `helpers/hts-classification/luna-transport.js`, `services/hts-rag-debate.service.js`,
  `hts-rag-pilot-fanout.service.js`, `hts-ruling-extract.service.js`. Central config reader:
  `services/shared-ai-config.service.js` (calls `core.get_app_ai_runtime_config('designflow')`,
  cache 1 h, retry 60 s) as role `designflow_prod_backend_runtime`.
- **DesignFlow item-master** (`popcre/designflow-item-master`, `develop`): OpenRouter callers
  `services/display-desc-draft.service.js`, `services/embedding.service.js`,
  `services/hts-product-phrase.service.js`; settings `services/ai-settings.js`. The app
  runtime does not use `get_app_ai_runtime_config`. References in the mirrored
  shared-db copy are documentation or shared database source.
- **The Oracle** (`u2giants/theoracle`, `main`): `apps/brain/brain/llm.py` —
  `resolve_provider`, `gate_payload_for_provider` (line ~162, already filters parameters per
  provider), `post_chat_with_rescue` (~268), `post_chat_json_body` (~356), `log_openrouter_call`
  (~239). Central settings: `apps/brain/brain/seats.py` `_fetch_shared_ai_payload` (REST RPC
  `get_app_ai_runtime_config` with service-role key). Other OpenRouter users: `embed.py`,
  `intake/sizing.py`, `smoke.py`.
- **POP CRM** (`u2giants/popcrm-web`, `main`): `workers/crm-worker-supabase.mjs` ~lines 547–581
  builds `{ provider: 'OpenRouter', url: 'https://openrouter.ai/api/v1/chat/completions', … }` and
  posts; central config via `workers/lib/shared-ai-config.mjs` `createSharedAiConfigReader`
  (refresh 1 h). Tests: `workers/openai-route.test.mjs`.
- **POP PIM** (`u2giants/poppim-web`): only embeds the central settings page
  (`src/features/settings/PopAdminEmbed.tsx`); no OpenRouter call found by search for
  `openrouter.ai/api|OPENROUTER|chat/completions` (2026-11-30).

The STATUS table names the committed and deployed work. Do not redo the completed steps.

### 6. Key findings

- Central settings ≠ call-time obedience: `core.get_app_ai_runtime_config` returns
  features/pool/keys only (migration `20261225152608`, function body ~lines 176–260) — no provider
  rules. Apps never see the list unless they read it.
- Every app except PIM already loads central config hourly with last-good-copy semantics — the
  natural carrier for the rules (contract rule 1 asks for "at least hourly").
- OpenRouter's `provider` object supports `ignore`, `order`, `allow_fallbacks`, `only`. Blocked
  hosts go in `ignore`; preferred first in `order`.
- A pinned call with `allow_fallbacks:false` must not be overridden (PopDAM `isHardProviderPin`);
  PopDAM also found a pinned z-ai call still fell through to its Straitly backup — app-specific,
  not relevant to these apps unless they have a non-OpenRouter backup.
- `request_tips.image_as_base64`: OpenRouter/hosts sometimes fail on image URLs (z.ai returned
  code 1210 for URLs on 2026-11-29); converting to `data:` URLs fixes it.
- Observation `detail` must never contain licensed character/property names (public-repo and
  licensing rule), prompts, images, or secrets.

### 7. Approaches considered and rejected

| Approach | Why rejected |
|---|---|
| Each app keeps its own allow/block list (env var or code) | That is the problem being solved; contract says apps never keep their own lists. DesignFlow's `openrouter-provider-allowlist.js` is exactly this and must be retired. |
| Central admin proxies every AI call | Adds a single point of failure and latency to every call; central admin is a settings portal, not a gateway. |
| Each app queries `core.ai_provider_registry_effective` directly with its own cache | Works (PopDAM does this), but repeats a second cache/refresh/role-grant path in every app. Folding rules into the RPC each app already caches is fewer moving parts. PopDAM stays as is (no churn). |
| Hand-port PopDAM's logic with no shared tests | Three languages will drift; the shared test vectors in step 2 are the single truth. |
| Auto-block providers whose 7-day failure rate is high | Out of scope; failure spikes are often our own prompt/schema bugs. Report only. |
| Rely on OpenRouter's `require_parameters` alone | Handles unsupported parameters, not quality problems (Pareto) nor image support quirks. |

### 8. Design decisions

**Locked (do not relitigate):**
- L1 (2026-11-30): one shared provider registry supplies all model rules. Apps
  already using the runtime config read its `provider_rules` array. Item Master
  has a separate runtime login and reads the five routing columns with no
  access to whole-app settings. Oracle’s document database stays separate.
  Its dedicated shared connection reads Oracle seats and rule fields, and
  reports failures with Oracle attribution.
- L2: matching semantics are exactly `docs/ai-provider-registry.md` rules 2–4 (task scopes, `*`,
  `family/*` expansion via OpenRouter endpoints, block > prefer > allow, tips of matched rule).
- L3: keep the last good copy if a refresh fails. Return a retryable error
  before sending when no valid copy is available. A loaded empty array is
  valid and permits a request with no registry rules.
- L4: a caller's explicit hard pin (`allow_fallbacks:false` with `order`/`only`) is respected;
  registry `ignore` is still added; registry `prefer` does not reorder a hard pin.
  A blocked pinned endpoint is excluded by OpenRouter's `ignore` filter even when it remains
  in `order` or `only`. Keep the original pin and `allow_fallbacks:false`; an exhausted pin
  fails without widening the route. [OpenRouter routing controls](https://openrouter.ai/blog/announcements/how-we-rebuilt-provider-routing/).
- L5: report at least failures via `core.report_ai_provider_observation`, fire-and-forget, never
  awaited on the business path, `reporting_app` = the app slug.
- L6: The owner's 2026-11-30 direction replaces DesignFlow's mandatory host
  list with the four central preferences backed by
  `u2giants/popdam3#1493`. Try eligible preferred hosts first and allow
  fallback to any other eligible host. Registry blocks are mandatory. Retest
  active blocks about every two months and record evidence before changing
  a rule. Remove the old environment override.
- L7: Shared test vectors live in this repo at `docs/ai-provider-registry-test-vectors.json`; every
  app's unit tests load a copy (vendored, with the source commit SHA in a comment) and must pass
  all cases.

**Open (implementer's judgment):**
- O1: whether to also report `ok` outcomes (contract: "if cheap"). Criterion: yes if the call site
  already logs per call; no if it adds a DB round trip per call without batching.
- O2: per-app task-scope names for calls (e.g. Oracle intake sizing = `text`; DesignFlow HTS image
  reads = `vision`). Criterion: a call that sends an image includes `vision_tagging`; a call
  requiring JSON-schema output includes `structured_vision_tagging` only if it also sends an image;
  everything else `text`. Always include `*`-matching implicitly.

---

## Part 3 — How to build it

Order: 1 → 2 → (3, 4, 5, 6 in parallel) → 7. Each app step is one PR in that app's repo.

### Step 1 — `core.get_app_ai_runtime_config` returns `provider_rules` — `lead-only`
(shared-db structural change on a production RPC)

- Load the `shared-db-change` skill; claim the function on a new shared-db issue (claim-first),
  link `#7245`.
- New migration `supabase/migrations/<ts>_ai_runtime_config_provider_rules.sql`:
  `create or replace function core.get_app_ai_runtime_config` copying the current body from
  `20261225152608_…sql` **verbatim** and adding
  `'provider_rules', coalesce((select jsonb_agg(to_jsonb(e) order by e.model_id, e.provider_slug, e.task_scope) from core.ai_provider_registry_effective e), '[]'::jsonb)`
  to the returned object. Keep `security definer`, search_path, role checks and grants unchanged: no new role gets execute. Callers stay `service_role` (Oracle, CRM worker, PIM) and `designflow_prod_backend_runtime` (DesignFlow); any other identity needs its own grant decision on the shared-db issue first. Each `provider_rules` entry should carry only the five contract fields (`model_id`, `provider_slug`, `task_scope`, `status`, `request_tips`; see `docs/ai-provider-registry.md`), as the Oracle RPC does. The shipped `20261225152809_ai_runtime_config_provider_rules.sql` returns whole view rows (including `notes` and `evidence_url`); narrowing it needs its own claimed shared-db migration and a contract test that rejects the extra keys.
- Contract test in `supabase/tests/` (extend `shared_admin_ai_and_roles_contracts.sql`): the key
  exists, is an array, contains the seeded `relace/fp4` row, and the existing keys are unchanged.
- Update `docs/ai-provider-registry.md`: add "Rules also arrive in
  `core.get_app_ai_runtime_config(...).provider_rules`; apps that already load runtime config use
  that" under rule 1.
- **Done when:** after promotion, as service role:
  `select jsonb_array_length(core.get_app_ai_runtime_config('oracle')->'provider_rules')` ≥ 4, and
  the old keys still present. Verify DesignFlow's runtime role can call it for `designflow` (`set role designflow_prod_backend_runtime; select core.get_app_ai_runtime_config('designflow') ? 'provider_rules'` returns true).

### Step 2 — Shared test vectors — `lead-only` (it defines truth for three languages)

- Create `docs/ai-provider-registry-test-vectors.json`: `{ "version": 1, "cases": [ { "name",
  "model", "task_scopes": [...], "endpoint_tags": [...], "rules": [...], "caller_provider": {...}|null,
  "expect": { "ignore": [...], "order": [...], "allow_fallbacks": bool|null, "tips": {...} } } ] }`.
- Cases (minimum; names are the test names apps use):
  `block_exact`, `block_family_wildcard` (expands `sail-research/*` against endpoint tags),
  `block_wins_over_prefer`, `prefer_orders_first`, `allow_is_informational`,
  `scope_star_matches_all`, `scope_mismatch_ignored` (block for `vision_tagging`, call is `text`),
  `structured_vision_both_scopes`, `hard_pin_respected` (caller `allow_fallbacks:false` keeps its
  order, registry ignore added), `hard_pin_target_blocked`, `hard_pin_plus_registry_prefer`,
  `no_rules_loaded_passthrough`, `tips_merge_max_tokens_min`
  (two caps → smallest), `tips_image_as_base64`, `unknown_status_ignored`,
  `malformed_slug_ignored` (e.g. `"../x"`, `"A B"` — skipped, not thrown).
- Generate `expect` by running PopDAM's `resolveProviderRegistryDirective` on each case (write a
  tiny script in a scratch dir; do not commit to popdam3). Where PopDAM differs from the contract
  text, the contract wins — fix the vector and open a popdam3 issue.
- **Done when:** file merged; the valid inputs match the PopDAM reference resolver. Check malformed and
  unknown values separately against the contract's input-validation cases and record differences.
  The database rejects unknown statuses and uppercase or spaced slugs. Its slug constraint
  currently accepts `../x`, so consumers must also reject dot-only path segments.

### Step 3 — DesignFlow backend + item-master obey — `lead-only` (production outcome; retires an owner-requested allowlist)

Repos `popcre/designflow-backend` then `popcre/designflow-item-master`. Load `dflow-session-start`.
Branch `sandbox-albert` → PR to `develop` → `main` per `GATEKEEPER.md`; identity `popcre`.

1. New `helpers/openrouter-provider-registry.js` (backend): `getRules()` reads
   `provider_rules` from `services/shared-ai-config.service.js` (extend that service to keep the
   array; same hourly cache/last-good); `getEndpointTags(model)` (OpenRouter endpoints, 10-min
   cache, 5 s timeout, failure → no expansion); `resolveDirective({ model, taskScopes, callerProvider })`
   implementing L2–L4; `applyToBody(body, { taskScopes })` setting `body.provider` and capping
   `max_tokens`, converting image URLs to data URLs when the tip says so;
   `reportObservation(...)` via `core.report_ai_provider_observation` fire-and-forget.
2. Replace `providerAllowlist.applyToBody(body)` in `helpers/openrouter.js` and
   `helpers/hts-rag/model-providers.js` with the registry version. Delete
   `helpers/openrouter-provider-allowlist.js` and its tests; remove `OPENROUTER_PROVIDER_ALLOWLIST`
   from `.env.example`/`cloudbuild.yaml` if present.
3. Insert the four L6 `prefer` rows via `core.upsert_ai_provider_rule` (service role, evidence
   `https://github.com/u2giants/popdam3/issues/1493`, `reporting_app` `designflow`) **before**
   deploying the code, so eligible preferred providers can be tried first.
4. Audit every file listed in §5 for direct `fetch` to OpenRouter that bypasses
   `chatCompletionViaOpenRouter`; route each through the registry `applyToBody` (batch/embedding
   endpoints: apply `ignore`/`order` only where the endpoint accepts a `provider` object).
5. Item-master: same helper (copy the module; note source SHA in header) wired into
   `display-desc-draft.service.js`, `embedding.service.js`, `hts-product-phrase.service.js`,
   reading the five routing columns from the shared registry under its
   dedicated role. The live app does not acquire the general settings RPC,
   provider keys, or private evidence fields.

- **Done when:** unit tests pass all shared vectors; on the deployed sandbox, a call to
  `z-ai/glm-5.3-flash` uses the four text preferences with fallback enabled. Verify the
  separate vision exclusion on a matching request. Verify the production commit and live routing.

### Step 4 — The Oracle obeys — `helper-ok` for 4a–4c after the lead fixes the module's interface; `lead-only` for 4d
Stop-and-ask: any call site that is not OpenRouter-bound, or a test vector that cannot pass
without changing `llm.py` semantics beyond provider/tips.

- 4a. `apps/brain/brain/seats.py`: keep `provider_rules` from the RPC payload alongside seats
  (same cache, `clear_cache()` clears both).
- 4b. New `apps/brain/brain/provider_registry.py`: `resolve_directive(model, task_scopes,
  caller_provider, rules, endpoint_tags)` (pure), `endpoint_tags(model)` (httpx, 10-min cache,
  5 s timeout), `apply_to_payload(payload, task_scopes)`, `report_observation(...)`
  (background thread or fire-and-forget task).
- 4c. In `llm.py` call `apply_to_payload` inside `post_chat_with_rescue` / `post_chat_json_body`
  **only when** `provider_name(base_url)` is OpenRouter, before `gate_payload_for_provider`; report
  failures from the existing `log_openrouter_call` path. Route `embed.py`, `intake/sizing.py`
  through the same helper if they call OpenRouter directly.
- 4d. Tests: `apps/brain/tests/test_provider_registry.py` loading the vendored vectors
  (one parametrized test per case name) + a test that a non-OpenRouter base URL is untouched.
- **Done when:** `pytest apps/brain` green; deployed Oracle log line for a real OpenRouter call
  shows `provider.ignore` containing a seeded block.

### Step 5 — POP CRM worker obeys — `helper-ok` (single call site)
Stop-and-ask: if the worker has more than the one chat call at ~line 554, or the shared-config
reader cannot surface `provider_rules` without changing its public API.

- `workers/lib/shared-ai-config.mjs`: expose `getProviderRules()` from the same loaded payload.
- New `workers/lib/provider-registry.mjs` (same API as DesignFlow's, ESM).
- `workers/crm-worker-supabase.mjs` ~547–581: when `target.provider === 'OpenRouter'`, apply the
  directive to `body`; report failures after `!res.ok`.
- Tests: `workers/provider-registry.test.mjs` over vendored vectors; extend
  `workers/openai-route.test.mjs` to prove the OpenAI-direct route is untouched.
- **Done when:** worker tests green; deployed worker on hetz restarted through the repo's normal
  deploy path (no live edits); one real call's log shows the directive.

### Step 6 — POP PIM — `helper-ok`
Stop-and-ask: any hit.
- Search `u2giants/poppim-web` (all branches' default) for `openrouter`, `chat/completions`,
  `OPENROUTER`, `provider` in server/worker code. If none: comment on the CRM/PIM tracking issue
  "PIM makes no OpenRouter calls (search terms, commit SHA)". If found: treat like step 5.
- **Done when:** the comment exists with the SHA.

### Step 7 — Live proof and close-out — `lead-only`
- For each app (never add a fake block rule in production): prove with the existing seeded `relace/fp4` block on `z-ai/glm-5.3-flash` (or the app's real
  model if it never calls that model: show the directive computed for its model and that
  `ignore` matches the registry rows for it).
- Confirm observations arrive: `select reporting_app, count(*) from core.ai_provider_observation
  where observed_at > now() - interval '1 day' group by 1;` shows each adopting app (once a
  failure has occurred; otherwise record "no failures yet" with the query time in EST).
- Tick each issue's live-proof checklist item; close `popcre/designflow-backend#677`,
  `u2giants/theoracle#734`, the CRM issue; update this STATUS table with artifacts.

### Adversarial cases (trust boundary: registry rows and OpenRouter endpoint list are external input)

What the database guards at insert time: the slug shape constraint (`20261225152202_ai_provider_registry_slug_shape.sql`) rejects uppercase, spaced and empty `provider_slug` values, but it still accepts dot-only path segments such as `../x`; `status` must be allow/block/prefer; `max_output` must be positive. Nothing checks `request_tips` beyond being a JSON object, so `request_tips.max_tokens_cap` is unguarded. The `malformed_slug_ignored` vector and the `tips_invalid_cap_ignored` test are therefore required, not optional defense in depth; the other app-side tests also cover the OpenRouter endpoint list, older rows and future schema drift.

| Input | Hostile / broken case | Test that proves safe handling |
|---|---|---|
| `provider_slug` | `"../x"`, spaces, uppercase, empty | vector `malformed_slug_ignored` |
| `status` | unknown value `"maybe"` | vector `unknown_status_ignored` |
| `request_tips.max_tokens_cap` | negative, string, 10^9 | per-app test `tips_invalid_cap_ignored` (cap applied only if integer 1..1,000,000) |
| `request_tips` | unknown keys | ignored; vector `tips_merge_max_tokens_min` includes an unknown key |
| Registry read | DB down / RPC error | per-app test `registry_unavailable_keeps_last_good` and `never_loaded_rejects_before_send`; a valid empty list still permits sending |
| Endpoints API | timeout / 500 / non-JSON | per-app test `endpoints_failure_no_expansion` (wildcards simply don't expand; exact rules still apply) |
| Everything blocked | all endpoints of a model blocked | per-app test `all_blocked_still_calls` — send ignore list; let OpenRouter return its 404; log it; do not crash or loop |
| Observation detail | contains prompt text / names | per-app test `observation_detail_sanitized` (≤500 chars, no message content) |

---

### 10. Tests required (summary)

- shared-db: contract test in `supabase/tests/shared_admin_ai_and_roles_contracts.sql` for
  `provider_rules`; existing shared-db CI green.
- Each app: every case name in `docs/ai-provider-registry-test-vectors.json` as a unit test, plus
  the per-app tests named in the adversarial table, plus "non-OpenRouter route untouched".
- Existing suites stay green: designflow-backend/item-master `npm test`; theoracle
  `pytest apps/brain`; popcrm-web `node --test workers/`.

### 11. Constraints, standing rules, gotchas

- Shared-db structure changes only here, claim-first, `shared-db-change` skill; production only
  through automatic promotion; never a manual production command.
- Never put secrets in chat/logs/commits; keys only from 1Password vault `vibe_coding`.
- Keep licensed character/property names out of GitHub posts, commits, observation details.
- No human approvals; AI review is advisory; merge green PRs yourself (DesignFlow: per
  `GATEKEEPER.md`, sandbox → develop → main).
- No waits/holds >30 minutes in any code (cache TTLs above are fine; they are not holds).
- Never edit a live server; deploy through each repo's pipeline.
- DesignFlow prefers the measured hosts and can fall back to any eligible host (L6).
- Quote human-facing times in EST.
- Gotcha: OpenRouter returns 404 "No endpoints found…" when `ignore` removes every candidate —
  that is the correct, visible failure; do not retry in a loop.
- Gotcha: model ids may carry suffixes (`:nitro`, dates, `openrouter:` prefix) — normalise as
  DesignFlow's `baseModel()` does before matching `model_id`.

### 12. Access and environment

- GitHub CLI `gh` authenticated as `u2giants` (u2giants repos) — DesignFlow repos use the
  `popcre` identity (never mix).
- Shared DB read-only checks: 1Password `vibe_coding` → "Supabase DB login ai_readonly_reader -
  shared POP database (production, read-only)" (pooler URL shape in its notes; wrap in
  `BEGIN READ ONLY`). Service-role key: "Supabase Runtime Keys - shared POP database (production)"
  field `SUPABASE_SERVICE_ROLE_KEY` — use via `op_run`, never print.
- Writing rules (step 3.3): `core.upsert_ai_provider_rule` as service role, or through the central
  admin AI settings page (OpenRouter providers tab).
- OpenRouter endpoints list is public: `GET https://openrouter.ai/api/v1/models/<model>/endpoints`.
- Local repos on edge-dev3: `/home/ahazan/repos/{shared-db,oracle,dflow_plm/designflow-backend,
  dflow_plm/designflow-item-master}`; clone `popcrm-web`/`poppim-web` if absent. Use a worktree
  per task.

---

## Part 4 — Landing it

### 13. Definition of done, risks, open questions

Done when, for each of steps 1–6: code merged, CI green, deployed SHA verified on the running
service, unit tests over all vectors pass, live proof recorded (step 7), issue closed, this STATUS
table updated with artifacts (commit SHA / CI run / query), handoff closed.

Risks and rollback:
- RPC change breaks an app's config parse → apps ignore unknown keys today (verify in step 1 by
  reading each reader); rollback = new migration restoring the previous body.
- DesignFlow routing changes → the owner allows fallback outside preferred hosts. Verify a
  fallback still excludes every matched block.
- Endpoints API slow → bounded 5 s timeout, 10-min cache, wildcard simply not expanded.
- Everything blocked for a model → visible OpenRouter 404; fix by editing rules in central admin.

Open questions: O1, O2 above (criteria given). None needs Albert.

## Self-audit (2026-11-30)

1. *Could a brand-new session execute this without asking?* Yes — goal §1, app map §2, exact
   files/functions §5, locked decisions §8, per-step gates §9, access §12. Gap found and fixed while
   drafting: DesignFlow's existing allowlist would have widened host use; L6 + step 3.3 ordering
   added.
2. *Does it carry all background, including what was ruled out?* Yes — trigger and test evidence
   §3, findings §6, rejected approaches §7 (per-app lists, gateway, direct-query duplication,
   auto-block, require_parameters).
3. *Is the goal clear enough to steer by?* Yes — §1 states the observable outcome ("block once in
   central admin, every app stops within an hour, no redeploy") and the goal-wins rule.

## Lead launch prompt

```
You are the lead for popcre/shared-db plan_ai-provider-registry-adoption.md. Read its STATUS table,
then the whole plan, then docs/ai-provider-registry.md. Start at the first open step.
You do steps 1, 2, 3, 4d and 7 yourself. Hand steps 4a–4c, 5 and 6 to your helper only after
steps 1–2 are merged, each with its stop-and-ask trigger copied from the plan.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high)
for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Helper rules: return finished work or an evidenced blocker; make no design decisions; no merges,
no GitHub posts; ask you when a stop-and-ask trigger fires; you take the step back after 30
minutes without progress. Sheet:
https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
You verify every helper result yourself: run the app's tests, read the diff, check the deployed
SHA and the live log line. Update the plan's STATUS table with an artifact for every done row,
and close the linked handoff when all rows are done.
```
