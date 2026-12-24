---
summary: Switched 5 PopDAM tasks to Meta Direct Muse Ember 1.1 after an 8-task, 960-item evaluation; PopSG stayed on GLM 5.3 Flash pending prompt alignment.
kind: decision
status: current
read-when: changing AI_MODEL_POOL, AI_TASK_MODELS, PDF_EXTRACTION_CONFIG, or evaluating meta-direct/muse-ember-1.1
---

# Muse Ember 1.1 Comprehensive PopDAM & PopSG Evaluation (2026-12-09)

**Asked by:** Albert Hazan (owner), 2026-12-09 — test `meta-direct/muse-ember-1.1` against existing models (`z-ai/glm-5.3-flash`, `openai/gpt-6-luna`, `openai/gpt-5.6-luna`, `anthropic-direct/claude-haiku-5-5`, `deepseek/deepseek-v4.1-flash-1017`, `subq-direct/subq-savant-1.4`) across every AI task in `u2giants/popdam3`, blindly judged by **Claude Opus 5.5** (`effort="medium"`) and **Gemini 4 Neon**, and switch only tasks where Ember 1.1 clearly wins without hardwiring model IDs.

## 1. Benchmark Summary (960 Frozen Items, 1,920 Blind Evaluations)

All benchmarks were executed read-only against stratified frozen production samples using exact repository prompts, JSON schemas, and owner rulings:

| Task | Config Key | N | Incumbent(s) Combined (Opus / Neon) | `muse-ember-1.1` Combined (Opus / Neon) | Objective Comparison | Decision |
|---|---|---:|---|---|---|---:|
| Image Tagging | `vision_tagging` | 100 | GLM `3.365` / Luna `3.255` | **`3.735`** (`3.820` / `3.650`) | 100% pass, 0 hallucinations, 5.9s p50 vs 24.3s (GLM) | **Switched to `meta-direct/muse-ember-1.1`** (fallback `z-ai/glm-5.3-flash`) |
| PopSG Style-Guide Tagging | `AI_TAG_POPSG_RUN` | 100 | **GLM `3.095`** (`3.340` / `2.850`) | `2.105` (`2.030` / `2.180`) | Ember leaked names on 94/100 files vs 45/100 (GLM) due to contradictory PopDAM/PopSG prompts | **Kept on `z-ai/glm-5.3-flash`** pending [`plan_popsg_prompt_alignment.md`](../../plan_popsg_prompt_alignment.md) |
| Style Group Profile Pass | `vision_tagging` (profiles) | 60 | Luna `3.550` / GLM `1.658` (38 truncated) | **`3.608`** (`3.733` / `3.483`) | 100% pass, 0 foreign UUIDs (Luna 3), 8.28 active tags vs 3.83 (Luna) | **Switched via `vision_tagging`** |
| PDF Text Extraction Vision | `pdf_extraction` / `pdf_sample_vision` | 100 | Haiku `3.880` / GLM `3.130` (common N=93: `4.070` / `3.075`) | **`4.010`** (`4.200` / `3.820`; common N=93: **`4.097`**) | 97% pass (3 oversized PNG decode errors), 4.6s p50 | **Switched to `meta-direct/muse-ember-1.1`** (fallback `z-ai/glm-5.3-flash`) |
| Rich PDF Extraction | `rich_pdf_extraction` | 100 | Haiku `3.230` (`3.050` / `3.410`) | **`4.100`** (`3.950` / `4.250`) | 85% Opus / 80% Neon wins; 83% regulatory capture vs 71% | **Switched to `meta-direct/muse-ember-1.1`** |
| Short Product Descriptions | `item_short_description` | 150 | **DeepSeek `4.400` / Savant `4.343`** | `4.207` (`4.153` / `4.260`) | 100% `<=40` chars across Savant & Ember, lower judge mean for Ember | **Kept on incumbents** |
| Grid AI Helper | `grid_ai_helper` | 100 | **GPT-5.6 Luna `4.870`** | `4.810` (`4.760` / `4.860`) | Practical tie (100% field match both; 96% vs 95% soft exact) | **Kept on `openai/gpt-5.6-luna`** |
| ERP Classification (Per-Item) | `text_classification` | 250 | GLM `4.804` (`90.40%` acc) | `4.738` (**`91.60%` acc**, `16` vs `18` overconf errors) | Higher objective accuracy on both Set A (93.94%) and Set B (90.07%) + 1.4s p50 | **Switched `text_classification` to `meta-direct/muse-ember-1.1`** (batch sorting stays on decision model) |

## 2. Why PopDAM Image Tagging Won While PopSG Tagging Lost

Inspecting the raw PopSG benchmark outputs revealed a contradiction in production code (`apps/worker/src/handlers/popsg-ai-tag.ts`): PopSG reused PopDAM's `buildTaggingSystemPrompt` and `TAG_ASSET_SCHEMA` (which explicitly instruct the model to include licensor and property names in `asset_tags` and emit free-text `character_names`), echoed folder context into the user message, and then appended a last-line negative ban (*"never put licensor, property or character names in asset_tags"*). `muse-ember-1.1` followed the stronger system prompt instructions rather than the user override, causing licensor/property leaks on 94/100 files. Repair and pre-deploy apples-to-apples re-testing are specified in [`plan_popsg_prompt_alignment.md`](../../plan_popsg_prompt_alignment.md).

## 3. Infrastructure & Live Configuration Changes

- **Zero code hardwiring:** Generic `meta-direct/*` provider routing for ERP per-item `text_classification`, `rich-pdf-extract`, `pdf_extraction`, and `pdf_sample_vision` (connecting `rich_pdf_extraction` in Settings) shipped in [PR #1896](https://github.com/u2giants/popdam3/pull/1896) ([`8d7d3c3c`](https://github.com/u2giants/popdam3/commit/8d7d3c3c0974cb09a3e92949079844e8aea263c7)) and [PR #1898](https://github.com/u2giants/popdam3/pull/1898) ([`c40f9eac`](https://github.com/u2giants/popdam3/commit/c40f9eac589d2ad9ab4b3e7aeb4d50b77f0612f5)).
- **Live Pool & Feature Assignment (`admin_config` + Central Admin `core`):** Added `meta-direct/muse-ember-1.1` under `meta-direct` in both `admin_config.AI_MODEL_POOL` and `core.ai_app_model_pool` (`app_slug = 'popdam'`), refreshed `core.ai_provider_catalog_cache` (`provider_id = 'meta'`), and updated `vision_tagging`, `pdf_extraction`, `pdf_sample_vision`, `rich_pdf_extraction`, and `text_classification` across both stores (verified via `core.rpc('get_app_ai_runtime_config', { p_app_slug: 'popdam' })` with empty refusal list).

## 4. Live Proof & Follow-Up Status (Checked 2026-12-10 1:53 PM EST)

- **Proven live:** `vision_tagging` (`103` production `assets` rows tagged with `meta-direct/muse-ember-1.1`, latest `2026-12-10 1:10 PM EST` on Railway worker SHA `339636782`).
- **Pending (updated December 24, 2026):** The issue 1897 fixes shipped in [PR 2046](https://github.com/u2giants/popdam3/pull/2046) and the bridge agent updated. Live runtime proof for `text_classification`, `rich_pdf_extraction`, `pdf_extraction`/`pdf_sample_vision` and the Settings UI is tracked in [issue 2045](https://github.com/u2giants/popdam3/issues/2045) and [`HANDOFF.d/2026-12-24T2228Z-edge-dev4-claude-pdf-reading-leftovers.md`](../../HANDOFF.d/2026-12-24T2228Z-edge-dev4-claude-pdf-reading-leftovers.md).
