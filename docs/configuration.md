---
summary: Configuration reference: admin_config keys (AI capability overrides, Spaces, image-similarity tunables), env vars and per-app runtime settings.
kind: living
status: current
read-when: adding or changing configuration, env vars or feature flags
---

# Configuration Reference

## AI model capability overrides

`admin_config.AI_MODEL_CAPABILITY_OVERRIDES` is optional JSON keyed by the bare
OpenRouter model ID. It may set `tools`, `tool_choice`, `tool_choice_modes`,
`structured_outputs`, `json_object`, `image_input`, and an ordered `prefer`
list. It contains no credentials. The worker refreshes it once per minute and
merges it over the cached live model catalog.

```json
{"meta/muse-spark-1.3":{"tool_choice_modes":["auto"],"prefer":["json_schema","json_object","tool_auto"]}}
```

## Frontend — Build-Time Config

The frontend has **no runtime env vars**. All configuration is baked into the bundle at build time.

### Hardcoded Supabase config (`src/lib/app-mode.ts`)

```typescript
const POPDAM_SUPABASE_URL = "https://qsllyeztdwjgirsysgai.supabase.co";
const POPDAM_ANON_KEY = "sb_publishable_...";
```

Both PopDAM and PopSG modes use the same Supabase project. Mode controls UI and routing only. The anon key is publishable client config, not a service credential; see quirk #1 in [KNOWN_QUIRKS.md](KNOWN_QUIRKS.md) for why it is hardcoded rather than in env vars.

### Build-time env vars (optional, CI-only)

| Var | Purpose | Injected by |
|-----|---------|-------------|
| `APP_COMMIT` | Short git SHA shown in header | `publish-frontend.yml` |
| `APP_DATE` | ISO commit timestamp shown in header | `publish-frontend.yml` |

These are optional; omitting them leaves the version display blank in the header. They are defined in `vite.config.ts` via `define: { __APP_COMMIT__: ..., __APP_DATE__: ... }`.

---

## GitHub Actions Secrets

### Frontend (publish-frontend.yml)

| Secret | Type / source | Purpose |
|--------|---------------|---------|
| `GHCR_PAT` | Classic PAT (`write:packages`) owned by a package admin | Preferred frontend GHCR publish credential when present; required while package Actions access blocks `GITHUB_TOKEN` writes |
| `GHCR_USERNAME` | Optional GitHub username for `GHCR_PAT` owner | Currently unused by `publish-frontend.yml`; keep only if a future workflow uses a non-`github.actor` username |
| `COOLIFY_TOKEN` | Coolify API token (deploy permission) | Trigger Coolify deployment |
| `COOLIFY_WRITE_TOKEN` | Coolify API token scoped to the PopDAM frontend application | Pin Coolify to the immutable image tag (PATCH) |
| `COOLIFY_APP_UUID` | Coolify app UUID | Coolify app identifier |
| `COOLIFY_URL` | Coolify API base URL | Coolify API base URL |

Frontend GHCR pushes authenticate with `GHCR_PAT` when the secret exists; otherwise they fall back to the workflow's implicit `GITHUB_TOKEN` (`packages: write`). For `GITHUB_TOKEN` to push the existing `ghcr.io/u2giants/popdam-frontend` package, the package settings must grant repository `u2giants/popdam3` **Write** under "Manage Actions access." Without that package permission or a valid `GHCR_PAT`, `docker push` fails with `permission_denied: write_package`; in June 2026 this left production stuck on an old frontend because no newer `:latest` image reached GHCR.

Coolify also needs pull access from the VPS. The deployment helper reads the host Docker credential file (`/root/.docker/config.json`) when pulling the private frontend image. If GitHub Actions publishes successfully but Coolify logs registry `unauthorized`, refresh the VPS Docker login for `ghcr.io`; never document or commit the token value.

### Supabase deploy (deploy-supabase.yml)

| Secret | Type / source | Purpose |
|--------|---------------|---------|
| `SUPABASE_ACCESS_TOKEN` | Supabase personal access token | Authenticate edge-function deploys and type generation |
| `EXTERNAL_SUPABASE_PROJECT_ID` | Supabase project ID | Target Supabase project |

Database migration secrets live only in canonical `u2giants/shared-db`.
Do not add `EXTERNAL_SUPABASE_DB_PASSWORD`, `SUPABASE_DB_PASSWORD`,
`SUPABASE_DB_URL`, `POSTGRES_URL`, or equivalent direct database credentials to
this app repo.

### Bridge Agent (publish-bridge-agent.yml)

| Secret | Type / source | Purpose |
|--------|---------------|---------|
| `GHCR_PAT` | GitHub PAT (`write:packages`) | Push Docker image to GHCR |
| `SUPABASE_URL` | Supabase project URL | Notify cloud of new version |
| `EXTERNAL_SUPABASE_SERVICE_ROLE_KEY` | Service role key | Update `BRIDGE_LATEST_BUILD` in admin_config |

### Helper (publish-popdam-helper.yml)

| Secret | Type / source | Purpose |
|--------|---------------|---------|
| `GH_TOKEN` | GitHub PAT | Create/update GitHub Release |
| `CSC_IDENTITY_AUTO_DISCOVERY` | Literal `false` when signing is disabled | Suppresses implicit keychain discovery until certs are provisioned |
| `CSC_LINK` | Base64 Developer ID `.p12` or secure file URL | macOS Developer ID signing certificate |
| `CSC_KEY_PASSWORD` | `.p12` export password | Unlocks `CSC_LINK` |
| `APPLE_ID` | Apple ID email | Notarization account |
| `APPLE_APP_SPECIFIC_PASSWORD` | Apple app-specific password | Notarization authentication |
| `APPLE_TEAM_ID` | Apple Developer Team ID | Notarization team |

macOS signing/notarization is wired but secrets are **not yet configured**. With signing secrets absent, the workflow ships an unsigned DMG and skips notarization. Windows signing is not wired; SmartScreen still warns until a separate OV/EV cert path is added. See [HANDOFF.md](../HANDOFF.md).

### Windows Agent (publish-windows-agent.yml)

| Secret | Type / source | Purpose |
|--------|---------------|---------|
| `GITHUB_TOKEN` | Auto-provided | Create GitHub Releases |
| `SUPABASE_URL` | Supabase project URL | Notify cloud of new version |
| `DEPLOY_WEBHOOK_KEY` | Deploy key | Authenticate `notify-build` call to agent-api |

---

## Supabase — `admin_config` Table

Runtime configuration lives in the `admin_config` table (`key`, `value` jsonb columns). Managed through Settings in the web UI. Key entries:

| Key | Purpose |
|-----|---------|
| `OPENROUTER_API_KEY` | API key for AI tagging and PDF vision (feeds bridge/windows agents via heartbeat) |
| `POPDAM_MOUNT_PATH` | NAS root path for PopDAM scan |
| `POPSG_MOUNT_PATH` | NAS root path for PopSG crawl |
| `AGENT_API_KEY` | Pre-shared key agents include in every request |
| `DIGITAL_OCEAN_SPACES_*` | DigitalOcean Spaces non-secret config (bucket, region, endpoint, public_base_url) |
| `COLDLION_*` | ERP API credentials |
| `BULK_OPERATIONS` | State for all bulk jobs (see `docs/BULK_JOBS.md`) |
| `SEARCH_MODE` | `keyword` (default) or `hybrid`; keep keyword until search security, coverage, quality, fallback, and rollback gates pass |
| `SEARCH_AUTO_EMBED_ENABLED` | Boolean search-index freshness switch; absent/false is off, true permits one bounded worker batch per minute |
| `POPSG_SEARCH_MODE` / `POPSG_SEARCH_MIN_SEMANTIC_SCORE` | PopSG meaning-based search (name-vector expansion) in `dam-search-ai`: `keyword` (default; absence = keyword) or `hybrid`; live production value `hybrid` since 2026-11-06 per owner ruling. `POPSG_SEARCH_MIN_SEMANTIC_SCORE` is the semantic floor, returned by `dam-search-ai` action `popsg-query-embedding`; hybrid embedding failures return an error and Retry; only catalog product codes intentionally skip embedding. |
| `TEXT_EMBED_URL` / `TEXT_EMBED_KEY` | apps/text-embed (SigLIP2 text tower) endpoint and shared secret; the edge `dam-search-ai` function embeds typed queries with it from Supabase function secrets |
| `REBUILD_ASSET_BATCH_SIZE` | Files checked in each `rebuild_style_groups_batch` call of the Style Group rebuild. Live value **200**; without the row the worker uses 100. 500 was tried on December 25 and 26, 2026 and rejected: 2,023 s and 1,884 s in calls and a longest call of 50 s, against 1,109 s and 1,319 s and 17 s at 200 on December 23 and 24. The function also changed on December 24 (popcre/shared-db#8214), so the cause of the slowdown is not separated. 1,000 was not tried. On December 27, at 200 with the later function change (popcre/shared-db#8417) and after a database upgrade, calls took 251 s. The function's limit is 120 s a call. Never change the value while a rebuild is running. Figures: [#2209](https://github.com/u2giants/popdam3/issues/2209#issuecomment-8087329088). |
| `SCAN_REQUEST` | Pending scan trigger flags for agents |
| `STYLE_GUIDE_CRAWL_REQUEST` | Pending PopSG crawl trigger |
| `ERP_LAST_SYNC_DATE` | Watermark for incremental ERP sync |
| `ERP_CATEGORY_CUTOFF_DATE` | Items before this date have mg_category nulled (legacy) |
| `BRIDGE_LATEST_BUILD` | Latest published bridge agent build: `{ version, sha, published_at, ... }`. The `sha` (git commit) is the immutable identity the admin UI compares the agent's reported `build_sha` against to detect drift — see the "Agent `version` can lie" quirk in `AGENTS.md`. |
| `AI_TASK_MODELS`, `AI_MODEL_POOL`, `PDF_EXTRACTION_CONFIG`, `AI_MODELS` | Retired 2026-12-24: not read, saving refused. Models are chosen only in the POP Admin Portal ([ruling](decisions/2026-12-24-models-only-in-central-admin.md)). |
| `BLANK_THUMB_CLEANUP_REQUEST` | Pending blank thumbnail cleanup trigger |
| `UPDATE_REQUEST` | Bridge agent self-update trigger |
| `CHECKIN_VERIFICATION_ENABLED` | **Feature flag** (boolean). When true, Seafile-sourced check-ins park in `verifying` until the bridge agent confirms receipt on the Synology (size + quick-hash); when false/absent they complete immediately on upload. Activated 2026-06-09. Set to `false` for instant rollback — no redeploy. See the "Seafile check-ins park in `verifying`" quirk in `AGENTS.md`. |

### AI model dropdown refresh

Settings → AI Models and Settings → Processing model pickers request the catalog through `admin-api`, which uses the saved `admin_config.OPENROUTER_API_KEY` to fetch OpenRouter's account-scoped `/api/v1/models/user` endpoint. Provider keys are write-only in browser Settings: reads return whether a key is saved, never its value; blank inputs keep the saved key, and clearing requires an explicit action. Image Tagging and Vision Bake-Off then apply the same filter: image-capable models that support tool calling, OpenRouter `response_format` JSON-schema structured outputs, or JSON mode (`response_format: { "type": "json_object" }`). Any `:batch` model (OpenRouter or `google-direct/<model>:batch`) appears only in the primary Image Tagging selector; fallback, PDF and Bake-Off selectors exclude it, and the server rejects it there. When a catalog refresh returns a warning, every selector keeps the last available catalog and shows the warning. JSON-mode outputs are parsed and must include the required `tags`, `ai_description`, `scene_description`, and `content_type` fields before the worker stores a result.

The Model Pool catalog in Settings → AI Settings → Step 1 · Model Pool is the POP Admin Portal's own list, with endpoint-specific allow-lists across all six provider cards: OpenRouter, Google Gemini (direct), Meta (Muse, direct), ScaleDown (direct), OpenAI (`openai-direct/*`), and Anthropic (`anthropic-direct/*`). It lists every model with capability chips (Vision, Tools, JSON schema, JSON mode, Batch), structured-output summary, and OpenRouter pricing per 1M tokens. Google AI (direct) loads live Gemini models from Google's models API when `GOOGLE_AI_API_KEY` is saved (generateContent only; fallback entry `google-direct/gemini-3.8-flash:batch` when the key or catalog is unavailable). OpenAI (`openai-direct/*`, routed directly to `api.openai.com` by `apps/worker/src/openai-route.ts`) and Anthropic (`anthropic-direct/*`) load live model catalogs from their `/v1/models` endpoints when `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` are saved; Meta (Muse, direct) fetches live models with built-in vision fallbacks; and ScaleDown (direct) merges live `/v1/models` entries with all four published task models (`scaledown/classify`, `scaledown/compress`, `scaledown/extract`, `scaledown/summarize`). Per-provider catalog fetch errors (such as HTTP 401 on an invalid key) surface inline on that provider's card instead of silently returning 0 models. Pricing attaches from OpenRouter account twins (`google/<id>`, `:batch`, `-001`, bare vendor IDs) and then the public OpenRouter price list. A per-model checkbox turns a model on or off for the whole program; search and capability/ticked filters narrow the list; bulk actions turn shown rows on or off; **Reset to all models** returns to the include-new-catalog-models default. **Save** writes and reads back only the pool setting, without saving unrelated AI settings. The pool filters choices in Step 2 · AI Features, Vision Bake-Off, and PDF vision dropdowns, while each dropdown only shows providers its existing route supports and labels the capabilities that task requires. Direct Gemini Batch remains limited to primary Image Tagging; ScaleDown is limited to PDF Text Extraction (and the Vision Bake-Off). Meta Direct remains available to existing supported consumers, including Image Tagging, PopSG PDF transcription, and text-classification paths. A saved choice outside the pool remains visible only while it is the current selection, with a warning, so an existing setting is not silently cleared. The pool does not restrict model execution or alter saved task selections.

The Railway worker reads every model choice and backup from the POP Admin Portal, refreshed every 5 minutes. See [Model rules](MODEL_RULES.md#where-models-are-chosen).

Vision Bake-Off compares five models per run. Each result records the model latency, OpenRouter-reported prompt/completion/total token usage, and an estimated USD cost based on the current OpenRouter account pricing fetched from `/api/v1/models/user` when the worker processes the run. The pricing snapshot is stored with the result so historical runs are not reinterpreted if OpenRouter later changes prices.

For image input, the bake-off uses the best cloud-reachable rendition: PDF assets prefer the latest 1500px PDF page image stored on `pdf_text_samples.thumbnail_url`; other assets fall back to the 800px `assets.thumbnail_url`. The selected rendition is recorded in `ai_tag_bakeoff_results.raw_output._popdam_image_rendition` as `pdf_hires_1500` or `thumbnail_800`. This does not change production Image Tagging, which still reads `assets.thumbnail_url`.

The bake-off also stores best-effort OpenRouter route evidence in `ai_tag_bakeoff_results.raw_output._popdam_provider`. The worker sends `X-OpenRouter-Metadata: enabled`, captures `X-Generation-Id`/OpenRouter headers, tries to parse success and error-body `openrouter_metadata`, and enriches from `/api/v1/generation` when possible. The UI shows the resulting provider/endpoint beside time, tokens, and cost and summarizes provider success/failure patterns per run. Old rows, OpenRouter cache hits, and some edge/auth/rate-limit failures can still show `unknown`.

**⚠️ Reality check (2026-07-14):** only the `/api/v1/generation`-enriched *serving* endpoint reliably shows up. The `openrouter_metadata.attempts[]` / `endpoints.available` parsing — the part that would reveal *which endpoints failed* — reads fields that are **undocumented and appear to never populate** (docs list no such fields or `X-OpenRouter-Metadata` header; 0 of 251 prod rows had a `_popdam_provider` blob at check time; a live probe was blocked by the account's OpenRouter data-policy). Do not rely on a failed-endpoint list appearing. To force/diagnose a specific endpoint, use `AI_TASK_MODELS.vision_tagging_provider` (pin + `allow_fallbacks: false`; hard failure names the provider). See `docs/KNOWN_QUIRKS.md` #59/#60.

Vision Bake-Off sampling is random, not recent-first. When the admin does not
provide explicit asset IDs, `create-ai-tag-bakeoff-run` samples eligible
thumbnail-backed assets by random UUID pivots and deduplicates by `quick_hash`,
`sku + filename`, and filename, preferring non-`TECHPACK` copies over duplicated
tech-pack copies. This avoids one freshly ingested SKU/folder copy dominating a
run.

Character/property outputs are grounded after the model responds. The prompt
allows both `character_ids` and `character_names`; the worker accepts UUIDs only
when they agree with the selected/evidenced property, resolves exact character
names from the `characters` table, and stores rejected/unresolved taxonomy
details in `raw_output._popdam_debug`. A model can correctly name a character in
the description but still produce no `character_ids` if the canonical character
row is missing.

The base description guidance is code-owned in
`supabase/functions/_shared/tag-asset-contract.js`. It tells models to write
`ai_description` as concise search metadata for designers/salespeople and
`scene_description` as a literal visual description. `TAGGING_INSTRUCTIONS`
should be used only for short organization-specific additions, not to paste a
second full prompt; every extra token is paid on each tagged asset.

OpenRouter can return unavailable placeholder aliases with negative pricing. The UI treats negative prompt/completion pricing as unavailable and filters those entries out rather than displaying the sentinel price.

---

## Supabase — Vault Secrets

Sensitive values that edge functions access via `select * from vault.decrypted_secrets`. Managed in the Supabase dashboard → Vault.

Key secrets: `BREVO_API_KEY` (email invites), `OPENROUTER_API_KEY` (AI models), DigitalOcean Spaces credentials.

---

## Windows Agent (`apps/windows-agent`) runtime

The agent loads its environment at startup. Invalid integer settings use the listed default and are reported at startup. Blank settings use the default. Cloud configuration received by heartbeat can update rendering and NAS settings at runtime.

| Var | Purpose |
|-----|---------|
| `POPDAM_SERVER_URL` | Preferred server URL. Falls back to `SUPABASE_URL`. |
| `SUPABASE_URL` | Fallback server URL. One server URL is required to start. |
| `AGENT_KEY` | Agent authentication key. Default blank; a persisted key may be loaded. |
| `AGENT_NAME` | Agent name. Default `windows-render-agent`. |
| `POPDAM_PAIRING_CODE` | One-time pairing code. Falls back to `PAIRING_CODE`, then `BOOTSTRAP_TOKEN`, then blank. |
| `PAIRING_CODE` | First pairing code fallback. Default blank. |
| `BOOTSTRAP_TOKEN` | Second pairing code fallback. Default blank. |
| `DO_SPACES_KEY` | Spaces access key. Default blank; heartbeat can supply it. |
| `DO_SPACES_SECRET` | Spaces secret. Default blank; heartbeat can supply it. |
| `DO_SPACES_BUCKET` | Spaces bucket. Default `popdam`; heartbeat can supply it. |
| `DO_SPACES_REGION` | Spaces region. Default `nyc3`; heartbeat can supply it. |
| `DO_SPACES_ENDPOINT` | Spaces endpoint. Default `https://nyc3.digitaloceanspaces.com`; heartbeat can supply it. |
| `NAS_HOST` | NAS host. Default blank; heartbeat can supply it. |
| `NAS_SHARE` | NAS share. Default blank; heartbeat can supply it. |
| `NAS_MOUNT_PATH` | NAS mount path. Default blank; heartbeat can supply it. |
| `RENDER_CONCURRENCY` | Concurrent render jobs. Default 6, range 1–32. The server can update this limit. |
| `POLL_INTERVAL_MS` | Poll interval in milliseconds. Default 3,000, range 1–300,000. |
| `ILLUSTRATOR_PATH` | Optional Illustrator executable override. Default unset. |
| `GS_PATH` | Optional Ghostscript executable override. Default unset. |
| `IM_PATH` | Optional ImageMagick executable override. Default unset. |
| `INKSCAPE_PATH` | Optional Inkscape executable override. Default unset. |
| `POPPLER_PATH` | Optional Poppler executable or directory override. Default unset. |
| `PSD_TOOLS_PYTHON` | Optional Python executable for the PSD fallback. Default blank disables it. Whitespace is trimmed. |
| `POPDAM_DATA_FILE` | Optional persisted agent configuration file override. Default is the PopDAM directory under Windows application data. |
| `_SAVED_AGENT_ID` | Internal value loaded from persisted pairing data. Default blank. |

Tool overrides are read on demand. Windows owns `ProgramData`, `LOCALAPPDATA` and `USERPROFILE`. The shared logger reads `LOG_LEVEL`. Indra provisioning and OCR use `INDRA_OCR_PYTHON` and `INDRA_OCR_MODEL_DIR` at runtime. The updater reads `POPDAM_LAUNCHER`, `POPDAM_PREVIOUS_VERSION` and `POPDAM_ROLLBACK_DIST`. The maintenance controller passes `POPDAM_LEASE_ROOT`, `POPDAM_LEASE_JSON` and `POPDAM_LEASE_ACTION` to its child process. `TENANTS` is checked only to refuse the retired configuration. Build identity comes from the installed package and runtime. Test settings stay with their tests.

---

## Bridge Agent (`apps/bridge-agent`)

The agent reads its startup environment and receives cloud configuration by heartbeat. Invalid integer settings use the listed default and are reported at startup. Blank settings use the default.

| Var | Purpose |
|-----|---------|
| `POPDAM_SERVER_URL` | Preferred server URL. Falls back to `SUPABASE_URL`; one is required. |
| `SUPABASE_URL` | Fallback server URL. |
| `AGENT_KEY` | Agent authentication key. Default blank; a persisted key may be loaded. |
| `AGENT_NAME` | Agent name. Default `bridge-agent`. |
| `POPDAM_PAIRING_CODE` | One-time pairing code. Falls back to `PAIRING_CODE`, then blank. |
| `PAIRING_CODE` | Fallback pairing code. Default blank. |
| `SUPABASE_ANON_KEY` | Optional Realtime watcher key. Blank uses heartbeat-only delivery. |
| `DO_SPACES_KEY` | Spaces access key. Default blank; heartbeat can supply it. |
| `DO_SPACES_SECRET` | Spaces secret. Default blank; heartbeat can supply it. |
| `DO_SPACES_BUCKET` | Spaces bucket. Default `popdam`; heartbeat can supply it. |
| `DO_SPACES_REGION` | Spaces region. Default `nyc3`; heartbeat can supply it. |
| `DO_SPACES_ENDPOINT` | Spaces endpoint. Default `https://nyc3.digitaloceanspaces.com`; heartbeat can supply it. |
| `NAS_CONTAINER_MOUNT_ROOT` | Agent's container-side NAS root. Default `/nas`. |
| `SCAN_ROOTS` | Comma-separated scan roots. Default blank. |
| `THUMB_CONCURRENCY` | Thumbnail concurrency. Default 0, range 0–32. The server wins; zero uses the built-in limit of 2 when the server has no value. |
| `INGEST_BATCH_SIZE` | Ingest batch size. Default 0, range 0–2,000. The server wins; zero uses the built-in size of 100 when the server has no value. |
| `HEARTBEAT_WATCHDOG_MINUTES` | Watchdog duration. Default and minimum 10 minutes. Finite fractional values of at least 10 are accepted, with no configured maximum. |
| `NAS_FILE_ACTIVITY_URL` | Read-only saved-by lookup fallback URL. Default blank. The heartbeat's `NAS_FILE_ACTIVITY` wins when both its URL and token are set. |
| `NAS_FILE_ACTIVITY_TOKEN` | Saved-by lookup fallback token. Default blank. The heartbeat's token wins with its URL. |
| `POPDAM_UPDATER_DIR` | Shared folder for updater requests and status. Default blank. |
| `POPDAM_BUILD_SHA` | Build identity fallback, default `unknown`. The image's build information takes precedence. |
| `POPDAM_IMAGE_TAG` | Image tag fallback, default `unknown`. The image's build information takes precedence. |
| `POPDAM_DATA_FILE` | Persisted agent configuration file. Overrides the file under `POPDAM_DATA_DIR`. |
| `POPDAM_DATA_DIR` | Persisted configuration directory. Default `/data`. |
| `_SAVED_AGENT_ID` | Internal value loaded from persisted pairing data. Default blank. |

The Compose file maps the NAS volume to the container. `NAS_CONTAINER_MOUNT_ROOT` tells the agent where to read it. `SUPABASE_SERVICE_ROLE_KEY` and `AGENT_API_KEY` belong to server-side components.

The shared logger reads `LOG_LEVEL`. The protected self-update path reads `POPDAM_COMPOSE_PATH` and `POPDAM_CONTAINER_NAME`. Shared Indra code reads `INDRA_OCR_PYTHON` when needed. `TENANTS` is checked at startup only to refuse the retired configuration. Test settings stay with their tests.

---

## Cloud Worker (`apps/worker`)

Runs on Railway. Environment variables are set in the Railway project dashboard. Invalid integer settings use the listed default and are reported at startup. Blank settings use the default.

| Var | Purpose |
|-----|---------|
| `SUPABASE_URL` | Required Supabase project URL. |
| `SUPABASE_SERVICE_ROLE_KEY` | Required database service-role key. |
| `SUPABASE_SECRET_KEY` | Optional key for Supabase Edge Function calls. Default blank. |
| `AI_KEY_ENCRYPTION_SECRET` | Unseals AI provider keys from the POP Admin Portal store. Default blank. The production credential is in 1Password under POP Admin Portal - Key Encryption (production). |
| `COLAB_VISION_BASE_URL` | Optional Colab vision endpoint fallback. Default blank. The central Colab vision configuration wins. |
| `COLAB_VISION_API_KEY` | Optional Colab vision key fallback. Default blank. The central configuration wins. |
| `WORKER_POLL_INTERVAL_MS` | Poll interval in milliseconds. Default 1,000, range 1–300,000. |
| `WORKER_MAX_CONCURRENT_RUNS` | Daytime job limit. Default 1, range 1–4. The owner permits up to 4 when jobs do not collide and other work stays healthy. |
| `WORKER_MAX_CONCURRENT_RUNS_OFF_HOURS` | Job limit from 10 PM to 5 AM EST/EDT. Defaults to the validated daytime limit, range 1–20. The owner permits up to 20 under the same conditions. |
| `AI_BATCH_CONCURRENCY` | Parallel AI calls per batch. Default 50, range 1–200. |
| `AI_BATCH_SIZE` | Assets per AI tagging batch. Default 50, range 1–1,000. |
| `RICH_PDF_RETRY_AFTER_HOURS` | Failed extraction cooldown in hours. Default 24. Positive finite fractions are accepted. Unchanged successful extractions stay skipped. |
| `RICH_PDF_META_BATCH_SIZE` | Meta extraction batch size. Default 20, range 1–1,000. |
| `RICH_PDF_BATCH_SIZE` | Regular extraction batch size. Default 1,000, range 1–10,000. |
| `META_CONTRIBUTOR_CONCURRENCY` | Concurrent Meta Contributor calls. Default 2, range 1–32. |
| `ZAI_CODING_CONCURRENCY` | Z.ai Coding fallback cap. Default 6, range 0–32. Zero disables it. An explicit central value wins, and a blank central value uses 6. |
| `ZAI_CODING_ONLY` | Retired. Read on demand to warn for `on`, `true`, `1` or `yes`; it does not change routing. |
| `TEXT_EMBED_URL` | Optional text embedding endpoint fallback. Default blank. The central value wins. |
| `TEXT_EMBED_KEY` | Optional text embedding key fallback. Default blank. The central value wins. |
| `BULK_OPERATION_ALERT_WEBHOOK_URL` | Destination for terminal `rebuild-style-groups` failure alerts. Default blank; undelivered alerts are logged. Use the deployed alert function URL with its shared secret. See the alert section below. |
| `TEAMS_ALERT_WEBHOOK_URL` | Teams Workflows destination for missing AI key alerts, once per provider and reason per hour. Default blank; undelivered alerts are logged. |

The logger reads `LOG_LEVEL` at initialization. The heartbeat reads `RAILWAY_GIT_COMMIT_SHA` and `GIT_COMMIT_SHA` to report the deployed build. Provider-health test detection reads `NODE_ENV`, `VITEST`, and `NODE_TEST_CONTEXT`.

The worker reads the Straitly key from the POP Admin Portal sealed store. See [AI provider key rotation](runbooks/ai-provider-key-rotation.md).

**Critical:** the six AI provider keys — Anthropic, OpenAI, OpenRouter, Google,
Meta and ScaleDown — are read **only** from the POP Admin Portal sealed store
(`core.ai_app_provider_key`) by the worker, edge functions and agents. They are
not `admin_config` keys and not Railway env vars; `admin-api set-config`
refuses them and `get-config` reports only whether each is configured (from the
central store). A missing or undecryptable key fails with a named
`CENTRAL_AI_KEY_UNAVAILABLE` error. Rotation: `docs/runbooks/ai-provider-key-rotation.md`.

---

The background worker reports each invalid optional integer setting by name at startup and uses its existing default. The off-hours job limit falls back to the validated day limit.

Evidence: apps/worker/src/config.test.ts

<!-- kb-decision {"id":"popdam3.worker-startup-setting-validation-worker-startup-setting-validation","kind":"incident","scope":"worker-startup-setting-validation","authority":"application","date":"2026-12-27","status":"settled","source":"docs/configuration.md#cloud-worker-appsworker","terms":["startup settings","integer setting validation","worker job limits"],"bindings":[],"includes":["The background worker reports each invalid optional integer setting by name at startup and uses its existing default. The off-hours job limit falls back to the validated day limit."],"excludes":[],"exception_to":[],"supersedes":[]} -->

## Bulk-operation failure alerts (`supabase/functions/bulk-operation-alert`)

The owner's alert destination is the mailbox **hello@popcre.com**, which is not a webhook.
The `bulk-operation-alert` edge function is the receiving endpoint: the Railway worker POSTs
its terminal-failure JSON to the function, and the function emails it via the shared Brevo
helper (the same path `send-invite-email` uses).

Request body — exactly what `alertTerminalFailure` in `apps/worker/src/terminal-outcomes.ts` sends:

| Field | Notes |
|-------|-------|
| `type` | Always `bulk_operation_failed` |
| `operation` | e.g. `rebuild-style-groups` |
| `run_id` | Run identifier |
| `status` | Always `failed` for an alert |
| `stage` | Optional |
| `error` | Optional failure message |
| `reason_code` | Optional |
| `progress` | Open-ended object; `licensor` / `property` / `style_group` / `scope` keys are rendered as scope lines when present |
| `started_at`, `ended_at` | ISO timestamps |

Supabase function secrets:

| Secret | Required | Purpose |
|--------|----------|---------|
| `BREVO_API_KEY` | Yes | Already used by `send-invite-email` |
| `BULK_OPERATION_ALERT_SECRET` | Yes | Shared secret. With it unset the function refuses every request with 500 rather than becoming an open mail relay. |
| `BULK_OPERATION_ALERT_EMAIL_TO` | No | Overrides the default recipient `hello@popcre.com` |

Auth follows the repo's existing `x-agent-key` shape: the shared secret in the `x-alert-key`
header. Because the worker's alert POST sends only `content-type` and its destination is a bare
URL, the secret is also accepted as the `key` query parameter — that is the only channel a
URL-configured webhook has. `verify_jwt = false` for this function; it enforces its own secret.

The function returns 2xx **only** when Brevo accepted the message (502 otherwise), so the
worker's "alert delivery failed" logging keeps meaning what it says.

---

## POP DAM Helper (`apps/popdam-helper`)

The desktop app stores its configuration in a local file (`dam-config.json`, path varies by OS) and uses Electron's `safeStorage` for encrypted credential storage. The user provides:

1. **Supabase URL** — pre-populated from `dam-config.json` distributed with the installer
2. **Email + password** — stored in `safeStorage` after first sign-in
3. **Anon key** — bundled in `dam-config.json`

No `.env` file is used by the Helper.

---

## Traefik / VPS

Runtime Traefik configuration lives in `/data/coolify/proxy/dynamic/` on the VPS host (bind-mounted into the `coolify-proxy` container). Files here are loaded live — no Traefik restart needed.

| File | Purpose |
|------|---------|
| `coolify.yaml` | Coolify's own routing (auto-generated; do not edit) |
| `popdam-sg.yml` | `sg.designflow.app` → popdam-frontend routing |
| `default_redirect_503.yaml` | Coolify catchall fallback |

The Coolify Traefik instance has two cert resolvers:
- `letsencrypt` — HTTP-01 challenge (used by popdam-frontend)
- `letsencrypt-dns` — Cloudflare DNS-01 challenge (available but not used by popdam-frontend)

## `INGESTION_RULES` (Settings → Storage → Ingestion Rules)

Admin-added filename and folder rules on top of the bridge scanner's built-ins (`packages/agent-common/src/ingestion-rules.ts`; `supabase/functions/_shared/ingestion-rules.ts` is a test-enforced identical copy). The value holds `{ revision, rules, history }` and changes only through the `save-ingestion-rules` admin route, which validates, refuses stale saves, and keeps the last 50 prior rule lists for undo. Heartbeat delivers `scanning.ingestion_rules`; requires bridge agent 1.16.21 or newer. Rules affect future scans only and never delete records. New file extensions are deliberately not configurable.

Built-in style-folder PDF rule (owner ruling 2026-11-11, bridge agent 1.16.26 or newer): under `____New Structure`, any PDF sitting directly in a style's own folder (letters and digits only, 7+ long) is ingested when that folder holds no `.ai` or `.psd` of its own. Filename and folder exclusions still win. Measured 2026-11-11: about 80 PDFs, e.g. the Desperate Signs `DE METAL SIGN` sheets.

PNG and JPEG filenames match if they contain `comp-view`, `compview` or `mockup`, or include a whole-word COMP form such as `COMP`, `COMP_VIEW` or `COMP VIEW`. Matching is case-insensitive. The mockup built-in requires bridge agent 1.16.22 or newer; Settings and its file tester use the identical shared list. The cover rank is the database `primary_sort_tier` ladder ([migration](https://github.com/popcre/shared-db/blob/main/supabase/migrations/20261110192227_dam_cover_tier_comp_files.sql)).

Filename rules apply to PDF and raster candidates only; `.psd` and `.ai` files are always candidates regardless of their names (see `docs/idiosyncrasies.md`).
