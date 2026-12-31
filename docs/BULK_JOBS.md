---
summary: Bulk operations run by the persistent Railway worker: the lane system, operation loop, conflict map; the bulk-job-runner edge function was removed.
kind: living
status: current
read-when: adding or fixing a bulk operation
---

# Bulk Job System

> Active implementation plan: [`../plan_openrouter_batch_restart_recovery.md`](../plan_openrouter_batch_restart_recovery.md). Read its STATUS table before changing asynchronous OpenRouter Image Tagging recovery.

Bulk operations are orchestrated by a **persistent Node.js worker running on Railway** (`apps/worker/`), not by the `bulk-job-runner` Supabase edge function. That edge function was removed (see quirk #19 in [docs/KNOWN_QUIRKS.md](KNOWN_QUIRKS.md)).

The worker polls `admin_config.BULK_OPERATIONS` every **1 second** by default (`WORKER_POLL_INTERVAL_MS`, configurable). When it finds an operation with `status: "running"`, it gives the job a turn (see [Lane System](#lane-system)): it processes a batch, writes progress back, and loops. It has no Supabase edge-function timeout constraint — it runs until the operation completes, the user stops it, or it errors. The pg_cron schedule that previously called the edge function every minute was removed in migration `20260322000000`.

Worker liveness is independent of operation length: `startHeartbeatTimer()` (`apps/worker/src/worker-heartbeat.ts`) refreshes `WORKER_HEARTBEAT` on its own 60-second timer whatever the jobs and the upkeep between turns are doing, because the production canary requires the row to be no older than 5 minutes (#836, PR #846). The row also names the worker process and says `stopped` once it has left, which is what a new worker waits for during a release (#2188; see "What a worker release does to a running job" in [deployment.md](deployment.md)).

`embed-dam-search` is the search-index operation. The Railway worker is the only component allowed to claim documents; the edge function only embeds documents carrying the worker's live lease token, and database writes also require the matching content hash. The admin card exposes coverage, start/stop/resume, and terminal-error requeue. Automatic freshness is off unless `SEARCH_AUTO_EMBED_ENABLED` is exactly `true`, and is then bounded to one 25-document batch per minute.

`sg-embed-search` only reports PopSG coverage (#706). PopSG picture vectors come from the edge-dev GPU poller's PopSG lane through `claim_sg_search_embedding_documents`, `upsert_sg_search_embedding` and `mark_sg_search_embedding_error`; see `apps/image-embed-worker/README.md`. It used to embed file names through the text tower, which wrote the wrong modality and could not separate real searches from nonsense.

**Authoritative code locations:**
- Orchestrator: `apps/worker/src/operation-loop.ts` (Railway); what happens before a batch (stale runs, resume, queue, choosing the job) is in `operation-schedule.ts`, one job's batches in `operation-run.ts`, sending paid provider batches in `operation-submission.ts`, and which handler runs in `operation-dispatch.ts`
- Job definitions: `OPERATIONS` in `supabase/functions/_shared/operation-policy.js`
- Railway-native handlers: `apps/worker/src/handlers/` — AI tagging, style groups, relink-orphaned, ERP, tag propagation, SKU name backfill
- Admin-api handlers (called by Railway via HTTP): `supabase/functions/_shared/admin-handlers/` — metadata reprocessing, some ERP ops

---

Parallel whole-library tagging uses the same `ai1:<tier>:<uuid>` checkpoint as ordinary AI tagging. Its interrupted runs recover through the existing automatic-resume validator; retain the run ID, cursor and configuration when repairing recovery. A live worker heartbeat alone does not prove progress: verify the saved operation count and newly persisted asset tag timestamps.

A transient nightly-grouping interruption can retry after its backoff while whole-library tagging is active. Tagging yields through its existing saved-checkpoint path only when that original grouping retry is eligible and tagging is its only running admission blocker. User stops, permanent errors, invalid checkpoints and exhausted retries remain held; unrelated conflicts retain their normal protection. Both run identities and checkpoints survive the handoff.

Image-tagging prompts cache only successful static instruction and character-catalog reads for up to five minutes per worker process. Concurrent requests for the same catalog share a read. A new tagging or bake-off run clears that cache; later pages retain it. Each asset still loads its own licensing scope, product descriptions, PDF text and sheet facts, and catalog validation/callbacks run for every prompt. Failed or malformed catalog reads are never cached. Changes to canonical character lists or instructions may take up to five minutes to appear in prompts; a new run clears the cache sooner.

## Job Inventory

| Key | Lane | Tables written | Trigger |
|-----|------|---------------|---------|
| `ai-tag-untagged` | ai-tagging | assets, asset_tags, asset_characters | manual |
| `ai-tag-all` | ai-tagging | assets, asset_tags, asset_characters | manual |
| `ai-tag-groups` | ai-tagging | assets, asset_tags, asset_characters | manual |
| `ai-tag-parallel` | ai-parallel | assets, asset_tags, asset_characters, sku_files_used | exact-run explicit IDs or candidate discovery |
| `ai-tag-bakeoff` | ai-tagging | ai_tag_bakeoff_runs, ai_tag_bakeoff_results | manual |
| `propagate-group-tags` | style-groups | assets, asset_tags, asset_characters | manual |
| `rebuild-style-groups` | style-groups | assets (style_group_id), style_groups | manual |
| `reconcile-style-group-stats` | style-groups | style_groups | manual / auto-queued after rebuild |
| `cleanup-mega-group-tags` | style-groups | asset_tags, asset_characters, assets | manual |
| `relink-orphaned-assets` | style-groups | assets (style_group_id) | manual |
| `reprocess-metadata` | metadata | assets (licensor_id, property_id, is_licensed (ERP first, folder fallback), workflow_status, SKU fields) | manual |
| `backfill-sku-names` | metadata | assets, style_groups (Licensor and Property names that still equal their code) | manual |
| `erp-enrichment` | erp | assets, style_groups (ERP codes) | manual |
| `erp-classify` | erp | product_category_predictions | manual |
| `rich-pdf-extract` | rich-pdf | dam.pdf_rich_extraction, style_groups.rich_metadata, assets.product_material/product_dimensions | manual (Settings → PDF Text → Rich PDF Extraction) |
| `sg-embed-search` | search-index | none (coverage report only) | manual |

Parallel tagging with `untagged_only: true` requires `discover: true` and no explicit asset IDs. See [AI model rules](MODEL_RULES.md) for the parallel run settings.

---

## Explicit asset lists

The benchmark yields after one saved handler page (up to two assets × five model answers), instead of retaining the worker for 50 pages. Tagging and other operations retain their normal 50-page processing turns. This gives the production tagging run a full turn between benchmark pages without changing benchmark result/cursor semantics. No accepted provider response or saved checkpoint is discarded by that yield.

Synchronous Image Tagging jobs with `params.asset_ids` process a bounded page per worker tick, at most50 IDs, and checkpoint a numeric list offset. The next tick resumes the same ordered list at that offset; completion occurs only at its end. Invalid, negative, fractional, string or out-of-range offsets stop before tagging. Existing single-asset forced re-tags still process only their exact ID and finish in one tick. Provider asynchronous batches and discovered-candidate cursors retain their existing behavior. `retry_page_size` can narrow the ordinary page (minimum10); it cannot raise this explicit-list cap beyond50.

**A lost submission never stops tagging** ([owner ruling 2026-12-24](decisions/2026-12-24-lost-submission-never-stops-tagging.md)). When a submission's outcome is unknown, the worker calls `reconcile_ambiguous_bulk_operation` on its next tick. The database drops the receipt and the same page is sent once more; a page lost twice is skipped and counted as failed. A late answer cannot be applied, because the receipt was its only link to a file. A small duplicate charge is accepted. The sweep that runs every 15 minutes does the same if the worker is down, and also frees any provider job left on an operation that stopped (not by a user) more than 30 minutes ago. That operation stays stopped.

Submission lease owners include a stable cryptographic process identity, so overlapping deployments cannot renew another worker’s submission lease. After acknowledgement, the original receipt and accepted ID remain in that process’s memory while at most three guarded saves reconcile explicit revision conflicts under unchanged run, page, progress, request and live-lease proofs. Save/read dependencies retain the existing ten-second bound. Unknown writes never retry automatically; a later exact native binding can release the local hold for ordinary polling. This process-local protection is not a durable journal and cannot recover an ID lost with a terminated process. If the lease ends before the ID is saved, the submission counts as lost.

Direct Meta image tagging instead processes one asset at a time through the existing guarded provider-job receipt. It requests a stored Responses stream, saves the real response ID, then retrieves that same generation on later ticks. Each HTTP call retains its 60-second timeout. An acknowledged response is never regenerated after a timeout or restart; an unacknowledged submission is a lost submission (above). Initial retrieval 404s can reflect storage visibility lag and retain the accepted ID.

Only an accepted response with terminal `incomplete` status and exact `max_output_tokens` reason may consume the existing one same-model retry with a persisted 32,768-token output ceiling. Its method, asset and cursor stay unchanged. Healthy requests retain their original 4,000-token answer budget plus 16,384-token reasoning reserve (20,384 total); prompt, images, reasoning settings, 60-second HTTP limit and capacity are unchanged. The exhausted response ID remains protected until the exact guarded terminal clear. Cached and rebuilt requests must match the saved retry budget before a new claim can submit. A second exhaustion records a real failure; incomplete output is never parsed or applied. Other terminal reasons retain their existing failure behavior.

When a rolling deployment leaves an acknowledged response reserved in memory after another worker clears its native job, the worker may retrieve that orphan only if its owner, real ID, account fingerprint and exact model were previously observed on a native job. Paused jobs and such orphans share the existing maximum of one observation per tick and one per ID every 30 seconds. Retrieval validates the same account/model and unchanged binding before terminal proof releases only that exact ID. Live, unknown, refused and mismatched responses keep their slot for at most five minutes after the last operation stops referring to them. Observation never writes operation or asset state, submits a generation, resumes a job, or raises timeout/capacity.

The worker reserves Contributor capacity until the generation is observed terminal, including after a restart. Structured-output alternatives, JSON repair and the existing same-model retry remain finite and checkpointed. Recognized capacity refusals retry only under the original receipt with its bounded backoff and lease renewal. Tags and related records are saved before marking the asset tagged; only the exact terminal receipt is cleared before advancing the cursor. Manual tags and rejected AI tags retain their existing protections. The exact character IDs supplied in each Meta prompt are captured before submission and retained on its guarded job. Healthy prompts and request budgets are unchanged. Returned IDs must belong to that snapshot and still exist in the public character catalog before any tags or metadata are written. Duplicate references preserve one identical link; unsupported references trigger the existing bounded same-model correction, while catalog read failures retain the accepted response for dependency recovery. A legacy prepared job may capture its binding only before any claim or submission; an accepted response without that binding is given up. No unknown character reference is silently removed or substituted. An accepted answer that is not ready after 10 minutes, or that Meta refuses to return or returns with the wrong ID, model, account or status, is given up: only that file is counted as failed, and the run goes on. The file stays untagged, so a later run retries it. Paused jobs with a known response ID and matching account are observed read-only at most once per ID every 30 seconds. This adds per-asset checkpoints and keeps one asynchronous Meta generation active in the worker; other providers retain their existing paging behavior.

After an interruption, ordinary untagged mode skips assets whose validated metadata was already saved; manual tags and rejected tombstones retain their existing native protections. A receipt with failures or unavailable previews is not proof that all targets received AI tags. Verify saved metadata and normalized active AI tags, reconcile partial writes, and record outstanding targets on the original issue.

---

## Automatic tagging of new files

Since 2026-12-01 (PRs #1613, #1615), every five minutes the worker checks for never-tagged PopDAM assets and for PopSG files added in the last 14 days that have no finished picture tag. When it finds any, it queues `ai-tag-new` (PopDAM; same handler as `ai-tag-untagged`) or `ai-tag-popsg`. It doesn't queue a run that is already running or queued, or one that failed less than 30 minutes ago. Code: `apps/worker/src/auto-tag-new.ts`. Off switch: `admin_config.AUTO_TAG_NEW_FILES = {"enabled": false}`. 

**Which PopSG files a run looks at (#2199):** an automatic run looks only at files added in those 14 days (`params.created_since`, fixed when the run is queued). It covers the whole library instead when no automatic full pass has finished in the last 7 days, or when the last one used an older rule version. The full pass starts with the next automatic run, so it needs at least one new file waiting. Its date is in the job's `progress.full_pass`. A run started by an administrator always covers the whole library. A run starts another pass only when the last pass had a failure that may be tried again and tagged something in the last hour.

**Stopped-tagging alert:** the same check emails the bulk-operation alert mailbox ([configuration](configuration.md#bulk-operation-failure-alerts-supabasefunctionsbulk-operation-alert)) when a file that arrived after the last tagged file has waited two hours. It repeats once a day per library while tagging is stopped. Code: `apps/worker/src/tagging-stall-alert.ts`.

Model routing follows the owner ruling of 2026-12-01 2:46 PM EST: when the GLM subscription is busy the worker waits for it; OpenRouter is used only when the subscription is out of credit, GLM returns an error, or it stays busy for more than 10 minutes.

With no PopDAM file waiting, get_ai_tag_candidates checks every untagged file whose group is already tagged. It is fast only while its two index-only scans stay out of the assets table, so that table is vacuumed about every two thousand dead rows (popcre/shared-db#8648) and the worker makes this read at most once per check. Before, the read took over nine seconds from disk and the check timed out. If it fails again, look at Heap Fetches in its plan first.

Evidence: apps/worker/src/auto-tag-new.ts

<!-- kb-decision {"id":"popdam3.auto-tag-new-files-automatic-tagging-check-speed","kind":"incident","scope":"auto-tag-new-files","authority":"application","date":"2026-12-28","status":"settled","source":"docs/BULK_JOBS.md#automatic-tagging-of-new-files","terms":["automatic tagging","get_ai_tag_candidates","new-file tagging check failed"],"bindings":[],"includes":["With no PopDAM file waiting, get_ai_tag_candidates checks every untagged file whose group is already tagged. It is fast only while its two index-only scans stay out of the assets table, so that table is vacuumed about every two thousand dead rows (popcre/shared-db#8648) and the worker makes this read at most once per check. Before, the read took over nine seconds from disk and the check timed out. If it fails again, look at Heap Fetches in its plan first."],"excludes":[],"exception_to":[],"supersedes":[]} -->

## Superseded labels

Once a day the worker works out which design files a newer file has replaced and stores the result for the "Superseded" label (#2748). It is a background check, not a bulk job: it has no lane, no job card and no entry in `BULK_OPERATIONS`.

- **Rule:** `apps/worker/src/superseded-rule.ts`. The business rule it follows is [Superseded design files](https://github.com/popcre/shared-db/blob/main/docs/business-rules/digital-assets-and-file-integrity.md#superseded-design-files).
- **Run:** `apps/worker/src/handlers/superseded-labels.ts`. It looks every 15 minutes whether a run is due, and also runs once after each worker start. It never runs beside a job or a scan, or between midnight and 5 AM New York time; when it gives way, it begins again at the next look. A run reads all design files, because one new file can change the label of others, and saves only what changed. The first live run took 26 seconds for 123,549 files.
- **Safety stop:** with more than 1,000 labels stored, a run that would remove more than half of them writes nothing and logs `superseded-labels: nothing written, because most labels would disappear`. It looks again after a day. If the change is right, clear the stored labels with `apply_superseded_changes`; the next run fills them again.
- **Corrections:** an administrator's "Not superseded" is stored beside the computed result, and the run never changes it.
- **Log:** `superseded-labels: finished`, with counts only.
- **Off switch:** `SUPERSEDED_LABEL_ENABLED` ([configuration](configuration.md)) hides the label. The daily run goes on.

Table and functions: [schema](SCHEMA.md#27b-damasset_superseded-2748-owned-by-popcreshared-db).

---

## Lane System

Jobs in the **same lane** are automatically serialized — the runner will not promote a queued job until the running job in that lane finishes or is stopped.

Jobs in **different lanes** may be running at the same time, subject to the conflict map below. A limit says how many of them have a turn at the same moment (`concurrentRunLimit` in `concurrent-run-limit.ts`); the rest take turns. The [owner ruling](decisions/2026-12-31-four-jobs-day-and-night.md) allows up to 4, day and night:

- **By day:** `WORKER_MAX_CONCURRENT_RUNS`, default 1. Production: 4 since December 26, 2026.
- **From 10 PM to 5 AM New York time:** `WORKER_MAX_CONCURRENT_RUNS_OFF_HOURS`, default the day limit. Production: 4 since December 31, 2026, 10:11 AM EST. The setting accepts up to 20, but the ruling allows 4. The PopSG tagging run of #2206 may ask for 1, for that run only. When a limit drops, each job too many stops after its next saved batch (`tooManyTurns` in `operation-turns.ts`) and goes on when there is room.

The worker's `worker: starting` log line shows both limits. Lanes and conflicts keep the real number lower: there are 12 lanes in the worker, and some exclude each other.

How turns work:

- **Starting a job:** once per pass (`WORKER_POLL_INTERVAL_MS`, default 1 second; 5 seconds in production on December 28, 2026), while fewer jobs than the limit are active, `startReadyJob` in `operation-loop.ts` starts one more. It never starts a job that is already active, one in the lane of an active job, or one that conflicts with an active job (`blockedByBusy` in `operation-schedule.ts`). A stopped job holds its lane until its last batch is over.
- **Failures and shutdown:** one job failing never stops another. On shutdown every active job finishes and saves its batch (`activeJobsFinished`).
- **Who is next:** the running job that has waited longest since its last turn; a job that has had none goes first (`longestWaitingFirst` in `operation-turns.ts`).
- **How long a turn lasts:** at most 50 batches (`operationBatchLimit` in `operation-run.ts`: 5 for `ai-tag-popsg`, 1 for `ai-tag-bakeoff`). After 5 minutes (`TURN_LENGTH_MS`) it ends at the next saved batch if another job is ready to run (`anotherJobIsReady`). A batch is never cut short.
- **When a job is stale:** it is `running` and has not saved for 10 minutes while it could have (`detectStaleRun` in `operation-schedule.ts`). Time spent waiting for another job's turn, or for the worker to start, does not count. An active job is never marked stale.

---

## Cross-Lane Conflict Map — READ THIS BEFORE ADDING JOBS

**Location:** `conflicts` of each job in `OPERATIONS`, `supabase/functions/_shared/operation-policy.js`; `OP_CONFLICTS` is built from it

Some jobs in *different* lanes write to the same database rows. Running them at the same time causes row-lock contention, which can trigger PostgreSQL `statement timeout` errors (error code 57014) and interrupt both jobs.

**Do not run conflicting jobs simultaneously.** The system enforces this automatically (see "How enforcement works" below), but you need to keep the map up to date if you add new jobs.

### Current conflict pairs

| Jobs | Why they conflict |
|------|------------------|
| `ai-tag-*` / `ai-tag-bakeoff` ↔ `propagate-group-tags` | AI tagging writes `asset_tags`, `asset_characters`, and `assets`; bake-off evaluates the same assets and shares the ai-tagging lane. `INSERT INTO asset_tags/asset_characters` can experience speculative-insert index locks when propagation and tagging insert the same `(asset_id, tag)` pair. **Lock contention risk.** |
| `ai-tag-*` / `ai-tag-bakeoff` ↔ `rebuild-style-groups` | Rebuild can move a file to another group, clear `style_group_id` where the path no longer has a SKU, and remove empty groups (steps: `docs/STYLE_GROUPS.md`). AI tagging reads `style_group_id` to scope tag propagation; bake-off samples/evaluates thumbnail-backed assets and should not run while style-group assignment is being rewritten. **Data integrity/evaluation risk.** |
| `ai-tag-*` / `ai-tag-bakeoff` ↔ `reprocess-metadata` | Production tagging and metadata reprocessing both write overlapping asset fields; bake-off evaluates the same metadata/prompt context and should not be mixed with a metadata rewrite. **Data integrity/evaluation risk.** |
| `reprocess-metadata` ↔ `erp-enrichment` | Both write overlapping asset metadata columns. **Data integrity risk.** |
| `backfill-sku-names` ↔ `erp-enrichment` | Both write Licensor and Property columns on `assets` and `style_groups`. **Data integrity risk.** |
| `rich-pdf-extract` ↔ `rebuild-style-groups` | Rebuild reassigns `style_group_id`, which the rich-PDF rollup keys on to write `style_groups.rich_metadata` and project asset facets. **Data integrity risk.** (`rich-pdf-extract` needs its model's provider key in the POP Admin Portal — it fails fast with a named `CENTRAL_AI_KEY_UNAVAILABLE` error otherwise.) |
| `cleanup-mega-group-tags` ↔ `ai-tag-*` that write files (not the bake-off or `ai-tag-group-profiles`, which write no file tags) | Tagging saves the tags first and `ai_tagged_at` last. The cleanup deletes AI tags of files with no `ai_tagged_at`, and tags more than 5 minutes newer than it. In between those two saves it deletes the new, paid tags, and "AI Tag Untagged" skips the file afterwards (#2506). **Data loss.** |
| `rebuild-style-groups` ↔ `erp-enrichment`, `reprocess-metadata`, `backfill-sku-names` | The rebuild reads the files' fields and writes the group from them, so it can put an old value back over one the other job just saved, until the next nightly rebuild. **Data integrity risk.** The nightly rebuild waits until the other job has ended. |
| `relink-orphaned-assets` ↔ `rich-pdf-extract` | The PDF job reads the file's group before its AI call and saves it with the result. A file linked in between keeps its result without a group, so the group never shows it. **Data loss.** |

**Checked and left without a conflict (#2104, December 25, 2026; the night jobs again on December 31):** every other pair of lanes, in the code and the live database functions and triggers. They write different columns or rows, or the last save wins exactly as when they run one after another. Some lock the same file and group rows in opposite order (`rich-pdf-extract` beside tagging). If Postgres then cancels one request as a deadlock, it undoes all of it, and the worker sends the same request again (`deadlock-retry.ts`).

### Incident history: ai-tag-* ↔ propagate-group-tags

**2026-04-01 incident:** Both jobs ran concurrently. `UPDATE assets` in `propagate_group_tags_batch` waited on row locks held by ai-tag → 120 s timeout. Fix: added `FOR UPDATE SKIP LOCKED` via `claimable_for_meta` CTE (migration `20260405000000`). Conflict removed from `OP_CONFLICTS` prematurely.

**2026-04-05 incident:** Jobs ran simultaneously again (6 seconds apart). `FOR UPDATE SKIP LOCKED` protected `UPDATE assets`, but `INSERT INTO asset_tags ON CONFLICT DO NOTHING` still blocks at the B-tree index level when two transactions try to insert the same `(asset_id, tag)` pair — PostgreSQL takes a speculative insertion lock on the index tuple and the second inserter waits for the first to commit. Across many groups these waits accumulated past 120 s. Fix: conflict restored to `OP_CONFLICTS`.

### How enforcement works

The conflict map is checked in **four** places:

1. **UI — `requestOp` from `useOperationLauncher`** (used by `AiTaggingTab.tsx` and `OperationsTab.tsx`): Before starting any job, the UI fetches the current `BULK_OPERATIONS` state and checks both same-lane conflicts and cross-lane `OP_CONFLICTS`. If a conflict is detected (running or queued), a **ConflictDialog** is shown giving the user the option to queue the new job to run automatically after the conflicting one finishes. This prevents the race before it ever reaches the server. If the state cannot be read, nothing starts and the user is told. The `OP_CONFLICTS` map has one copy, `supabase/functions/_shared/operation-policy.js`; the web app reads it through `src/components/settings/diagnostics/types.ts`.
2. **Railway worker — queue promotion:** A queued job will not be promoted to `running` if a conflicting job is already running. It stays queued and is reconsidered at the start of the next round (`promoteQueued`), one second after the current turn ends by default.
3. **Railway worker — auto-resume:** An interrupted job will not be auto-resumed if a conflicting job is running. The cooldown timer still counts down; it will resume once the conflict clears.
4. **`admin-api` — `update-bulk-op` route:** If anything tries to set a job to `running` while a conflicting job is running, the API returns HTTP 409 with a message explaining which job is blocking it. Setting it to `queued` is allowed (#2515): check 2 starts it once the conflict clears. This is the last line of defence if the UI check is bypassed.

### How to add a new job

`apps/worker/src/operation-registry.test.ts` checks every job in the table for each part below and names the one that lacks it. An exception goes in its short lists, with the reason.

1. **One record** in `OPERATIONS`, `supabase/functions/_shared/operation-policy.js`: the key, its display name, its lane, and what position it saves. The fields are described in `operation-policy.d.ts`. The website, the server functions and the worker all read this record.
2. **Conflicts.** List every table the job writes and compare with "Tables written" above. If a job in another lane writes the same table, add each job to the other's `conflicts`. `src/test/operation-registry-sync.test.ts` compares names, lanes and conflicts with a saved copy, `src/test/fixtures/operation-lists.json`; change that copy in the same commit.
3. **One handler** in `apps/worker/src/handlers/`, and its line in the `HANDLERS` table of `operation-dispatch.ts`. Without it the worker answers "Unknown operation".
4. **One counter rule** in `mergeProgress` (`operation-progress.ts`), and the closing message in `buildResultMessage`. Without the rule the screen shows only the last batch's counts.
5. **Resuming.** `canResumeFrom` in `operation-policy.js` decides from the record's `position`, for the worker and the browser. Add an example to `src/test/fixtures/resume-positions.json`; both sides test that list.
6. Run `node scripts/sync-shared-copies.mjs`, which writes the worker's copy of the table. CI fails if the copy is old.
7. Add the job to the inventory table above.

A pull request that changes the table publishes the website, the server functions and the worker together.

---

## Auto-Resume

Only transient interruptions (`statement_timeout`, gateway/connection failures,
rate limiting, or stale runs) auto-resume. The worker persists an exponential
backoff with jitter (about 15 s, 30 s, 1 min, 2 min, then 5 min), gives up after
10 attempts, and does not promote a retry while its lane or a configured
cross-lane conflict is active. User stops, invalid/legacy cursors, permissions,
missing RPCs, and schema/contract errors never auto-resume.

A job marked `resume: "never"` in the job table starts over instead.
`cleanup-mega-group-tags` is one: it deletes tags it picks when it runs, so a
later resume could delete tags added in between.

For AI candidate-fetch statement timeouts, the first retry keeps the configured
page size; subsequent retries reduce `50 -> 25 -> 10`. A successful page clears
the fallback. The page-size reduction is only resilience: the normal path is
the indexed keyset RPC.

`erp-enrichment` checkpoints a bare UUID keyset cursor (`api.plm_item_list.id`)
and auto-resumes from it like the other UUID-keyset operations (#630). Its
apply pages (100 canonical items) sit near the statement cap once the per-row
DAM-search refresh triggers fire, so on a statement/lock timeout the handler
retries the SAME cursor with a halved page — `100 -> 50 -> 25 -> 12 -> 10`,
four downsizing steps, floor 10 — and only then parks as an ordinary
interruption. The size that worked is persisted as `retry_page_size` and later
ticks start from it; a fresh run resets to 100. Every smaller page keeps the
same per-page atomicity (`apply_erp_item_updates` per page, #4167).

---

## State Storage

All job state lives in a single `admin_config` row with `key = 'BULK_OPERATIONS'`. The value is a JSON object keyed by operation name. Each operation's state includes:

```
status          running | queued | interrupted | completed | failed
cursor          numeric legacy/operation cursor or opaque versioned string
progress        operation-specific counters
error           last error message
interruption_reason_code  why it was interrupted
run_id          UUID for this run (changes on fresh start)
auto_resume_attempts
next_auto_resume_at
last_stage / last_stage_started_at
last_successful_cursor
retry_page_size  transient AI candidate fallback only
state_revision   protected-write version
external_job     saved OpenRouter batch ID, phase, page boundary, and asset mapping
started_at / updated_at
```

State is written atomically via the `update_bulk_operation` RPC. OpenRouter batch
writes also use a revision check and a short submission lease. The worker may
submit only when the returned envelope includes `lease_receipt_issued = true`
and a non-empty receipt. A restart reloads the saved provider batch ID and checks
that same job; it never treats a generic `ok` response as permission to submit.

When Stop arrives while a batch is running, that batch finishes its writes but its result is not saved, so the job count can be lower than the records written by up to one batch. Resume starts from the last saved position; shorten-item-descriptions skips the items already written.

Evidence: apps/worker/src/operation-run.ts

<!-- kb-decision {"id":"popdam3.bulk-job-stop-counts-counts-after-stop","kind":"incident","scope":"bulk-job-stop-counts","authority":"application","date":"2026-12-24","status":"settled","source":"docs/BULK_JOBS.md#state-storage","terms":["Stop","resume","progress count","records written"],"bindings":[],"includes":["When Stop arrives while a batch is running, that batch finishes its writes but its result is not saved, so the job count can be lower than the records written by up to one batch. Resume starts from the last saved position; shorten-item-descriptions skips the items already written."],"excludes":[],"exception_to":[],"supersedes":[]} -->

Finished one-picture jobs (`ai-tag-single-<asset id>`) are removed from this record
once a day, 14 days after their last update, by the shared database function
`purge_finished_single_tag_operations` (popcre/shared-db #8269). It keeps any entry
that is not completed, failed or interrupted, holds an `external_job`, a submission
lease, an ambiguous, reconciled or lost-submission mark or an unfinished attempt, or
has no readable date. Do not remove entries from the browser or with a plain update.
A new field that points at paid provider work must be added to that function's
protected list first.

### Rebuild outcome history and alerts

The separate `Observe Style Group Drift` GitHub Actions workflow calls the existing
read-only `reconcile_style_group_drift` RPC as `service_role` each day at 10:15 UTC,
after the rebuild outcome monitor. It retains one aggregate JSON report per run for
90 days and opens a PopDAM alert issue if any whole-population assignment counter is
nonzero or the measurement fails. Sampled effective-tag drift counts and rate are
retained for trend review; a single sampled row is not treated as a regression.
The workflow does not repair rows or alter the existing clear/rebuild cycle. Before
any cutover under shared-db issues #2420 or #2421, review at least one full weekly
cycle of successful aggregate reports and the worker's rebuild outcomes.

After a `rebuild-style-groups` run reaches a non-retryable failure or completes, the
worker appends one immutable row to `public.bulk_operation_runs`. A later success has a
new `run_id` and cannot overwrite the earlier failure. Transient interruptions remain
resumable and are not terminal history rows.

Failed terminal outcomes POST a safe operational payload (operation, run identifier,
stage, error, reason, counters, and timestamps) to the Railway-only
`BULK_OPERATION_ALERT_WEBHOOK_URL`. This must be an owner-selected existing monitored
destination. When it is unset or rejects delivery, the worker logs an error rather than
claiming an alert was sent. Cron remains an enqueue-only signal and is never used to
decide whether the rebuild succeeded.

GitHub Actions is the default monitored destination. `Monitor Nightly Style Group
Rebuild` runs after the normal rebuild window and reads the worker's latest terminal row,
not `cron.job_run_details`. It fails visibly when the worker reported failure or when no
terminal outcome was recorded. The webhook remains an optional immediate second channel.

OpenRouter phases are `prepared`, `submitting`, `pending`, `applying`,
`completed`, and `ambiguous_submission`. Pending jobs are checked no faster than
every 10 seconds. An expired submission lease without a saved provider ID is a
lost submission and is released at once (see Explicit asset lists).
Stopping prevents further checks and application, but cannot cancel work already
accepted and billed by OpenRouter.

---

## Time Budget

The Railway worker has no invocation timeout and runs continuously. It persists
state after every batch and yields after at most 50 batches so the next poll can
serve other running lanes. AI inference remains bounded per model call; database
candidate work is bounded by the RPC's clamped page size.

---

## RPC-Direct Operations

`ai-tag-*`, `propagate-group-tags`, and `reconcile-style-group-stats` bypass the
`admin-api` HTTP layer for their batch database reads and call PostgreSQL
functions directly via `db.rpc()`.

AI candidate discovery uses service-role-only
`public.get_ai_tag_candidates(...)`, ordered by
`(primary_sort_tier, id)`. The worker stores the final returned row as an opaque
`ai1:<tier>:<uuid>` cursor. Untagged smart-skip runs inside SQL; there is no
capped tagged-group prefetch, generated `NOT IN`, offset page, or exact count in
the worker hot path. Completion is confirmed by an empty candidate page.

The PostgreSQL function `propagate_group_tags_batch` runs with `SET statement_timeout = '120s'`. Each call processes up to 200 style groups in a single transaction. If a batch takes longer than 120 s (e.g., due to a very large group or lock contention), PostgreSQL cancels the statement and the runner marks the job interrupted for auto-resume.

### propagate-group-tags progress counter

The `propagated` counter in the progress object counts **groups visited**, not individual tag or character rows inserted. This matters because the UI divides `propagated / total` to show a percentage, and `total` is also a group count. A previous version of `propagate_group_tags_batch` accumulated `(inserted_tags rows) + (inserted_chars rows)` per group — a group with 2 siblings × 10 tags would add 20 to `propagated`, causing it to exceed `total` and display nonsensical progress like "14,775 / 9,751 (100%)". Fixed in migration `20260406000000`.
