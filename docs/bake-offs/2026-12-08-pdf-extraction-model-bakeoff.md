---
summary: PDF AI vision (after Indra) moves from ScaleDown Summarize to GLM 5.3 Flash, with Claude Haiku 5.5 (Anthropic direct) as fallback, after a 13-candidate bake-off.
kind: decision
status: current
read-when: changing AI_TASK_MODELS.pdf_extraction or pdf_extraction_fallback
---

# PDF text extraction model bake-off (2026-12-08)

**Asked by:** Albert (owner), 2026-12-08: every AI step is chosen by evidence.

**The step:** when the embedded text and Indra both return under 100 characters, the
agent renders page 1 to PNG and the AI model transcribes the visible text
(`packages/agent-common/src/pdf-ai-vision.ts`, prompt `PDF_EXTRACTION_PROMPT`). The
model does not see Indra's text, only the page image. A correct result is a literal
transcription; the fields that feed the app are `STYLE#` (SKU) and `FILES USED`
(parsed into `sku_files_used`).

**Test set:** 30 real PopDAM tech-pack PDFs (frozen in `pdf_text_samples`, random,
seed 20261208), with the stored page-1 image and Indra's page-1 text as the answer
key. Six key values that Indra itself misread were checked against the page image
and corrected (for example, SKU `0GPT0DYMM01`, not Indra's `OGPTODYMM01`). Every model
got the same images and the production prompt.

| Model (route) | All key fields right | Text recall | p50 / p95 | Errors | $ / 1k pages |
|---|---|---|---|---|---|
| **z-ai/glm-5.3-flash** (OpenRouter) | **30/30** | 0.97 | 4.3 s / 8.5 s | 0 | 0.84 |
| **claude-haiku-5-5** (Anthropic direct) | **30/30** | 0.97 | 4.8 s / 6.3 s | 0 | 0.99 |
| scaledown/summarize (current) | 28/30 | 0.84 | 2.6 s / 3.7 s | 0 | 0.16 |
| muse-ember-1.1 (Meta direct, tested 2026-12-09) | 30/30 | 0.97 | 11.3 s / 17.1 s | 0 | ~2.06 (est.) |
| gpt-6-luna (OpenAI direct) | 27/30 | 0.97 | 7.8 s / 9.0 s | 0 | 1.05 |
| deepseek/deepseek-v4.1-flash-1017 (OpenRouter) | 26/30 | 0.96 | 10.1 s / 18.2 s | 0 | 1.33 |
| liquid/d1.3-ultra, google/gemini-decision-1, subq-snap-1.3, baseten/bison-1 | cannot do the task | — | — | 30/30 | — |

**Names checked:** "DeepSeek V4.2 Flash 1017" does not exist in any catalog; tested the
approved `deepseek/deepseek-v4.1-flash-1017`. "Bison 31B" is `baseten/bison-1` (a 31B
decision model built on Gemma 4 31B). The four decision models only accept
choice/score/box/yes-no questions and cannot return text; OpenRouter refuses them on
chat. OpenRouter's PopDAM data policy blocks `openai/gpt-6-luna`,
`anthropic/claude-haiku-5.5` and `google/gemma-4-31b-it`, so Luna and Haiku were run
through their direct providers, which production supports.

**Muse Ember 1.1 (added 2026-12-09):** OpenRouter's data policy blocks `meta/muse-ember-1.1:free` and `meta/muse-ember`, so it ran on Meta's own API as `muse-ember-1.1`. It is as accurate as the winners but about 2.5x slower and costlier (cost estimated from OpenRouter's $0.10/$0.50 per 1M list price; Meta direct pricing is not published in the API), so the decision stands.

**Decision:** primary `z-ai/glm-5.3-flash` (tied for most accurate, cheapest of the
two, faster typical page). Fallback `anthropic-direct/claude-haiku-5-5`
(`AI_TASK_MODELS.pdf_extraction_fallback`, run once only if the primary fails).
ScaleDown dropped: it missed 2 of 30 pages and lost about 16% of the page text.

**Limit:** the test pages are ones Indra could read. Production sends AI only the
pages Indra could not read, and none of those exist yet (`extraction_method =
ai_vision` count is 0), so the accuracy shown here is for readable tech packs.

**Follow-up update (2026-12-09):** After a larger N=100 multi-category PDF evaluation (`docs/bake-offs/2026-12-09-muse-ember-1-1-evaluation.md`), `pdf_extraction` moved to `meta-direct/muse-ember-1.1` with `z-ai/glm-5.3-flash` fallback.
