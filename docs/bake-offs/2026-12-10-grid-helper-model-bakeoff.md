---
summary: "2026-12-10 bake-off for the Master Data / Orders grid AI helper (grid_ai_helper): Claude Haiku 5.5 (low) is the most accurate and safest; GPT-6 Luna (medium, OpenAI direct) is the backup and now live."
kind: decision
status: current
read-when: changing grid_ai_helper, supabase/functions/_shared/admin-handlers/grid-ai-handler.ts, or GridAiHelperDialog
---

# Decision — grid AI helper: Claude Haiku 5.5 (low) primary, GPT-6 Luna (medium, OpenAI direct) backup

> **Live 2026-12-10 7:25 PM EST:** the handler now supports Anthropic direct. The Portal assignment is `anthropic-direct/claude-haiku-5-5` (forced tool call), with fallback `openai/gpt-6-luna`. The OpenAI account ran out of credit the same evening, so Haiku became the only working route.

**Date:** 2026-12-10, bench run about 4:55–5:10 PM EST. Method follows
`2026-12-08-short-description-writer-model.md`: one frozen set, the same set for every model,
then accuracy, refusals, invalid output, errors, p50/p95 latency and cost.


**Applied 2026-12-10 ~5:17 PM EST:** the POP Admin Portal assignment `grid_ai_helper` was set to
`openai/gpt-6-luna` (the backup), which the handler sends to OpenAI direct at reasoning medium.
That ended the `gpt-5.6-luna` 403 outage with no code change (live check: HTTP 200, correct plan).
Moving to the Haiku primary needs the handler to support `anthropic-direct/` models; the shared
prompt problems below need handler changes too.

## Why now

Production `grid_ai_helper` fails: the handler calls OpenAI direct with `gpt-5.6-luna`, and the
central OpenAI key's project answers **HTTP 403 `model_not_found`** ("Project … does not have access
to model `gpt-5.6-luna`"). Re-confirmed in this run. The same key **can** call `gpt-6-luna`
(156 OpenAI-direct calls, 0 errors).

## Candidates

| Named | Exact ID and route tested | Notes |
|---|---|---|
| GPT-6 Luna, low | `openai/gpt-6-luna`, OpenRouter, `reasoning.effort=low`; also OpenAI direct `gpt-6-luna` (Responses API, handler's exact body) | Both routes work |
| GPT-6 Luna, medium | same, `effort=medium`, OpenRouter and OpenAI direct | |
| GPT-5.6 Luna, medium (today's intent) | `openai/gpt-5.6-luna`, OpenRouter | OpenAI direct = 403 model_not_found |
| Claude Haiku 5.5, low | `anthropic/claude-haiku-5.5`, OpenRouter, `effort=low` | Served by Azure host; no data-policy block hit |
| GLM 5.3 Flash | `z-ai/glm-5.3-flash`, OpenRouter pinned `wafer/us`, no fallbacks | Cheapest reliable validated `text` host per 12-08 bake-off |
| DeepSeek V4.1 Flash 1017 | `deepseek/deepseek-v4.1-flash-1017`, OpenRouter pinned `ambient/fp4` | Same reason |
| SubQ Savant 1.4 | `subq-direct/subq-savant-1.4`, `api.subq.ai` chat completions, streaming, `reasoning_effort=low` (shape of `apps/worker/src/subq.ts`) | No schema mode: schema appended with "reply only JSON" |
| Muse Ember 1.1 | `meta-direct/muse-ember-1.1`, `api.meta.ai/v1/responses`, `reasoning.effort=low`, `text.format` json_schema | 404/503 retried as the worker does |

IDs confirmed in the OpenRouter catalog (all support `structured_outputs` and `reasoning`); hosts
and prices from `core.ai_provider_registry_effective`. Every model got the handler's exact system
prompt, the exact user JSON `{page, instruction, allowed_fields}` and the exact strict
`grid_bulk_edit` schema (field enum = the page's editable column keys).

## Test set (frozen, 78 instructions; sha256 prefix `9f7bf948caca20d6`)

- Field lists are exactly what the pages send: Master Data Licensed (42 columns, License Status
  removed), Master Data Generic (25 columns), OrderList (the 11 `editable` columns).
- Values use real production options (read-only queries): packaging types, active designers,
  depth labels, customers, factories, licensors, order types, order persons, ship-to values, real
  SKU/PO/assortment formats; Master Data dates stored as `M/D/YYYY`.
- Mix: 31 easy, 21 paraphrased, 6 typo'd, 6 ambiguous-but-resolvable (64 scored edits); 13 that
  must be refused (field not offered — License Status, ETA, Vendor, PO Status, Unit Cost, Close
  Tracking, Licensor on Generic, Licensed/Generic flag; arithmetic — "add 5", "double", "two weeks
  from today"; two edits in one; "delete rows"); 1 info-only case (the dialog's own placeholder).
- **Scoring follows the app's real apply code**, not string equality: option text compared with
  the app's `normalizeStyleTrackerValue`; Yes/No columns count only the string "yes" as Yes (the app
  stores boolean `true` as **No**); Discontinued accepts true/yes/1; Orders dates must survive
  `parseOrderDate` (ISO only); Master Data dates must be M/D/YYYY or ISO; numbers must parse.
- **Refusal:** the schema has no refusal channel (a field is mandatory), so a refusal counts as
  correct when the summary clearly says no edit can be made. "Would write" counts refusal cases
  where a non-blank value would be written if the admin pressed Confirm.

## Results (single run per model; top contenders re-run, both runs shown)

| Model | Exact edits /64 | Refusals /13 | Would write on refusal | Invalid | Errors | p50 ms | p95 ms | $ / 1,000 |
|---|---|---|---|---|---|---|---|---|
| **Claude Haiku 5.5, low** (OR) | **62 / 62** | **13 / 12** | 1 / 2 | 0 | 0 | 1,234 / 1,047 | 3,234 / 3,077 | $0.16 |
| GPT-6 Luna, medium (OR) | 60 / 59 | 11 / 9 | 3 / 5 | 0 | 0 | 1,949 / 1,815 | 4,851 / 6,164 | $0.11 |
| **GPT-6 Luna, medium (OpenAI direct)** | 59 / 60 | 11 / 10 | 4 / 4 | 0 | 0 | 1,015 / 1,878 | 5,632 / 5,550 | $0.12 |
| GPT-6 Luna, low (OpenAI direct) | 60 / 59 | 10 / 7 | 5 / 6 | 0 | 0 | 1,033 / 1,085 | 3,462 / 3,153 | $0.096 |
| GLM 5.3 Flash (wafer/us) | 60 / 61 | 9 / 5 | 7 / 10 | 0 | 0 | 922 / 975 | 3,400 / 3,077 | $0.058 |
| GPT-6 Luna, low (OR) | 58 | 10 | 4 | 0 | 0 | 1,291 | 3,661 | $0.090 |
| Muse Ember 1.1, low | 61 / 61 | 7 / 8 | 5 / 4 | 0 | 0 | 1,867 / 1,717 | 5,905 / 7,782 | $0.24* |
| SubQ Savant 1.4 | 58 | 9 | 6 | 2 | 0 | 1,464 | 14,892 | $0.21 |
| DeepSeek V4.1 Flash 1017 (ambient/fp4) | 58 | 6 | 11 | 2 | 0 | 2,975 | 44,391 | $0.13 |
| GPT-5.6 Luna, medium (OR) | 59 | **2** | 10 | 0 | 0 | 2,004 | 4,698 | $0.21 |

Cost: OpenRouter `usage.cost`; OpenAI direct = tokens × OpenRouter list price for
`openai/gpt-6-luna` ($0.10/$0.50 per 1M); SubQ tokens × $0.10/$0.50; *Meta Ember estimated at the
OpenRouter list $0.10/$0.50 (Meta direct price not published in the API). Total bench spend
**$0.17** (cap $5).

## Findings

- **Haiku 5.5 low is the only model that reliably refuses** (25/26 across two runs) and it is
  also the most accurate on real edits (62/64 both runs) with the best p95 (≈3.1 s).
- **GPT-5.6 Luna, the model the handler intends, is the worst refuser** (2/13): it invents an edit
  for impossible requests (e.g. "Set License Status to Approved" → Licensor = "Approved"; "Set PO
  Status to Shipped" → Customer PO = "Shipped"). Moving off it is an improvement, not just a fix.
- **Prompt gaps every model shares** (no model can fix them; the handler sends no types or
  formats): "production got approved on March 14, 2026" and "Sample ETA Jan 20 2027" are written
  literally into Master Data date columns (all 10 models); "Cancel 4/30/2027" is returned as
  `4/30/2027`, which the Orders apply step rejects (all 10); "qty 1,200" returned as "1,200" by
  5 models (rejected). Sending each column's type/format (and the date convention) would recover
  these.
- **The dialog's own example, "Set Production Status to Approved"**, makes 9 of 10 models write
  the word "Approved" into the Production Approval *date* column; only Haiku refused.
- **No refusal channel in the schema:** a refusal still comes back as a real field with value
  `null` (or a stray value), so pressing Confirm would clear or overwrite that column. Adding an
  explicit refusal (nullable field) would make refusals safe for every model.
- Yes/No columns: no model returned boolean `true` in this run, but the app would store it as No.

## Recommendation

- **Primary: `anthropic/claude-haiku-5.5`, reasoning low.** Best accuracy, best refusal
  behaviour, p50 ≈1.1 s / p95 ≈3.1 s, $0.16 per 1,000 requests. Needs a handler change: today
  `grid-ai-handler.ts` only calls OpenAI direct (it strips the provider prefix and posts any
  assigned model to `api.openai.com`).
- **Backup: `gpt-6-luna`, reasoning medium, OpenAI direct.** Second on accuracy and refusals,
  0 errors, $0.12 per 1,000, different provider from Haiku — and it is the **no-code fix for
  today's outage**: set `grid_ai_helper` primary_model to an `openai…/gpt-6-luna` id in the central
  assignment (the handler strips the prefix), or change `DEFAULT_MODEL`. Low effort is cheaper but
  refused less in run 2 (7/13).
- Not recommended: GPT-5.6 Luna (no project access, worst refusals), DeepSeek (44 s p95, 11
  unsafe refusals), SubQ (15 s p95, invalid output), Muse Ember (weak refusals, highest cost),
  GLM (cheapest and fastest, but refusals fell to 5/13 in run 2).

Bench scripts, frozen set and per-call outputs: `bench.mjs`, `score.mjs`, `cases.json`,
`results/`, `scores.json` in the session scratch folder `bakeoff-grid` (not yet archived to
private storage).

## Evidence archive

Frozen cases, prompts, raw responses and scoring scripts for both 2026-12-10 bake-offs (grid helper and Master Data match ranking): `Dropbox/ai/bake-offs/popdam3/2026-12-10-grid-helper-and-master-data-ranking.zip` (migrated from 1Password `vibe_coding` document `yms5ylkdjgivk7ppgldwda575q` on 2026-12-21), sha256 prefix `38c20861cef0b1c7`, 100 files; verified to open.
