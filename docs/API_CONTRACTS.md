---
summary: Every message between the server and the agents, as a table tested against the code, with the rules around them.
kind: living
status: current
read-when: changing a message between the server and an agent
---

# API Contracts — Server and Agents

The request and reply of every agent message are described once, in `supabase/functions/_shared/agent-contract.ts`. This guide lists those messages and holds the rules that a type cannot say. `supabase/functions/_shared/agent-contract.test.ts` fails when the running server, the agents' own code, that file and the table below name different messages.

When an agent version is released, add it to `supabase/functions/_shared/installed-agent-examples.ts`: what it sends and the reply fields it reads. `installed-agents.test.ts` then fails when a server change would break it.

So far only the TIFF messages use the types on the server, and no agent does (#2108, steps 3 and 4). The server checks the fields it needs with the helpers in `supabase/functions/_shared/validators.ts`. No program here uses Zod.

---

## 1) How a message is sent

Both functions take one `POST` whose JSON body names the message: `{ "action": "heartbeat", ... }`. There are no separate addresses per message. (`agent-api` also accepts the name as the last part of the address, when the body has no `action`.)

A normal answer is `{ "ok": true, ... }`. A refusal has an HTTP error status and an `error` text; an unknown agent message gets 404.

## 2) Sign-in

### agent-api

- `verify_jwt = false`: agents have no user login.
- The caller sends its key in the `x-agent-key` header. The server compares the SHA-256 hash with the stored one, and takes the agent's identity and type from that record, never from the body.
- The table's "Sign-in" column shows the exceptions: pairing uses a one-time code, `notify-build` the `x-deploy-key` header, and `get-latest-build` is public.
- Used only by the bridge agent and the Windows agent.

### admin-api

- `verify_jwt = false` at the gateway, because a browser's preflight request carries no login (KNOWN_QUIRKS.md #4).
- The function itself checks the user's login and admin role through `requireAdmin()` in `supabase/functions/_shared/admin-auth.ts`, which every admin-only function shares (`docs/AUTHENTICATION.md`).
- It also accepts the Supabase service role key, for the Railway worker (KNOWN_QUIRKS.md #8).

---

## 3) Agent messages

"No known caller" means no present code sends it. An old installed agent still might, so do not remove one before checking what arrives.

This table is made from `agent-contract.ts`. Change that file, then run the test above with `UPDATE_GUIDE=1`.

<!-- agent-messages:start (generated, do not edit) -->
| Message | Sent by | Sign-in | What it is for |
|---|---|---|---|
| `register` | both | agent key | Refresh the agent's own record at start |
| `pair` | both | none | Exchange a one-time pairing code for a permanent key |
| `bootstrap` | no known caller | none | Old name of `pair` |
| `heartbeat` | both | agent key | Report health; receive settings and commands |
| `report-update-status` | both | agent key | Report how a self-update went |
| `get-latest-build` | windows | none | Ask for the newest agent build |
| `notify-build` | no known caller | deploy key | Record a new agent build |
| `check-changed` | bridge | agent key | Ask which scanned files are new, changed or need a picture |
| `ingest` | bridge | agent key | Add, update or move one file |
| `retire-stale-asset` | bridge | agent key | Hide a duplicate record whose file is gone |
| `list-live-asset-paths` | bridge | agent key | Page through all live records after a scan |
| `retire-missing-assets` | bridge | agent key | Hide records of moved files; mark or unmark missing ones |
| `scan-progress` | bridge | agent key | Report the progress and end of a scan |
| `clear-checkpoint` | bridge | agent key | Remove a leftover scan checkpoint |
| `load-ai-ignore-list` | bridge | agent key | Load the `.ai` files to skip |
| `mark-ai-ignored` | bridge | agent key | Add an `.ai` file to skip |
| `update-asset` | windows | agent key | Store the second page picture of a PDF |
| `queue-render` | bridge | agent key | Ask for a picture from the Windows agent |
| `claim-render` | windows | agent key | Take the next picture job |
| `complete-render` | windows | agent key | Report a picture job's result |
| `claim-sg-render` | windows | agent key | Take the next style guide picture job |
| `complete-sg-render` | windows | agent key | Report a style guide picture job's result |
| `report-path-test` | bridge | agent key | Answer the `test_paths` command |
| `report-dir-browse` | both | agent key | Answer the `browse_dir` command |
| `report-snapshot-versions` | bridge | agent key | Answer the `snapshot_versions` command |
| `report-snapshot-restore` | bridge | agent key | Answer the `snapshot_restore` command |
| `claim-sibling-scan` | bridge | agent key | Take a request to list the pictures beside a file |
| `complete-sibling-scan` | bridge | agent key | Answer that request |
| `claim-tiff-scan` | windows | agent key | Take a requested TIFF scan |
| `report-tiff-scan` | windows | agent key | Report TIFF files found, progress and the end |
| `claim-tiff-job` | bridge | agent key | Take a job to compress a TIFF or remove its kept original |
| `complete-tiff-job` | bridge | agent key | Report that job's result |
| `claim-tiff-reinspect` | windows | agent key | Take compressed TIFF files whose dates must be read again |
| `complete-tiff-reinspect` | windows | agent key | Report those dates |
| `claim-hygiene-scan` | windows | agent key | Take a requested check of `.ai` files |
| `report-hygiene-findings` | windows | agent key | Report its findings, progress and end |
| `claim-style-guide-crawl` | bridge | agent key | Take a requested style guide crawl |
| `complete-style-guide-crawl` | bridge | agent key | Report crawled files and the end; repeat while asked to |
| `claim-style-guide-pdf-text` | windows | agent key, `windows-render` only | Take style guide PDFs to read |
| `transcribe-style-guide-pdf-page` | windows | agent key, `windows-render` only | Have the server read one style guide page (paid) |
| `complete-style-guide-pdf-text` | windows | agent key | Report the text of style guide PDFs |
| `claim-pdf-backfill-batch` | both | agent key | Take tech packs and licensing sheets to read |
| `transcribe-pdf-page` | both | agent key | Have the server read one PDF page (paid) |
| `complete-pdf-backfill-batch` | both | agent key | Report their text |
| `pdf-backfill-progress` | both | agent key | Report which PDF is being read |
| `complete-pdf-text-sample` | both | agent key | Report the text of a PDF sample |
| `pdf-text-sample-progress` | both | agent key | Report the progress of a PDF sample |
| `get-compat-audit-batch` | both | agent key | Page through `.ai` files that have a picture |
| `clear-compat-thumbnails` | both | agent key | Remove placeholder pictures |
| `complete-compat-audit` | both | agent key | Report the end of that audit |
| `update-compat-audit-preview` | both | agent key | Report placeholder pictures found so far |
| `complete-compat-audit-preview` | both | agent key | Report the end of that preview |
| `complete-ai-sentinel-scan` | bridge | agent key | Report `.ai` files saved without PDF content |
| `complete-blank-thumb-cleanup` | bridge | agent key | Report blank pictures |
| `claim-checkin-verifications` | bridge | agent key | Get check-ins whose file must be confirmed on disk |
| `report-checkin-verification` | bridge | agent key | Report whether the file arrived |
| `claim-factory-approval-forms` | windows | agent key, `windows-render` only | Take factory approval forms to read |
| `complete-factory-approval-form` | windows | agent key, `windows-render` only | Report what a form says |
| `get-scan-roots` | no known caller | agent key | Read the scan folders in the agent's record |
| `trigger-scan` | no known caller | agent key | Ask for a scan |
<!-- agent-messages:end -->

## 4) Rules for agent messages

**Changing a message.** Agents update on their own schedule, so a new server always meets older agents. The server may add a field. It may not rename or remove one that an installed agent uses. An agent ignores fields it does not know.

**`heartbeat`**

- The reply carries all settings at every check-in, so a changed setting needs no agent release.
- The reply holds secrets: the storage keys, the AI provider keys and, for a Windows agent, the file server login. Never log it.
- `scanning.roots` replaces the agent's own `SCAN_ROOTS` when it is not empty.
- One-time commands are cleared before they are delivered. If that cannot be saved, they are not delivered, so none is carried out twice.
- `test_paths` and `browse_dir` are repeated until an agent reports back. A `browse_dir` answer counts only with the pending `request_id`. A path test answer is not checked, so a late one can close a newer request.
- An agent in a short maintenance step sends `command_deferral`; the server then holds back every command.

**`ingest`** may be repeated safely. The server treats a new path as a moved file only when all of these are true:

- the file is not empty, `skip_move_detection` is not true, and no record exists at the new path;
- exactly one live record elsewhere is the same file. It looks in this order: the same file identity on the same volume (`nas_volume`, `nas_ino`) with the same name or size; the same hash of the whole file (`content_sha256`) and the same name on disk; the same `quick_hash` and the same name on disk.

When a method finds two or more records, it proves nothing and the next one is tried. When none finds exactly one, the file gets a record of its own. `quick_hash` is a sampled hash and never proves that two files are the same. The bridge sets `skip_move_detection` when it already saw the same hash and name in this scan. A file that is not taken in gets no `asset_id`, and one in an excluded folder gets no `action` either.

**`retire-stale-asset`** hides a duplicate. The agent must first confirm that the old path is gone and that its top folder and the surviving file can be read. The server checks identity and open checkouts again, copies missing AI data to the survivor and records the retirement. Both records keep their paths. `ingest` can bring the record back when its file returns; that retirement cannot then undo a later purge.

**`check-changed`** takes at most 500 files, so the bridge sends a full scan in parts and keeps `existing_content_identities` for the whole scan. If a part still fails after its retries, the bridge fails the scan; it never treats every file as changed (#1117, `docs/WORKER_LOGIC.md` §3.4).

**`list-live-asset-paths` and `retire-missing-assets`** close a scan (`docs/WORKER_LOGIC.md` §3.5). A record whose file is gone is hidden only when a surviving record proves that the file moved. The others are counted in `kept` and marked as missing (#1198).

**`scan-progress`** must give a reason with a failed scan. When an old bridge sends none, the server writes one from the counters. A late `running` never reopens a finished scan. A `running` report less than 10 seconds after the last saved one is answered `skipped: "saved_recently"` and not saved, unless it carries an error (shared-db#8159).

**`claim-*` messages** hand out work to the agent that the key belongs to. An `agent_id` in the body is ignored.

---

check-changed loads hidden records (is_deleted true) alongside live ones. An unchanged hidden file (matching file_size and at most 1 ms mtime drift) whose latest asset_path_history entry does not trigger revival via revivalSeenAt is left off changed, needs_thumbnail, existing_content_identities, existing_thumbnails, and old_sheets. Changed hidden files and unconsumed revivable retirements (retired-missing-from-nas or retired-stale-duplicate) are still sent (#2405).

Evidence: supabase/functions/_shared/agent-api-check-changed-hidden.test.ts

<!-- kb-decision {"id":"popdam3.check-changed-hidden-files-unchanged-non-revivable-hidden-files-skipped-by-check-changed","kind":"incident","scope":"check-changed-hidden-files","authority":"application","date":"2026-12-25","status":"settled","source":"docs/API_CONTRACTS.md#4-rules-for-agent-messages","terms":["check-changed","hidden files","is_deleted","revivalSeenAt","isRevivableRetirement"],"bindings":[],"includes":["check-changed loads hidden records (is_deleted true) alongside live ones. An unchanged hidden file (matching file_size and at most 1 ms mtime drift) whose latest asset_path_history entry does not trigger revival via revivalSeenAt is left off changed, needs_thumbnail, existing_content_identities, existing_thumbnails, and old_sheets. Changed hidden files and unconsumed revivable retirements (retired-missing-from-nas or retired-stale-duplicate) are still sent (#2405)."],"excludes":[],"exception_to":[],"supersedes":[]} -->

## 5) Admin messages

`admin-api` also takes one `POST` with an `action`. [ADMIN_OPERATIONS.md](ADMIN_OPERATIONS.md) describes many of them; the full list is the `switch` in `supabase/functions/admin-api/index.ts`, and no test compares the two.

`request-dir-browse` takes an optional `path` (empty: the scan folders) and answers `request_id`. An agent gets the request at its next check-in as `browse_dir`. Ask `get-dir-browse-result` with that `request_id` until its `result` is not null. Requests wait their turn, and each keeps its own answer.

---

## 6) File Date Preservation Rule

The companywide business rule is [Digital assets and file integrity](https://github.com/u2giants/shared-db/blob/main/docs/business-rules/digital-assets-and-file-integrity.md). This API reports the original filesystem values in `modified_at` and `file_created_at`; PopDAM enforcement and failure behavior are defined in `docs/PROJECT_BIBLE.md`.
