---
summary: "2026-12-10 bake-off of seven models for Master Data match ranking (rank-master-data-match-candidates): GPT-6 Luna (low) recommended primary, SubQ Savant 1.4 backup; Jev is accurate but suggests on only 39% of matchable values."
kind: decision
status: superseded
read-when: changing rank-master-data-match-candidates (master-data-jev-handler.ts), the Master Data review panel suggestion, or comparing models for entity matching
---

# Decision — Master Data match ranking: GPT-6 Luna (low) primary, SubQ Savant 1.4 backup

> **Superseded** by round 2 the same evening: [Liquid D1.3 Ultra replaces Jev](../bake-offs/2026-12-10-master-data-matching-decision-models.md).

**Date:** 2026-12-10, bench runs about 4:30–5:20 PM EST. Method follows
`2026-12-08-short-description-writer-model.md`: frozen cases, the same cases for every model, then
accuracy, wrong suggestions, p50/p95 latency, errors and cost.

## Question

The Master Data review panel (`/styles`) shows a raw style-tracker value plus up to 8 candidate
master records and asks a model to pick one or `no_match`. Today that is Jev
(`typesafe/jev-1.13`, OpenRouter Decisions API). The panel shows "Jev suggests" only when
confidence ≥ 0.7 and the chosen candidate's probability ≥ 0.6. Which model gives the most correct
suggestions, with the fewest confident wrong ones, reliably and cheaply?

## Candidates

| Named | Exact ID and route tested | Notes |
|---|---|---|
| Jev 1.13 (current) | `typesafe/jev-1.13-20260917`, OpenRouter `/api/alpha/decisions`, `zdr:true`, `data_collection:deny` | Same request as the handler. `typesafe/jev-1.13` resolves to this dated ID. |
| GPT-6 Luna, reasoning low | `openai/gpt-6-luna`, OpenRouter, `reasoning.effort=low` | Served by OpenAI. |
| Claude Haiku 5.5, reasoning low | `anthropic/claude-haiku-5.5`, OpenRouter, `reasoning.effort=low` | |
| GLM 5.3 Flash | `z-ai/glm-5.3-flash`, OpenRouter pinned to `wafer/us`, no fallbacks | Validated `text` host; the cheapest reliable one in the Dec 8 run. |
| DeepSeek V4.1 Flash 1017 | `deepseek/deepseek-v4.1-flash-1017`, OpenRouter pinned to `ambient/fp4`, no fallbacks | Validated `text` host; `sail-research/fp4` rate-limited in the Dec 8 run. |
| SubQ Savant 1.4 | `subq-direct/subq-savant-1.4` → `api.subq.ai/v1/chat/completions`, `reasoning_effort=low`, streamed | Same call as `apps/worker/src/subq.ts`. |
| Muse Ember 1.1 | `meta-direct/muse-ember-1.1` → `api.meta.ai/v1/responses`, `reasoning.effort=low` | Same route as `meta-model-api.ts`. |

IDs confirmed in the OpenRouter catalog; hosts from `core.ai_provider_registry_effective`. All OpenRouter
chat calls sent `data_collection:deny`.

## Data

**Label source.** Only 4 human decisions exist in `plm.style_tracker_value_resolution` (the table the
panel's Approve writes to, via `upsert_style_tracker_value_resolution`). So labels came from every
human-decided "this name is that master record" link in the database:

- `core.customer_alias` (owner-ruled ColdLion merges, manual and PopDAM aliases), 136 rows;
- `core.licensor_alias` with `approval_status='owner_approved'`, 11 rows;
- `core.factory_alias` (merges), 8 rows;
- `plm.style_tracker_value_resolution` canonical decisions, 4 rows;
- tracker licensor text versus the licensor a person chose on the linked DesignFlow item
  (`plm.item.licensor_id`), kept only when ≥ 2 rows agree ≥ 90%.

Dropped: 20 values that already equal the record's own name (they never reach the review list), 1
implausible DesignFlow label (a person's name recorded under a TV licensor), and 8 ambiguous labels
where a separate active record with the same name exists (for example "Homegoods" aliased to TJX while an
active "Homegoods" customer also exists; "General" aliased to Dollar General while an active "General"
exists).

**Candidates rebuilt exactly as the app does:** `search_style_tracker_link_candidates(field, raw, 8,
'fuzzy')`, then the app's `filterStyleTrackerCandidates` (0.65 cutoff, max 8); if empty, `'all'` mode
(500) through the same filter. Cases with no candidate are skipped (the app does not call the model).
Correct answer = the human record's position, or `no_match` when it is not in the list.

**No-match cases.** The app pipeline almost never lists a lookalike without the right record (only 5
such cases appeared after withholding the human-confirmed record). Another 5 came from a supplementary
"stress" rebuild without the 0.65 cutoff. A third attempt (active master names against other active
records) gave only 3 cases, all aliases, so it was not used.

**Frozen sample:** 88 cases (78 with the right record listed, 10 `no_match`). By field: 66 customer, 13
factory, 9 licensor, 0 designer (the one designer decision had no active candidate). 11 cases had
more than one candidate. Order is `md5(field || '|' || raw || '|jev-2026-12-10')`. Each model ran the
sample **twice** (176 rankings) to measure repeatability.

**Unlabeled live queue (supplementary).** The 137 real review-queue values that have candidates
(tracker values with no linked record and no resolution: 129 customer, 4 factory, 4 licensor) ran once
per model. No labels exist, so this run reports suggestion rate, consensus and two rule-based traps.

**Prompt.** Jev got the handler's exact request. Other models got the same information and nothing more:
the handler's field guidance and no-match instruction, the field, the raw value, the numbered candidate
labels and the no-match text. They were asked for `{"choice": <number or "no_match">,
"confidence": 0–1}`. For them, "suggests" means a pick with confidence ≥ 0.7 (confidence also stands in
for the 0.6 probability rule).

## Results — labeled set (88 cases × 2 runs = 176 rankings each)

| Model | Raw accuracy | Correct suggestions (of 156) | Wrong suggestions | No-match kept quiet | Errors | Same answer both runs | p50 ms | p95 ms | > 5 s | Cost / 1,000 |
|---|---|---|---|---|---|---|---|---|---|---|
| **GPT-6 Luna, low** | 91.5% | **141 (90.4%)** | **0** | 20/20 | 0 | 98.9% | 1,725 | 8,038 | 15 | $0.038 |
| DeepSeek V4.1 Flash 1017 (ambient/fp4) | 90.3% | 139 (89.1%) | 0 | 20/20 | 0 | 98.9% | 1,073 | 4,454 | 5 | $0.031 |
| **SubQ Savant 1.4** | **94.9%** | 134 (85.9%) | 0 | 20/20 | 0 | 90.9% | 976 | 5,917 | 12 | $0.063 |
| Muse Ember 1.1 | 89.8% | 128 (82.1%) | 0 | 20/20 | 0 | 93.2% | 1,780 | 4,400 | 5 | $0.174 (est.) |
| GLM 5.3 Flash (wafer/us) | 86.9% | 127 (81.4%) | 0 | 20/20 | 0 | 92.0% | 900 | 3,617 | 4 | $0.053 |
| Claude Haiku 5.5, low | 88.1% | 119 (76.3%) | 0 | 20/20 | 0 | 92.0% | 561 | 2,410 | 0 | $0.063 |
| Jev 1.13 (current) | 89.8% | 61 (39.1%) | 0 | 20/20 | 0 | 98.9% | **79** | **148** | 0 | **$0.016** |

Raw accuracy counts the model's choice before the suggestion rule, including `no_match`. Every model
was 100% precise when it suggested. Most raw misses were hard owner-ruled aliases ("DC" and Warner Bros,
"NBCU" and NBC, "One Piece" and Toei), where models answered `no_match`. That is a missed suggestion,
not a wrong one.

## Results — live review queue (137 unlabeled values, 1 run)

| Model | Suggested | Picks on multi-business values (of 10, e.g. "TJX, Burlington") | Picked "General" for "Dollar General – …" (of 8) | Errors | p50 ms | p95 ms | Cost / 1,000 |
|---|---|---|---|---|---|---|---|
| GPT-6 Luna, low | 122 | 2 | 0 | 0 | 1,973 | 2,858 | $0.045 |
| SubQ Savant 1.4 | 123 | 3 | 0 | 0 | 1,261 | 5,790 | $0.073 |
| DeepSeek V4.1 Flash 1017 | 117 | 3 | 0 | **7 (HTTP 429)** | 6,641 | 30,664 | $0.034 |
| Muse Ember 1.1 | 117 | 3 | 0 | 0 | 2,352 | 4,303 | $0.213 (est.) |
| GLM 5.3 Flash | 92 | 4 | 0 | 0 | 2,309 | 7,262 | $0.095 |
| Claude Haiku 5.5, low | 60 | 2 | 0 | 0 | 1,627 | 2,639 | $0.087 |
| Jev 1.13 | 35 | 2 | 0 | 0 | 88 | 200 | $0.016 |

Suggestions the other models did not back were few (0–6 each). On inspection they were mostly
defensible, for example "Burlington - <code>" → Burlington. The questionable ones were DeepSeek's
"Sunny" → "Best Sunny" and GLM's "Ross, HomeGoods" → Homegoods.

## Costs

OpenRouter `usage.cost` per call. SubQ: tokens × $0.10/1M in and $0.50/1M out. Meta does not return or
publish a price, so Muse uses OpenRouter's `meta/muse-ember` list price ($0.10/$0.50 per 1M); reasoning
tokens make it the most expensive. **Total bake-off spend ≈ $0.16** (labeled runs $0.077, queue run
$0.077, probes under $0.01), well under the $5 cap.

## Ruling (proposed)

- **Primary: `openai/gpt-6-luna`, reasoning low.** It turns the most matchable values into correct
  suggestions (90%, against Jev's 39%), with no wrong suggestions, no errors in 313 calls, the
  steadiest answers between runs, and a cost of about $0.04 per 1,000.
- **Backup: `subq-direct/subq-savant-1.4`.** It has the best raw accuracy (94.9%), no wrong suggestions
  and no errors, and runs on a different provider, so ranking keeps working when OpenRouter or OpenAI is
  down. It is less repeatable (90.9%).
- **Not chosen:** DeepSeek scored almost as well as Luna on the labeled set but was rate-limited (429) and
  very slow on its validated host during the queue run. Jev is the fastest and cheapest and never wrong,
  but it holds back on most correct matches, so reviewers get little help. Haiku and GLM suggest less
  often, and GLM made the most picks on multi-business values. Muse costs 4–5× more and is no more
  accurate.
- **Wiring needed:** the handler only speaks the Decisions API and times out after 5 s. A chat model needs a
  chat call with the prompt above and a timeout of about 15 s (Luna p95 was 2.9–8.0 s). Keep the same
  0.7 confidence gate. All current models suggested on 2–4 of the 10 multi-business values, so a
  guard that skips the suggestion when the raw value lists several businesses would be a cheap safety net.

## Limits

- Labels come from alias and merge rulings and DesignFlow item licensors. Only 4 are panel decisions.
  Designer is untested.
- Only 10 labeled no-match cases. The live queue adds rule-based trap checks but no ground truth.
- One case set, two runs. Latency was measured from this computer, not from the edge function.

## Evidence

Frozen sample, SQL, prompt, raw responses and scoring scripts are in the session scratch folder
`bakeoff-jev` (`pool.sql`, `cand.sql`, `cand_all2.sql`, `rq.sql`, `sample_final.json`, `queue.json`,
`run.mjs`, `score2.mjs`, `scoreq.mjs`, `scoreq2.mjs`, `results_*.json`). They contain row-level business
names, so archive them privately per `docs/bake-offs/README.md` before publishing aggregates.

## Evidence archive

Frozen cases, prompts, raw responses and scoring scripts for both 2026-12-10 bake-offs (grid helper and Master Data match ranking): `Dropbox/ai/bake-offs/popdam3/2026-12-10-grid-helper-and-master-data-ranking.zip` (migrated from 1Password `vibe_coding` document `yms5ylkdjgivk7ppgldwda575q` on 2026-12-21), sha256 prefix `38c20861cef0b1c7`, 100 files; verified to open.
