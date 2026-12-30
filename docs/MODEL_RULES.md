---
summary: AI model rules for structured output, registry routing, endpoint pinning, bake-offs and key handling across workers and agents.
kind: living
status: current
read-when: changing any model reference or AI call path
---

# AI Model Usage Rules

## Where models are chosen

**Only in the POP Admin Portal** ([owner ruling 2026-12-24](decisions/2026-12-24-models-only-in-central-admin.md)): Step 1 · Model Pool holds the allowed models, Step 2 · AI Features holds each job's model, backup and endpoint pin. Stored in `core.ai_app_model_pool` and `core.ai_app_feature_assignment`, read through `get_shared_popdam_ai_config`.

- Worker: `requireCentralModels(feature)` and `requirePooledModel(model)` (`shared-ai-config.ts`, `model-pool.ts`), refreshed every 5 minutes, last good copy kept. A blank choice fails with `CENTRAL_MODEL_NOT_SET`; settings never read fail as a dependency timeout and retry.
- Server and agents: `agent-api` puts the central choices and pool in the heartbeat, so a change reaches agents without a release. `central-pool.ts` turns the portal's rows into the list `model-pool-core.ts` enforces.
- `admin_config` rows `AI_MODEL_POOL`, `AI_TASK_MODELS`, `PDF_EXTRACTION_CONFIG` and `AI_MODELS` are retired: `get-config` answers them from the portal and `set-config` refuses them.
- Adding a job that uses a model means adding its feature to central admin's `seed-ai-features.mjs` first.
- One guard stays in code: `routeVisionModels` in `ai-tagging.ts` enforces an earlier owner ruling on image tagging models.

## Capability-driven structured output

Image tagging, Vision Bake-Off, and ERP classification share one bounded output
engine. It reads the account-filtered OpenRouter catalog, caches it for ten
minutes, and merges `AI_MODEL_CAPABILITY_OVERRIDES`. Strict schema is preferred
when advertised, followed by JSON object and compatible tool modes. Each method
is attempted at most once, with one final JSON repair attempt.

Malformed JSON, a missing tool call, or business-validation failure may move to
the next supported method. Authentication, authorization, billing, exhausted
rate limits/server retries, invalid media, and content-policy refusal stop the
cascade. Do not add model-name matching code; record unpublished provider facts
in the override setting.

The `tag_asset` response ceiling is 4,000 tokens. Reasoning-capable vision models
can spend more than 1,500 tokens internally before emitting the compact JSON;
lowering this ceiling can turn otherwise valid models into truncated responses.

This document covers two distinct things: (1) which AI models are used inside the PopDAM system, and (2) execution rules for AI coding assistants working on this codebase.

> **Active reliability plan:** [`../plan_ai_model_interaction_reliability.md`](../plan_ai_model_interaction_reliability.md)
> replaces model-name capability guesses, premature structured-output failures,
> silent ERP skips, and split PDF-agent behavior. Read its STATUS table first;
> do not re-derive or re-plan completed steps.

---


## Luna and Haiku routing and batch providers

The worker defaults to calling OpenAI for Luna and Anthropic for Haiku, with Straitly
as the fallback on credit exhaustion. It honors centrally configured routes, including
Straitly-first and OpenRouter (`ai-endpoint-route.ts`); a central route wins over
`OPENAI_ROUTE`. A key check asks for the key of the endpoint the model will use
(`centralRouteKey`). Repairs of an OpenRouter batch always stay on OpenRouter.
Grid AI refuses a model that is not in the Model Pool. Grid AI and the PC PDF reader send Luna and
Haiku calls straight to Straitly, even when direct provider credit is available.

Rich PDF Extraction sends Claude batches to Anthropic's Message Batches API with the
Anthropic key. Its batch recovery reads are individual requests to Anthropic's Messages
API. Durable image tagging supports OpenRouter and Google batches. Luna and Haiku
run per call in image tagging, even when the model ID ends in `:batch`.

## 1. Models Used Inside PopDAM

### Production Image Tagging (Railway worker)

- Post-model rules (`apps/worker/src/handlers/tag-finish.ts`, issue #680) run on every save and cost no tokens: over three characters keeps the most prominent plus "group shot"; every kept character is forced into tags and description; on licensed styles "licensing sheet" and "costing sheet" pair; older wording maps to the owner's asset-type words; file names add asset types; clean sheet packaging and customer values become tags. The model may only fill a blank designer, and only with a known first name.
- Code path: `apps/worker/src/handlers/ai-tagging.ts` plus the shared contract in `apps/worker/src/handlers/ai-tagging-shared.ts`.
- Uses OpenRouter through `OPENROUTER_API_KEY` for normal model IDs. Selecting `meta-direct/muse-spark-1.3-contributor` uses Meta Model API directly. Selecting `google-direct/<model>:batch` uses Google's multimodal Batch API directly through `GOOGLE_AI_API_KEY`; it never sends that key to OpenRouter. Selecting `colab-direct/<hf-model-id>` (for example `colab-direct/Qwen/Qwen3-VL-32B-Instruct`) routes to an ephemeral Google Colab vLLM OpenAI-compatible vision server (`scripts/colab/popdam_vision_server.ipynb`) configured via `admin_config.COLAB_VISION_CONFIG` (`{ "base_url": "https://...", "api_key": "...", "auto_shutdown": true }`, 15-second cache, env fallback `COLAB_VISION_BASE_URL` / `COLAB_VISION_API_KEY`); Colab never receives database credentials, supports both `ai-tag-parallel` (`discover: true`) and Vision Bake-Off, fails over to `vision_tagging_fallback` if the tunnel closes, and immediately unassigns its GPU by default when a job finishes via authenticated `POST /popdam/shutdown` (opt out with `auto_shutdown: false`; 20-minute idle timeout remains as a backup safety net). The on-prem agents also use the Google key for PDF text extraction (see `docs/KNOWN_QUIRKS.md` #63). Direct Meta and ScaleDown keys can be set in Settings → AI Settings → Step 1 · Model Pool; saved values are redacted and the worker uses the saved settings with Railway environment fallback.
- **OpenAI models go direct (default, owner decision 2026-11-24):** every `openai/*` model (worker `chatCompletion` and the agents' PDF path) is sent to `api.openai.com` with `admin_config.OPENAI_API_KEY`, the `openai/` prefix and any `:variant` stripped, `max_tokens` sent as `max_completion_tokens`, and no OpenRouter provider pin. The switch "Send OpenAI models directly to OpenAI" in Settings → AI Settings → General writes `admin_config.OPENAI_ROUTE` (`direct` default / `openrouter`); off sends OpenAI models through OpenRouter as before. Non-OpenAI models are never affected. Direct mode with no key fails loudly, never silently falls back to OpenRouter. Code: `apps/worker/src/openai-route.ts`.
- **Provider routing (shared registry rule, popcre/shared-db#7499):** every OpenRouter call takes its provider choice from the shared registry (`apps/worker/src/provider-registry.ts`). Blocks always go in `provider.ignore`. When the model's central price snapshot (`price_checked_at`) is at most 8 hours old, "validated performance" providers (`validated`, legacy `prefer`) go in `provider.order` cheapest first with fallback on; otherwise the call sends `provider.sort = "price"` over every unblocked provider. The worker strips model variant suffixes when sending registry routing. Caller `only` lists retain their selection with either fallback setting. A caller hard pin (`allow_fallbacks: false` with `only`/`order`) is kept. Exacto, `MODEL_ROUTING_OVERRIDES` (the old `minimax/minimax-m3` pin) and `admin_config.OPENROUTER_ROUTING` were removed (December 2026); a model that needs a specific provider gets a registry row, not app code. History: `docs/KNOWN_QUIRKS.md` #62.
- The explicit-file `ai-tag-parallel` operation uses its own bounded lane with explicit conflicts against other file taggers, profile writers, rebuild and metadata propagation. The read-only Vision Bake-Off may continue alongside it. A temporary, exact-run `admin_config.AI_TAG_PARALLEL_RUN` setting can distribute explicit asset IDs across one to four synchronous OpenRouter vision models. Shape: `{run_id, models, concurrency, max_cursor?, force?, discover?, untagged_only?}`; `discover: true` pages through all candidates with no explicit IDs (whole-library runs), and a run steps aside at its checkpoint when nightly grouping is queued; `untagged_only` (discover runs only) selects candidates with `get_ai_tag_candidates('untagged')`: status not 'tagged', cover tiers 5/9 excluded, and groups that already have an AI-tagged representative skipped; optional `max_cursor` holds the run after that many explicit IDs for trial inspection, without marking it complete; concurrency is bounded from 2 to 48. Existing durable provider receipts finish before this setting can take effect. Stable asset-ID assignment keeps restart/page changes from changing the assigned model. Completed assets with descriptions, tagging timestamps and active same-model AI tags are skipped unless the run sets `force: true`, which is for deliberate re-tagging. This setting does not change other operations or the saved primary/fallback; its assigned models fail over to the saved `vision_tagging_fallback` on a model-specific or outage error (rate limit, 5xx, timeout, retired model), never on an account fault, and a file saved by the backup counts as complete on restart. Its owner must validate model capabilities with the account catalog, trial output quality, retain a settings backup, and disable it with the non-null JSON value `{enabled:false}` after that exact run finishes; a `null` config upsert is unsupported. Shared validation, character binding, AI-owned tag replacement and metadata-last result saving remain in force. The approved results are attributed to the model actually used; mixed-model proof must match each asset's saved model to its active tag model.
- Model config: portal feature `vision_tagging`. Its backup is used only when the primary returns too few tags (including tags all removed by cleanup) or fails on two different endpoints. A bad answer is not an endpoint failure. When Meta refuses the account itself (key, billing or limit), tagging moves on automatically: second Meta key, `meta/muse-ember-1.1` through OpenRouter, then the backup; the first key is tried again within 30 minutes. Every other job on a Meta model follows the same order ([ruling](decisions/2026-12-24-image-tagging-order-when-meta-refuses.md)). OpenRouter calls for `meta/` models always ask for hosts that keep no text and never go to Straitly.
- A production model ending in `:batch` uses a provider asynchronous Batch API.
  The worker saves the provider job ID and exact asset mapping in
  `BULK_OPERATIONS`, then reconnects after a Railway restart. It never submits
  from a generic successful lease response; a newly issued receipt is required.
  OpenRouter models retain their existing route; `google-direct/*:batch` uses Google's
  inline multimodal requests. Image bytes and prompts exist only in the submission
  request and are never saved in `BULK_OPERATIONS`. Vision Bake-Off excludes
  `:batch` variants because it has no durable job state.
- There is no default model.
- **Gemini is not approved for image tagging (owner ruling, Albert Hazan, 2026-12-13):** "gemini was never approved as an image tagging model. route it to Muse Ember 1.1". Since PR #1990 the worker sends any Gemini image-tagging choice to `meta-direct/muse-ember-1.1` (`apps/worker/src/handlers/ai-tagging.ts`). Wherever this file still describes a `google-direct/*:batch` image-tagging choice, this ruling wins.
- To change the model: Settings → AI Settings → Step 2 · AI Features, which shows the POP Admin Portal.
- Output contract: every model must return `tags`, `ai_description`, `scene_description`, and `content_type`. The worker accepts OpenRouter tool calling, JSON-schema structured outputs, or JSON mode, then validates the required fields before storing a result.
- Description contract: `ai_description` is not a creative caption; it is a concise, search-friendly sentence for designers/salespeople looking for reusable licensed product assets. `scene_description` is a literal visual sentence.
- Tag contract: return 4-18 distinct search tags. Before checking, the worker repairs small slips on every tagging path (live, parallel, bake-off, provider batch, stored Meta answers): one evidence string becomes a list, a numeric confidence string becomes a number, and tags with no text name, no evidence, or a case-insensitive repeat are dropped; anything past 18 is cut. Dropped tags are logged and, in the bake-off, kept in `raw_output._popdam_dropped_tags`. A result with fewer than 4 tags left, or a blank or out-of-range confidence, is still rejected. Avoid filler such as `image`, `design`, `asset`, `colorful`, and `product` by themselves; use `art` by itself only as the standalone-art category label below. Visual categories and views must be supported by the image; filename/path/ERP evidence may supply product context but must not invent a visual classification.
- Controlled image categories: `product photography` uses that exact tag plus every applicable view: `front view`, `3/4 view`, `close-up`, `back view`, or `side view` — never `product photo`, and a clean computer-generated product image is not photography. `lifestyle photo` is the product in use or in a setting; `size scale image` is a person deliberately holding or presenting the item to show its size. Standalone art is `art` (not `design asset` or `artwork`); other controlled types: `product mockup`, `tech pack`, `licensing sheet`, `packaging design`, `embellishment placement design`, `freelancer illustration`. Magenta placement overlays take priority over `product mockup`. Do not infer freelancer status from drawing or illustration style alone; require filename, path, document text, or metadata evidence. Older wording (`professional photography`, `straight view`, `close-up view`, `lifestyle / in-use image`, `person holding item / size scale image`, `artwork`, `design asset`) is renamed by post-model rules in `tag-finish.ts`, not part of the vocabulary. The canonical wording and examples live in `supabase/functions/_shared/tag-asset-contract.js` and its identical Railway vendor mirror.
- Retry behavior: malformed/invalid JSON mode output gets one repair retry with a stricter JSON-only instruction inside `callTagAssetModel()`. Production Image Tagging also retries the **same model once** in `tagSingleAsset()` when the full structured-output ladder fails with routing/structured-output symptoms such as OpenRouter 404, `No endpoints found`, tool-use support errors, malformed tool JSON, or no parsable JSON. It does not same-model retry content-inspection failures, missing thumbnails, or DB write errors; after the bounded retry, the configured fallback model can still run for model/provider-specific failures.
- **Endpoint pinning (optional):** the portal's provider pin for Image Tagging = comma-separated OpenRouter provider slug(s) (e.g. `anthropic`, `anthropic,amazon-bedrock`). When set, the worker sends `provider: { only: [...], allow_fallbacks: false }` on every OpenRouter leg — forcing those endpoints and disabling silent fallback so a flaky endpoint hard-fails visibly. Blank = normal routing. Set it in Settings → AI Settings → Step 2 · AI Features → Image Tagging. Wiring: `buildProviderPin()` in `openrouter.ts` → `callTagAssetModel(..., provider)`. See `docs/KNOWN_QUIRKS.md` #60. Only Image Tagging reads this; ERP/PDF paths do not. Hard pins (`allow_fallbacks: false`) never fall through to Straitly or the z.ai subscription (`#1541`).
- **Company-wide OpenRouter provider registry (`#1541`, `popcre/shared-db#7245`):** Every worker OpenRouter call reads `core.ai_provider_registry_effective` via `apps/worker/src/provider-registry.ts` (60-second cache, keeps last good copy on read failure; retries a failed first read once, and if rules were never loaded it sends no OpenRouter request — durable batches defer and live calls fail with `PROVIDER_REGISTRY_UNAVAILABLE`), expands `family/*` wildcards against OpenRouter's `/endpoints` API, sends `block` rules in `provider.ignore` and `prefer` rules in `provider.order`, applies `request_tips` (`image_as_base64`, `no_strict_schema`, `max_tokens_cap`), and reports technical-only outcomes through `core.report_ai_provider_observation`. The app-local `OPENROUTER_PROVIDER_ALLOWLIST` reader was retired in favor of this shared registry.

PDF page transcription also honors a direct Meta selection. The Meta key is never
sent to an agent. Both agents post the rendered PNG page to an authenticated
`agent-api` route, which reads the central key and checks the page first:

- PopSG (`transcribe-style-guide-pdf-page`): the agent must hold that PDF's active content lease.
- PopDAM (`transcribe-pdf-page`): the PDF must be unread work of the running backfill, or in
  the sample request this agent claimed.

The agent names the model it selected; the server runs it only if it is the primary,
fallback or sample model in Settings and is in the Model Pool. The routes use Responses,
literal transcription, bounded same-model Contributor-capacity retries, and a 60-second
client ceiling. They never send a `meta-direct/` identifier to OpenRouter. A refused page
(any 4xx, or 503 when eligibility cannot be checked) stops there and is never failed over;
a provider failure (502) may use the configured fallback. Regular OpenRouter PDF
extraction is unchanged when selected.

### Vision Bake-Off

Check the [bake-off register](bake-offs/README.md) before scheduling another run and add the result after it finishes.
- Code path: `apps/worker/src/handlers/ai-tag-bakeoff.ts`, reusing `callTagAssetModel()` from `ai-tagging-shared.ts`.
- Purpose: compare candidate models against the **same** production Image Tagging contract without overwriting production tags.
- Model picker source: OpenRouter `/api/v1/models/user`, filtered to the current account's guardrails, image input, available pricing, and at least one supported structured-output path (`tools`, `structured_outputs`, or `response_format` JSON mode).
- Claude models (2026-12-10, PR #1908): pooled `anthropic-direct/claude-*` models are added to the picker and run straight to Anthropic (`apps/worker/src/anthropic-direct.ts`, same key as Rich PDF), never through the OpenRouter catalog. The Model Pool check still runs first; an unpooled Claude model fails with `MODEL_NOT_IN_POOL`. Cost is blank for these rows because bake-off pricing comes from OpenRouter.
- The portal's Model Pool controls which models appear in supported Settings dropdowns. Settings → AI Settings → Step 1 · Model Pool shows all six providers (OpenRouter, Google Gemini direct, Meta direct, ScaleDown direct, OpenAI `openai-direct/*`, and Anthropic `anthropic-direct/*`) and their available models with capability chips (Vision, Tools, JSON schema, JSON mode, Batch), structured-output summary, and OpenRouter pricing per 1M tokens. OpenAI and Anthropic load live `/v1/models` lists when `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` are saved (`openai-direct/*` routes directly to `api.openai.com` via `apps/worker/src/openai-route.ts`), and per-provider fetch failures surface inline on that provider card. A checkbox per model ticks or unticks it for the whole program; search, ticked-only, and capability filters narrow the list. **Save** writes and reads back only the pool setting, and blocks unticking a model still assigned to a connected feature in Step 2 · AI Features. **The pool is enforced (2026-12-08).** A model may run only if its exact id is ticked under its provider endpoint (`openrouter`, `openai-direct`, `anthropic-direct`, `google-direct`, `meta-direct`, `scaledown-direct` for `scaledown/*`, `subq-direct`, `colab-direct`); an absent or empty endpoint allows nothing, and a missing or unreadable pool refuses everything. The rule lives in one file, `supabase/functions/_shared/model-pool-core.ts`, with identical copies in `apps/worker/src/` and `packages/agent-common/src/` (a worker test fails on drift). The worker checks every provider entry point (`chatCompletion`, batch prepare, Meta, Colab, direct Gemini, ScaleDown, SubQ, z.ai coding-only, DeepSeek, Rich PDF's actual Claude model) through `apps/worker/src/model-pool.ts` (5-minute refresh, last-good on read failure) and throws a terminal `MODEL_NOT_IN_POOL` error — no retry, no substitution. `agent-api` blanks unpooled models in the agent heartbeat config (named in `model_pool_refusals`; the `pdf_extraction` primary keeps its id so the agent reports the refusal instead of failing over), sends `model_pool` so agents refuse locally, and refuses unpooled PopSG direct transcription with 403. Direct Gemini Batch is limited to primary Image Tagging, ScaleDown is limited to PDF Text Extraction (and the Vision Bake-Off), and Meta Direct supports Image Tagging, PopSG PDF transcription, ERP per-item `text_classification`, Rich PDF extraction, and agent PDF vision (`pdf_extraction` / `pdf_sample_vision`, added in PR #1896). ScaleDown includes all four published task models (`scaledown/classify`, `scaledown/compress`, `scaledown/extract`, `scaledown/summarize`) alongside any live `/v1/models` entries returned for `SCALEDOWN_API_KEY`.
- **Owner rulings on the pool (2026-12-08, issue #1909):** "no other deepseek model is approved to be used. and as always, it should choose the cheapest reliable provider on deepseek." — only `deepseek/deepseek-v4.1-flash-1017` is allowed, routed to the cheapest reliable provider. "Gemini 3 Flash and DeepSeek V4 should not even be in the allowed model pool for any of our programs." Eight PDFs whose Indra text was replaced by stored text during PDF testing were kept on stored text (Codex second opinion); Albert was told and may reverse it. ERP sorting backup `subq-direct/subq-snap-1.3` proven live 2026-12-09 (evidence on #1909).
- Google AI (direct) lists live Gemini models from Google's `models` API when `GOOGLE_AI_API_KEY` is saved (generateContent models only; the known `google-direct/gemini-3.8-flash:batch` entry is the no-key/error fallback). Catalog rows attach OpenRouter pricing by matching `google/<id>`, `:batch`, and `-001` twins, then falling back to the public `openrouter.ai/api/v1/models` price list so retired or account-filtered IDs still show a price. Retired models (for example Gemini 2.0 Flash) stay absent on purpose.
- Each result stores latency, prompt/completion/total tokens, pricing snapshot, estimated cost, output mode, retry count, and best-effort OpenRouter provider/endpoint metadata under `raw_output._popdam_provider`.
- Image source: the bake-off uses the highest-resolution rendition already reachable from the cloud worker. For PDF assets it prefers the latest `pdf_text_samples.thumbnail_url` 1500px PDF page image and records `raw_output._popdam_image_rendition = "pdf_hires_1500"`. Non-PDF/raster assets still use the 800px `assets.thumbnail_url` and record `"thumbnail_800"`. This is bake-off only; production Image Tagging still uses `assets.thumbnail_url`.
- Provider metadata is best-effort. OpenRouter cache hits, old rows, and some edge/auth/rate-limit failures can show `unknown`.
- **⚠️ Open question (2026-07-14):** the "which endpoints *failed*" evidence — the `openrouter_metadata.attempts[]` / `endpoints.available` fields the parser reads — is **undocumented by OpenRouter and appears to never populate** (0/251 prod rows had a `_popdam_provider` blob at check time; docs list no such fields or `X-OpenRouter-Metadata` header; a live probe was blocked by the account data-policy). OpenRouter only ever exposes the *serving* endpoint (response `model` + `/api/v1/generation`), not the failed legs. Use the endpoint **pin** (above) to detect a bad endpoint via hard failure. To resolve the open question, run one bake-off on deployed tracking code and check whether any `_popdam_provider.routerMetadata.attempts` array is non-empty. Full detail: `docs/KNOWN_QUIRKS.md` #59.
- The bake-off is intentionally **not** pinned — it must observe natural OpenRouter routing to serve as an endpoint-discovery tool.

### Legacy `ai-tag` Edge Function (REMOVED 2026-07-14)
- Deleted from `supabase/functions/ai-tag/` (source + `config.toml` entry) and from the Supabase project (`supabase functions delete ai-tag`). It was a direct-Gemini batch tagging path with no remaining callers; production batch tagging is the Railway worker.
- Its old note claimed it backed "Windows-agent / PDF text extraction" — that was **wrong**. PDF text extraction is the separate agent path below, which calls Google directly and never invoked this function.
- Do not recreate it. Batch tagging belongs in the Railway worker: OpenRouter `:batch` models, or the settings-selected direct Gemini Batch route (`google-direct/<model>:batch`, primary Image Tagging only) that uses the durable provider-batch state machine.

### PDF Text Extraction (`pdf-text-sampler.ts` in bridge/windows agents)
- Uses a cascade: mupdf text extraction → OCR (Indra OCR via INDRA_OCR_PYTHON; tesseract.js only where Indra is not installed) → AI vision fallback. `.ai` files take a separate path (mupdf text only, no OCR).
- **Indra first, paid AI second (owner rule 2026-12-08, Albert: "all PDFs should first be run through (free) Indra and then if further processing is needed, run through (paid) ai.")** Paid AI vision runs only after Indra itself read the page and returned too little text (under 100 characters). When Indra is missing or failed (tesseract.js stood in), the paid step is held and `extraction_error` records `paid AI held: Indra did not read this PDF`. The gate is `packages/agent-common/src/indra-first.ts` and covers the bridge and Windows samplers, both PDF backfills and PopSG PDF transcription (which runs through the Windows backfill). The free embedded-text read (mupdf) still runs before Indra because it costs nothing. The path used is recorded per PDF in `extraction_method` / `ocr_engine` (`pdf_text`/`embedded`, `ocr_text`/`indra`, `ai_vision`/`ai_vision`). Rich PDF Extraction never sends a PDF to paid AI: it reads only the text this cascade stored.
- **Indra reads every PDF (owner direction 2026-12-09).** Even when the stored text is enough, Indra reads up to 12 pages; the stored text is kept as-is, and only Indra lines whose words are mostly absent from it are appended after a blank line and the line `[Indra: text seen only in the page image]` (fields printed as pictures or outlined lettering). Such rows record `ocr_engine = embedded+indra`; `embedded` means Indra read the PDF and found nothing new, or Indra was unavailable (logged). Blank lines mark where Indra lines were left out, so a FILES USED list never runs into unrelated text. `.ai` files are never supplemented. PopSG style guides with almost no stored text are read by Indra on every page after the cover (`docs/POPSG.md`); paid AI still sees the cover only.
- The AI vision fallback routes by the model chosen for `pdf_extraction`: `scaledown/summarize` goes to ScaleDown's own endpoint (`SCALEDOWN_API_KEY`, page sent as the base64 `document` field, response unwrapped from `{"summary": ...}`); otherwise OpenRouter is used when `OPENROUTER_API_KEY` is set; otherwise the model catalog's direct provider is called (Google via `GOOGLE_AI_API_KEY`, or Anthropic). Agents read these keys through `agent-api`'s config passthrough. The Railway worker uses `GOOGLE_AI_API_KEY` only when a `google-direct/*:batch` Image Tagging model is selected. See `docs/KNOWN_QUIRKS.md` #63.
- **Model (bake-off 2026-12-08; updated 2026-12-09):** `pdf_extraction` switched on 2026-12-09 from `z-ai/glm-5.3-flash` to `meta-direct/muse-ember-1.1`, with `z-ai/glm-5.3-flash` as fallback (`anthropic-direct/claude-haiku-5-5` was the prior 2026-12-08 fallback), running once only when the primary call fails, or returns an empty or cut-off transcription. The fallback comes from the POP Admin Portal assignment; clearing it there turns failover off. A Model Pool refusal, a blank primary, or a page the server refused never fails over. `anthropic-direct/<model>` goes straight to Anthropic with `ANTHROPIC_API_KEY`, because PopDAM's OpenRouter data policy blocks Claude. Evidence: `docs/bake-offs/2026-12-08-pdf-extraction-model-bakeoff.md` and `docs/bake-offs/2026-12-09-muse-ember-1-1-evaluation.md`.
- The AI vision fallback is configurable separately from production image tagging. See the portal feature `pdf_extraction` and the bridge/windows sampler code before changing it.
- The AI prompt requires literal transcription of visually legible text in reading order. It forbids inferring, completing, correcting, or inventing unclear text, omits unreadable text, and requests only the transcription. Keep this contract aligned in the bridge sample, bridge backfill, and Windows sample paths.
- **Hard limit**: files larger than 100 MB are skipped (logged as warnings, surfaced in the PDF text sample progress UI).

### Rich PDF Extraction (`rich-pdf-extract` op, Railway worker)
- Extracts structured product data from tech-pack / licensing-sheet PDFs into `dam.pdf_rich_extraction` → `style_groups.rich_metadata`. Code: `apps/worker/src/handlers/rich-pdf.ts`.
- The worker supports Anthropic Message Batches at low effort for Claude models (defaulting to `claude-haiku-5-5` when unset) and direct `meta-direct/*` calls when `rich_pdf_extraction` selects a pooled `meta-direct/*` model (PR #1896). A pending batch records the model it was submitted with; its results and retries keep that model even if the selection changes.
- It uses the shared Anthropic key, falling back to the worker's `ANTHROPIC_API_KEY`.
- General rule: for a cacheable, high-volume LLM batch, prefer the direct provider API over OpenRouter. See `docs/RICH_PDF_EXTRACTION.md` and `docs/KNOWN_QUIRKS.md` #64.

### Worker provider call reporting

Filter Railway worker logs for `openrouter-call`. Nonempty windows report their
actual start, end and duration, including a partial window at graceful shutdown.
Rows group calls by task, model and host. When OpenRouter does not identify a
provider, the row uses `openrouter`. The direct endpoints use `openai-direct`
and `straitly` on both success and failure.

`error_class` counts final failed calls. `retry_error_class` counts failed
requests that were retried. Latency percentiles describe the final request and
exclude time spent waiting between attempts. `schema_error_class` counts parse
and validation failures separately, including JSON repair. Clients that bypass
this worker call path have separate reporting.

### ERP Product Category Classification
- Uses OpenRouter to classify ERP items into product categories when deterministic MG code rules can't resolve them.
- **Decision-model sorting (bake-off 2026-12-08, `docs/bake-offs/2026-12-08-erp-sorting-decision-model.md`):** when `erp_classification_batch` is a decision model (default when blank: `liquid/d1.3-ultra`, OpenRouter `/api/alpha/decisions`), `erp-classify` sorts each item with one `choice` call and retries a failed call on `erp_classification_batch_fallback` (default `subq-direct/subq-snap-1.3`, SubQ `/v1/systemone`). Owner rulings still override. A Model Pool refusal stops the run and never uses the backup; when both models fail, the run keeps its place and retries. Client: `apps/worker/src/decisions.ts`.
- **SubQ Savant batch mode (owner decision 2026-12-02, "Yes, switch to Savant"):** when `admin_config.AI_TASK_MODELS.erp_classification_batch` is `subq-direct/subq-savant-1.4`, `erp-classify` sorts up to 60 items in ONE call (150 timed out live; 80 took 3 min) to SubQ's Chat Completions API (`apps/worker/src/subq.ts`, `handlers/erp-subq-batch.ts`), sending every past `approved`/`auto_applied` decision as examples (human-reviewed first; about 150k tokens). Key: POP Admin Portal (provider `subq`, see `docs/runbooks/ai-provider-key-rotation.md`); value also in 1Password `vibe_coding` "subq api key for subq.ai SubQ Snap and SubQ Savant". Calls take about 5 minutes, so the client streams (to stay under the 300 s header timeout) and does not retry a timeout. Held-out test results: [bake-off record](bake-offs/2026-12-02-erp-sorting-subq-savant-batch.md). A blank setting uses the decision-model default above; the per-item path below runs only when the setting names another model. Only sorting reads this key.
- **Owner sorting rulings (2026-12-03):** doormats and floor mats are Floor; MDF blocks are Tabletop; small photo frames (die-cut MDF photo frames) are Tabletop.
  Wood piggy banks are Tabletop. The Wall exception for MDF signs with an easel back applies when the description indicates the sign is tall. Other easel-back signs follow the usual category guidance, with low confidence when the category is unclear. The Savant and per-item prompts use `ERP_OWNER_RULINGS` (`handlers/erp-subq-batch.ts`); the decision models use `ERP_DECISION_CRITERIA` (`handlers/erp.ts`). When changing rulings, update both and bump all three saved prompt versions.
- **Functional wall (owner ruling 2026-12-04):** anything functional that hangs on a wall is Wall, never Workspace, Storage or Tabletop: corkboards, memo boards, dry erase/chalk/letter/peg boards, wall shelves, hooks, key holders, wall mail organizers, coat racks, framed or wall calendars, and anything else fitting that pattern. Items that stand on a desk or table (easels, lap desks, folding display shelves, perpetual or countdown calendars) are not. Countdown calendars are Tabletop and perpetual calendars are Workspace ([owner ruling 2026-12-22](https://github.com/popcre/shared-db/blob/main/docs/business-rules/merchandise-and-product-taxonomy.md#countdown-and-perpetual-calendars)). Paint-your-own planter kits are Garden. `ownerRulingCategory` enforces it on Savant and decision-model answers. The per-item path gets the prompt text only.
- Model config: portal feature `erp_classification_batch` (sorting, with its backup); `text_classification` for the older per-item path.
- **Short product descriptions (bake-off 2026-12-08, `docs/bake-offs/2026-12-08-short-description-writer-model.md`):** `shorten-item-descriptions` reads the portal feature `item_short_description` (live since 2026-12-09: `meta-direct/muse-ember-1.1`) and retries a failed item on its backup (live: `subq-direct/subq-savant-1.4`). It no longer reads `text_classification`.
- **Character pre-fill (bake-off 2026-12-18, `docs/bake-offs/2026-12-18-all-licensor-character-picker.md`):** the worker (`apps/worker/src/handlers/character-prefill.ts`) checks every 5 minutes for licensed styles created since `admin_config.CHARACTER_PREFILL.since` and stores a suggestion in shared-db `plm.style_character_suggestion`. Off unless `CHARACTER_PREFILL.enabled` is true. Model: portal feature `character_prefill`. Picked at 0.86; any score from 0.50 up to 0.95 sends the style to a person. It never suggests an "As Portrayed By" actor entry: the model cannot reliably tell a poster or photograph from other art (tested 2026-12-28, same record). A suggestion is never final and never replaces a person's answer.
- Confidence < 65% → status `pending` (requires human review in the Review Queue).
- Confidence ≥ 65% → status `auto_applied`.

---

## 2. Execution Rules for AI Coding Assistants

### Read Before Coding
Before implementing any change, read:
1. `PROJECT_BIBLE.md` — non-negotiable rules (this always wins in a conflict)
2. The relevant doc(s): `SCHEMA.md`, `PATH_UTILS.md`, `API_CONTRACTS.md`, `deployment.md`
3. State which rules apply to the task before writing code

### Change Discipline
- Prefer small, focused diffs over refactors
- If a task touches DB schema or API shapes, update the matching doc in the same commit
- No fix-on-fix: if the same bug persists after two attempts, stop and re-read the relevant docs before trying a third approach
- Don't add features, error handling, or abstractions beyond what was asked

### Fail-Fast Rules
- If a scan reports `files_checked = 0`, treat it as an error unless the scan roots were explicitly validated as empty
- Never return a success response when a core operation processed nothing
- Timestamps must always come from the filesystem (agent-supplied), never from `now()` or defaults

### Truthfulness
- Don't claim something was tested unless the tool actually ran it
- If tests exist, run them; otherwise say "not executed" explicitly

---

## 3. Golden Rule (Repeated Here For Emphasis)

The DAM must **never** modify file timestamps (`mtime`/`birthtime`) on source art files.

Before touching any file, record its original timestamps. After, verify and restore if changed. If restoration fails, halt processing and report a critical error.

This is the single most important invariant in the entire system. See `PROJECT_BIBLE.md §15` for full details.
