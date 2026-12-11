---
summary: "2026-12-08 bake-off of six owner-named decision models on PopDAM ERP product-category sorting: Liquid D1.3 Ultra is primary, SubQ Snap 1.3 is the backup."
kind: decision
status: current
read-when: changing ERP product-category sorting models, admin_config.AI_TASK_MODELS.erp_classification_batch*, or comparing decision models
---

# Decision — ERP product-category sorting runs on Liquid D1.3 Ultra, SubQ Snap 1.3 as backup

**Date:** 2026-12-08, bench run 3:55–4:05 PM EST. Method follows Oracle's 189-call benchmark
(`theoracle/docs/decisions/2026-12-01-consolidate-d13-ultra-retire-scaledown.md`).

## Candidates (exactly the six Albert named)

| Named | Exact ID / endpoint found | Status |
|---|---|---|
| Gemini Decision 1 | `google/gemini-decision-1` (served as `-20261111`), OpenRouter `/api/alpha/decisions` | tested |
| Liquid D1.2 Ultra | `liquid/d1.2-ultra` (`-20261116`), OpenRouter decisions | tested |
| Liquid D1.3 Ultra | `liquid/d1.3-ultra` (`-20261130`), OpenRouter decisions | tested |
| SubQ Snap 1.3 | `subq-snap-1.3`, `POST https://api.subq.ai/v1/systemone` (listed by `api.subq.ai/v1/models`) | tested |
| ScaleDown classify | `classify` (`openrouter.slug scaledown/classify`), `POST https://api.scaledown.xyz/classify`; not served by OpenRouter decisions ("does not exist") | tested |
| Bison 21B | **does not exist.** The only Bison decision model is `baseten/bison-1` (`-20261120`, described as 31B, built on Gemma 4 31B). `bison-21b` under `baseten/`, `bison/`, `ai2/` and bare all return "Model … does not exist". | not tested (no substitution) |

Some OpenRouter keys have a guardrail that blocks `liquid/d1.2-ultra`, `google/gemini-decision-1` and
`baseten/bison-1`; the bench used a key without that guardrail.

## Data (frozen, same items for every model)

- **Set A, human truth:** all 87 `product_category_predictions` rows with `status='approved'` (a person checked the category).
- **Set B, all categories:** 99 `auto_applied` rows with confidence ≥ 0.95, up to 25 per category (Clock 25, Storage 25, Wall 25, Workspace 14, Garden 6, Tabletop 3, Floor 1). Labels are production answers, not human-checked.
- Each item sent once, one at a time, with the same category rubric (owner rulings folded in); no past-decision examples.

## Results

| Model | Set A (87) | Set B (99) | Total (186) | p50 ms | p95 ms | Errors | Cost / 1,000 items |
|---|---|---|---|---|---|---|---|
| **Liquid D1.3 Ultra** | 83 | 98 | **181 (97.3%)** | 185–199 | 252–410 | 0 | $0.0135 |
| Gemini Decision 1 | 83 | 98 | 181 (97.3%) | 247–269 | 377–426 | 0 | $0.0375 |
| **SubQ Snap 1.3** | 83 | 97 | 180 (96.8%) | 121–125 | 146–223 | 0 | $0.015 |
| Liquid D1.2 Ultra | 83 | 97 | 180 (96.8%) | 170–172 | 264–279 | 0 | $0.0135 |
| ScaleDown classify | 82 | 96 | 178 (95.7%) | 211–315 | 2,501–7,437 | 0 | $0.037 |

Cost: OpenRouter `usage.cost`; SubQ input tokens × $0.04/1M; ScaleDown input tokens × $0.05/1M.
Common misses: stringed lights (human: Wall), advent calendar (human: Tabletop).

## Ruling

- **Primary: `liquid/d1.3-ultra`.** Ties Gemini Decision 1 for best accuracy at about a third of the cost and lower latency.
- **Backup: `subq-direct/subq-snap-1.3`.** One item behind (not a meaningful gap), fastest, and on a separate provider, so sorting keeps working when OpenRouter fails. Gemini Decision 1 was the other option; it shares OpenRouter and costs 2.8×.
- Owner rulings (`ownerRulingCategory`) still override the model's answer.

## Wiring

- `apps/worker/src/decisions.ts` calls both decision routes; `handlers/erp.ts` sorts per item when
  `AI_TASK_MODELS.erp_classification_batch` is a decision model, falling back to
  `erp_classification_batch_fallback`. Defaults when blank: `liquid/d1.3-ultra` and
  `subq-direct/subq-snap-1.3` (replacing the old blank → `anthropic/claude-3.5-haiku` path for sorting).
- Live proof: primary 2026-12-08 4:42 PM EST; backup 2026-12-09 5:10 PM EST (#1909), one real item
  sorted through `sortItemWithDecisionModels` with the primary blocked in-process only, stored row
  naming `subq-direct/subq-snap-1.3`. That step is the way to re-prove a model when the queue is empty.
- SubQ Savant batch mode still runs if `erp_classification_batch` is set to `subq-direct/subq-savant-*`.
- Savant was not in this bake-off: its prompt carries every past decision, including the Set A items, so it cannot be scored fairly on them.
