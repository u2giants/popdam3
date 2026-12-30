---
summary: "Issue 2107 plan, architecture review rank 4 of 8. Give the agents their work through one safe request list. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2107, or changing the code its section 5 names
---

# Plan: Give the agents their work through one safe request list (issue 2107)

Issue: https://github.com/u2giants/popdam3/issues/2107

Handoff: [HANDOFF.d/2026-12-24T2002Z-916-alien-claude-architecture-plans.md](../../HANDOFF.d/2026-12-24T2002Z-916-alien-claude-architecture-plans.md) · Review report: [audit-2026-12-24-architecture.md](../audit-2026-12-24-architecture.md)

Impact rank: **4 of 8** in the architecture review. Severity: **Medium**. Fifteen kinds of request to the agents each have their own hand-written, one-at-a-time slot in the settings table. A second request can replace a waiting one, and some requests are never recovered if an agent stops.

Written December 24, 2026 by Claude from the December 24, 2026 architecture review. Plan only; nothing has been changed. Code references are to `main` at `39dda186c`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Record today's messages | ✅ done | helper-ok | [#2462](https://github.com/u2giants/popdam3/pull/2462): `agent-requests.contract.test.ts` covers all 16 kinds on unchanged code |
| 2 | Create the table and functions | ✅ done | lead-only | [popcre/shared-db#8407](https://github.com/popcre/shared-db/pull/8407), version `20261226165916`; every database row of "Adversarial cases" is a passing test there |
| 3 | Add one server helper | ✅ done | helper-ok | [#2462](https://github.com/u2giants/popdam3/pull/2462): `agent-requests.ts` with tests; nothing calls it yet |
| 4 | Move the first kind: PDF text sample | ✅ done | lead-only | [#2523](https://github.com/u2giants/popdam3/pull/2523): `pdf-text-sample-requests.test.ts` covers two in a row and an agent that stops; the step 1 test passes unedited. The live test is step 7 |
| 5 | Move the other kinds | ✅ done | lead-only | [#2564](https://github.com/u2giants/popdam3/pull/2564) older copies, [#2752](https://github.com/u2giants/popdam3/pull/2752) folder listing and path test, [#2753](https://github.com/u2giants/popdam3/pull/2753) all scans, [#2761](https://github.com/u2giants/popdam3/pull/2761) blank pictures, bridge update and restore, [#2774](https://github.com/u2giants/popdam3/pull/2774) keeps the next batch; the step 1 test passes unedited |
| 6 | Remove the old slots | ✅ done | lead-only | The code left with each pull request of step 5. The 16 old rows were saved privately and deleted on December 30, 2026. Four rows stay: three wake-up rows, and `STYLE_GUIDE_CRAWL_REQUEST` for the nightly job |
| 7 | Prove it live | ✅ done | lead-only | Request ids, times and results are on [issue 2107](https://github.com/u2giants/popdam3/issues/2107). `COMPAT_AUDIT` ran in tests only: the owner did not approve a full live run (Q205). The file name check, the Illustrator search and the blank picture check ran in part and were stopped on purpose; a full pass takes 11 to 58 hours |

- [x] live proof

## 1. The goal

When an administrator asks an agent to do something, the request is kept, done once, and either finished or reported as failed. A second request waits its turn. An agent that stops in the middle does not leave a request "processing" for ever.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for an architecture review of this repository, with a plan filed for each finding. The review traced how each request reaches an agent and compared it with the way thumbnail jobs are handed out. The faults were found by reading the code. None was reproduced on a live agent.

## 4. Scope

**In:**

- One table and a few functions for requests to agents, built in `popcre/shared-db`.
- Moving the 15 kinds of request in section 5, and the sibling scans, to it, one kind at a time.

**NOT in this plan:**

- The agents' own status record and its stop, restart and update flags: [issue 2053](https://github.com/u2giants/popdam3/issues/2053).
- Thumbnail and picture queues that already work well (`claim_render_jobs`, `claim_sg_render_jobs`, `claim_jobs`).
- Background jobs run by the Railway worker.
- What each request does on the file server.
- Real settings kept in `admin_config`.

## 5. Current state of the code

Each request below is one row in `admin_config`, written whole. Paths are under `supabase/functions/`.

| Request (`…_REQUEST`) | Handed out in | If the agent stops in the middle |
|---|---|---|
| `SCAN` | `agent-api/index.ts:546-580` | recheck when moving it |
| `PATH_TEST` | `agent-api/index.ts:597` | recheck when moving it |
| `DIR_BROWSE` | `agent-api/index.ts:614`, `_shared/dir-browse-report.ts` | recheck when moving it |
| `SNAPSHOT_VERSIONS`, `SNAPSHOT_RESTORE` | `_shared/snapshot-requests.ts` | a new request is refused for 2 minutes, then replaces it |
| `STYLE_GUIDE_CRAWL` | `agent-api/index.ts:3274-3341` | recheck when moving it |
| `PDF_TEXT_SAMPLE` | `agent-api/index.ts:713-760` | stays "processing"; nothing recovers it |
| `COMPAT_AUDIT` | `agent-api/index.ts:764-780` | stays "processing"; nothing recovers it |
| `COMPAT_AUDIT_PREVIEW` | `agent-api/index.ts:782-795` | offered again after 5 minutes |
| `AI_SENTINEL_SCAN`, `BLANK_THUMB_CLEANUP` | `agent-api/index.ts:799-845` | offered again after 10 minutes |
| `HYGIENE_SCAN` | `agent-api/index.ts:3126-3150` | only "pending" is offered, so it stays "claimed" |
| `TIFF_SCAN`, `TIFF_REINSPECT` | `_shared/agent-handlers/tiff.ts:18-41`, `:177-196` | recheck when moving it |
| `AGENT_UPDATE` | `agent-api/index.ts:630-641` | deleted when handed out, before the agent acts |

- A sixteenth form, `sibling_scan_request_…`, uses one row per request and a lease (`agent-api/index.ts:2985-3040`).
- Browser screens read some rows directly: `src/hooks/useCrawlProgress.ts:21`, `src/hooks/useScanProgress.ts:96`, `src/pages/ScanDiagnosticsPage.tsx:122`, `SystemStatePanel.tsx`, `TiffHygieneTab.tsx:147`, `FileHygieneTab.tsx:111`.
- The bridge agent watches three rows (`SCAN`, `DIR_BROWSE`, `PATH_TEST`) so it can react at once instead of at its next check-in, up to 30 seconds later (`apps/bridge-agent/src/realtime-watcher.ts:25`).
- The pattern to copy exists: `claim_render_jobs` in the shared database locks the next waiting row, skips rows others hold, and records a lease and a try count.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

Most hand-out code reads the row, checks its status, then writes the row back without checking that it is still the same. Two agents of one type checking in together could both take it. One agent of each type is the normal install, so this is a risk and not an observed fault. Most of these writes ignore an error, so an agent can start work that the record does not show.

A new request overwrites a waiting one, for example at `admin-api/index.ts:1362` and `:1403` for `PDF_TEXT_SAMPLE`. The first person's request disappears without a message.

Each kind has its own status words (pending, claimed, processing, scanning, scanned) and its own rule for a stopped agent, or none. Each new kind repeated the last one with small differences. There was no shared place to put it.

`dir-browse-report.ts` already updates its row only if it is still the same request. That check is the right idea, done once.

## 7. Approaches considered and rejected

- Adding the missing checks to all 15 in place: fifteen careful fixes, still one request at a time, and the next kind starts from a copy again.
- Using the thumbnail queue for everything: its rows belong to files, and these requests often do not.
- A message service outside the database: new cost, and agents may only make outgoing calls to our own server.
- Moving all kinds at once: agents update separately from the server, so a mistake would stop every request together.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Table structure and functions are made in `popcre/shared-db`, claimed on this issue first. Never a migration here.
- The table is reached only by the server functions. Browser screens ask the server.
- Agents already installed keep working: the server keeps sending the same message shapes, so no agent update is needed to move a kind.
- One kind per pull request, starting with `PDF_TEXT_SAMPLE`.
- A lease is at most 10 minutes and is renewed by progress reports. A finished or cancelled request never holds up another.
- Immediate wake-up for the bridge agent stays.

**Open, for the implementer to decide:**

- Names. Suggested: table `agent_requests`; functions `enqueue_agent_request`, `claim_agent_request`, `renew_agent_request`, `finish_agent_request`.
- How the wake-up is kept. Suggested: keep a small "something is waiting" marker in the three watched rows, holding no request details.
- Which kinds should allow only one open request. Suggested: scans, crawls and updates. A second one then returns the open request instead of replacing it.

## 9. The plan

Start after issue 2053 is done, because it edits the same check-in function. Take turns with issue 2057, which moves the same code. The end of each step is a natural place to stop and start a new session. Re-read the later steps before starting each one.

### Step 1. Record today's messages

- **Where:** new `supabase/functions/_shared/agent-requests.contract.test.ts`
- **Change:** For each kind, record the exact reply the agent gets when work is waiting and when none is, and the exact message it sends back. Take the shapes from the code in section 5 and both agents' `api-client.ts`.
- **Behavior when done:** Any change to what an installed agent sees fails a named test.
- **Depends on:** nothing
- **You'll know it worked when:** every kind has a recorded reply that passes on unchanged code
- **Who:** `helper-ok` — the kinds and code places are listed
- **Stop and ask the lead if:** a reply cannot be produced without a real database

### Step 2. Create the table and functions

- **Where:** `popcre/shared-db` (load the `shared-db-change` skill; claim the objects on this issue)
- **Change:** Columns: id, kind, payload, target agent or type, status (waiting, taken, done, failed, cancelled), tries and limit, lease end, taken by, progress, result, error, requested by, and times. Taking a request locks the next waiting or expired row for that agent's type and skips locked ones. Finishing needs the request id and the agent that holds it. Allow only one open request for the kinds chosen in section 8. Only the service role may use the table or functions.
- **Behavior when done:** Two callers never receive the same request. An expired one is offered again until its limit, then marked failed with a reason.
- **Depends on:** nothing; can run beside step 1
- **You'll know it worked when:** database tests there cover each row of the table under "Adversarial cases" that names the database
- **Who:** `lead-only` — it is shared-database structure

### Step 3. Add one server helper

- **Where:** new `supabase/functions/_shared/agent-requests.ts`
- **Change:** Wrap the four functions. Report every error. Offer `claimFor(agent, kinds)`, `progress`, `finish` and `enqueue`.
- **Behavior when done:** No other server file touches the table.
- **Depends on:** step 2
- **You'll know it worked when:** unit tests cover success, nothing waiting, refused finish and database error
- **Who:** `helper-ok` — the functions and their results are defined by step 2
- **Stop and ask the lead if:** a kind needs a behavior the helper lacks

### Step 4. Move the first kind: PDF text sample

- **Where:** `admin-api/index.ts:1355-1430`, `:1544`, `:1588`; `ai-sentinel-handlers.ts:244`; `agent-api/index.ts:713-760`, `:3924-3931`, `:4519-4661`
- **Change:** Write requests with the helper, hand them out from it, and record progress and the result in it. Keep the choice between bridge and Windows agent. Before switching over, finish or cancel any old waiting row. The screen reads progress through the existing server action.
- **Behavior when done:** A second sample request waits and then runs. If the agent stops, the request is offered again within 10 minutes.
- **Depends on:** steps 1 and 3, and issue 2053
- **You'll know it worked when:** step 1 tests pass unedited; new tests cover two requests in a row and an agent that stops
- **Who:** `lead-only` — it sets the pattern for all other kinds

### Step 5. Move the other kinds, one pull request each

- **Where:** the places in section 5
- **Change:** Order: `COMPAT_AUDIT`, `COMPAT_AUDIT_PREVIEW`, `HYGIENE_SCAN`, `TIFF_SCAN`, `TIFF_REINSPECT`, `AI_SENTINEL_SCAN`, `BLANK_THUMB_CLEANUP`, sibling scans, `PATH_TEST`, `DIR_BROWSE`, `SNAPSHOT_VERSIONS`, `STYLE_GUIDE_CRAWL`, `SCAN`, and last `AGENT_UPDATE` and `SNAPSHOT_RESTORE`. Change the browser readers of that kind in the same pull request.
- **Behavior when done:** Each kind keeps its screens and messages, and gains waiting, recovery and a clear failure.
- **Depends on:** step 4 proven live
- **You'll know it worked when:** for each: step 1 tests pass, the live request finishes, and its old row is no longer written
- **Who:** `lead-only` — two of these restore files or restart agents

### Step 6. Remove the old slots

- **Where:** `agent-api/index.ts`, `admin_config` rows
- **Change:** When a search shows no reader of a request key, delete its code and its row. Save each row's last value in the private evidence folder first (`Dropbox/ai/`), never on this public issue. Keep the three wake-up rows.
- **Behavior when done:** `admin_config` holds settings, not work.
- **Depends on:** step 5
- **You'll know it worked when:** a search for `_REQUEST"` finds only the wake-up rows, and one of each kind has run live since
- **Who:** `lead-only` — deleting rows is hard to undo, so it needs judgment

### Step 7. Prove it live

- **Where:** Settings, with the agents' logs
- **Change:** For the first kind: send two requests close together, and see both finish. Send one, stop the agent in the middle, start it again and see the request complete. Do the stop test only when the agent has no other work. After each later kind, run one real request.
- **Behavior when done:** Nothing is lost and nothing runs twice.
- **Depends on:** step 4, then after each later kind
- **You'll know it worked when:** request ids, times and results are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

Agents call in from outside the server, so their messages are treated as untrusted.

| Input | Hostile case | Test that proves it is handled |
|---|---|---|
| Take a request | two agents ask at the same moment | database test `two claimers never get the same request` |
| Take a request | a Windows agent asks for a bridge-only kind | database test `claim is limited to the agent type` |
| Finish or progress | the agent no longer holds the request | database test `late finish is refused and changes nothing` |
| Finish | the same finish arrives twice | database test `second finish is accepted without a second effect` |
| Finish | the id belongs to another agent's request | database test `finish needs the holding agent` |
| Result | far larger than expected, or not an object | helper test `oversized or malformed result is refused with a reason` |
| Payload | a path that leaves the allowed folders | helper test `restore payload is computed by the server`, and the existing `path-containment.test.ts` stays green |
| Enqueue | a kind that does not exist | database test `unknown kind is refused` |
| Any | a request that always crashes the agent | database test `request fails after its try limit` |
| Direct access | a signed-in browser user reads or writes the table | database test `only the service role can use agent requests` |

## 10. Tests required

- The recorded messages in step 1, the database tests in the table above, and the helper tests in step 3.
- Both agents' own test suites.
- Existing server tests for snapshots, sibling scans, TIFF work and agent updates.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Agents make outgoing calls only. Never design something that calls in to them.
- The bridge agent's self-update must not be redesigned; that is a settled decision (search "bridge" in the decision section of `docs/INDEX.md`). This plan only changes how the request is stored.
- `SNAPSHOT_RESTORE` works out the file path and destination on the server. Keep it so; the browser never sends a folder.
- Only one session at a time edits `agent-api/index.ts`, `admin-api/index.ts` or `agent-handlers.ts`. Open pull request 842 also touches the first.
- A database rule lets a caller who is not signed in read only the scan request row. Do not widen it.
- Use a fresh worktree, a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Declare the task class with `ai-task-gates` before editing. Load the `shared-db-change` skill before any database structure work; structure changes go through `popcre/shared-db`, never a migration in this repository and never an edit under `shared-db/`.
- Merging deploys: `supabase/functions/**` deploys the edge functions, `apps/worker/**` deploys the worker, and web changes publish the web app. The bridge agent ships only with a version bump. Merge one step at a time so a problem has one cause.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- Only checks that stop production-data damage or secret leaks may block a merge (owner ruling, October 30, 2026). Any other new check is advisory.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or file-server paths.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run lint`, `npm run typecheck`, `npm test`. The root suite also needs `npm ci --prefix apps/windows-agent`, the `packages/path-filters` build, and `npm ci` plus `npm run pretest` in `apps/bridge-agent`; copy the exact order from `.github/workflows/ci.yml`.
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value.

## 13. Definition of done, risks and open questions

**Done when:**

- [x] No request to an agent is replaced, lost or left "processing" after its agent stops.
- [x] A new kind of request needs a name, a handler and no new hand-out code.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A mistake in the check-in function affects every agent at once. Moving one kind at a time, with recorded messages, limits that.

**Rollback:** Revert the pull request for that kind. The old rows are gone; the server creates a row again when it needs one.

**Open questions:** Whether staff have noticed any lost or stuck request. The logs were not read.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2107 (Give the agents their work through one safe request list).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2, 4, 5, 6, 7. Hand these to your helper, in this order, once their dependencies are met: 1, 3.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Section 9 also says which other issues must land first.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
