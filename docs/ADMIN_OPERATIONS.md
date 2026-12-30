---
summary: Complete reference for every admin-api edge-function route: HTTP POST with an action JSON body, admin JWT or service-role auth, per-route shapes.
kind: living
status: current
read-when: adding, changing or calling an admin operation
---

# Admin Operations Reference

This document is the complete reference for every route exposed by the `admin-api` Supabase Edge Function.  All routes are called as HTTP POST with a JSON body containing an `action` field, unless noted otherwise.

**Auth:** Every request must include a valid user JWT with the `admin` role. The edge function verifies the JWT and checks `user_roles`. Server-to-server calls may use the Supabase service role key as an `Authorization: Bearer` header instead.

**Endpoint:** `POST https://<project>.supabase.co/functions/v1/admin-api`

**Request shape:** `{ "action": "<action-name>", ...other fields }`

**Error shape:** `{ "error": "message" }` with appropriate HTTP status code.

---

## Configuration

### `get-config`
Returns admin config values for the given keys.

| Field | Type | Notes |
|-------|------|-------|
| `keys` | `string[]` | Config keys to retrieve |

Returns: `{ [key]: value }` for each requested key.

### `set-config`
Saves one or more admin config values.

| Field | Type | Notes |
|-------|------|-------|
| `entries` | `Record<string, unknown>` | Key/value pairs to set |
| `expected_updated_at` | `Record<string, string \| null>` | Optional. If provided, include every saved key with the `updated_at` that `get-config` returned, or `null` if it was not set. Empty or incomplete maps return 400. Any timestamp mismatch returns 409 and saves nothing, even if the value matches. Without this field the save is not checked. |

Returns: `{ ok: true }`.

---

## User & Invitation Management

### `invite-user`
Creates a new invitation that allows the specified email to sign up.

| Field | Type | Notes |
|-------|------|-------|
| `email` | `string` | Email address to invite |
| `role` | `string` | Role to grant (`user` or `admin`) |

### `list-invites`
Lists all invitations (pending and accepted). No body parameters.

Returns: `{ invitations: Invitation[] }`.

### `revoke-invite`
Deletes a pending invitation.

| Field | Type | Notes |
|-------|------|-------|
| `invitation_id` | `string` | UUID of invitation to revoke |

---

## Agent Management

### `generate-agent-key`
Generates and stores a new agent registration key. The raw key is returned **once** and never stored.

| Field | Type | Notes |
|-------|------|-------|
| `agent_name` | `string` | Human-readable name (e.g. "NAS-1") |
| `agent_type` | `string` | `bridge` or `windows-render` |

Returns: `{ agent_id, raw_key }`.

### `list-agents`
Lists all registered agents with their online/offline status (offline if last heartbeat > 2 minutes ago). No body parameters.

### `revoke-agent`
Deletes an agent registration, preventing further connections.

| Field | Type | Notes |
|-------|------|-------|
| `agent_id` | `string` | UUID of agent registration to revoke |

### `remove-agent-registration`
Alias for `revoke-agent`.

### `doctor`
Returns a full diagnostics bundle: effective config, agent statuses, last heartbeat counters, recent errors, render queue stats. No body parameters.

### `trigger-agent-update`
Tells one or all agents to pull the latest Docker image and restart.

| Field | Type | Notes |
|-------|------|-------|
| `agent_id` | `string` (optional) | If omitted, triggers all agents |

### `get-update-status`
Returns the current update status for all agents. No body parameters.

### `create-pairing-code`
Creates a one-time pairing code for agent bootstrap registration.

| Field | Type | Notes |
|-------|------|-------|
| `agent_type` | `string` | `bridge` or `windows-render` |
| `agent_name` | `string` | Name to pre-assign to the agent |
| `expires_in_minutes` | `number` (optional) | Default: 15 minutes |

Returns: `{ pairing_code, expires_at }`.

### `list-pairing-codes`
Lists all pairing codes (pending, consumed, expired). No body parameters.

### `generate-bootstrap-token`
Generates a short-lived bootstrap token for agent first-run setup. No body parameters.

### `generate-install-bundle`
Generates a downloadable ZIP file containing pre-configured agent startup files. For the Bridge Agent: `.env`, `docker-compose.yml`, `README`. For the Windows Agent: `install.ps1`, `README.txt`. Automatically creates a 15-minute pairing code embedded in the bundle.

| Field | Type | Notes |
|-------|------|-------|
| `agent_type` | `string` | `bridge` or `windows-render` |
| `agent_name` | `string` | Name to assign to the agent |
| `enable_watchtower` | `boolean` | Auto-update via Watchtower container |
| `update_channel` | `string` | `stable` or `edge` |
| `nas_host_path` | `string` | (Bridge) Host filesystem path to NAS mount |
| `container_mount_root` | `string` | (Bridge) Container internal mount path |
| `scan_roots` | `string[]` | (Bridge) Paths to scan within mount |
| `desired_drive_letter` | `string` | (Windows) Drive letter to map NAS share |
| `nas_host` | `string` | (Windows) NAS hostname or IP |
| `nas_share` | `string` | (Windows) SMB share name |

Returns: Binary ZIP file with `Content-Type: application/zip`.

---

## Scan Operations

### `trigger-scan`
Signals the Bridge Agent to start a scan immediately.

| Field | Type | Notes |
|-------|------|-------|
| `agent_id` | `string` (optional) | Target specific agent; omit for all |

### `stop-scan`
Signals the Bridge Agent to abort the active scan.

### `resume-scanning`
Clears a force-stop flag so the Bridge Agent resumes normal scanning.

### `reset-scan-state`
Resets all scan progress counters and state flags.

---

## Render Queue Management

### `render-queue-stats`
Returns counts of render jobs by status. No body parameters.

### `render-queue-tab-counts`
Tab badge counts for the Render Jobs table. Returns `{ pending, completed_24h, failed_24h, total }`; `pending` includes claimed jobs.

### `list-render-jobs`
Lists render jobs with optional filtering.

| Field | Type | Notes |
|-------|------|-------|
| `status` | `string` (optional) | Filter by status |
| `limit` | `number` | Default: 50 |
| `offset` | `number` | Default: 0 |

### `requeue-render-job`
Resets a single render job to `pending` so it will be claimed again.

| Field | Type | Notes |
|-------|------|-------|
| `job_id` | `string` | UUID of the render job |

### `clear-junk-render-jobs`
Deletes orphaned render jobs (jobs whose asset no longer exists). No body parameters.

### `clear-failed-renders`
Deletes all render jobs in `failed` status. No body parameters.

### `clear-failed-sg-renders`
Deletes all PopSG `style_guide_render_queue` rows in `failed` status. No body parameters. Uses the service role client to bypass RLS — the authenticated role's `has_role()` policy would time out at PostgreSQL's 8s statement limit when evaluated per-row on tens of thousands of rows.

### `send-test-render`
Queues a test asset for rendering to verify the Windows Render Agent is working. No body parameters.

### `check-render-job`
Checks the current status of a render job.

| Field | Type | Notes |
|-------|------|-------|
| `job_id` | `string` | UUID of the render job |

### `retry-failed-jobs`
Resets all failed render jobs to `pending`. No body parameters.

### `clear-completed-jobs`
Deletes all render jobs in `completed` status. No body parameters.

### `retry-failed-renders`
Alias for `retry-failed-jobs` for consistency.

### `requeue-all-no-preview`
Queues all assets that have a `thumbnail_error` set for re-rendering. No body parameters.

### `request-path-test`
Asks the Bridge Agent to test the saved volume path and scan folders. No body parameters. Returns `request_id`. Ask `get-path-test-result` with it until `result` is not null; a request that failed gives `result.error`.

---

## Metadata Operations

### `reprocess-asset-metadata`
Re-derives path-based metadata (licensor_id, property_id, SKU fields, workflow_status) for all assets in batches of 200.

| Field | Type | Notes |
|-------|------|-------|
| `offset` | `number` | Cursor for batch resumption |

Returns: `{ updated, total, offset }`.

`mode: "fill-missing-licensing"` (with `after_id` UUID keyset cursor) is a fill-only variant: it walks only licensed,
non-deleted assets whose `licensor_id` is NULL and writes only licensing columns that are currently NULL; each UPDATE is guarded
on `licensor_id` and every written column still being NULL, so concurrent writers win. Use it after new licensor/property codes land in master data. The worker runs it when
`BULK_OPERATIONS["reprocess-metadata"].params.mode` is `"fill-missing-licensing"`.

Optional `created_after` (a date) limits the fill to newer files. The worker runs that form by itself every 3 hours over
the last 45 days (`apps/worker/src/handlers/late-licensing.ts`), because artwork often arrives before ColdLion has the
item. The nightly Style Group rebuild then copies the licensor and property to the group.

`mode: "follow-coldlion"` (with the `after_id` cursor) compares every file that has an item number with its ColdLion item,
500 at a time, and corrects the division, licensor and property where they differ. ColdLion corrects items after their
files were read, and intake never looks at an unchanged file again. A blank or unresolved ColdLion answer never replaces a
value, and an item that ColdLion lists more than once is left alone. When the latest submissions all name another
Property, licensing is held until licensing decides; such a PDF does not prove ColdLion wrong (owner ruling 6.50).
Merchandise groups and size are not touched (popcre/shared-db#8444). After the last page it
corrects the licensor and property of Style Groups themselves where no file of their own names one, because the rebuild
takes both from the files and would never correct those.

The `admin_config` setting `FILES_FOLLOW_COLDLION` is `{"on": false, "leave_alone": {"<item number>": {"division": "<reason>", "licensing": "<reason>"}}}`; only the parts named for an item are held. Items on
the list keep what they have; the Style Group rebuild in shared-db skips the same items. Without the list the mode refuses
to run. `on` adds the division; the licensor and property always follow. The worker runs it once a day (same file, `followColdLion`), goes on within 15 minutes when it had to stop, and never
beside another worker job, a file scan or between midnight and 5 AM New York time.

### `backfill-sku-names`
Old server action that no screen calls; it stops at 10,000 records. The "Backfill SKU Names" button runs the worker job of the same name (`docs/BULK_JOBS.md`). This action is removed once that job is proved live (#2105).

### `get-filter-options`
Returns all available filter facets (licensors, properties, workflow_status values, etc.) for the library UI filter sidebar. No body parameters.

---

## Style Groups

> **Note:** `rebuild-style-groups`, `reconcile-style-group-stats`, `cleanup-mega-group-tags`, and `relink-orphaned-assets` are **not** admin-api routes. They are bulk operations handled entirely by the Railway worker (`apps/worker/`). Start them via the Diagnostics UI which writes `status: "running"` to `admin_config.BULK_OPERATIONS`. See `docs/BULK_JOBS.md`.

### `style-group-health-counts`
Counts shown on the Style Groups panel. Returns `{ groups, ungrouped, anomalous, orphaned, megaGroups }`. `anomalous` is groups with no stored count that do have live files; `orphaned` is ungrouped files whose path starts with a group's folder path. If any count fails, the whole action returns 500 rather than a zero.

### `sync-group-tags`
Old name kept for existing buttons. Refreshes one group's own facts and its search document; it no longer copies tags between files. Runs in the request, not in the worker.

| Field | Type | Notes |
|-------|------|-------|
| `style_group_id` | `string` | UUID of the group to sync |

---

## AI Tagging

> **Note:** `bulk-ai-tag`, `bulk-ai-tag-all`, and `ai-tag-groups` are **not** admin-api routes. They are bulk operations handled entirely by the Railway worker (`apps/worker/`). See `docs/BULK_JOBS.md`.

### `count-untagged-assets`
Returns the count of assets that have a thumbnail URL but no `ai_tagged_at`. No body parameters.

### `create-ai-tag-bakeoff-run`
Creates a non-destructive Vision Bake-Off run. The UI passes five OpenRouter
model IDs and a sample size; the route stores the selected random/deduped asset
IDs in `ai_tag_bakeoff_runs`. The Railway worker processes the run through the
same shared Image Tagging contract used by production tagging.

| Field | Type | Notes |
|-------|------|-------|
| `name` | `string` optional | Defaults to a generated bake-off name |
| `sample_size` | `number` | Number of assets to sample |
| `model_ids` | `string[]` | Five distinct OpenRouter model IDs |
| `asset_ids` | `string[]` optional | Explicit asset sample override |

### `list-ai-tag-bakeoff-runs`
Returns recent bake-off run headers for the Settings → AI Tagging run selector.
No body parameters.

### `get-ai-tag-bakeoff-run`
Returns one run plus ordered assets, results, and human reviews. It also marks
stale `running` result rows older than 10 minutes as `failed`.

| Field | Type | Notes |
|-------|------|-------|
| `run_id` | `string` | UUID of the bake-off run |

### `score-ai-tag-bakeoff-field`
Stores human review choices for one asset/field. The UI can store multiple
winner slots in `scores.winner_slots`; `winner_slot` is kept as the first winner
for compatibility.

| Field | Type | Notes |
|-------|------|-------|
| `run_id` | `string` | UUID of the bake-off run |
| `asset_id` | `string` | UUID of the sampled asset |
| `field` | `string` | `tags`, `description`, `characters`, `property`, or `overall` |
| `winner_slots` | `string[]` | Any of `a` through `e` |
| `notes` | `string` optional | Human notes |

### `bulk-propagate-group-tags`
Propagates AI tags, characters, and metadata from the primary (best-tagged) asset in each style group to all sibling assets. Calls the `propagate_group_tags_batch` PostgreSQL function directly via RPC.

| Field | Type | Notes |
|-------|------|-------|
| `offset` | `string` (UUID cursor, optional) | Resume from this group |
| `batch_size` | `number` | Default: 200 |

### `count-groups-for-propagation`
Returns the total number of style groups (used to calculate propagation progress). No body parameters.

---

## ERP Operations

> **Retired 2026-09-06.** The DesignFlow ERP feed is no longer the item master.
> ColdLion (`plm.item`) is canonical per `docs/core-master-data-consolidation-aim.md` §4
> in `u2giants/shared-db`. The `trigger-erp-sync` / `erp-sync-runs` actions and the
> `erp-sync` Edge Function have been removed. `erp_items_current` is now frozen data
> (last successful sync 2026-05-21) and is still read by the enrichment/classification
> pipelines below until they are repointed.

### `erp-enrichment-stats`
Returns counts and statistics for ERP enrichment: total ERP items, matched assets, enriched counts, category distribution. No body parameters.

### `erp-review-queue`
Returns the paginated list of product category predictions awaiting admin review.

| Field | Type | Notes |
|-------|------|-------|
| `status` | `string` | `pending`, `low_confidence`, `auto_applied`, `approved`, `rejected`, `unclassifiable`, or `all` |
| `page` | `number` | 1-based page number |
| `page_size` | `number` | Default: 50 |

### `erp-review-action`
Takes an action on one or more product category predictions.

| Field | Type | Notes |
|-------|------|-------|
| `review_action` | `string` | `approve`, `reject`, `revert`, `bulk-reject`, or `bulk-dismiss` |
| `prediction_id` | `string` | UUID (for single-item actions) |
| `prediction_ids` | `string[]` | UUIDs (for bulk actions) |

### `apply-erp-enrichment`
Applies approved ERP enrichment data to assets and style_groups (licensor, property, category fields).

| Field | Type | Notes |
|-------|------|-------|
| `mode` | `string` | `dry-run` (returns counts only) or `apply` (writes to DB) |
| `offset` | `number` | Cursor for batch resumption |

ERP classification uses the persistent `erp-classify` worker operation from the Start button.

### `erp-items-browse`
Returns a paginated, searchable list of ERP items from `erp_items_current`.

| Field | Type | Notes |
|-------|------|-------|
| `page` | `number` | 1-based |
| `page_size` | `number` | Default: 50 |
| `search` | `string` (optional) | Free-text search on style_number and description |
| `sort_by` | `string` | Column to sort by |
| `sort_asc` | `boolean` | Sort direction |
| `max_digits_style` | `number` (optional) | Filter by style number digit count |
| `max_digits_desc` | `number` (optional) | Filter by description digit count |
| `show_dismissed` | `boolean` | Include dismissed items |

### `erp-items-dismiss`
Marks ERP items as dismissed (excluded from enrichment pipeline).

| Field | Type | Notes |
|-------|------|-------|
| `ids` | `string[]` | UUIDs from erp_items_current |

---

## TIFF Pipeline

### `trigger-tiff-scan`
Signals the Windows Agent to scan for TIFF files and populate `tiff_optimization_queue`.

### `list-tiff-files`
Returns TIFF files from the optimization queue with summary counts.

| Field | Type | Notes |
|-------|------|-------|
| `status` | `string` (optional) | Filter by status |
| `compression` | `string` (optional) | Filter by compression_type |
| `limit` | `number` | Default: 100 |
| `offset` | `number` | Default: 0 |

### `queue-tiff-jobs`
Queues scanned TIFF files for processing by the Bridge Agent.

| Field | Type | Notes |
|-------|------|-------|
| `ids` | `string[]` | UUIDs from tiff_optimization_queue |
| `mode` | `string` | `test` (compress, keep the original as `_big`) or `process` (compress, keep no original) |

### `delete-tiff-originals`
Queues the removal of kept originals (`_big`) by the Bridge Agent, which first compares each with its compressed file. Files that a job is working on are skipped. Returns the number queued.

| Field | Type | Notes |
|-------|------|-------|
| `ids` | `string[]` | UUIDs from tiff_optimization_queue |

### `clear-tiff-scan`
Cancels a scan that is open and clears the list. Rows of compressed files and of a running job stay, as the record of what was replaced.

### `refresh-tiff-dates`
Has the Windows Agent read the dates of the specified TIFF files again. Refused with 409 while an earlier one is open.

| Field | Type | Notes |
|-------|------|-------|
| `ids` | `string[]` | UUIDs from tiff_optimization_queue |

---

## File Hygiene

### `trigger-hygiene-scan`
Requests the Windows Agent to run file hygiene checks. While a scan is open, it returns the `request_id` of that one.

| Field | Type | Notes |
|-------|------|-------|
| `check_types` | `string[]` | Checks to run: `ai_embedded_raster`, `tiff_uncompressed`, `psd_oversized_layer` |

### `list-hygiene-findings`
Returns hygiene findings from `hygiene_findings`.

| Field | Type | Notes |
|-------|------|-------|
| `status` | `string` (optional) | `open`, `dismissed`, or `resolved` |
| `check_type` | `string` (optional) | Filter by check type |
| `limit` | `number` | Default: 200 |

### `update-hygiene-findings`
Changes the status of one or more findings.

| Field | Type | Notes |
|-------|------|-------|
| `ids` | `string[]` | UUIDs from hygiene_findings |
| `status` | `string` | `open`, `dismissed`, or `resolved` |

### `get-scan-request` and `cancel-scan-request`
The state of the last file hygiene or TIFF scan, and the stop button. An agent that is scanning stops at its next report. `stop-hygiene-scan` (no parameters) is the same stop for file hygiene.

| Field | Type | Notes |
|-------|------|-------|
| `kind` | `string` | `HYGIENE_SCAN` or `TIFF_SCAN` |

---

## Sibling Image Discovery

Sibling files are JPG/PNG/eligible PDF files that sit in the same NAS folder as a PSD or AI design file. They represent approved product photography, renders, mockups, or PDFs that should be linked to the same style group.

Scan requests are lightweight `admin_config` rows named `sibling_scan_request_*`. The web UI creates them through `list-sibling-images`, the Bridge Agent claims them through `claim-sibling-scan`, and the agent finishes them through `complete-sibling-scan`.

Important: `claimed` is a lease, not a terminal state. A Bridge Agent can restart or throw after claiming a request; without expiry, the UI will wait forever and future scans for the same folder will keep reusing the stuck row. Keep the 10-minute stale-claim handling in both places:
- `supabase/functions/_shared/admin-handlers/sibling-scan-handlers.ts` expires old claimed rows as a retryable failure for the UI.
- `supabase/functions/agent-api/index.ts` lets the Bridge Agent reclaim stale claimed rows.
- `apps/bridge-agent/src/index.ts` reports a failed scan if a per-request worker throws after claiming.

### `list-sibling-images`
Lists potential sibling files for a folder or style group.

| Field | Type | Notes |
|-------|------|-------|
| `folder_path` | `string` | NAS relative path of the folder |
| `style_group_id` | `string` (optional) | Scope to a specific group |

### `get-sibling-scan-result`
Retrieves the results of a previously-requested sibling scan by request ID.

| Field | Type | Notes |
|-------|------|-------|
| `request_id` | `string` | ID returned by the scan request |

### `get-sibling-scan-by-folder`
Retrieves the most recent sibling scan result for a given folder path.

| Field | Type | Notes |
|-------|------|-------|
| `folder_path` | `string` | NAS relative path |

### `ingest-sibling-images`
Ingests selected sibling files as assets and links them to the specified style group.

| Field | Type | Notes |
|-------|------|-------|
| `style_group_id` | `string` | UUID of the target style group |
| `images` | `object[]` | Array of `{ relative_path, filename, thumbnail_url }` |

Maximum 50 images per call.

---

## ColdLion Integration

ColdLion (`http://x5.coldlion.com/EhpApi`) is the external ERP API.

**PopDAM app code never calls the ColdLion API** (owner directive, 2026-10-21,
PR #465 / issue #357). Every ColdLion fact PopDAM needs is already mirrored in
the shared database: merch group names in `coldlion.merch_group_detail`, items
(with `raw.createdTime` / `raw.divisionCode`) in `plm.item` where
`source_system = 'coldlion'`. `_shared/coldlion.ts` reads those through the
`execute_readonly_query` RPC. Do not reintroduce HTTP calls to ColdLion in edge
functions, the worker, or the bridge; if data is missing, fix the shared-db
mirror instead.

The edge functions no longer read `admin_config.COLDLION_API_KEY`; there is
no source-code fallback. The separate
landing loader requires protected environment injection. A former fallback was
removed in `d2bdbe6d`. On 2026-09-20 Albert confirmed that POP does not control
ColdLion's system and has no way to rotate this credential, and directed that
rotation be removed from the active task. The resulting historical exposure is
an owner-accepted external risk, not a remediated secret. Never restore a
literal fallback. If ColdLion adds rotation or revocation support,
reopen the security work and first inventory every consumer, including
`admin_config`, protected runtime injection, and the shared 1Password item.
Update and verify every consumer before revoking the old credential.

### Direct prepack landing loader

`npm run sync:coldlion-prepacks -- --apply` performs the guarded server-side
load used by issue #114. It requires protected-injected `COLDLION_API_KEY` and
the production Postgres `PG*` variables, refuses any database target other than
Virginia project `qsllyeztdwjgirsysgai`, proves the terminal `/items` page,
requires the complete bare-array `/itemDetails` response, probes every distinct
code through `/prepackDetail`, and writes all landing rows plus three durable
probe records in one transaction. Never pass credential values in arguments.

Operational lessons from the production loader:

- Pass large SQL through a mode-0600 temporary file; streaming it to `psql`
  stdin can surface only `EPIPE` and hide the database error.
- The ingest terminal status is `succeeded`, not `completed`.
- Temporary merchandise rows require internal UUIDs, but those temporary IDs
  must not replace production identity during upsert.
- Mark current rows with a run ID and delete untouched rows; a correlated stale
  anti-join approached the fixed statement ceiling even with indexes.
- Extract the scalar from JSONB before applying text functions such as `btrim`.

### `debug-coldlion-lookup`
Looks up one ColdLion merch group list from the database mirror (`coldlion.merch_group_detail`). Used for diagnosing integration issues.

| Field | Type | Notes |
|-------|------|-------|
| `mg_type` | `string` | MG category type |
| `division` | `string` | Division code |
| `search_code` | `string` | Code to search |

### `repair-invalid-property-names`
Scans assets and style_groups for property names that don't match the canonical values in the `properties` table and repairs them.

---

## Utility Operations

### `run-query`
The Database Inspector's typed lookups. Runs one `SELECT` through the database function `popdam_inspector_query`. The database, not this action, enforces the limits: nothing can be changed, only the PopDAM tables granted to the role `popdam_inspector` can be read, and a query stops after 15 seconds. To make another PopDAM-owned table readable, grant it to that role in a `popcre/shared-db` migration.

Fixed screens never use this; give each one a named action. Server code that needs its own SQL uses `execute_readonly_query`, which is also read-only.

| Field | Type | Notes |
|-------|------|-------|
| `sql` | `string` | SELECT statement to execute |

Returns: `{ rows: object[], count: number }`.

### `update-bulk-op`
Updates the state of a bulk operation in `admin_config.BULK_OPERATIONS`. Used by the UI to start and stop operations; the Railway worker writes progress to the same record.

| Field | Type | Notes |
|-------|------|-------|
| `op_key` | `string` | Operation key (e.g. `ai-tag-untagged`) |
| `op_state` | `object` | New state object (status, cursor, progress, etc.) |
| `only_if_status` | `string` (optional) | Optimistic lock: only write if current status matches |

Returns HTTP 409 if the operation conflicts with a currently running operation in the cross-lane conflict map (see `docs/BULK_JOBS.md`).

### `rebuild-character-stats`
Rebuilds usage counts and rankings for all characters in the `characters` table.

| Field | Type | Notes |
|-------|------|-------|
| `threshold` | `number` (optional) | Minimum asset count to include |

This operation computes `characters.usage_count` from `asset_characters` joined
to non-deleted assets. It also resets every character to `is_priority=false`,
then sets `is_priority=true` only for characters whose usage count is greater
than or equal to the threshold. `is_priority` therefore means "common enough to
show in compact prompts", not "valid/licensor-approved character".

### `get-latest-agent-build`
Returns the latest available version/tag for the specified agent type from GitHub Container Registry.

| Field | Type | Notes |
|-------|------|-------|
| `agent_type` | `string` | `bridge` or `windows-render` |

### `trigger-windows-update`
Sends an update trigger to one or all Windows Render Agents.

| Field | Type | Notes |
|-------|------|-------|
| `agent_id` | `string` (optional) | Target specific agent; omit for all |

### `purge-old-assets-preview`
Counts exactly what `purge-old-assets` would remove for the same date. Changes nothing.

| Field | Type | Notes |
|-------|------|-------|
| `cutoff_date` | `string` | A real date written `YYYY-MM-DD`; anything else is refused with 400 |

Returns: `{ count: number }`.

### `purge-old-assets`
Soft-deletes assets whose `file_created_at` or `modified_at` falls before the cutoff date, and removes any style groups that become empty as a result.

| Field | Type | Notes |
|-------|------|-------|
| `cutoff_date` | `string` | ISO date string |
