---
summary: "Contract for the company-wide OpenRouter provider registry every POP app must read and obey."
kind: living
status: current
read-when: an app calls OpenRouter, or you want to allow, block or prefer an OpenRouter provider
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
| `core.upsert_ai_provider_rule(...)` | Write or replace a rule (service_role) |
| `core.report_ai_provider_observation(...)` | Append one outcome (service_role, DesignFlow backend runtime) |

Columns: `model_id` (OpenRouter model, e.g. `z-ai/glm-5.3-flash`),
`provider_slug` (OpenRouter endpoint tag, e.g. `relace/fp4`, or a family
wildcard `sail-research/*`), `task_scope` (`vision_tagging`,
`structured_vision_tagging`, `text`, or `*`), `status` (`allow` | `block` |
`prefer`), capability facts (`image_input`, `json_schema`, `json_object`,
`tools`, `max_output`; null = unknown), `request_tips` jsonb
(`image_as_base64`, `no_strict_schema`, `max_tokens_cap`, ...), `notes`,
`evidence_url`, `reporting_app`, `observed_at`.

## Rules apps must follow

1. Load the rules for your model at start-up and refresh at least hourly
   (`select * from core.ai_provider_registry_effective where model_id = $1`).
   If the read fails, keep the last good copy; never call with no rules
   loaded if a copy was ever loaded.
2. A rule matches when its task is your task or `*`, and its slug equals the
   provider or is a `family/*` wildcard covering it. Most specific wins:
   exact slug over wildcard, exact task over `*`. Note a task such as
   `structured_vision_tagging` also counts as vision work: apps doing
   structured vision tagging must apply both `vision_tagging` and
   `structured_vision_tagging` rules.
3. Send matched `block` slugs in OpenRouter `provider.ignore`; send `prefer`
   slugs first in `provider.order` (with `allow_fallbacks: true` unless the app
   has a reason not to). `allow` is informational (known good).
4. Honour `request_tips` for the matched provider.
5. Report outcomes with `core.report_ai_provider_observation` (at least
   failures; `ok` too if cheap). `detail` is at most 500 characters and must
   never contain licensed character/property names, prompts, images or secrets.
6. Changing a rule (new block, unblock, prefer) is ordinary data, not a schema
   change: call `core.upsert_ai_provider_rule` with an evidence link.

Read access: `authenticated`, `service_role`, `ai_readonly_reader`, `designflow_prod_backend_runtime`
(other logins get a grant when they adopt). Nobody but `service_role` writes the tables directly.
