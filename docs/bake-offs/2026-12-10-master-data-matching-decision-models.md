---
summary: "2026-12-10 evening bake-off of three owner-named decision models for Master Data match suggestions: Liquid D1.3 Ultra replaces Jev."
kind: decision
status: current
read-when: changing the Master Data (Styles page) match-suggestion model, or comparing decision models on matching
---

# Master Data matching: Liquid D1.3 Ultra replaces Jev

**Date:** 2026-12-10, run 7:05–7:12 PM EST. Albert named the three models: SubQ Snap 1.3,
ScaleDown classify, and D1.3 Ultra. Round 2 of the
[December 10 match-ranking bake-off](2026-12-10-master-data-match-ranking-bakeoff.md).

## Question

On the Master Data (Styles) review panel, which model should suggest the master record
(customer, licensor, designer, factory) for a messy legacy spreadsheet value?

## Sample and scoring (same as December 10)

- Same frozen 88-case sample, with one ambiguous case excluded as before: 78 with a correct
  candidate and 10 where no candidate is right. Each case was run twice.
- Same instructions, candidates, and `no_match` option as production.
- A suggestion is shown when the chosen candidate's probability is at least 0.6 and the
  confidence is at least 0.7 (the production rule). "Right shown" counts correct
  suggestions out of all 156 positive rankings. "Wrong shown" counts suggestions of the
  wrong record. For the decision models, this harness used the chosen option's
  probability for both checks.

## Results (176 rankings per model)

| Model and route | Right shown | Wrong shown | Raw accuracy | Stable across runs | p50 / p95 ms | USD per 1,000 |
|---|---:|---:|---:|---:|---|---:|
| **OpenRouter Decisions `liquid/d1.3-ultra`** | **96.2%** | 0 | 98.9% | 100% | 184 / 296 | 0.004 |
| ScaleDown `/classify` | 94.2% | 0 | 96.0% | 98.9% | 216 / 3,122 | about 0.005 (not reported) |
| SubQ `/v1/systemone` `subq-snap-1.3` | 80.8% | 0 | 88.6% | 100% | 103 / 222 | 0.006 |
| Reference from December 10: OpenAI `gpt-6-luna` low | 90.4% | 0 | 91.5% | 98.9% | 1,725 / 8,038 | 0.038 |
| Reference from December 10: Jev `typesafe/jev-1.13` | 39.1% | 0 | 89.8% | 98.9% | 79 / 148 | 0.016 |

- None of the models suggested a wrong record. None of them suggested anything for the 10
  cases with no correct candidate. There were no errors.
- SubQ Snap missed 2 of the 20 cases that had several plausible candidates. D1.3 Ultra
  handled all 20.
- Threshold sweep for D1.3 Ultra: it showed 98.7% right at probability 0.5 and 89.7% right
  at 0.8, with no wrong suggestions at any threshold tested.
- ScaleDown `/classify` needs `labels[].rubric`, not `description`. It does not report usage.

## Decision

- **Use `liquid/d1.3-ultra`.** It is the most accurate, fully stable, fast enough for the
  5-second interactive timeout, and the cheapest. It uses the same OpenRouter Decisions API
  and answer shape as Jev, so only the model id changed. It also accepts Jev's
  `provider: { zdr: true, data_collection: "deny" }` routing. This supersedes the
  December 10 recommendation of GPT-6 Luna, which would have needed a new handler and a
  longer timeout.
- ScaleDown `/classify` is a viable backup if one is ever needed. No backup is wired today.

## Evidence archive

`Dropbox/ai/bake-offs/popdam3/2026-12-11-master-data-decision-models.zip` (migrated from 1Password `vibe_coding` document `6xancuj37p4sod2c4zu4jelxte` on 2026-12-21). The 13-file zip has a SHA-256 starting
`56998a27439b323d`. It holds the harness, the sample, raw results from both runs, and the
scores. Integrity and digest were verified. The sample holds business names only: no
artwork, signed links, or keys.
