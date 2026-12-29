---
summary: Bridge agent behavior contracts on the Synology NAS: scan, ingest, thumbnails, move detection and check-in verification.
kind: living
status: current
read-when: changing bridge-agent scan or ingest behavior
---

# WORKER LOGIC (Bridge Agent on Synology) — The “Muscle” Contract

## Reliable AI output

The cloud worker plans only structured-output methods a model advertises. Image
tagging and Vision Bake-Off share the same adapter. ERP uses the same executor
with its own validation and reports `classified`, `failed`, and
`skipped_unclassifiable` separately. Bake-off stores sanitized attempts in
`raw_output._popdam_output_attempts`. Both PDF agents route by the configured
`pdf_extraction` model: a `scaledown/` id calls ScaleDown directly with
`SCALEDOWN_API_KEY`, other ids prefer the configured OpenRouter model when its key is set, and only then use direct Google/Anthropic from the model catalog.

This document defines what the Synology Bridge Agent MUST do and MUST NOT do.
Primary goal: keep the NAS workload bounded and prevent silent failures.

The Bridge Agent exists to do the work that is cheapest/fastest **only when done locally**:
touching huge PSD/AI files and producing thumbnails near the storage.

---
## Golden Rule: Timestamp Preservation (Stop-The-World)
Companywide business authority: [Digital assets and file integrity](https://github.com/u2giants/shared-db/blob/main/docs/business-rules/digital-assets-and-file-integrity.md). This section defines the Bridge Agent's implementation.

The Bridge Agent must never leave a file with modified timestamps due to processing.

### Required behavior
1) **Before touching a file**, record:
   - `mtime` (modified time)
   - `birthtime` when available
   - and any other filesystem creation timestamp the OS exposes (platform-dependent)

2) Perform the operation (thumbnailing, metadata writes, sidecar files, etc.).

3) **Immediately re-stat the file** and compare timestamps to the originals.

4) If any timestamp changed:
   - attempt to restore the original timestamps exactly (save + restore)
   - re-stat and verify restoration succeeded

### Hard stop rule
If restoration fails for any file:
- set worker state to **CRITICAL_ERROR_TIMESTAMP_MUTATION**
- **stop processing new files** (do not continue scanning/thumbnailing)
- emit a critical error report to the cloud with:
  - file path (relative_path)
  - original timestamps
  - observed timestamps after mutation
  - whether restoration succeeded/failed
 
  - 
## 1) Scope Fence (What Runs Where)

### 1.1 The Bridge Agent MUST do
- Scan configured NAS roots on disk (no cloud filesystem access)
- Read filesystem timestamps from disk: `mtime` and `birthtime` (when available)
- Compute quick hash (first 64KB + last 64KB + file size, hashed)
- Generate thumbnails for PSD/AI using the fallback strategies below
- Upload thumbnails to DigitalOcean Spaces (S3-compatible)
- Call the Cloud agent-api to ingest/update/move assets and report progress + counters
- Persist scan state safely to resume after crashes

### 1.2 The Bridge Agent MUST NOT do
- MUST NOT run the web UI
- MUST NOT host the database
- MUST NOT implement search/filter/count logic (that belongs in the cloud DB)
- MAY claim bounded DAM search-document embedding work through the governed lease RPC. The worker is the sole claimer; the edge function only computes vectors for live leased rows, and the database validates lease plus content hash before saving.
- The cloud worker (not the bridge) also claims PopSG search-document embedding work through `claim_sg_search_embedding_documents` (shared-db #4437 stage 1, migration 20261025180137) and writes only through `upsert_sg_search_embedding` / `mark_sg_search_embedding_error` under the claim's lease token; document text is embedded by the apps/text-embed SigLIP2 text tower (`sg-embed-search`, see `docs/BULK_JOBS.md`). Until that migration reaches the database the operation fails honestly with a missing-RPC error instead of pretending success.
- MUST NOT do AI tagging inference locally (unless explicitly added as a future phase)
- MUST NOT require inbound networking from the cloud into the NAS
- MUST NOT transfer full PSD/AI files to the cloud

---

## 2) NAS Load Control (Hard Limits)

### 2.1 Concurrency
- Default thumbnail concurrency: **2**
- Must be configurable via env: `THUMB_CONCURRENCY` (default 2)
- For very large files or on busy NAS: allow setting it to 1

### 2.2 Resource Limits
The deployment MUST support container-level limits (Synology Container Manager / docker-compose):
- **cpu_shares** (not `cpus`/NanoCPUs — Synology kernel doesn't support CFS NanoCPUs):
  - 256 shares ≈ 20% priority
  - 1024 shares = default
  - 8192 shares ≈ 80% priority
- Memory limit via `mem_limit` (example target: 1–2 GB)
- Low process priority (nice/priority) where supported

These are not optional “nice to have” — they are required to avoid the worker starving other NAS workloads.

### 2.3 Scheduling / Scan Modes
The worker supports two scan modes:
- **Manual trigger** (admin requests scan)
- **Scheduled scan** (optional, off by default)

If scheduled scans exist, they must be configurable and throttle-friendly.
Tunable Resource Guard (User-Defined Scheduling)

Custom Percentages: The agent must respect exact CPU and Memory percentage caps set by the user in the Admin Panel (e.g., "Limit to 35% CPU").

Flexible Scheduling: The Admin UI must allow the user to define custom time blocks and days for different performance tiers (e.g., "Monday-Friday, 9:00 AM to 6:00 PM: 15% CPU limit").

Real-Time Throttling: The agent must check these settings via the heartbeat response and immediately adjust its thread count or processing speed to stay under the active limit.

Memory Hard Limit: A user-set cap (e.g., 1GB) must be respected; if a file exceeds this, the worker must abort and flag it for the Windows Render Agent.
---

## 3) Batch Processing & Checkpointing (Crash-Safe)

### 3.1 Batch Size
- Default batch size: **100 files**
- Configurable env: `INGEST_BATCH_SIZE` (default 100)

### 3.2 Scan Phases
The Bridge Agent scan is intentionally split into two phases:

1. **Discovery phase** — validate roots, walk the filesystem, stat candidate files, and collect candidate metadata in memory.
2. **Ingest phase** — call `check-changed`, hash/process only changed/new/retry files, generate/upload thumbnails, and call `ingest`.

This is required because duplicate-copy move detection needs scan-wide context. The bridge seeds a per-scan `(quick_hash, filename)` seen set from `check-changed.existing_content_identities`; if a later changed/new file has the same identity, it sends `skip_move_detection=true` so the cloud creates/updates the path-specific row instead of stealing a sibling asset row.

Because discovery materializes the full candidate list, memory use scales with candidate count. The bridge logs `Scan memory checkpoint` records at scan start, discovery completion, `check-changed` preflight, and ingest completion. Monitor `max_rss_mb` from real-world scans before changing this flow; if peak RSS approaches the lowest shipped memory cap, prefer either storing only minimal candidate fields or a two-pass streaming scan that trades memory for a second metadata walk.

### 3.3 No-resume rule (bridge 1.16.27, #1117)
- A scan never resumes from a checkpoint. Discovered files live in memory until the walk ends, so a restarted bridge has lost them; resuming skipped the earlier folders and still reported success.
- The bridge saves no checkpoint and clears any leftover `SCAN_CHECKPOINT` at scan start. A crash or restart reruns discovery from the beginning; `check-changed` then skips unchanged rows.
- If ingest fails mid-run, stop or retry; never mark the scan successful with skipped changed files.

### 3.4 Change-check failure rule (bridge 1.16.27, #1117)
- A failed `check-changed` call MUST NOT be read as "every file changed". That fallback reprocessed the whole library for about two days after four slow minutes on 2026-11-17.
- The bridge retries the failing 500-file chunk after 30 s, 1, 2, 5 and 10 minutes (on top of the transport's own retries). If it still fails the scan ends `failed` and the next scheduled scan starts clean.
- When a changed file's `quick_hash` equals the one on record, the bridge reuses the stored thumbnail name (`check-changed.existing_thumbnails`) instead of a new random one, so the record's address is not rewritten and no orphan is left in storage.

### 3.5 End-of-scan reconciliation (bridge 1.16.27, #1117; proven-move gate 1.16.33, #1198)
After ingest of a complete scan the bridge pages `list-live-asset-paths`, checks on disk every live record under the scan roots that the walk did not see, and sends real `ENOENT` paths to `retire-missing-assets` (soft delete, history marker `retired-missing-from-nas`). **A record is hidden only when the same file is proven to live at another path** — a live record at a different path with the same identity (filename, size, `quick_hash`) whose pair passes `staleRetirementRefusal` (#1198, owner ruling 2026-11-19: artwork deleted from the NAS must not disappear from PopDAM). Every confirmed absence the cloud refuses to hide for lack of a surviving copy is reported as `kept` and keeps its record. That record is marked `file_missing_at`. From bridge 1.17.21 (#2200) a marked record is sent again only on the first complete scan of each New York day, in case a copy has turned up; newly missing records are sent on every scan, and only they are listed in `scan_missing_ids`. The date of the last full check is kept beside the agent's config file in its data folder; a refused or failed pass does not save it, and a lost date only causes one extra check. Copies missing in the same batch, copies already marked "no longer on the NAS" and copies with a different full-content hash are not proof (#1215, #1223). A file that returns at the same path revives its record on the next ingest. Nothing is retired when a scan root lists empty before or after the check, when the skipped-folder list was cut short, or when more than 20% of the live records under the roots (and more than 200) are missing, marked or not — that last case also counts as a scan error. Records under a folder the walk could not read, records with an open checkout, and paths that differ from a seen file only by letter case or Unicode form are left alone. The count is reported as `retired_missing`.

### 3.5a Date cutoff and old sheets (bridge 1.17.19, #2022)
Files older than `SCAN_MIN_DATE` are skipped, except the sheets `check-changed` returns in `old_sheets`: a tech pack, licensing sheet or costing sheet whose style group already exists. At most 100 are taken per scan. See [the ruling](decisions/2026-12-24-old-sheets-only-for-existing-styles.md).

### 3.6 Scan outcome and history (#1117)
- `completed_with_errors` means at least one real error. Unresolved licensor/property results alone end the scan `completed_with_warnings`.
- Every finished run is appended to `admin_config.SCAN_HISTORY` (newest first, last 200) with start, finish, duration, status and counters.
- `complete-sibling-scan` deletes finished `sibling_scan_request_*` rows older than one day.

---

## 4) Filesystem Scanning Rules (No Silent Failures)

The bridge scan and its pre-ingest check give a same-name PDF precedence over Illustrator only when the PDF passes the active ingestion rules. PDF sibling exclusions are reevaluated on future scans, including old saved sibling exclusions.

Evidence: apps/bridge-agent/src/scanner-pdf-sibling.test.ts

<!-- kb-decision {"id":"popdam3.illustrator-pdf-sibling-eligibility-eligible-pdfs-take-precedence-over-their-illustrator-siblings","kind":"incident","scope":"illustrator-pdf-sibling-eligibility","authority":"application","date":"2026-12-29","status":"settled","source":"docs/WORKER_LOGIC.md#4-filesystem-scanning-rules-no-silent-failures","terms":["Illustrator","PDF sibling","ingestion rules"],"bindings":[],"includes":["The bridge scan and its pre-ingest check give a same-name PDF precedence over Illustrator only when the PDF passes the active ingestion rules. PDF sibling exclusions are reevaluated on future scans, including old saved sibling exclusions."],"excludes":[],"exception_to":[],"supersedes":[]} -->

### 4.1 Fail-Fast Root Validation
At startup:
- `stat()` every configured scan root.
- If any root is missing, not a directory, or not readable:
  - log a loud error
  - increment `roots_invalid` / `roots_unreadable`
  - refuse to scan (exit non-zero or mark scan failed)
  - report a specific failure message through `scan-progress.error` / `SCAN_REQUEST.error`; a terminal failed scan with no diagnostic text is not an acceptable final state.

### 4.2 Symlink Prevention
- The scanner MUST NOT follow symbolic links.

### 4.3 “0 Files Checked” is an Error
If a scan completes with `files_checked = 0`, treat it as a failure unless:
- roots were validated OK AND
- the directories truly contain zero files.

When reporting this failure, include the likely configuration causes in the error text: `SCAN_ROOTS`, `SCAN_ALLOWED_SUBFOLDERS`, and `SCAN_MIN_DATE`.

### 4.4 `quick_hash` Is a Move Hint, Not a Unique Content Key
`quick_hash` is `SHA-256(first 64KB + last 64KB + file size)`. It is intentionally cheap and sampled. It can collide for different template-derived files and is identical for byte-identical duplicate copies.

Bridge Agent requirements:
- Call `check-changed` across the collected scan candidates before ingesting files.
- Seed a scan-wide `(quick_hash, filename)` seen set from `existing_content_identities`.
- Compute `quick_hash` only for files that need processing.
- If the same `(quick_hash, filename)` has already been seen in the current scan, send `skip_move_detection=true` in the ingest payload.

Cloud/API requirements:
- Never dedupe or move by `quick_hash` alone.
- Move detection requires: nonzero file size, no existing row at the incoming path, no bridge skip flag, and exactly one non-deleted candidate with the same `(quick_hash, filename)` at a different path.
- Ambiguous same-hash/same-name candidates must fall through to create/update by path, not flip a shared asset row.
- Because this match is a hint, it cannot alone prove that a record whose file is gone from the NAS is a move: the missing-file step hides only when a live record at another path shares the identity and the pair passes `staleRetirementRefusal` (§3.5, #1198), and even that can collide for template-derived files. Foolproof move identity (NAS file identity plus a full-content fallback) is separate work (#1198).

This guard was added in bridge v1.16.2 and the matching `agent-api` after duplicate copies caused asset rows to "flip-flap" between paths and bloated `asset_path_history`. See [archived quirk #51](archive/quirks-fixed-history.md#51-quick_hash-collisions-and-duplicate-copies-can-make-assets-flip-flap-between-folders-fixed-forward--cleaned-2026-06-20).

---

## 5) Thumbnail Generation Strategy

### 5.1 PSD Thumbnail Fallback Chain
PSD files may be multi-gigabyte; avoid loading the entire file into memory.

Preferred order:
1) **Embedded composite preview**: extract the precomputed preview image stored inside the PSD (via a PSD parser library).
2) **Chunked/tiled reading**: if no preview exists, use a library/approach that reads in tiles/blocks to limit RAM use.
3) **Last resort rendering**: ImageMagick/Ghostscript or similar (if applicable).
4) If all fail: set `thumbnail_error = "no_preview_or_render_failed"` and queue for Windows Render Agent if enabled.

### 5.2 AI Thumbnail Strategy (NAS-side)
If `.ai` thumbnailing fails due to PDF-compat issues:
- set `thumbnail_error = "no_pdf_compat"`
- queue render job for Windows agent (if enabled)

---

## 6) Upload Requirements (DigitalOcean Spaces)

### 6.1 Cache Headers
All thumbnails uploaded to Spaces MUST include:
- `Cache-Control: public, max-age=31536000, immutable`

### 6.2 URLs
The UI must always use the CDN-backed URL stored in the DB (`assets.thumbnail_url`).

The worker never uploads to Supabase Storage.

---

## 7) Heartbeat & Health

### 7.1 Heartbeat Interval
- Worker sends heartbeat every **30 seconds**
- Heartbeat must run on its own timer and not be blocked by scanning or thumbnailing.
- **Auth backoff (issue #141, bridge 1.16.13 / windows 0.16.4):** after repeated
  401s the heartbeat slows (30s → 2m → 5m). A stale/revoked `x-agent-key` is
  permanent until re-pair; hammering only floods `agent-api` logs. Successful
  calls reset the streak. Windows also skips its crash-restart loop while the
  failure is auth (restart cannot fix a bad key).

### 7.2 Offline Rule
If the cloud misses 3 heartbeats, it marks the worker Offline in the UI.

---

## 8) Polling Behavior (Outward-Only)
- The Bridge Agent polls outward to the cloud (HTTPS) to learn if work is requested.
- Poll intervals:
  - idle: 30–60 seconds
  - when scan requested / active: 2–5 seconds

---

## 10) PDF Text Extraction Pipeline

Both the Bridge Agent (`apps/bridge-agent/src/pdf-text-sampler.ts`) and the Windows Render Agent (`apps/windows-agent/src/pdf-text-sampler.ts`) implement an identical cascade for sampling text from PDF assets.

### Trigger

The cloud sends a `claim-pdf-text-sample` response (via heartbeat). The agent claims it, processes all listed assets, and calls `complete-pdf-text-sample` when done. Only one agent runs a given sample at a time — the first to claim wins.

### Per-file cascade

| Step | Method | Success threshold | On failure |
|------|--------|-------------------|------------|
| 1 | **mupdf text extraction** — structured-text parser | ≥ 100 chars | fall through |
| 2 | **Render page 0 to PNG** — mupdf pixmap at 2× scale | PNG produced | skip steps 3–4 |
| 3 | **OCR via Indra** — ONNX models shipped with the agent (tesseract.js only when Indra is unavailable) | ≥ 100 chars | fall through |
| 4 | **AI vision** — OpenRouter (configurable model, default `google/gemini-2.0-flash-001`) or direct Gemini/Anthropic API | any text returned | mark as `likely_scanned` or `failed` |

If step 2 succeeds (PNG rendered), a **thumbnail is uploaded to DigitalOcean Spaces** under `pdf-pages/{assetId}_p0.jpg` via `uploadPdfPage()`. The URL is stored in `pdf_text_samples.thumbnail_url` and shown in the UI as a preview for scanned/placeholder PDFs.

### File size guard

The standard path skips files over **100 MiB** (`extraction_method = "skipped"`) without loading them into memory. The Indra rescan uses a bounded reader with a **1 GiB** limit.

### Results upload

All results are sent to the edge function in a single call to `bulk_insert_pdf_text_samples(p_rows jsonb)` — a PostgreSQL RPC that bypasses the per-row `trg_pdf_text_samples_parse_files` trigger during the bulk INSERT, then calls `parse_pdf_files_used()` once per unique asset_id. This avoids the statement timeout that would occur if the trigger ran 25 times within one request. See quirk #40 in [docs/KNOWN_QUIRKS.md](KNOWN_QUIRKS.md).

### Extraction methods recorded

| `extraction_method` | Meaning |
|---------------------|---------|
| `pdf_text` | mupdf yielded ≥ 100 chars |
| `ocr_text` | Indra OCR yielded ≥ 100 chars |
| `ai_vision` | AI returned any text |
| `likely_scanned` | Cascade exhausted; < 100 chars found |
| `failed` | Cascade exhausted; 0 chars found |
| `skipped` | File > 100 MB size limit |

`pdf_text_samples.ocr_engine` records who produced the text: `indra`, `tesseract`, `ai_vision` or `embedded`. NULL means the row predates the column.

### Indra rescan (`PDF_BACKFILL.mode = "indra_rescan"`)

The full-library loop re-OCRs every non-deleted PDF, licensing sheets and tech packs first, on the Windows agent only (build 0.17.0 or newer with Indra ready; never the bridge).

- Up to 12 pages per file go through Indra at 2x, grayscale. Indra is the only engine in this mode, and the loop stops if it is unavailable.
- Files over **1 GiB** are recorded as `file_over_1gb` when the batch commits. A batch of two or more files stops without committing only when every file fails with an error other than this size limit.
- `agent-api` parses fields with `_shared/pdf-sheet-fields.ts` into `pdf_text_samples.extracted_fields`, then `commit_pdf_rescan_batch` runs as one transaction: first-seen row copied to `pdf_text_samples_backup`; text replaced unless OCR is empty or under 100 characters against 100 or more stored; `assets.designer_name` and `technical_designer_name` replaced by a sheet value whose first names are in `known_designer_first_name` (owner decision 2026-11-03), first-seen values copied to `asset_designer_sheet_backup`, unknown readings left only in `extracted_fields`; add a name and run `backfill_pdf_sheet_designers` to apply them; `sku_files_used` added from sheets.
- Outcome per file is in `indra_rescan_outcome` (`replaced`, `kept_existing`, `failed`), with the error in `indra_rescan_error`. Rerun failures by clearing `indra_rescan_at` on those rows.
- Throttle: 2 seconds between batches of 10, no claims from 12:30 to 3:00 AM New York time. `stop_after` in the config limits a trial run.
- Pause: the Pause button on Settings → PDF backfill, or set `PDF_BACKFILL.status = "paused"`. The current batch finishes first. Starting a normal backfill from the button clears the mode.

---

## 9) Golden Rule: File Date Preservation (Non-Negotiable)
This section previously repeated the Golden Rule. Follow the companywide authority and the Bridge Agent implementation at the top of this document.
