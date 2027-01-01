---
summary: "PopSG pre-deploy N=100: Ember led GLM on blind score (3.58/3.36), Character F1 (76.3%/73.7%), and p50 (7.1s/9.7s). Albert's Phase 2 decision is pending."
kind: proof
status: current
read-when: choosing or evaluating the PopSG vision tagging model (AI_TAG_POPSG_RUN), reviewing plan_popsg_prompt_alignment.md Phase 2 Step 7, or tuning Option B2 residual motif allowlists
---

# PopSG prompt alignment benchmark (2026-12-31)

## Question and candidates

Albert requested a fair comparison of the incumbent GLM 5.3 Flash and Muse Ember 1.1 under the same instructions. Phase 1 Step 5 tested both with the compiled branch worker. The completion gate required 100 usable inferences per model and 100 valid paired reviews per judge. Both thresholds passed. The request guard recorded 125 REST reads, four read-only runtime calls, and zero database writes.

## Sample and truth source

This run reused all 100 frozen thumbnails, candidate lists, and inputs from [Task 2 of the 2026-12-09 evaluation](2026-12-09-muse-ember-1-1-evaluation.md#1-benchmark-summary-960-frozen-items-1920-blind-evaluations), with no sample exclusions. The aligned worker used a dedicated PopSG prompt, omitted folder metadata, instructed models to use filenames for format hints, accepted `asset_tags` and catalog `character_ids`, and applied Option B2. B2 blocks Licensor, Property, and multiword Character matches in visual tags and preserves approved exact visual tags for single-word Character collisions.

The frozen `character_labels.json` reference has 100 items. The 56 empty catalogs had empty reference sets. `claude-opus-5-5` via Straitly and `gemini-4-neon` via Google independently reviewed the 44 non-empty catalogs, with 32 exact agreements and 12 adjudicated cases. The final reference has 25 items with at least one Character and 75 with none. Character scores compare IDs to these sets. Separately, Opus 5.5 medium via Straitly and Gemini 4 Neon via Google each scored 100 paired outputs on a five-point scale with independently shuffled candidate order. The combined score weights both judges equally.

## Model routes

- `z-ai/glm-5.3-flash` via OpenRouter chat completions (`https://openrouter.ai/api/v1/chat/completions`), with multiple observed hosts.
- `meta-direct/muse-ember-1.1` via the Meta Direct Responses API (`https://api.meta.ai/v1/responses`). The primary key returned HTTP 402 during the pilot and the configured second key served the benchmark. The [Meta refusal rule](../decisions/2026-12-24-image-tagging-order-when-meta-refuses.md#popsg-follows-the-same-order) covers the PopSG route.

## Results

| Metric | GLM 5.3 Flash | Muse Ember 1.1 |
|---|---:|---:|
| 2026-12-09 combined blind judge score → aligned | 3.095 → 3.360 | 2.105 → 3.580 |
| 2026-12-09 raw Licensor or Property match files → aligned | 45/100 → 5/100 (−40 pp) | 94/100 → 7/100 (−87 pp) |
| 2026-12-09 p50 latency → aligned | 24.5 s → 9.724 s | 5.8 s → 7.073 s |
| Schema pass after any repair, usable files | 100.00%, 100/100 | 100.00%, 100/100 |
| Inference errors / zero usable tags after B2 | 0 / 0 | 0 / 0 |
| Raw matched tags, Licensor or Property / multiword Character / single-word Character / union | 6 / 2 / 363 / 365 | 8 / 1 / 339 / 341 |
| Saved visual tags matching a Licensor, Property, or multiword Character after B2 | 0 | 0 |
| B2 allowlist preserved tags / files | 271 / 95 of 100 | 251 / 97 of 100 |
| Saved tags per file, mean / median / min / max | 14.11 / 14 / 6 / 19 | 13.32 / 13 / 8 / 18 |
| Saved visual tags per file, mean / median / min / max | 13.77 / 14 / 6 / 18 | 13.01 / 13 / 8 / 17 |
| Latency p50 / p95, milliseconds | 9,724 / 21,994 | 7,073 / 10,933 |
| Mean input / output tokens | 4,799 / 1,702 | 5,807 / 2,847 |
| Reference price per million input / output tokens | $0.075 / $0.25 | $0.07 / $0.35 |
| Reference cost per 1,000 files | $0.786 ($0.79 rounded) | $1.403 ($1.40 rounded) |
| Opus 5.5 medium score (win / loss / tie) | 3.630 (37% / 54% / 9%) | 3.820 (54% / 37% / 9%) |
| Gemini 4 Neon score (win / loss / tie) | 3.090 (20% / 44% / 36%) | 3.340 (44% / 20% / 36%) |
| Combined score, 200/200 reviews (win / loss / tie) | 3.360 (28.5% / 49.0% / 22.5%) | 3.580 (49.0% / 28.5% / 22.5%) |

Raw name matches use normalized whole words. Categories overlap and include coincidental generic terms. Cost estimates use reported tokens for accepted responses and exclude judge calls. One aligned run per model was scored, so repeat-run stability is unmeasured.

| Character ID comparison | GLM 5.3 Flash | Muse Ember 1.1 |
|---|---:|---:|
| All 100, true positives / false positives / false negatives | 28 / 7 / 13 | 29 / 6 / 12 |
| All 100, precision / recall / F1 / exact set | 80.00% / 68.29% / 73.68% / 87.00% | 82.86% / 70.73% / 76.32% / 91.00% |
| 44 non-empty catalogs, exact set | 70.45% | 79.55% |
| 25 Character-present, precision / recall / F1 / exact set | 87.50% / 68.29% / 76.71% / 60.00% | 90.62% / 70.73% / 79.45% / 68.00% |
| 75 with no Character, false-positive IDs / affected files | 3 / 3 | 3 / 1 |

## Residual motif loss

- GLM dropped 86 single-word collisions across 59 files. The review classified 85 as generic, zero as proprietary, and one as ambiguous. Examples include hat (10), star (4), flower (4), claws (3), belt (2), and fire (2).
- Ember dropped 81 single-word collisions across 57 files. The review classified 80 as generic, zero as proprietary, and one as ambiguous. Examples include hat (9), star (5), flower (4), mouse (3), dragon (2), and claws (2).

The dropped generic uses include visual descriptors, colors, and layout terms. The counts identify candidates for testing changes to the exact-tag allowlist against the same leak and search checks.

## Pending decision

Muse Ember 1.1 led on both judges' scores, Character F1, and p50/p95 latency. GLM had fewer raw Licensor or Property matches and lower reference cost. Albert's [Phase 2 Step 7](../../plan_popsg_prompt_alignment.md#phase-2--gated-model-decision--optional-re-tag-only-after-phase-1-step-6) decision covers any model switch and rule-version bump. Phase 1 uses `vision-v2`. Any approved rollout follows the PopSG Search test set and bounded sample in Step 8, with model choices managed in the [POP Admin Portal](../decisions/2026-12-24-models-only-in-central-admin.md).

## Evidence archive

| Private Dropbox path | Entries | SHA-256 prefix | SHA-256 |
|---|---:|---|---|
| `Dropbox/ai/bake-offs/popdam3/2026-12-31-popsg-prompt-alignment-task2-bundle.zip` | 106 | `b3c7f7553380e66d` | `b3c7f7553380e66d5f78d3cf03ffbe9cb03757432468701be6607c57b946c78e` |
| `Dropbox/ai/bake-offs/popdam3/2026-12-31-popsg-prompt-alignment-step5.zip` | 19 | `d94d2df6057c7c9d` | `d94d2df6057c7c9dcb9042e9da66d506a90e78e3e0bd3ed50ad53450ee62ef19` |

Both ZIPs passed integrity and digest checks. The Task 2 bundle contains the frozen inputs. The Step 5 archive contains the benchmark harness, raw outputs, and scores. Component digests follow.

- `dataset.json` (100 items) — `f75c734ed712ac0a8fb4894724f54e9a44a8f486973d96a1dafae6a5531cf354`
- `checksums.sha256.json` (100 images) — `81585327954a4a199ec2629d5ed830b92a5302aaa0fbcc6013a0c403d81b73e8`
- `character_labels.json` (100 items) — `87ad55caf1e9ac4b7c721ec42f743fce643d4d34eb1b27a4d664b0417a5e8120`
- Compiled worker inventory — `c073e64d1649614f0183ffa2a782afa773530ecfee23ce2cbbe4eef551e3abb2`
