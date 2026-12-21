---
summary: Eleven-model bake-off picking Marvel characters from artwork; GLM 5.3 Flash and Muse Ember 1.1 lead, and every decision model tested trails them.
kind: decision
status: superseded
read-when: choosing a model to identify licensed characters in artwork, or pre-filling Disney/Marvel submission characters
---

# Marvel character picker (2026-12-18)

> **Superseded** by [round 2](2026-12-18-all-licensor-character-picker.md), which covers all licensors, narrows the
> list by property, and includes Gemini Decision 2. The cost figures below were corrected the same day.

**Question:** can a model look at a new style's artwork and pick its Marvel characters from the list the
licensing team actually submits? Albert named the candidates: five decision models, with six LLMs for comparison.

## Result

Scored on 136 designs holding 400 characters. "Exact" means every character found and nothing extra.
Each cell shows run 1 / run 2.

| Model | Type | Exact of 136 | Characters found | Wrong picks | Errors | Same answer twice | p50 s | p95 s | USD per 1,000 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **GLM 5.3 Flash** | LLM | 122 / 123 | 96.5% / 96.5% | 13 / 11 | 0 / 0 | 112/136 | 0.8 / 0.9 | 2.9 / 2.5 | 0.14 |
| **Muse Ember 1.1** | LLM | 121 / 122 | 95.8% / 96.2% | 13 / 12 | 0 / 0 | 117/136 | 1.4 / 1.3 | 7.6 / 6.1 | 0.22-0.26 |
| DeepSeek V4.1 Flash 1214 | LLM | 110 / 110 | 85.2% / 85.8% | 23 / 16 | 3 / 4 | 110/130 | 1.8 / 1.6 | 24.9 / 19.5 | 0.29-0.32 |
| GPT-6 Luna | LLM | 108 / 111 | 87.2% / 89.2% | 21 / 18 | 0 / 0 | 107/136 | 2.7 / 2.7 | 6.1 / 6.6 | 0.15 |
| SubQ Snap 1.3 | decision | 92 / 92 | 86.5% / 86.5% | 91 / 91 | 0 / 0 | 136/136 | 0.5 / 0.7 | 0.8 / 1.1 | 0.38 est. |
| Liquid D1.3 Ultra | decision | 77 / 77 | 94.0% / 94.0% | 176 / 176 | 0 / 0 | 136/136 | 0.4 / 0.4 | 0.9 / 0.9 | 0.39 |
| Drex Max v2 | decision | 75 / 75 | 90.5% / 90.5% | 174 / 174 | 0* / 0 | 136/136 | 1.4 / 1.1 | 1.8 / 1.4 | 0.72 |
| ScaleDown classify-1 | decision | 61 / 61 | 81.8% / 83.0% | 251 / 253 | 0 / 0 | 78/136 | 14.0 / 12.6 | 22.4 / 20.2 | 2.97 |
| Gemini Decision 2 | decision | not tested | | | | | | | |
| Gemma 4 31B free | LLM | not tested | | | | | | | |
| Nemotron 3.5 Super VL free | LLM | not tested | | | | | | | |

\* Drex returned "Model busy" on 10 of 140 first-run images while the harness sent up to 36 requests at once.
Those 10 were repeated at lower load and all answered.

Exact designs by type, run 1 / run 2:

| Model | Recent styles (79) | One character (52) | Two or more (73) | None shown (11) |
|---|---:|---:|---:|---:|
| GLM 5.3 Flash | 72 / 73 | 52 / 51 | 59 / 61 | 11 / 11 |
| Muse Ember 1.1 | 75 / 73 | 52 / 52 | 58 / 59 | 11 / 11 |
| SubQ Snap 1.3 | 66 / 66 | 49 / 49 | 33 / 33 | 10 / 10 |
| Liquid D1.3 Ultra | 60 / 60 | 42 / 42 | 26 / 26 | 9 / 9 |

**Decision models with a tuned cutoff.** The table uses a 50% yes cutoff. Choosing the cutoff on four fifths
of the designs and scoring the rest raised exact answers to 97 (SubQ), 96 (Drex), 93 (Liquid) and 63-67
(ScaleDown). All stay well below GLM and Muse.

**Two readers.** GLM and Muse gave the same answer on 108 of 136 designs in each run. That shared answer was
exactly right on 107 and 108 of them. On recent styles they agreed on 68 and 67 of 79, and were right on 67 and 67.

## Decision

- **Recommended:** GLM 5.3 Flash and Muse Ember 1.1 as two readers. Fill the characters when they agree and
  send the rest to a person. The one-design gap between them is not meaningful. GLM is cheaper and faster.
- **Not recommended for this task:** the four decision models tested.
- **Nothing in production changed.** Adoption needs the picker wired into tagging and the licensing team's
  character list stored as the candidate list.

## Not tested

- `google/gemini-decision-2`: blocked by the OpenRouter model guardrail on both keys tried (404, `model-ignored-by-guardrail`). The `~google/gemini-decision-latest` alias fails the same way. The guardrail was not changed.
- `google/gemma-4-31b-it:free`: every call tried returned 429, rate-limited in the provider's shared free pool.
- `nvidia/nemotron-3.5-super-vl:free`: every call tried returned 503, "content safety screening is temporarily unavailable".
- The guardrail also blocks the paid routes of the last two. No other model was substituted.

The free-model run was stopped after two designs each had failed eight tries, plus two separate connection tests.

## Method

- **Sample:** 140 designs with PopDAM pictures. 80 are Marvel styles created since 2026-09-18; 60 are older styles
  chosen because their submissions listed several characters. Both were drawn in hash order. Four were excluded
  before scoring because their characters cannot be read at thumbnail size.
- **Candidates:** 96 distinct characters, from the rows the licensing team marked green in their mapping
  workbook, with civilian and costume names merged.
  **The list was not narrowed by property:** every design was offered all 96, with the property given only as text.
  A Spider-Man style has 12 green rows of its own, so a narrower list is the first follow-up test
  ([#2004](https://github.com/u2giants/popdam3/issues/2004)).
- **Answer key:** Claude Opus 5.5 labeled the pictures and froze the key before reading any run answers, except
  for one connection-test design. **No person has checked it.** Doubtful characters were marked optional and
  count neither way. After a first scoring, designs where most models disagreed with the key were reviewed and
  nine were enlarged. Three Miles Morales labels then became optional for every model, which moved no model by
  more than one design.
- **Past submissions were not used as truth,** because stored character lists are often cut off.
- **Input:** the same thumbnail (up to 800 px), property and item description for every model. Descriptions
  often name the character, as they do in production, so this is not a picture-only score.
- **Question form:** decision models got one yes/no question per character. Liquid, Drex and ScaleDown reject
  `multi_choice`. Drex accepts 16 questions per request, so it used six. LLMs got the list once and returned
  structured JSON, with low reasoning effort requested.
- **Load:** six designs at a time per model; two for Drex in run 2 and its repeats. Errors count as misses.
  DeepSeek errors inspected in run 1 had used all 6,000 output tokens without an answer.

| Model | Exact ID | Route |
|---|---|---|
| GLM | `z-ai/glm-5.3-flash` | OpenRouter chat |
| Muse Ember | `meta/muse-ember-1.1` | OpenRouter chat |
| DeepSeek | `deepseek/deepseek-v4.1-flash-1214` | OpenRouter chat |
| GPT-6 Luna | `gpt-6-luna` | Straitly chat; OpenAI direct was out of credit |
| SubQ | `subq-snap-1.3` | SubQ `/v1/systemone` |
| Liquid, Drex, ScaleDown | `liquid/d1.3-ultra`, `nace-ai/drex-max-v2`, `scaledown/classify-1` | OpenRouter `/api/alpha/decisions` |

OpenRouter hosts were not pinned. Costs are OpenRouter's reported cost. Luna is Straitly's reported cost; it was first
logged as $0.21, a list-price estimate that was too high. SubQ is its token count at its list price, $0.04 per million
input tokens and $0 output. SubQ's price was right, but the test made it look dear: the full instruction was repeated in
all 96 questions, about 9,400 tokens a design against about 1,100 for GLM.

## Gap found in the candidate list

The Thing, Colossus, Iceman and Angel appear on current styles but are not marked green, so no model could pick them.

## Evidence archive

`Dropbox/ai/bake-offs/popdam3/popdam-marvel-character-picker-2026-12-18.zip` (migrated from 1Password `vibe_coding` document `kcrtgzvqpc2yj24gp2nbtfg3iu` on 2026-12-21). The 28-file zip has a SHA-256 starting `bd7c86d02022662b`. It holds the harness,
sample, answer key, raw results from both runs and scores. Integrity and digest were verified. It contains no
artwork files or keys.
