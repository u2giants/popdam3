---
summary: Cloud infrastructure: the Supabase project and edge-function inventory, pg_cron plus pg_net jobs, Vault secrets, DigitalOcean Spaces store.
kind: living
status: current
read-when: changing edge functions, cron jobs or storage
---

# Infrastructure Reference

This document covers the cloud infrastructure underlying PopDAM: the Supabase project, all Edge Functions, the scheduled job system (pg_cron + pg_net), secrets management (Vault), and the DigitalOcean Spaces thumbnail store.

---

## Supabase Project

PopDAM runs on a single Supabase project. All database tables, edge functions, RLS policies, database functions, and triggers live here.

**Project URL:** `https://qsllyeztdwjgirsysgai.supabase.co`

**Database:** PostgreSQL (managed by Supabase). Extensions in use:
- `pg_cron` — scheduled SQL jobs (in `extensions` schema)
- `pg_net` — HTTP requests from inside PostgreSQL (in `extensions` schema)
- `pg_trgm` — trigram indexes for full-text search on filenames
- `pgcrypto` — used for `gen_random_uuid()`
- `pgsodium` / Vault — secrets management

---

## DigitalOcean Spaces (Thumbnail Storage)

Thumbnails are NOT stored in Supabase Storage. They are uploaded directly by the Bridge Agent and Windows Render Agent to DigitalOcean Spaces (S3-compatible).

- **Bucket:** `popdam` (configured in `admin_config.SPACES_CONFIG`)
- **Region:** `nyc3`
- **Public base URL:** `https://popdam.nyc3.digitaloceanspaces.com`
- **Path format:** `thumbnails/{asset_id}.jpg`
- **Cache headers set by agent:** `Cache-Control: public, max-age=31536000, immutable`

The full URL is stored in `assets.thumbnail_url`. The UI always loads thumbnails from this URL — it never proxies through Supabase.

**Credentials:** PopDAM stores `DO_SPACES_KEY` and `DO_SPACES_SECRET` in restricted `admin_config` entries. Authenticated agent heartbeats deliver the pair to registered bridge and Windows agents. The worker and edge cleanup functions read the entries directly. Agents can also use local environment values as a fallback.

---

## SigLIP2 Text-Embed Service

Turns typed search words into SigLIP2 vectors for `dam-search-ai`. Source
`apps/text-embed/`; image `ghcr.io/u2giants/popdam-text-embed` built and deployed
by `.github/workflows/publish-text-embed.yml` to Coolify app
`popdam-text-embed` (UUID `vhwmf1pkqcjjuuuog3rwqy5g`, project PopDAM) at
`https://text-embed.designflow.app` (Cloudflare A record, DNS-only). CPU torch,
model baked into the image. Container env `EMBED_API_KEY`; Supabase function
secrets `TEXT_EMBED_URL` / `TEXT_EMBED_KEY` (1Password vibe_coding "PopDAM
text-embed SigLIP2 query key"). If it is down, search silently becomes
keyword-only: check function logs for `text-embed call failed`, and check that
`dam-search-ai` responses say `semantic: "siglip2"`. Replaced the temporary edge-dev
trycloudflare tunnel on 2026-10-26 (that tunnel died and caused keyword-only search).
Two Uvicorn workers can handle requests in parallel. `dam-search-ai` sends the
query and its product-phrase variants through `POST /embed-text-batch` so each
model processes all variants together. Results are cached per isolate (#804).
`/embed-text` remains available for single queries and older-image fallback.

## Railway Worker

All batch AI operations are handled by a persistent Node.js worker running on Railway, **not** by Supabase edge functions.

**Repo path:** `apps/worker/`

**Verified Railway identifiers (October 11, 2026):** project `8645c5fe-ae60-413e-8464-508456c65365`, worker service `f777713f-d0f8-4f9b-9685-37c9090c98ef`, production environment `70aef28e-b9f8-4aa6-b902-c9a06aec08d5`. Recheck identity before runtime actions; these identifiers contain no credentials. A Railway deployment proves the worker only, not the served frontend.

**Deployment:** Railway auto-deploys from `main` when changed paths match `/apps/worker/**`, configured by `build.watchPatterns` in Railway Infrastructure as Code (`.railway/railway.ts`, applied with `railway config apply`). The pattern includes every Docker build input, including the six vendored contracts. The service configuration lives outside the watched directory and needs a separate apply. Other applications, documentation outside the worker directory and shared-db mirror updates do not trigger this service. Automatic deployment stays enabled for worker inputs.

Verified November 5, 2026: the filter release deployed normally; a subsequent legitimate documentation-only update produced no worker deployment over a 143-second observation; the next worker-input release did deploy. The original tagging run retained its identity and checkpoint. These are functional checks, not a direct Railway API configuration-field read: that read remains unverified after access was denied. Source, deployment and live continuity receipts are on [#680](https://github.com/u2giants/popdam3/issues/680#issuecomment-6653605960). See [deployment](deployment.md) for exact build-input coverage and remaining live acceptance.

**Operations handled by the Railway worker:**
- AI image tagging (`ai-tag-untagged`, `ai-tag-all`, `ai-tag-groups`)
- Style group rebuild, reconcile, cleanup-mega-group-tags, relink-orphaned-assets
- Group metadata refresh (`refresh-group-metadata`; the old key `propagate-group-tags` runs the same refresh)
- ERP enrichment and ERP AI classification
- Metadata reprocessing (worker calls admin-api per batch)
- SKU name backfill (`backfill-sku-names`)

**How it works:** The worker polls `admin_config.BULK_OPERATIONS`, picks up an
operation with `status: "running"`, executes one bounded step, and writes progress
back. OpenRouter `:batch` models use the provider's asynchronous Batch API. The
provider batch ID, fixed asset page, result mapping, phase, and next check time
are saved before the worker yields. A replacement Railway process reconnects to
that ID instead of submitting the page again. The check cadence is at least 10
seconds; OpenRouter retains batch inputs and outputs for 30 days.

### Importing shared files in the worker

Railway builds the worker from `apps/worker` alone. The Dockerfile puts the files of `apps/worker/vendor` at `/supabase/functions/_shared/` in the image, and nothing at `vendor/`.

- Import a shared file by its place in the repository: `../../../supabase/functions/_shared/<file>.js` from `src/`, one more `../` from `src/handlers/`. Never import `../vendor/<file>.js`: it works in the repository but not in the image.
- For a new shared file, add its `.js` and `.d.ts` copies to `vendor/`, both `COPY` lines to the Dockerfile, and its original to the paths of `worker-start-check.yml`.
- Tests are built with the worker, so a test must not import a file from outside `apps/worker` either, except a shared file as above. Read such a file when the test runs.

[`worker-start-check.yml`](../.github/workflows/worker-start-check.yml) fails when a version breaks this.

### Railway Environment Variables

The worker reads service credentials from Railway. For OpenRouter and Google AI,
the existing `admin_config` value is authoritative and the Railway value is a
fallback during a bounded configuration-read outage.

| Variable | Required | Purpose |
|---|---|---|
| `SUPABASE_URL` | Yes | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Supabase service role key |
| `OPENROUTER_API_KEY` | No | Fallback for the database-managed OpenRouter key |
| `GOOGLE_AI_API_KEY` | No | Fallback for the database-managed Google key used by direct Gemini batches |

**Critical:** provider keys in `admin_config` are the normal worker source; matching
Railway values are outage fallbacks, not separate provider routes:

| Location | Consumer | How it gets there |
|---|---|---|
| `admin_config.OPENROUTER_API_KEY` / `GOOGLE_AI_API_KEY` | Worker and agents | Set in Settings → Processing → AI Tagging; worker reads with a bounded 60-second cache |
| `admin_config.META_API_KEY` | Worker and PopSG `agent-api` | Set in Settings → Processing → AI Tagging; both readers use the saved key first |
| `admin_config.SCALEDOWN_API_KEY` | Worker | Set in Settings → Processing → AI Tagging; worker reads with a bounded 60-second cache |
| Matching Railway environment value | Worker only | Outage fallback; direct Meta and ScaleDown use it only when the Settings row is missing or unreadable |

Saving a provider key in Settings is sufficient for the worker; Railway fallback values are optional. For direct Meta and ScaleDown, an existing Settings row is authoritative, including a blank row saved by Clear; the environment fallback is used only when the row is missing or unreadable.

### AI Model Configuration

Models are chosen only in the POP Admin Portal. See [Model rules](MODEL_RULES.md#where-models-are-chosen).

These are OpenRouter model IDs, except `google-direct/<model>:batch`, which uses the direct Google Gemini Batch API (primary Image Tagging only). If the row is missing, the Railway worker falls back to `DEFAULT_VISION_MODEL = "qwen/qwen3-vl-32b-instruct"` for production Image Tagging. Configure via Settings → AI Models in the admin UI — the dropdowns are populated live from your OpenRouter account's guardrailed `/api/v1/models/user` list. Unavailable placeholder aliases with negative pricing are filtered out. Image Tagging and Vision Bake-Off use the same requirement: image input plus tool calling, OpenRouter `response_format` JSON-schema structured outputs, or JSON mode (`response_format: { "type": "json_object" }`) with app-side required-field validation.

The shared Image Tagging worker contract lives in `apps/worker/src/handlers/ai-tagging-shared.ts`; both production tagging (`ai-tagging.ts`) and Vision Bake-Off (`ai-tag-bakeoff.ts`) call it. The canonical prompt/schema wording lives in `supabase/functions/_shared/tag-asset-contract.js`. The contract requires `tags`, `ai_description`, and `scene_description` regardless of whether the model returned them through tools, JSON schema, or JSON mode. `ai_description` is intentionally search-friendly metadata for non-technical designers/salespeople; `scene_description` is a literal visual description. Keep future wording compact because it is sent for every tagged asset. The bake-off stores best-effort OpenRouter provider/endpoint evidence in `ai_tag_bakeoff_results.raw_output._popdam_provider` so model quality can be interpreted alongside route, cost, tokens, and latency.

---

## Scheduled Jobs (pg_cron + pg_net)

### Setup

pg_cron and pg_net are enabled via migration:
```sql
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
```

These extensions are still present but pg_cron is **not used for bulk job scheduling** — see note below.

### bulk-job-runner Schedule — REMOVED

The pg_cron job that called `bulk-job-runner` every minute was **removed in migration `20260322000000_disable-bulk-job-runner-cron`**. All bulk processing is now handled by the persistent Railway worker (`apps/worker/`), which polls every 5 seconds and has no 60-second timeout constraint.

The historical cron definition was:
```sql
-- REMOVED — kept here for reference only. Do not re-add.
select cron.schedule(
  'invoke-bulk-job-runner',
  '* * * * *',
  $$ select net.http_post(url := '...bulk-job-runner', ...) $$
);
```

The function no longer exists: its source and its live copy are both removed. See [idiosyncrasies.md](idiosyncrasies.md#three-edge-functions-were-removed-ai-tag-bulk-job-runner-erp-sync).

### Vault Secret Setup

The service role key is stored in Supabase Vault for use by any pg_cron jobs that may be added in the future:

1. Supabase Dashboard → Settings → Vault
2. New Secret → Name: `SUPABASE_SERVICE_ROLE_KEY` → Value: your service role key
3. Access via `vault.decrypted_secrets` in SQL

---

## Edge Functions

All run on Supabase Edge Runtime (Deno). The complete list is in [architecture.md](architecture.md#key-edge-functions); this section details some of them.

---

### 0. `helper-api`

**Purpose:** All communication between the POP DAM Helper (Electron desktop app) and the cloud, plus token generation from the web DAM.

**Auth:** User JWT (Bearer token) for all routes. No agent key — the Helper authenticates as the logged-in user.

**Routes:**

| Method | Path | Caller | Purpose |
|--------|------|--------|---------|
| `POST` | `/register-device` | Helper | Register or update this device on first run / version change |
| `GET` | `/config` | Helper | Fetch root mappings + Synology URL + DAM URL on startup |
| `POST` | `/tokens` | Web DAM | Generate a short-lived `popdam://` one-time token for a checkout/checkin action |
| `POST` | `/checkouts/start` | Helper | Validate token, check for conflicting checkout, create `asset_checkouts` row |
| `POST` | `/checkouts/prepare-checkin` | Helper | Validate snapshot hash, return upload path instructions |
| `POST` | `/checkouts/complete-checkin` | Helper | Record final hash + file size, set checkout to `complete`, unlock asset |
| `POST` | `/checkouts/discard` | Helper or web | Abandon a checkout, set status to `discarded` |
| `POST` | `/checkouts/heartbeat` | Helper | Keep checkout alive, update `last_heartbeat_at` |
| `GET` | `/checkouts/open` | Helper | List user's active checkouts on startup (to resume watchers) |

**Token flow:** The web DAM calls `POST /tokens` with `{ action, asset_id }`. The function writes a row to `helper_tokens` (32-char random hex, 5-minute TTL) and returns a `popdam://action?token=X&assetId=Y` URL. The OS hands this URL to the running Helper. The Helper calls `/checkouts/start` with the token — which validates it is unused and unexpired, then marks it consumed.

**Race condition on start:** If two users click "Check Out" simultaneously, `/checkouts/start` handles the race via a unique partial index on `asset_checkouts(asset_id) WHERE status IN ('active', 'checkin_queued', 'uploading', 'verifying')`. The second request gets a `23505` unique violation and returns a `409 Conflict` with the existing checkout's owner info.

**DB tables:** `helper_devices`, `helper_tokens`, `asset_checkouts` (added in migration `20260506004845`). See `docs/SCHEMA.md` for column details.

---

### 1. `admin-api`

**Purpose:** Central admin command router. All admin UI operations call this function.

**Auth:** User JWT + admin role check. Server-to-server calls may use the service role key.

**Pattern:** Single endpoint, action-based routing. Body must contain `"action": "<action-name>"`.

**Handler modules** (in `supabase/functions/_shared/admin-handlers/`):
- `agent-handlers.ts` — agent management, scan control, render queue, clear-failed-sg-renders
- `ai-tagging-handlers.ts` — count-untagged-assets (bulk tagging ops moved to Railway worker)
- `tag-propagation-handlers.ts` — group metadata refresh, including the old `bulk-propagate-group-tags` and `sync-group-tags` names
- `erp-handlers.ts` — apply-erp-enrichment
- `erp-browse-handlers.ts` — erp-enrichment-stats, erp-review-queue, erp-review-action, erp-items-browse
- `metadata-handlers.ts` — reprocess-asset-metadata
- `purge-handlers.ts` — purge-old-assets
- `install-bundle-handler.ts` — generate-install-bundle
- `tiff-handlers.ts` — TIFF scan and optimization
- `sibling-scan-handlers.ts` — sibling image discovery and ingest
- `hygiene-handlers.ts` — file hygiene scanning
- `coldlion-handlers.ts` — ColdLion API integration
- `pdf-backfill-handlers.ts`, `pdf-text-sample-handlers.ts` — PDF text runs and the PDF sample
- `style-guide-handlers.ts` — style-guide crawl and file list
- `tagging-comparison-handlers.ts` — comparison of AI tagging models
- `ai-model-handlers.ts`, `ai-sentinel-handlers.ts`, `agent-build-handlers.ts`, `bulk-operation-handlers.ts`, `thumbnail-handlers.ts`

`index.ts` keeps sign-in, settings, users and the router.

Note: `style-group-handlers.ts` was deleted — rebuild-style-groups, reconcile-style-group-stats, cleanup-mega-group-tags, and relink-orphaned-assets are now handled directly by the Railway worker (`apps/worker/src/handlers/style-groups.ts`, `relink-orphaned.ts`).

See `docs/ADMIN_OPERATIONS.md` for the complete route reference.

---

### 2. `agent-api`

**Purpose:** All communication from the Bridge Agent (NAS) and Windows Render Agent flows through this function. It is the only entry point for agents.

**Auth:** `x-agent-key` header (raw key hashed with SHA-256 and compared against `agent_registrations.agent_key_hash`). No JWT.

**Handler modules** (in `supabase/functions/_shared/agent-handlers/`; `index.ts` keeps sign-in and the router):
- `heartbeat.ts`, `heartbeat-commands.ts` — check-in: status, settings and commands
- `registration.ts`, `agent-updates.ts` — pairing, registration and new agent versions
- `ingest.ts`, `asset-changes.ts`, `scan-control.ts`, `sibling-hygiene.ts` — scans and file records
- `render-queue.ts`, `tiff.ts`, `style-guides.ts` — previews, TIFF work and style guides
- `pdf-backfill.ts`, `pdf-text-sample.ts`, `pdf-pages.ts` — PDF text
- `maintenance-scans.ts`, `compat-audit.ts`, `checkin-verification.ts` — clean-up, audit and Seafile receipts

**Key routes:**
- `POST /agent/register` — first-time registration with raw key
- `POST /agent/pair` — pairing-code based first-time registration
- `POST /agent/heartbeat` — liveness signal + counter update. Returns full config payload including scanning roots, resource limits, DigitalOcean Spaces settings and credentials, scan commands, and update requests.
- `POST /agent/ingest` — ingest or update a single asset (idempotent)
- `POST /agent/scan-progress` — report scan session progress
- `POST /agent/queue-render` — queue a file for Windows Render Agent
- `POST /agent/claim-render` — Windows agent claims next pending render job
- `POST /agent/complete-render` — Windows agent reports render result

---

### 3 to 5. Removed: `ai-tag`, `bulk-job-runner`, `erp-sync`

See [idiosyncrasies.md](idiosyncrasies.md#three-edge-functions-were-removed-ai-tag-bulk-job-runner-erp-sync) for dates. None is deployed.

`erp-sync` was retired by owner ruling: ColdLion (`plm.item`) is the canonical item master. Its last successful run was May 21, 2026. `erp_items_current` and `erp_items_raw` still exist as frozen tables in the shared database. Dropping them is a shared-db decision, tracked there.

---

### 6. `send-invite-email`

**Purpose:** Sends an invitation email to a new user via the Brevo transactional email API.

**Auth:** Service role key (called internally by admin-api `invite-user` action).

**Requires:** `BREVO_API_KEY` environment variable.

**Input:** `{ email, invitation_id }`

---

### 7. Taxonomy synchronization

The shared master-data feeder owns canonical taxonomy synchronization; PopDAM has no taxonomy writer.

---

### 8. `export-sql-dump`

**Purpose:** Exports the database as chunked SQL INSERT files for cloud-to-cloud migration.

**Auth:** Admin JWT or service role key.

**Usage:**
- `GET ?action=manifest` — returns JSON with table names, row counts and a `cutoff` time.
- `GET ?table=<name>&cutoff=<t>&after=<cursor>` — returns a SQL file with `INSERT` statements for the next chunk; the `X-Next-Cursor` header feeds the following request.

Each chunk is a self-contained transaction. Tables are exported in dependency order (parents before children). Default chunk size: 5,000 rows, max 10,000. Counts and chunks only include rows that existed at the cutoff, so an export completes while ingestion runs (#1132); chunks page by key, not OFFSET, so a full export (~2.8M rows) takes about 10 minutes (#1133).

**Restore target:** a database with the full shared-db schema. The first chunk of each PopDAM table clears it with `DELETE` under replica mode (never `TRUNCATE ... CASCADE`, which reached append-only `plm` tables and was refused); shared `core.licensor`/`core.property` rows are upserted on `id`, never wiped (#1134). Restore only the files in `restore-order.txt` with `ON_ERROR_STOP=1` (`migration/download-sql-dump.ps1`). Restoring the same export twice is safe. Proven 2026-11-18 on a throwaway copy.

---

### 9. `export-table`

**Purpose:** Exports individual tables as CSV or JSON, bypassing the 1,000-row Supabase/Lovable Cloud limit.

**Auth:** Admin JWT or service role key.

**Supported tables:** `assets`, `style_groups`, `erp_items_current`, `erp_items_raw`, `hygiene_findings`, and 50+ others.

**Output:** CSV with headers or JSON array. Internally paginates with 1,000 rows per page.

---

### 10. `export-thumbnail-manifest`

**Purpose:** Exports a flat CSV manifest of all asset thumbnail URLs for migration.

**Auth:** Admin JWT or service role key.

**Output columns:** `old_asset_id`, `relative_path`, `filename`, `quick_hash`, `thumbnail_url`.

Filters to non-deleted assets with non-null `thumbnail_url`.

---

## Database Triggers

Eight triggers maintain derived data automatically:

### `trg_compute_primary_sort_tier`
- **Table:** `assets`
- **Fires:** BEFORE INSERT OR UPDATE of `thumbnail_url`, `file_type`, `filename`
- **Action:** Computes `assets.primary_sort_tier` (integer 1–8) based on filename patterns and thumbnail presence. Lower = better. Used by group stat reconciliation to select the primary asset. See `docs/STYLE_GROUPS.md` for tier definitions.

### `trg_sync_asset_tags`
- **Table:** `asset_tags`
- **Fires:** AFTER INSERT OR DELETE
- **Action:** Rebuilds the `assets.tags` text array from the `asset_tags` table for the affected asset. This keeps a denormalized array on the asset row for fast filtering without joining.

### `trg_sync_designer_to_style_group`
- **Table:** `assets`
- **Fires:** AFTER UPDATE of `designer_name`, `technical_designer_name`, `freelancer_name`
- **Action:** Rolls up designer names to the `style_groups` row. Sets `designer_conflict = true` if member assets disagree. See `docs/STYLE_GROUPS.md`.

### `trg_sync_cover_description_to_style_group`
- **Table:** `assets`
- **Fires:** AFTER UPDATE of `cover_description`
- **Action:** Propagates the primary asset's `cover_description` to `style_groups.cover_description`.

### `trg_auto_queue_render`
- **Table:** `assets`
- **Fires:** AFTER INSERT OR UPDATE of `thumbnail_error`
- **Action:** When `thumbnail_error` is set (non-null), automatically inserts a `render_queue` row for the asset so the Windows Render Agent can process it. Skips if a pending or claimed render job already exists.

### `trg_sync_primary_on_thumbnail`
- **Table:** `assets`
- **Fires:** AFTER UPDATE of `thumbnail_url`
- **Action:** When a thumbnail URL is set on an asset, recalculates whether that asset should become the `primary_asset_id` for its style group (using `primary_sort_tier` order).

### `update_style_groups_updated_at`
- **Table:** `style_groups`
- **Fires:** BEFORE UPDATE
- **Action:** Sets `updated_at = now()`.

### `set_erp_items_current_updated_at`
- **Table:** `erp_items_current`
- **Fires:** BEFORE UPDATE
- **Action:** Sets `updated_at = now()`.

---

## Key PostgreSQL Functions

### `propagate_group_tags_batch(p_cursor uuid, p_batch_size int)`
No longer called by PopDAM (tag copying is retired). It copied AI tags, characters, and metadata from the primary asset to all sibling assets in a batch of style groups. Uses `FOR UPDATE SKIP LOCKED` on the assets UPDATE CTE to avoid lock contention with concurrent AI tagging.

See migration `20260405213154_propagate_group_tags_batch_skip_locked.sql` and `docs/BULK_JOBS.md`.

### `rebuild_style_groups_batch(p_last_asset_id, p_batch_size, p_changed_since)`
The "Assign to groups" step of `rebuild-style-groups`. Finds the SKU in each asset's path, inserts or updates the `style_groups` row for it, and sets `assets.style_group_id`. See [STYLE_GROUPS.md](STYLE_GROUPS.md).

### `update_bulk_operation(p_key, p_state, p_only_if_status)`
Atomic JSON merge for `admin_config` `BULK_OPERATIONS` state. Supports an optimistic `p_only_if_status` guard to prevent a stale write from overwriting a user stop.

### `claim_jobs(job_type, agent_id, batch_size)`
Claims pending processing_queue or render_queue jobs using `FOR UPDATE SKIP LOCKED`. Used by the Bridge Agent and Windows Render Agent.

### `reset_stale_jobs(job_type, stale_minutes)`
Releases jobs that have been in `claimed` or `processing` status for longer than `stale_minutes` back to `pending`.

### `has_role(user_id, role_name)`
Helper used in RLS policies. Returns true if the user has the specified role.
