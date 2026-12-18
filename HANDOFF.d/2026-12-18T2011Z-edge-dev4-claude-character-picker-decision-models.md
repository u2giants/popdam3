---
issue: 2004
status: OPEN
owner: claude/character-picker-decision-models
---

# Marvel character picker: get a decision model to 95%

Issue: https://github.com/u2giants/popdam3/issues/2004
Parent application need: https://github.com/popcre/designflow-frontend/issues/836

## 0. BUSINESS DECISIONS ONLY THE OWNER CAN MAKE

Put these to Albert in one message before starting. None blocks steps 1 to 4.

**Wrong guess is recoverable**

1. **Is the goal "cheapest" or "a decision model"?** Albert expects decision models to be much cheaper. In the first
   test they were not: GLM 5.3 Flash cost about $0.14 per 1,000 designs, SubQ Snap and Liquid D1.3 Ultra about $0.38.
   *Recommendation:* run his experiment. Shorter character lists should cut the decision-model cost. Compare both again after it.
   Affects step 6.
2. **Should new Marvel styles get a pre-filled Characters field, with a person checking uncertain ones?** Asked
   earlier on 2026-12-18 and not answered. *Recommendation:* yes. Affects adoption only.

**For Laura and Ilona (licensing team), not yet asked**

3. Should The Thing, Colossus, Iceman and Angel be green in their workbook? They appear on current styles.
   *Recommendation:* yes. Until then no model can pick them.
4. Iron Man, Venom, Wolverine and X-Men Classic have no green characters under that exact property name. Is that
   intended, or is the list under another name? *Recommendation:* check name mismatches first (step 2), then ask
   only about what remains. Affects step 2.
5. Is "Marvel Logo" meant to be green as a character? *Recommendation:* treat it as a separate non-character choice.

**Already settled, do not re-ask**

- 2026-12-18: do not use past submissions as truth or as a source. Laura and Ilona entered those by hand.
- 2026-12-18: the first choice is a decision model, not an LLM. LLMs are the comparison.
- 2026-12-18: Albert's target for a decision model is 95%.
- 2026-12-18: Albert wants Gemini Decision 2 tested on the PopDAM OpenRouter key.

## 1. What this application is

POP Creations makes licensed home decor. **DesignFlow** is the product system where a style (item) is created.
**PopDAM** is the artwork library, which tags pictures with AI. Each Disney or Marvel style must be submitted to the
licensor's website with a "Properties and Characters" section. A **property** is the licensed title, such as
"Spider-Man". A **character** is who appears in the art, such as "Venom". Laura and Ilona fill this in by hand.

- PopDAM: https://github.com/u2giants/popdam3 (TypeScript, shared Supabase database, worker on Railway).
- DesignFlow frontend: https://github.com/popcre/designflow-frontend (includes the "Submit to Licensor" Chrome add-on).

A **decision model** answers fixed questions with probabilities instead of writing text. An **LLM** writes text or JSON.

## 2. What we set out to do, and why

Fill the property and character fields automatically for **new** styles. Laura and Ilona marked in green, in their
workbook, the characters they actually call out. Property is already known for new Disney, Marvel and Star Wars
styles: all 399 created since 2026-09-18 had one, but only 15 had the character field. So the missing part is a
reliable way to pick characters from the picture. Albert asked for a bake-off of five decision models and six LLMs,
then for this follow-up.

Albert's three points for this handoff, 2026-12-18:

1. Gemini Decision 2 is in the guardrail for the PopDAM OpenRouter key as "Gemini Decision Latest". What is the error?
2. Were the choices sent to the models narrowed down by property?
3. Try different ways to send the prompt, commands, instructions and options to the decision models, to get one to 95%.

Point 1 is answered as far as it can be in section 5A and point 2 in section 5B. Point 3 is the work in section 6.

## 3. Current state

**Done and merged.** The first bake-off is recorded at
https://github.com/u2giants/popdam3/blob/main/docs/bake-offs/2026-12-18-marvel-character-picker.md
(https://github.com/u2giants/popdam3/pull/2003, merged).

Exact designs out of 136, run 1 / run 2, at the plain 50% cutoff:

| Model | Exact | Wrong picks | Characters found | USD per 1,000 |
|---|---:|---:|---:|---:|
| GLM 5.3 Flash (LLM) | 122 / 123 | 13 / 11 | 96.5% | 0.14 |
| Muse Ember 1.1 (LLM) | 121 / 122 | 13 / 12 | 96% | 0.22-0.26 |
| SubQ Snap 1.3 | 92 / 92 | 91 | 86.5% | 0.38 est. |
| Liquid D1.3 Ultra | 77 / 77 | 176 | 94.0% | 0.39 |
| Drex Max v2 | 75 / 75 | 174 | 90.5% | 0.72 |
| ScaleDown classify-1 | 61 / 61 | 251 / 253 | 82-83% | 2.97 |

95% means 130 of 136 designs exact. No model has reached it, including the LLMs. GLM is at 90%.

**Not tested:** Gemini Decision 2, free Gemma 4 31B, free Nemotron 3.5 Super VL.

**Not started:** any prompt or option variation, narrowing by property, any production change. Nothing is deployed.

**Evidence:** 1Password vault `vibe_coding`, document `kcrtgzvqpc2yj24gp2nbtfg3iu`. It holds the harness (`run.py`),
scorer (`score.py`), frozen sample (`sample.json`), answer key (`labels.json`) and all raw answers. Picture files are
not in the zip. Each sample row has `u`, an unsigned PopDAM thumbnail address, and `sha`, its SHA-256. Download each
picture to `img/<sku>.jpg` beside the harness and check the hash.

## 4. What did NOT work

- **`multi_choice` questions.** Liquid, Drex and ScaleDown answer 400. SubQ documents only yes/no, single-choice and score questions.
- **Sending Drex all 96 questions, or 48.** It refuses both. The real limit is 16 per request, although its error said 64.
- **High parallel load on Drex.** 36 requests at once returned "Model busy" on 10 of 140 pictures. Two designs at a time had no errors.
- **Only moving the yes cutoff.** Cross-validated, the best results were 97 (SubQ), 96 (Drex), 93 (Liquid) and 63-67
  (ScaleDown) of 136. The cutoff alone will not reach 95%.
- **Gemini Decision 2 by four names.** See section 5A.
- **Free Gemma and Nemotron.** Gemma returned 429 (shared free pool rate limit). Nemotron returned 503 ("content safety
  screening is temporarily unavailable"). Two designs each failed eight tries.
- **Paid Gemma and Nemotron.** Same guardrail block as Gemini.
- **GPT-6 Luna direct at OpenAI.** The account has no credit, which is normal. It ran through Straitly.
- **Judging from past submissions.** Stored character lists are often cut off, so early accuracy figures were unreliable.

## 5. Root causes and key findings

### 5A. The Gemini Decision 2 error

Retested 2026-12-18 about 3:10 PM EST with the key that OpenRouter itself names **"for popDAM tagging"**. In 1Password
that key is titled "OpenRouter API Key - for Designflow tagging". The two were matched by hash, so the right key was used.

| Name sent to `POST https://openrouter.ai/api/alpha/decisions` | Result |
|---|---|
| `google/gemini-decision-2` | 404, blocked by guardrail |
| `google/gemini-decision-2-20261215` | 404, blocked by guardrail |
| `~google/gemini-decision-latest` (the real "latest" id; the `~` is required) | 404, blocked by guardrail |
| `google/gemini-decision-latest` | 400, "Model google/gemini-decision-latest does not exist" |
| `google/gemini-decision-1` | 404, blocked by guardrail |

The 404 message in full:

> 0 endpoints out of 2 requested are available matching your guardrail restrictions and data policy. We removed them
> for the following reasons (an endpoint may have matched multiple reasons): Model blocked by guardrail: 2 endpoints
> excluded; configurable at https://openrouter.ai/workspaces/default/guardrails

Its metadata says `reason: model-ignored-by-guardrail` and `failed_routing_step: Filter by Guardrails`.

What the management API shows, read-only:

- The guardrail "vision, for dflow ai tagging" (`a29c1098-9ac6-4714-b1eb-bf5262133397`) has 15 allowed models. The only
  Gemini Decision entry is `google/gemini-decision-1-20261111`. "Latest" and Decision 2 are not there. It was last
  changed 2026-12-08, before Decision 2's 2026-12-15 version.
- **That guardrail does not explain the block.** It also lists Decision 1 and paid Gemma, which are blocked. It does not
  list Muse Ember, Liquid, Drex or ScaleDown classify, which work. The API shows no key assigned to it.
- The assignment records carry `managed_by: policies`. So the effective rule is probably on a newer policy screen that
  this API does not return. **This is a guess, not proven.** Albert sees "Gemini Decision Latest" somewhere, so start from that screen.

### 5B. The choices were NOT narrowed by property

Every model got the same 96 Marvel characters for every design. The property was only a line of text: `Licensed Marvel
product. Property: <name>. Item description: <text>`. Green characters in the workbook, by exact property name:

| Property | Sample designs | Green characters | All characters |
|---|---:|---:|---:|
| Spider-Man | 59 | 12 | 173 |
| Avengers | 37 | 21 | 109 |
| Marvel Comics (Retro) | 8 | 22 | 909 |
| Marvel Universe | 7 | 107 | 1,039 |
| Marvel's Spidey and His Amazing Friends | 6 | 3 | 41 |
| Marvel Studios' Avengers Doomsday - No Likeness | 6 | 1 | 36 |
| Deadpool Classic | 1 | 4 | 42 |
| Wolverine | 1 | 0 | 14 |
| Venom | 8 | 0 | no rows |
| X-Men Classic | 6 | 0 | no rows |
| Iron Man | 1 | 0 | no rows |

These are raw row names, before merging civilian and costume names. Spider-Man and Avengers are 96 of the 140 designs, so narrowing is the most
promising first change: fewer look-alikes to say yes to, and fewer paid questions. **Its effect has not been measured.**
The danger is a correct character missing from the short list, which no model can then pick.

### 5C. Why decision models lose

- They mostly **add** characters. Liquid finds 94% but makes 176 wrong picks. A question sees one character alone, so
  several Spider-Man variants can all get yes.
- They do well on single-character art (SubQ 49 of 52) and badly on groups (SubQ 33 of 73).
- Liquid, Drex and SubQ gave identical picks in both runs, so a prompt change can be measured without much noise.

## 6. Exact next steps

1. **Rebuild the harness.** Download the evidence zip, fetch the pictures, run `python score.py`.
   *It worked when* the hashes match and the table in section 3 is reproduced.
2. **Build the property-to-character list** from the green rows, merging names the way `run.py` merges them. Resolve the
   properties with no rows by looking for name mismatches. Fall back to the 96 list when a property has no green rows.
   *It worked when* every sample property has a list, and you have counted how many `labels.json` characters fall outside
   their list. If more than 2% do, fix the lists before testing.
3. **Re-score the saved answers with the narrowed lists.** The raw files hold a probability for all 96, so dropping
   out-of-list characters costs nothing.
   *It worked when* you have a new exact count per decision model, before any paid call.
4. **Split the sample** into a tuning half and a held-out half, balanced by property and by single or group art. Freeze it.
   *It worked when* the split is saved and no held-out result has been read.
5. **Try variations on the tuning half,** one change at a time. Start with SubQ Snap 1.3 and Liquid D1.3 Ultra, then Drex.
   Leave ScaleDown until last: it is slowest, dearest and least accurate. In this order:
   - narrowed list with the current wording;
   - the instructions moved into the shared context, with short questions ("Is Venom shown?");
   - a visual description per character, with its look-alikes ("Miles Morales: black suit, red webbing. Not Peter Parker");
   - one `choice` question per look-alike family (which Spider-Man variant, or none), and yes/no for the rest;
   - two stages: first "how many characters are shown: none, one, two or more", then characters. For one, use a single `choice`;
   - a second pass asking only about characters that scored between about 20% and 80%;
   - a `score` question instead of yes/no;
   - description left out, then property left out, to see whether text causes wrong picks;
   - larger picture, or the picture cut into overlapping tiles for group art;
   - a separate cutoff per character, learned only on the tuning half;
   - two decision models that must agree.
   *It worked when* each variation has exact count, wrong picks, misses, cost and latency written down.
6. **Confirm the best one or two on the held-out half,** two runs each, with GLM 5.3 Flash on the same narrowed list as the comparison.
   *It worked when* a decision model is at 95% exact or better on held-out art, or the best honest figure is recorded. Show cost beside GLM.
7. **Unblock Gemini Decision 2.** Open https://openrouter.ai/workspaces/default/guardrails in the signed-in browser and
   find the policy that applies to the key "for popDAM tagging". Confirm whether "Gemini Decision Latest" is really saved
   there and whether it points at Decision 1. Albert said on 2026-12-18 that the model belongs in this key's guardrail.
   If it is not saved, add only `google/gemini-decision-2` and change nothing else.
   *It worked when* one request returns 200. Then include it in steps 5 and 6. Retry the free models once at the same time.
8. **Log the result** with the `bake-off-log` skill: new record, register row, evidence archive.
   *It worked when* the record is on `main`. Then delete this file and close the issue if its "done when" is met.

## 7. Constraints and gotchas

- Never tune on the held-out half. With 136 designs, choosing among many variations on the same pictures will look better than it is.
- The answer key was made by Claude Opus 5.5 from the pictures. No person has checked it. At a 95% target, key errors
  matter, so recheck disagreements without knowing which model gave which answer.
- Four designs (`n` 73, 90, 93, 95) are excluded as unreadable. Some characters are optional and count neither way.
- Item descriptions often name the character. A good score is not proof of reading the picture.
- Licensed artwork, style numbers and row-level answers never go into a repository. Publish totals only.
- PopDAM's tagger drops the whole character list when a property has more than 400 characters (`LICENSOR_CHARACTER_LIST_LIMIT` in
  https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/ai-tagging-shared.ts). Green lists avoid this.
- Some PopDAM pictures are wrong or blank. Examples seen: a style showing Minnie Mouse, a plain red picture, two blank tin signs.
- Never push to `main`. Branch, pull request, merge. Documentation-only changes are merged by the AI.

## 8. Access and environment

All keys are in the 1Password vault `vibe_coding`. Use them by reference, never print them.

| Use | Item title |
|---|---|
| OpenRouter calls | OpenRouter API Key - for Designflow tagging (OpenRouter calls it "for popDAM tagging") |
| Reading guardrails | OpenRouter Management API Key - POP AI services (production). Never use it for model calls |
| SubQ and Straitly | search the vault by those names. The Straitly "general/test" key is revoked; the one labelled for PopDAM works |

Routes: Liquid `liquid/d1.3-ultra`, Drex `nace-ai/drex-max-v2`, ScaleDown `scaledown/classify-1` on OpenRouter
`/api/alpha/decisions`; SubQ `subq-snap-1.3` on `https://api.subq.ai/v1/systemone`. The harness has the exact request shapes.

The workbook is in Albert's Dropbox at `ai/MG06-Disney-character-mapping.xlsx`. Column 2 is the property, column 3 the
character, and a green fill (`00B050`) marks the picks. Treat it as read-only.

## 9. Open questions and risks

- 95% may be out of reach for a decision model on group art. If so, say so and compare with GLM and Muse agreeing: in the
  first test they agreed on 108 of 136 designs and that answer was exact on 107 and 108.
- Narrowing depends on the style's property being right, and on the green lists being complete.
- SubQ and Luna costs are estimates from list prices, not bills.
- Decided 2026-12-18: nothing is adopted in production until Albert sees the next result.
