---
summary: "Contract for the company-wide OpenRouter provider registry every POP app must read and obey."
kind: living
status: current
read-when: an app calls OpenRouter, or you want to allow, block or validate an OpenRouter provider
---

# Company-wide OpenRouter provider registry (#7245)

One list, shared by every POP Creations app that calls OpenRouter
(popdam3, dflow_plm, oracle, monitor, ai-devops). Apps never keep their own
provider allow/block lists; they read this one.

## Objects (migration `20261225152001_ai_provider_registry.sql`)

| Object | Purpose |
|---|---|
| `core.ai_provider_registry` | One rule per `(model_id, provider_slug, task_scope)` |
| `core.ai_provider_observation` | Append-only call outcomes reported by apps |
| `core.ai_provider_registry_effective` | Rules plus a 7-day calls / failures / failure-rate rollup |
| `core.upsert_ai_provider_rule(...)` | Write or replace a rule (service_role); legacy `prefer` is stored as `validated` |
| `core.record_ai_provider_prices(model, prices, checked_at)` | Central prober's price writer (service_role, #7499) |
| `core.report_ai_provider_observation(...)` | Append one outcome (service_role and the runtime roles for DesignFlow backend and Item Master) |

Columns: `model_id` (OpenRouter model, e.g. `z-ai/glm-5.3-flash`),
`provider_slug` (OpenRouter endpoint tag, e.g. `relace/fp4`, or a family
wildcard `sail-research/*`), `task_scope` (`vision_tagging`,
`structured_vision_tagging`, `text`, or `*`), `status` (`allow` | `block` |
`validated`; shown as "Validated performance"; legacy `prefer` means the same),
`price_prompt` / `price_completion` (USD per token for that exact endpoint)
and `price_checked_at` (the model's last central price analysis, the same on
every row of the model; migration `20261225163002`), capability facts (`image_input`, `json_schema`, `json_object`,
`tools`, `max_output`; null = unknown), `request_tips` jsonb
(`image_as_base64`, `no_strict_schema`, `max_tokens_cap`, ...), `notes`,
`evidence_url`, `reporting_app`, `observed_at`.

## Rules apps must follow

1. Load the rules for your model at start-up and refresh at least hourly
   (`select * from core.ai_provider_registry_effective where model_id = $1`).
   Apps that already use `core.get_app_ai_runtime_config(...)` read its
   `provider_rules` array, which includes rules for all models. Item Master
   and Monitor load only the eight rule fields listed below. Oracle uses its dedicated
   shared routing connection when its scoped role is deployed.
   If the read fails, keep the last good copy. If none exists, stop before
   sending the OpenRouter request and return a retryable error. A successfully
   loaded empty array is valid and allows requests with no registry rules.
2. A rule matches a candidate provider when its `task_scope` is `*` or one
   of the task names the call is doing (a structured picture-tagging call is
   doing both `vision_tagging` and `structured_vision_tagging`, so it lists
   both), and its slug equals the provider tag or is `family/*` with the
   provider tag starting `family/`. Expand `family/*` against the model's
   current OpenRouter endpoint list (`/api/v1/models/<model>/endpoints`).
3. Across all matching rules for one provider: any `block` wins; otherwise
   any `validated` (or legacy `prefer`); otherwise `allow`. Blocked tags
   always go in `provider.ignore`. The model's price snapshot is the newest
   `price_checked_at` over all its rows. **Fresh (8 hours old or less):** send
   the validated tags first in `provider.order`, sorted cheapest first by
   their stored `price_prompt + price_completion` (unpriced last), with
   fallback on. **Stale or missing:** ignore the validated order and send
   `provider.sort = "price"` so OpenRouter tries every unblocked provider
   cheapest first. The registry must never create a `provider.only` list or
   turn fallback off. `allow` is informational (known good). A deliberately
   pinned test still obeys all matching blocks. Test vectors (version 2, with
   a fixed `now`): `docs/ai-provider-registry-test-vectors.json`.
4. Honour `request_tips` for the matched provider.
5. Report outcomes with `core.report_ai_provider_observation` (at least
   failures; `ok` too if cheap). `detail` is at most 500 characters and must
   never contain licensed character/property names, prompts, images or secrets.
6. Changing a rule (new block, unblock, validate) is ordinary data, not a schema
   change: call `core.upsert_ai_provider_rule` with an evidence link. Parameters left
   NULL keep the stored value; status and reporting app are always replaced.
7. Retest every active block about every two months. Reproduce the original
   failure for the same model, provider and task scope in an isolated test
   with synthetic inputs, and record the evidence. A block stays in force
   until a supported rule change removes it. The review itself never expires
   or lifts a block.

8. Prices and decisions come from one central prober in the Admin Portal
   server (`u2giants/central_admin`), run hourly and on demand. It acts on
   every model in use whose snapshot is missing or older than 8 hours: it
   reads the model's full OpenRouter endpoint list, records every endpoint's
   price with `core.record_ai_provider_prices`, then probes from the cheapest
   endpoint up for each task scope under a capped per-run budget. Apps never
   run their own probes or keep their own price lists. Active blocks are not
   re-probed here; the periodic retest (rule 7) handles them.
9. Probes use only synthetic inputs under the existing account and data
   controls, each pinned to one endpoint. Record the exact provider, model,
   scope, price, correctness against the fixture, latency and failure in the
   rule's notes and evidence. Consistent passes become `validated`; a
   repeatable incompatibility becomes `block` in its affected scope;
   inconclusive results stay unlisted. Decisions are written to the registry,
   so they reach every app using that model and scope. A run that writes rules
   records the prices again, so a newly written row is priced in the same run.

To produce the candidate list, run `node scripts/plan-ai-provider-trials.mjs
MODEL SCOPE BASELINE INPUT_TOKENS OUTPUT_TOKENS [IMAGE_COUNT] < rules.json`
using a verified registry snapshot containing the full rule list. Choose token
and image counts from the representative workload. The planner uses OpenRouter's
live per-endpoint catalog and does not modify the registry.

Read access: `authenticated`, `service_role`, `ai_readonly_reader`, `designflow_prod_backend_runtime`
(other logins get a grant when they adopt). Nobody but `service_role` writes the tables directly.

Item Master reads exactly `model_id`, `provider_slug`, `task_scope`, `status`,
`request_tips`, `price_prompt`, `price_completion`, `price_checked_at` with
`designflow_prod_item_master_runtime` (the price fields serve rule 3, #7499). The role also
executes the report function. Its login does not receive the broader app
settings function, provider keys, notes, or observation reads. See #7294.

Monitor follows Item Master's eight-field routing contract. Its runtime reads
the rule rows directly from `core.ai_provider_registry`. The effective view's
seven-day observation rollup is for policy evaluation. Runtime routing consumes
the policy decisions recorded in `status` and `request_tips`.

ai-devops reads policy through `ai_readonly_reader` and sends observations to
the authenticated Monitor endpoint. Monitor holds both database runtime
identities. Each reporting function fixes the app and text scope. It stores
an HTTP status from 100 to 599 as `http=NNN`, stores SQL NULL for any other
detail, and records an HTTP 4xx or 5xx passed with outcome `ok` as
`http_error`. See #7464 and #7468.

The atomic migration for #7464 activates the two pre-existing dormant
sign-ins together using separate, protected preview and production
credentials. The executor sends SCRAM verifiers to PostgreSQL, checks the
stored verifiers inside the transaction, and verifies both sign-ins before
it emits the apply receipt. It refuses either role with an existing login,
password, role membership or broader role attributes. Store the production
credentials only in Monitor's protected server configuration and deployment
credential stores. Both roles are trusted in-house service identities under the
[direct-login rule](security/pg-net-direct-login-rule.md).
