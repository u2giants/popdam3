---
summary: "Issue 2187 plan, best-practices review rank 5 of 11. Give every agent, helper and server network call a time limit. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2187, or changing the code its section 5 names
---

# Plan: Give every agent, helper and server network call a time limit (issue 2187)

Issue: https://github.com/u2giants/popdam3/issues/2187

Handoff: [HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md](../../HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md) · Review report: [audit-2026-12-24-best-practices.md](../audit-2026-12-24-best-practices.md)

Impact rank: **5 of 11** in the best-practices review. Severity: **Medium**. Many network calls never give up on their own. One silent connection can hold a Windows agent check-in, or every waiting upload in the desktop helper, for minutes or longer.

Written December 24, 2026 by Claude from the December 24, 2026 best-practices review. Plan only; nothing has been changed. Code references are to `main` at `4af2d58d9`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Find which Windows calls are slow on purpose | ✅ done | lead-only | [table](https://github.com/u2giants/popdam3/issues/2187#issuecomment-8071360827), December 25, 2026 |
| 2 | Limit the Windows agent's calls | ✅ done | lead-only | [#2520](https://github.com/u2giants/popdam3/pull/2520), released December 26, 2026; [live proof](https://github.com/u2giants/popdam3/issues/2187#issuecomment-8124009283). The two test repairs in [#2556](https://github.com/u2giants/popdam3/issues/2556) passed locally in [#2703](https://github.com/u2giants/popdam3/pull/2703), pending the paired agent release. |
| 3 | Limit the update download by silence | ✅ done | lead-only | [#2520](https://github.com/u2giants/popdam3/pull/2520); the agent has [updated itself](https://github.com/u2giants/popdam3/issues/2187#issuecomment-8124009283) since |
| 4 | Limit the helper's ordinary calls | ✅ done | helper-ok | [#2524](https://github.com/u2giants/popdam3/pull/2524), Helper 1.4.33, released December 25, 2026; [installed Helpers updated themselves](https://github.com/u2giants/popdam3/actions/runs/51822030409) |
| 5 | Limit uploads by silence | ✅ done | lead-only | [#2524](https://github.com/u2giants/popdam3/pull/2524), Helper 1.4.33, released December 25, 2026; [run against the real file server](https://github.com/u2giants/popdam3/issues/2187#issuecomment-8071778498) |
| 6 | Limit the last server and bridge calls | ✅ done | helper-ok | [#2514](https://github.com/u2giants/popdam3/pull/2514) (server, live December 25, 2026); #2521 went out inside [#2321](https://github.com/u2giants/popdam3/pull/2321), [bridge 1.17.23](https://github.com/u2giants/popdam3/issues/2187#issuecomment-8099519482), December 26, 2026 |
| 7 | Prove it live | 🔄 partly | lead-only | [Server, Windows agent and bridge run well](https://github.com/u2giants/popdam3/issues/2187#issuecomment-8124009283). Open: one full working day of check-ins; an upload through an installed Helper with a network cut (needs [#2528](https://github.com/u2giants/popdam3/issues/2528)); Mac check, not before January 15, 2027 (owner decision, December 24, 2026) |

- [ ] live proof

## 1. The goal

When the other side goes quiet, PopDAM notices within a sensible time, says so, and carries on. A slow but moving upload of a large design file is never cut off.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); a Windows render agent (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a review of this repository against current best practices, with a plan filed for each finding. The review counted `fetch` calls without an `AbortSignal`, then measured how long Node waits by default.

## 4. Scope

**In:**

- The Windows agent, the bridge agent's few remaining calls, the desktop helper, and two calls in the server functions.

**NOT in this plan:**

- The thumbnail download in `admin-api/index.ts` (near line 182): [issue 2041](https://github.com/u2giants/popdam3/issues/2041).
- The website's own `fetch` calls. A person is watching and can reload.
- Changing how many times anything is retried.
- Recovery of TIFF Compression jobs when the claiming agent never returns. Track that separately in [shared-db #8607](https://github.com/popcre/shared-db/issues/8607).
- The worker. Only one of its 17 calls has no limit in the text search, and it appears to be a wrapper that receives one from its caller.

## 5. Current state of the code

| Program | Calls with no limit | Where |
|---|---|---|
| Windows agent | 4 of 4 | shared transport as set in `src/api-client.ts:21-26`; `pair` (near 361); `compat-audit.ts:146`; `updater.ts:282` |
| Bridge agent | 2 of 3 | `api-client.ts:63` `pair`; `thumbnailer.ts:170` |
| Desktop helper | 11 of 11 | `src/main/`: `damClient.ts:31,46`, `ipc.ts:180`, `oauth.ts:100`, `session.ts:86`, `seafileAdapter.ts:452`, `synologyClient.ts:42,62,136,171,198` |
| Server functions | 2 in this plan | `_shared/brevo.ts:58`, `_shared/spaces-delete.ts:83` |

- `packages/agent-common/src/agent-api-transport.ts` serves both agents. The bridge sets 5 attempts and 30 seconds. The Windows agent sets 1 attempt and no limit; the file's header records this as a choice (#708).
- The Windows heartbeat (`apps/windows-agent/src/index.ts`, `startHeartbeat`) plans the next check-in only after the current one ends.
- The helper's `uploadQueue.ts:208` `processQueue` handles one upload at a time behind a single `running` flag.
- `synologyClient.ts:184` `downloadFile` is not used anywhere.
- Nothing for this plan is started.

## 6. Findings and root cause

- **Measured:** Node 26 called a local server that accepted the connection and never answered. It gave up after 306 seconds with `UND_ERR_HEADERS_TIMEOUT`. So the default is about 5 minutes, not forever. Node 20, which the Windows agent and helper use, was not measured.
- **What that means:** the Windows agent can miss about ten check-ins from one silent call. PopDAM's live check raises an alarm after 10 minutes without one, so two in a row are enough. In the helper, every waiting upload stands still.
- **Not covered by that default:** a connection that stalls while a file is still being sent. That case was not measured and may last longer.
- The Windows agent restarts itself after 10 failed check-ins. With 5 minutes each, that is about 50 minutes.
- `downloadFile` reads the whole file into memory and would save an error answer as if it were the file. It is dead code.

## 7. Approaches considered and rejected

- One limit for everything: it would cut off large uploads, or be too long to help.
- A total limit on uploads: a large file over a slow home connection could need longer than 30 minutes, and today it is allowed to finish.
- Adding retries: an email or a paid reading could be sent twice.
- Keeping `downloadFile` and fixing it: nothing uses it.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Every call gets a limit through one small helper per program. Never a bare `fetch`.
- Uploads and downloads are limited by silence (no bytes moving), not by total time.
- A timeout is reported in words a person understands.
- No limit is longer than 30 minutes.
- Paid calls and emails are never retried after a timeout.

**Open, for the implementer to decide:**

- Exact numbers. Start with: ordinary call 30 s, sign-in 30 s, email and storage delete 15 s, paid page reading 60 s (as the bridge does), silence during a transfer 120 s.

## 9. The plan

### Step 1. Find which Windows calls are slow on purpose

- **Where:** `apps/windows-agent/src/api-client.ts` and the matching handlers in `supabase/functions/agent-api/index.ts`
- **Change:** List each action with the longest time seen in one day of function logs. Mark the paid ones (`transcribe-pdf-page`, `transcribe-style-guide-pdf-page`). For each claim action, note how long the server keeps the job reserved if the answer is lost.
- **Behavior when done:** The limits are based on facts.
- **Depends on:** nothing
- **You'll know it worked when:** the table is on this issue
- **Who:** `lead-only` — the wrong number would stop real work

### Step 2. Limit the Windows agent's calls

- **Where:** `apps/windows-agent/src/api-client.ts`, `compat-audit.ts`; the header comment in `packages/agent-common/src/agent-api-transport.ts`
- **Change:** Set `defaultTimeoutMs` to 30,000 and pass a longer limit where step 1 shows one is needed. Keep one attempt. Add limits to `pair` and the picture check. Update the comment.
- **Behavior when done:** A silent check-in fails after 30 seconds and the next one follows on schedule.
- **Depends on:** step 1
- **You'll know it worked when:** a test with a silent local server shows the check-in failing at its limit and the next one starting; paid calls are sent once
- **Who:** `lead-only` — it changes a deliberate choice

### Step 3. Limit the update download by silence

- **Where:** `apps/windows-agent/src/updater.ts`, `applyUpdate`
- **Change:** Stop the download when no bytes arrive for 120 seconds. Clean up as the existing failure path does.
- **Behavior when done:** A stalled download fails, is reported, and is tried at the next 10-minute check.
- **Depends on:** nothing; take turns with [issue 2184](https://github.com/u2giants/popdam3/issues/2184), which edits the same file
- **You'll know it worked when:** tests show a stalled download stopping and a slow but steady one finishing
- **Who:** `lead-only` — it is part of the self-updater

### Step 4. Limit the helper's ordinary calls

- **Where:** new `apps/popdam-helper/src/main/http.ts`; the helper files in section 5 except the upload at `synologyClient.ts:136`
- **Change:** `fetchWithLimit(url, options, ms)` adds the signal and turns a timeout into "The server did not answer. Check your connection and try again." Use it in each place. Delete `downloadFile`.
- **Behavior when done:** Each request for sign-in, check-out and check-in answers or fails within 30 seconds.
- **Depends on:** nothing; agree order with [issue 2186](https://github.com/u2giants/popdam3/issues/2186)
- **You'll know it worked when:** `http.vitest.ts` covers answer, timeout, and a caller's own cancel; a search finds no bare `fetch(` in `src/main/` outside `http.ts` and the upload
- **Who:** `helper-ok` — named files and one pattern
- **Stop and ask the lead if:** a caller treats any error as "signed out" or deletes something on failure

### Step 5. Limit uploads by silence

- **Where:** `apps/popdam-helper/src/main/synologyClient.ts` `uploadChunked`; `uploadQueue.ts`
- **Change:** Send the file so that progress can be seen, and stop when nothing moves for 120 seconds. After the last byte, allow 5 minutes for the file server to confirm. A stopped upload follows the existing retry path. Real progress can then also be shown, in place of today's 0 then 100.
- **Behavior when done:** One dead connection cannot hold the queue. A slow upload finishes.
- **Depends on:** step 4
- **You'll know it worked when:** tests with a local server cover: normal, slow but steady for longer than the limit, stalled halfway (stops, next upload starts), and silent after the last byte
- **Who:** `lead-only` — a mistake here could lose or repeat a check-in

### Step 6. Limit the last server and bridge calls

- **Where:** `_shared/brevo.ts`, `_shared/spaces-delete.ts`, `apps/bridge-agent/src/api-client.ts` `pair`, `apps/bridge-agent/src/thumbnailer.ts:170`
- **Change:** Add `AbortSignal.timeout`: 15 s for email and storage delete, 30 s for the other two. Do not retry the email.
- **Behavior when done:** These calls fail quickly through the error paths they already have.
- **Depends on:** nothing. The bridge ships only with a version bump, so add this to its next release
- **You'll know it worked when:** one test per call uses a stand-in that never answers
- **Who:** `helper-ok` — four one-line additions with tests
- **Stop and ask the lead if:** a caller treats the failure as success

### Step 7. Prove it live

- **Where:** the Windows agent, one helper on Windows and one on Mac
- **Change:** After release, watch the Windows agent's check-ins for one working day. In the helper, start a large upload, disconnect the network for 3 minutes, reconnect, and confirm that it recovers and the file arrives whole.
- **Behavior when done:** As described in section 1.
- **Depends on:** steps 2 to 6 released
- **You'll know it worked when:** versions, times and the check-in result are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| Outside input | Hostile case | Test |
|---|---|---|
| Any server | accepts and never answers | silent-server test per program |
| Any server | sends headers, then stops | transport and `http.vitest.ts` cases |
| File server during upload | stops reading halfway | step 5 stalled case |
| File server after upload | takes the file, answer lost | step 5 test: retried; the final name appears once |
| Claim answer | lost after the server reserved a job | step 2 test: the job returns when its reservation ends, no second claim at once |
| Email service | slow, then sends anyway | `brevo` test: one request only |

## 10. Tests required

- The cases above. Tests use short limits so the suite stays quick. Existing `agent-api-transport`, `uploadQueue` and `checkoutManager` tests stay green.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- `AbortSignal.timeout` also covers reading the answer, not only waiting for it.
- After an upload times out, the temporary file may be on the file server. The upload already replaces it and renames at the end. Keep that order.
- Installed agents and helpers update on their own schedule. The server must accept both old and new.
- `packages/agent-common/src` is copied into both agents by `sync.mjs`. Edit the source, never the copy.
- Use a fresh worktree, a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Declare the task class with `ai-task-gates` before editing. Load the `shared-db-change` skill before any database structure work; structure changes go through `popcre/shared-db`, never a migration in this repository and never an edit under `shared-db/`.
- Merging deploys: `supabase/functions/**` deploys the edge functions, `apps/worker/**` the worker, `apps/windows-agent/**` and `apps/popdam-helper/**` publish new versions, and web changes publish the web app. The bridge agent ships only with a version bump. Merge one step at a time so a problem has one cause.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- Only checks that stop production-data damage or secret leaks may block a merge (owner ruling, October 30, 2026). Any other new check is advisory.
- No step may add a hold, delay or timeout longer than 30 minutes.
- Check visible changes in a browser, on desktop and mobile widths.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or file-server paths.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run lint`, `npm run typecheck`, `npm test`. The root suite also needs `npm ci --prefix apps/windows-agent`, the `packages/path-filters` build, and `npm ci` plus `npm run pretest` in `apps/bridge-agent`; copy the exact order from `.github/workflows/ci.yml`. Run the web app with `npm run dev` (port 8080).
- Supabase and Railway connections are available to AI sessions. Use them to read logs and settings only.
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value.

## 13. Definition of done, risks and open questions

**Done when:**

- [ ] No network call listed in section 5 can wait without a limit.
- [ ] A slow, steady large upload still finishes, proved by a test and once live.
- [ ] `downloadFile` is gone.
- [ ] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** A limit that is too short would fail work that succeeds today. Step 1 and the slow cases protect against it.

**Rollback:** Raise the number, or revert that program's pull request and publish it.

**Open questions:** How long a stalled send lasts today, and how long the server reserves each claimed job (step 1).

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2187 (Give every agent, helper and server network call a time limit).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 3, 5, 7. Hand these to your helper, in this order, once their dependencies are met: 4, 6.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. "Depends on" lines and section 4 name the other issues involved.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. Section 6 gives the measured wait and says which cases it does not cover.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
