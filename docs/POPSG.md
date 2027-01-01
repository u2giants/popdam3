---
summary: PopSG licensor style-guide mode: schema, crawl flow, render pipeline and the readiness plan pointer; keyword search stays baseline until acceptance passes.
kind: living
status: current
read-when: changing PopSG pages, crawl or renders
---

# PopSG — Licensor Style Guide Library

Semantic-search delivery is planned in [the combined PopDAM/PopSG plan](../plan_semantic_search_popdam_popsg.md); read its STATUS first. Existing keyword search remains the baseline until its live acceptance gates pass.

> Active implementation plan: [`plan_popsg_prompt_alignment.md`](../plan_popsg_prompt_alignment.md) (vision prompt alignment & fair model re-test) and [`plan_popsg_production_readiness.md`](../plan_popsg_production_readiness.md). Read their STATUS tables before work on PopSG vision tagging, crawl fidelity, previews, PDF/source coverage, or search/filter production readiness.

## What is PopSG?
<!-- kb-decision {"id":"popdam3.popsg-style-guide-mode","kind":"contract","scope":"style-guide-browsing","authority":"application","date":"2026-04-24","status":"settled","source":"docs/POPSG.md#what-is-popsg","terms":["Artwork and style guides","PopDAM","PopSG","creative assets","licensor","property","portal"],"bindings":["src/lib/app-mode.ts"],"includes":["PopSG is a read-only style guide library organized by licensor, property and folder","PopDAM manages licensed-product artwork"],"excludes":["Submission property identity inferred from a creative label","Licensor identity inferred from a shared portal"],"exception_to":[],"supersedes":[]} -->

PopSG is the licensor-facing side of the Designflow platform. Where PopDAM is a licensed-product DAM (SKUs, ERP, render pipeline), PopSG is a read-only style guide library: licensors browse PDF/AI style guides organised by licensor → property → folder.

For creative artwork, submissions, or the identity of a licensor sharing a
portal, use the company library's [Licensing Master Data](https://github.com/popcre/shared-db/blob/main/docs/business-rules/licensing-master-data.md#authority)
and its [portal-purpose rules](https://github.com/popcre/shared-db/blob/main/docs/business-rules/licensing-master-data.md#marvel-portal-authority).

**One Docker image, two sites, one Supabase project.** Both `dam.designflow.app` and `sg.designflow.app` run from the same container and connect to the same Supabase project (`qsllyeztdwjgirsysgai`). Mode detection in `src/lib/app-mode.ts` reads `window.location.host` and switches routes and UI — it does **not** switch Supabase clients.

| | PopDAM | PopSG |
|---|---|---|
| Host | `dam.designflow.app` | `sg.designflow.app` |
| Supabase project | `qsllyeztdwjgirsysgai` | `qsllyeztdwjgirsysgai` (same) |
| Edge functions | `supabase/functions/` | `supabase/functions/` (same) |
| Deploy workflow | `deploy-supabase.yml` (push-triggered) | `deploy-supabase.yml` (same) |
| Main table | `assets` | `style_guide_files` |
| Agent job | Thumbnail render + AI tag | Style guide crawl |

> PopSG's old separate Supabase project (`eeueczxhezfhyrhdmidg`) is abandoned; its `supabase-popsg/` folder and workflow were deleted (#221).

---

## PopSG Schema

Key tables in the shared Supabase project:

| Table | Purpose |
|---|---|
| `style_guide_files` | One row per file discovered on NAS. `is_active=true` = present in latest crawl. |
| `style_guide_folders` | View returning DISTINCT `licensor_name, property_folder` pairs for the sidebar tree. |
| `style_guide_file_groups` | View returning one row per active PopSG style-guide folder for grouped browsing, counts, latest modified date, total size, and representative thumbnail. |
| `style_guide_crawl_runs` | One row per crawl run (started, completed, file count). |
| `agent_registrations` | Bridge agents that have paired. Keyed by `agent_key_hash`. |
| `agent_pairings` | One-time pairing codes (15-min TTL). |
| `admin_config` | Key/value config store. PopSG keys: `scan_roots`, `STYLE_GUIDE_CRAWL_PROGRESS`, `SCAN_PROGRESS`, `POLLING_CONFIG`. |
| `app_access` | Per-user app entitlement. Values: `popdam`, `styleguides`. |

## PopSG Library Browsing

The PopSG library defaults to **Style Guides** view, not individual files. This groups active `style_guide_files` rows by scan root + `directory_path` through the `style_guide_file_groups` view.

- Default sort: latest modified date descending (`latest_modified_at DESC` in Style Guides view; `modified_at DESC` in Files view).
- Sort options: Date, Name, Size.
- Display modes: **Style Guides** (default) and **Files**.
- Style Guide cards show `style_guide_name`, licensor/property location, file count, total size, latest modified date, and the newest available thumbnail in the folder.
- Opening a Style Guide shows the files in that folder, ordered by newest modified date first.
- Use the preview buttons or Left and Right while the preview has focus. In Files view, the counter covers the current page. Opened from a style guide, it covers that guide’s files.
- Below 1024 px the filter sidebar is hidden; the toolbar’s **Filters** button opens the same filters in a side sheet.
- File-type filters apply only in Files view; guide-level filtering uses folder/search, preview status, and sort controls.

### `style_guide_files` columns

The server derives most metadata from the file path on ingest — the agent only sends raw file data:

| Column | Source |
|---|---|
| `root_label` | Agent — name of the scan root (e.g. `styleguides-nas`) |
| `relative_path` | Agent — path relative to scan root |
| `filename` | Agent |
| `size_bytes`, `modified_at`, `quick_hash` | Agent |
| `path_segments` | Server-derived: `relative_path.split("/")` |
| `directory_path` | Server-derived: all segments except filename |
| `licensor_name` | Generated column: `split_part(relative_path, '/', 1)` |
| `property_folder` | Server-derived: second path segment |
| `style_guide_folder` | Server-derived: third path segment |
| `depth` | Server-derived: segment count |
| `normalized_name` | Server-derived: lowercased, non-alphanum stripped |
| `thumbnail_url` | Set by Windows Render Agent on success; `null` = no preview yet |
| `thumbnail_error` | Set by Windows Render Agent on failure; see KNOWN_QUIRKS.md #23 for breakdown of failure categories |

---

## Edge Functions

All PopSG edge functions live in `supabase/functions/` — the same directory as PopDAM's. The same `deploy-supabase.yml` workflow deploys them.

### `agent-api` (no JWT verify — uses x-agent-key)

| Action | Auth | Description |
|---|---|---|
| `pair` | none | Consume pairing code, register agent, return permanent `agent_key` |
| `heartbeat` | agent key | Update agent health, return `scan_roots` + any pending crawl command |
| `scan-progress` | agent key | Write `SCAN_PROGRESS` to `admin_config` |
| `claim-style-guide-crawl` | agent key | Give the folders of the `STYLE_GUIDE_CRAWL` request the bridge took, and create or resume its `style_guide_crawl_runs` row |
| `complete-style-guide-crawl` | agent key | Upsert file batches, finalize run on `done=true` |

### `admin-api` (JWT + admin role)

| Action | Description |
|---|---|
| `doctor` | Returns agents, last crawl run, active file count, current config |
| `trigger-style-guide-crawl` | Adds a `STYLE_GUIDE_CRAWL` request to `agent_requests`, or returns the open one |
| `get-scan-status` | Returns crawl request state, scan progress, and 5 most recent runs |

---

## Pairing a Bridge Agent

One bridge agent serves both PopDAM and PopSG, because they share one database. PopSG needs no agent, pairing or setting of its own: once the agent is paired in PopDAM, it also takes the style-guide crawls.

To pair a new or replaced agent, open PopDAM (`dam.designflow.app`), Settings → Agents → Bridge Agent (NAS), generate a pairing code and follow [Agent Pairing & Onboarding](ONBOARDING.md#9-agent-pairing--onboarding). Then start the first crawl from the PopSG Settings page.

---

## Agent Crawl Flow

```
Admin UI / admin-api "trigger-style-guide-crawl"
  └─► adds a STYLE_GUIDE_CRAWL request to agent_requests (#2107)

Bridge agent heartbeat (every 5–30s)
  └─► receives commands.trigger_style_guide_crawl = true
  └─► calls claim-style-guide-crawl
        ─► creates style_guide_crawl_runs row (status: running)
        ─► returns run_id + roots

Agent walks NAS roots, batching 200 files at a time:
  └─► calls complete-style-guide-crawl { run_id, files: [...], done: false }
        ─► upserts into style_guide_files (server derives path metadata)
  └─► calls scan-progress { session_id, status: "running", counters }

Agent finishes:
  └─► calls complete-style-guide-crawl { run_id, files: [], done: true, total_files: N }
        ─► marks run completed
        ─► marks stale files is_active = false
        ─► ends the request, and writes STYLE_GUIDE_CRAWL_PROGRESS for the screens
  └─► calls scan-progress { session_id, status: "completed" }
```

---

## PopSG Render Pipeline

The Windows Render Agent generates thumbnails for `style_guide_files`. The pipeline is triggered from the PopSG Settings page:

1. Admin clicks "Queue Render Jobs" → calls `queue_sg_render_jobs_by_ids()` (or the queue-all variant) → inserts rows into `style_guide_render_queue`.
2. Windows Agent polls `style_guide_render_queue` for `status = 'pending'` jobs, claims one, renders the file (Sharp / Ghostscript / ImageMagick / Inkscape / Poppler depending on extension), uploads the thumbnail to Supabase Storage, and updates `thumbnail_url` on the file row.
3. Failures set `thumbnail_error` on the file row and the queue job to `status = 'failed'`. A job is claimed at most 3 times; if the agent dies during the last attempt, `claim_sg_render_jobs` will never reclaim it, so `agent-api` `claim-sg-render` first marks such jobs (claimed, lease expired, attempts ≥ 3) failed with a "Render abandoned" reason and sets `thumbnail_error` on files that have no thumbnail (added 2026-09-11).
4. Admin clicks "Retry All" on the "Files with Render Errors" tab → calls `retry_sg_render_errors()` in 500-file batches until it returns 0.

**Extension allowlist** (in `queue_sg_render_jobs_by_ids` and `get_sg_preview_stats`): `pdf`, `ai`, `psd`, `jpg`, `jpeg`, `png`, `tif`, `tiff`, `svg`, `indd`, `eps`. Files with unlisted extensions get `thumbnail_error = 'unsupported_extension'` immediately on queue attempt. Note: EPS was added 2026-05-07 (migration `20260507173844`) — about 23,242 files need to be queued and rendered.

### PDF text

The Windows agent reads every active `.pdf` into `style_guide_pdf_text`. A finished run (`admin_config.POPSG_PDF_BACKFILL`) restarts by itself once per completed crawl (`isPopSgPdfRestartDue`, #107), so new and changed PDFs are read the same night; a paused run stays paused, and it waits while the PopDAM PDF run is active. Accepted terminal outcomes are "too large" (extraction size limit), "no readable text" (AI vision also found none) and "failed" after three attempts (for example an empty file). A page image over the server's 6 MB limit is shrunk by the agent before AI reading (`packages/agent-common/src/pdf-page-image.ts`, #2346). A PDF with almost no stored text gets its cover from the normal cascade and pages 2 onward from Indra only, never paid AI (`apps/windows-agent/src/style-guide-inside-pages.ts`). When an unchanged PDF is read again, `transcribe-style-guide-pdf-page` returns the text already stored instead of paying for the cover again; an `extraction_method` containing "not read:" names pages Indra could not read. Render jobs wait while the run works, so it stops claiming after 10 minutes (`PASS_BUDGET_MS`) and continues on the next heartbeat with no render job active. Settings → PDF Search Coverage counts active files only, and its tiles add up to the active total.

**Known large failure categories**: see Known Quirks #23 and #34 for the full breakdown and fixes.

---

A guide whose inside pages were tried has `+inside` in its `extraction_method`. When no ordinary PDF is waiting, the claim queues extracted multi-page guides without that mark (`ocr_text`, `ai_vision` and `likely_scanned`) ten at a time and hands their stored cover text to the agent, so old guides need no manual re-queue.

Evidence: supabase/functions/_shared/popsg-pdf-reread.ts

<!-- kb-decision {"id":"popdam3.popsg-inside-pages-reread-popsg-inside-pages-re-read","kind":"incident","scope":"popsg-inside-pages-reread","authority":"application","date":"2026-12-28","status":"settled","source":"docs/POPSG.md#pdf-text","terms":["popsg inside pages","re-read old guides"],"bindings":[],"includes":["A guide whose inside pages were tried has `+inside` in its `extraction_method`. When no ordinary PDF is waiting, the claim queues extracted multi-page guides without that mark (`ocr_text`, `ai_vision` and `likely_scanned`) ten at a time and hands their stored cover text to the agent, so old guides need no manual re-queue."],"excludes":[],"exception_to":[],"supersedes":[]} -->

## Nightly Crawl

A `pg_cron` job (`nightly-sg-crawl`) fires at **02:00 UTC every day** (= 9pm EST / 10pm EDT). It upserts `STYLE_GUIDE_CRAWL_REQUEST = { status: "pending" }` into `admin_config`. At the next heartbeat of the bridge the server puts it on the list of agent requests (`agent_requests`) and the bridge begins a full crawl.

- The cron expression is UTC-fixed (see Known Quirks #38 for why `cron.timezone` can't be changed)
- Manual trigger still works: Settings → File Health → Style Guide Crawl → "Trigger Crawl"
- The crawl marks stale files `is_active = false` at completion via bounded, guarded **`reconcile_stale_sg_files_batch(root_label, run_id, batch_size, min_ratio)`** calls (with `preview_stale_sg_files` as the read-only guard) — it sets `is_active = false` for files under that root whose `crawl_run_id != current run` (i.e. not seen by the latest crawl: deleted / moved / renamed / not scanned). The old unbounded wrapper `deactivate_stale_sg_files` was dropped by shared-db migration `20260915130626` (shared-db #2934).
  - **Empty-crawl guard:** since 2026-06-10, `agent-api/complete-style-guide-crawl` treats a final `files_found = 0` crawl as failed and skips stale cleanup. It also excludes `inaccessible_roots` from stale cleanup. This guard was added after an empty/inaccessible crawl could make PopSG appear empty.
  - **Still verify low-but-nonzero drops:** there is no percentage/drop floor yet. If a crawl returns a suspiciously low but nonzero count, compare `style_guide_crawl_runs.files_found` with the prior successful run before trusting mass deactivation.

---

## Style Guide Sources

For current Marvel artwork, style guides, and filename searches, open [Marvel in Disney DCP Vault](https://dcpvault.disney.com/content/disney/en_US/homepage/marvel.html). Use [the companywide source rule](https://github.com/popcre/shared-db/blob/main/docs/business-rules/licensing-master-data.md#marvel-portal-authority) for authority and provenance. A search of PopSG covers its local style-guide library. A live search of DCP Vault covers the creative assets available to the signed-in account.

A licensed SKU's **Style Guide Sources** panel (`style-group-detail/StyleGuideSourcesSection.tsx`) shows two lists:

- **Source art files** shows the original `sku_files_used.file_name` values from the licensing sheet or tech pack's “Files Used” list.
- **Licensor style guides** shows `sku_style_guide_links` rows with the guide label, source system, match method, and source filename when present. Badges flag multiple portal matches and confidence below 100%.

The legacy `sku_files_used.style_guide_file_id` remains stored for historical use and is hidden from the panel. If either lookup fails, the panel shows “Style guide sources unavailable.” The empty message appears after both lookups succeed with no records for the SKU.

**Scoping rule (migration `20260610070731`, 2026-06-10):** only a **PDF whose filename contains `licensing sheet` / `license sheet` / `tech pack` / `techpack`** may produce `sku_files_used` rows — enforced by `is_style_guide_source_pdf(file_type, filename)`. This gates **all three** write paths:
1. `parse_pdf_files_used()` (the `pdf_text_samples` AFTER-INSERT trigger + the `backfill_pdf_files_used()` admin RPC)
2. the JS parser in `agent-api/complete-pdf-backfill-batch`
3. the Railway worker's AI tagging `files_used` upsert (`apps/worker/src/handlers/ai-tagging.ts`)

The same migration scoped `claim_pdf_backfill_batch()` / `count_pdf_backfill_remaining()` to those PDFs only (was all `.pdf` + `.ai`). `.ai` files carry the same data but are far harder to extract, so they were intentionally dropped from this path.

**Provenance column `sku_files_used.source`:** `pdf_text` | `ai_tag` | `legacy_ungated`. All pre-2026-06-10 rows were stamped `legacy_ungated`. Cleanup query when verified: `DELETE FROM sku_files_used WHERE source = 'legacy_ungated';`

### Resolution: fuzzy + continuous (migrations `20260610091711`, `100545`, `100856`)
- **`normalize_for_sg_match()` bug fixed:** it stripped `[^a-z0-9]` **before** `lower()`, which *deleted* uppercase letters (`2994221_BG101` → `2994221101`) so any case difference broke exact resolution. Now lowercases first.
- **`resolve_sku_files_used_fuzzy(threshold default 0.6)`** matches unresolved rows against active `style_guide_files` via a **trigram gin index** `idx_style_guide_files_filename_trgm` on `lower(filename)`. Auto-links at similarity ≥ 0.6; records `match_best_score` / `match_attempts` / `last_match_attempt_at` otherwise. **Quarantine model — never deletes or unlinks.**
- Scheduled nightly: `pg_cron` job **`resolve-sku-files-used-nightly` at `0 4 * * *` UTC** (after the `0 2` crawl), so pending rows self-link as PopSG heals/grows. (The prior in-loop *exact* normalize scan timed out on the 214k-row library — `100856` made it trigram-only; do not reintroduce an unindexed per-row scan.)
  > **SUPERSEDED 2026-10-30.** That nightly job was **unscheduled** (`cron.unschedule('resolve-sku-files-used-nightly')`). At 0.6 similarity it manufactured style-guide claims that the style-group panel presented as fact, and the licensor-scrape cross-reference (`public.sku_style_guide_links`, shared-db migration `20261030043848`) now answers the style-guide question from direct portal assertions instead. Existing `style_guide_file_id` values are untouched (quarantine model). The per-row trigger `trg_fn_resolve_sku_file_used` still auto-resolves on insert and is a follow-up removal. Original text kept above as the audit trail.
- `sku_files_used.style_guide_file_id` FK is **`ON DELETE SET NULL`**: archiving/deleting a `style_guide_files` row only nulls the link — `file_name` (plain text) is retained forever.

### `sg_archive_usage` view (migration `20260610104738`) — archival decisions
Per style guide (`licensor_name`, `property_folder`): the most recent PopDAM design that referenced it (resolved `sku_files_used` → `style_groups.latest_file_date`) and an `archive_candidate` flag (no known design used it in the last 3 years).

> **⚠️ Do not archive off this view until resolution coverage is high.** It is only as complete as `sku_files_used` resolution, and that is fed by the licensing-PDF backfill which is barely started (~13.8k PDFs pending). Today it flags ~657/740 guides as archivable, but most are false positives (their tech packs simply aren't parsed yet). Trustworthy only after the backfill + nightly resolver catch up. See `HANDOFF.md`.

**Note:** `sku_files_used` files-used are licensor source art → they live in **PopSG (`style_guide_files`)**, *not* PopDAM `assets`. Do not try to reconcile files-used against the PopDAM `assets` table (a dead-end considered and rejected this session).

---

## Auth Configuration

- **Google OAuth**: Enabled.
- **Email/password**: Enabled. Users who sign in via Google OAuth and also need to use the PopDAM Helper can set a password in PopDAM Settings → "Helper App Password" (calls `supabase.auth.updateUser({ password })` — same account, no new user created).
- **Redirect URLs**: Verify `https://sg.designflow.app/**` and `https://sg.designflow.app/auth/callback` are listed under Auth → URL Configuration in the Supabase Dashboard.
- **App access**: Users need an `app_access` row with `app = 'styleguides'` to enter PopSG. The invite flow grants this automatically when the invitation `apps` array includes `'styleguides'`.

## AI image tagging (`ai-tag-popsg`, since #1450)

- **Forward-only model.** `AI_TAG_POPSG_RUN` selects `meta-direct/muse-ember-1.1` for administrator runs with a matching `run_id`, `discover: true`, and `untagged_only: true`. Automatic runs use the POP Admin Portal's `vision_tagging` assignment. `POPSG_VISION_RULE_VERSION = "vision-v2"` keeps completed files out of the rollout. See the [owner decision](decisions/2027-01-01-popsg-vision-tagging-uses-muse-ember-forward-only.md) and [benchmark](bake-offs/2026-12-31-popsg-prompt-alignment-benchmark.md).
- **Dedicated contract.** [`popsg-tag-contract.ts`](../apps/worker/src/handlers/popsg-tag-contract.ts) returns `{ asset_tags, character_ids }`. AI prompts omit folder metadata and expressly forbid copying licensed names from filenames. The resolver uses the private `POPSG_LICENSOR_CATALOG_MAP` and folder metadata to scope Character candidates to the matching Property or a Licensor list of up to 400. The model selects Characters only by those IDs.
- **Option B2 post-filter.** Licensor, Property, and multiword Character or alias matches always block a visual tag, with zero `guide.allowedNames` exemptions. The Property block uses all four `core.property` name fields (`name`, `short_name`, `nickname`, `submission_property_name`). A match solely to a single-word Character or alias can pass only if the entire normalized tag is allowlisted for its category.
- **Bounded verification.** `handlePopSGAiTag` fails closed in explicit `sample_file_ids` mode. It requires a matching `run_id` and 1–300 unique valid IDs, rejects discovery, and processes only listed active files with thumbnails, including completed files. It records no whole-library pass.
- **Picture tags stay out of keyword search (#1499).** The worker saves `vision_ai` links in `style_guide_file_tags` and status in `style_guide_tagging_state` (`vision` pipeline). The keyword cache (`refresh_style_guide_file_tag_cache`) excludes those links, so picture tags cannot affect keyword ranking. See the [before and after Search test set scores](../plan_popsg_prompt_alignment.md#phase-2-closeout-evidence).
- Conflicts with `ai-tag-parallel`: it waits for a running PopDAM whole-library run instead of halving its speed (the worker runs one operation at a time).
- Queue it only after the worker heartbeat sha includes #1450; an older worker fails it with "Unknown operation".

**Provider health (all structured AI calls).** The worker counts every attempt per
hour by model, endpoint (`straitly` / `openrouter`), upstream host and outcome
(`ok`, `invalid`, `parse`, `timeout`, `transport`) in the single row
`admin_config.AI_PROVIDER_HEALTH` (`value.buckets["YYYY-MM-DDTHH"]["model|endpoint|host"]`),
flushed every 5 minutes. Hours older than 14 days are dropped on every write, so
the row stays small. Read: `select value->'buckets' from admin_config where key='AI_PROVIDER_HEALTH';`
`apps/worker/src/provider-registry.ts` also annotates loaded `core.ai_provider_registry_effective` rows with these 14-day counts in worker startup/refresh logs (`#1541`).
