---
summary: "2026-12-08 bake-off of seven owner-named models for the short product description writer: since the 2026-12-09 update Muse Ember 1.1 is primary and SubQ Savant 1.4 is the backup."
kind: decision
status: current
read-when: changing the short product description writer (shorten-item-descriptions), admin_config.AI_TASK_MODELS.item_short_description*, or comparing text models for short labels
---

# Decision — short product descriptions run on SubQ Savant 1.4, DeepSeek V4.1 Flash 1017 as backup

**Date:** 2026-12-08, bench run about 4:41–4:56 PM EST. Method follows
`2026-12-08-erp-sorting-decision-model.md`: frozen items, the same items for every model, then
quality, p50/p95 latency, errors and cost.

## Candidates (exactly the seven Albert named)

| Named | Exact ID and route tested | Notes |
|---|---|---|
| GPT-6 Luna, reasoning low | `openai/gpt-6-luna`, OpenRouter, `reasoning.effort=low` | |
| GPT-6 Luna, reasoning medium | `openai/gpt-6-luna`, OpenRouter, `reasoning.effort=medium` | |
| Claude Haiku 5.5, reasoning low | `anthropic/claude-haiku-5.5`, OpenRouter, `reasoning.effort=low` | |
| Claude Haiku 5.5, reasoning medium | `anthropic/claude-haiku-5.5`, OpenRouter, `reasoning.effort=medium` | |
| GLM 5.3 Flash | `z-ai/glm-5.3-flash`, OpenRouter pinned to `wafer/us` | Cheapest validated `text` host `relace/fp4` returned 2/60 empty answers (and rejects requests without reasoning), so `wafer/us` is the cheapest reliable one. |
| DeepSeek V4.1 Flash 1017 | `deepseek/deepseek-v4.1-flash-1017`, OpenRouter pinned to `ambient/fp4` | Cheapest validated `text` host `sail-research/fp4` rate-limited (HTTP 429) 14/60 then 2/60 calls, so `ambient/fp4` is the cheapest reliable one. |
| SubQ Savant 1.4 | `subq-direct/subq-savant-1.4` → `subq-savant-1.4`, `api.subq.ai/v1/chat/completions`, `reasoning_effort=low` | Same call as `apps/worker/src/subq.ts`. |

IDs confirmed in the OpenRouter catalog; hosts and prices from `core.ai_provider_registry_effective`.
Luna and Haiku ran through OpenRouter (same models as `openai-direct/` / `anthropic-direct/`) so cost
came back per call.

## Data

- 60 real ColdLion item descriptions from `style_groups` (`item_description_source='coldlion'`,
  length > 15), frozen by `order by md5(id || 'shortdesc-2026-12-08') limit 60`.
- **No human-written references exist** (11,454 short descriptions are `ai`, 50 blank, 0 `manual`),
  so quality is a **blind rubric**: Claude Opus 5.5 (not a candidate) saw each item's seven answers
  shuffled and unlabeled and scored each 1–5 against the writer's own rules. A failed answer scores 1.
- Every model got the worker's real prompt (`buildShortDescriptionMessages`) and the worker's
  validation (≤ 40 characters, trimmed). SubQ got a one-line "reply with only JSON" suffix because it
  has no schema mode; the shipped code sends the same suffix.

## Results (60 items each)

| Model | Mean score | Scored ≥ 4 | Errors | p50 ms | p95 ms | Cost / 1,000 items |
|---|---|---|---|---|---|---|
| **SubQ Savant 1.4** | **4.57** | 57 | 0 | 1,397 | 10,616 | $0.11 |
| **DeepSeek V4.1 Flash 1017** (ambient/fp4) | 4.55 | **58** | 0 | 4,496 | 9,329 | $0.07 |
| Claude Haiku 5.5, medium | 4.47 | 53 | 0 | 2,542 | 3,480 | $0.15 |
| GPT-6 Luna, low | 4.45 | 54 | 0 | 2,199 | 2,758 | $0.057 |
| GPT-6 Luna, medium | 4.43 | 55 | 0 | 2,486 | 2,983 | $0.068 |
| GLM 5.3 Flash (wafer/us) | 4.43 | 52 | 0 | 1,521 | 3,754 | $0.057 |
| Claude Haiku 5.5, low | 4.28 | 52 | 2 (over 40 chars) | 1,032 | 2,497 | $0.074 |

Cost: OpenRouter `usage.cost`; SubQ tokens × $0.10/1M in, $0.50/1M out.
All costs are under $0.20 per 1,000 items; the writer runs in the background (24 items per tick),
so latency matters little.

## Ruling

- **Primary: `subq-direct/subq-savant-1.4`.** Best mean score, no errors.
- **Backup: `deepseek/deepseek-v4.1-flash-1017`.** Effectively tied on quality (most answers scored
  ≥ 4), no errors, cheapest, and on a different provider (OpenRouter), so labels keep being written
  when SubQ is down.
- The score gaps between the top six are small; this is a quality-first pick between near-equals.

## Wiring

- `apps/worker/src/handlers/item-short-description.ts` now reads its own settings,
  `AI_TASK_MODELS.item_short_description` (primary) and `item_short_description_fallback` (backup),
  and tries the backup for any item the primary fails. Blank settings use DeepSeek V4.1 Flash 1017,
  replacing the old blank → `anthropic/claude-3.5-haiku` path for this writer.
- It no longer reads `text_classification`, so ERP category sorting is unchanged.
- Both models are in `admin_config.AI_MODEL_POOL` (enforced live).

Bench scripts and raw outputs: session notes folder
`side-session-notes/local_8c3e28f0-b7d9-4e5d-acde-6aca4433555f` (`bench.py`, `judge.py`,
`outputs_final.json`, `scores.json`).

## Update 2026-12-09: Muse Ember 1.1 primary, SubQ Savant 1.4 backup

Same 60 items, same prompt, blind Opus 5.5 judge: Muse Ember 1.1 (low reasoning) 4.58 mean, 57/60 at 4+, 0 errors, p50 2.5 s;
SubQ Savant 1.4 4.52 mean, 59/60 at 4+, 0 errors, p50 1.9 s. A tie on quality; Meta priced Ember below Savant, so by owner
decision `AI_TASK_MODELS.item_short_description = meta-direct/muse-ember-1.1` and
`item_short_description_fallback = subq-direct/subq-savant-1.4`. Use the Meta direct route: OpenRouter lists only the free preview,
and without reasoning Ember 1.1 failed 49/60 for bad JSON. Live proof 3:57 PM EST Dec 9: 10 shortened by Ember, 0 failed.
