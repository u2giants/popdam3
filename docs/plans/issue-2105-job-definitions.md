---
summary: "Issue 2105 plan, architecture review rank 2 of 8. One definition per background job, and repair the dead backfill button. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2105, or changing the code its section 5 names
---

# Plan: Define each background job in one place, and repair the dead "Backfill SKU Names" button (issue 2105)

Issue: https://github.com/u2giants/popdam3/issues/2105

Handoff: [HANDOFF.d/2026-12-24T2002Z-916-alien-claude-architecture-plans.md](../../HANDOFF.d/2026-12-24T2002Z-916-alien-claude-architecture-plans.md) · Review report: [audit-2026-12-24-architecture.md](../audit-2026-12-24-architecture.md)

Impact rank: **2 of 8** in the architecture review. Severity: **Medium**. The 24 background jobs are described in about nine places that must agree by hand. One button already leads to a job the worker does not know.

Written December 24, 2026 by Claude from the December 24, 2026 architecture review. Plan only; nothing has been changed. Code references are to `main` at `39dda186c`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Repair the backfill button | ✅ live | lead-only | #2449, 8:43 AM EST, December 25, 2026 |
| 2 | Fail a test when a job has no handler | ✅ live | helper-ok | #2449, `operation-registry.test.ts` |
| 3 | Build the shared table | ✅ live | lead-only | #2457, 8:57 AM EST, December 25, 2026 |
| 4 | Use the table in the worker | ✅ live | lead-only | #2464, 9:46 AM EST, December 25, 2026 |
| 5 | Use the same resume rule in the browser | ✅ live | helper-ok | #2464, `resume-positions.json` |
| 6 | Rewrite the guide | ✅ done | helper-ok | #2464; the unused server action is removed after the live proof |
| 7 | Prove it live | ✅ done | lead-only | December 30, 2026: first press 4 files (23 to 19), second press 0, "Reconcile Stats" completed; counts are on the issue |

Added in step 2, agreed by the coordinator (#2466): five of the six jobs that never continued after an interruption now do, and "Reprocess Metadata" adds up its counts. `cleanup-mega-group-tags` keeps starting over, because it deletes tags.

- [x] live proof

## 1. The goal

Every job button in Settings does what it says. Adding or changing a background job means editing one definition and one handler, and the build says so if anything is missing.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for an architecture review of this repository, with a plan filed for each finding. The review listed every place that must be edited to add a background job, then checked all 24 jobs against each place. One job had no code behind it. Running the worker's own `dispatch` function with that job confirmed the fault.

## 4. Scope

**In:**

- The "Backfill SKU Names" job.
- One table of job definitions, used by the worker, the server functions and the Settings screens.
- The "How to add a new job" part of `docs/BULK_JOBS.md`.

**NOT in this plan:**

- How jobs are scheduled: [issue 2104](https://github.com/u2giants/popdam3/issues/2104).
- Dividing the worker's loop and turning counters into a table: [issue 2058](https://github.com/u2giants/popdam3/issues/2058).
- The Settings screens' repeated logic: [issue 2062](https://github.com/u2giants/popdam3/issues/2062).
- Any change to lanes, conflicts, retry limits or job names.

## 5. Current state of the code

- Job names, lanes and conflicts: `supabase/functions/_shared/operation-policy.js` (24 jobs), with a copy in `apps/worker/vendor/`.
- Display names are written twice: `supabase/functions/_shared/operation-constants.ts:10` and `src/components/settings/diagnostics/types.ts` (`OP_NAMES`). The texts for interruption reasons are also written twice, and those two lists differ.
- `OP_ACTIONS` in `operation-constants.ts:84` maps jobs to server actions. No code reads it.
- The handler for each job: the `switch` in `dispatch`, `apps/worker/src/operation-loop.ts:626-684`, plus an import.
- Counters and the final message: two more `switch` blocks in `apps/worker/src/operation-progress.ts`.
- Which saved positions may resume: a list of names in `isValidAutoResumeCursor`, `apps/worker/src/operation-retry.ts:19`, and a second one for the browser, `isResumableOperationCursor` in `src/hooks/usePersistentOperation.ts`.
- Eleven checks for particular job names sit inside the general loop and progress code, for example `operation-loop.ts:67`, `:402`, `:405`, `:414`, `:445`, `:1089`, `:1132`, `:1222`, `:1565` and `:1581`, besides Meta-specific branches.
- `src/test/operation-registry-sync.test.ts` checks that names, lanes and conflicts agree. It does not check that a job has a handler.
- "Backfill SKU Names" (Settings, Operations, Maintenance; `ActionsSection.tsx:132-137` and `:205-216`) saves `backfill-sku-names` as running. The worker has no case for it and answers `Unknown operation: backfill-sku-names`. The working code for it is `handleBackfillSkuNames` in `supabase/functions/_shared/admin-handlers/metadata-handlers.ts:223`, reached only by a server action that no screen calls.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

The dead button was confirmed by running the worker's `dispatch("backfill-sku-names", …)`: it returned `ok: false`, `Unknown operation: backfill-sku-names`. The worker's history shows no version with a case for this job. The button writes to the worker's job list, and the only working code stayed in the server function.

The same kind of gap has happened before: a comment in `operation-retry.ts` records a job that could never resume by itself because it was left off the resume list (issue 630).

`docs/BULK_JOBS.md:127` still tells people to edit lanes in two files. Lanes have one home since issue 1200, so a person following the guide would edit the wrong place.

The server version of the backfill stops after 10,000 files and ignores failed saves. It must not be copied as it is.

## 7. Approaches considered and rejected

- A class or plug-in per job: rejected in issue 1200 item 11. A plain table is enough.
- Pointing the button at the old server action: it runs inside one web request, stops at 10,000 files, and goes against the decision that batch work runs in the worker (`docs/decisions/2026-07-29-batch-operations-run-in-railway-worker.md`).
- Removing the button: it would drop a feature because it broke.
- Generating the definitions from the database: jobs are code, and they change with code.
- Putting handlers in the shared table: the website would then load worker code.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- The button is repaired, not removed.
- One shared table holds facts only: key, display name, lane, conflicts, position kind, batch limit, whether success resets the retry count, whether saves are strict. The worker holds a second table from key to handler.
- Job keys do not change. Saved jobs and history use them.
- The table is data, not classes.

**Open, for the implementer to decide:**

- File names. Suggested: extend `operation-policy.js` in place, since every program already reads it.
- Whether the counters' table from issue 2058 step 2 sits in the worker's handler table or beside it.

## 9. The plan

Step 1 can ship first, once no other session is editing `operation-loop.ts`. Steps 3 to 5 start after issue 2058 has merged, because they edit the same functions. Re-read the later steps before starting each one.

### Step 1. Repair the backfill button

- **Where:** new `apps/worker/src/handlers/backfill-sku-names.ts`; `dispatch` in `operation-loop.ts:626`; `mergeProgress` and `buildResultMessage` in `operation-progress.ts`
- **Change:** Write a worker handler with the same rule as `handleBackfillSkuNames`: for files that are not deleted and have a SKU and a Licensor code, if the stored Licensor or Property name is still equal to its code, look the name up and save it on the file and its Style Group. Differences from the old code: walk by file id from the last saved id, 500 at a time, with no 10,000 stop; report every failed read or save; count files checked, files updated and groups updated. Use the name lookup the worker's `reprocess-metadata` handler already uses.
- **Behavior when done:** The button starts the job, progress moves, and it finishes with counts. Names that are already real names are never changed.
- **Depends on:** nothing; take turns with issue 2058 on `operation-loop.ts`
- **You'll know it worked when:** new tests pass: name equal to code is filled, a real name is left alone, an unknown code is left alone, a failed save is reported, a second run changes nothing
- **Who:** `lead-only` — it writes Licensor and Property names on shared records

### Step 2. Fail a test when a job has no handler

- **Where:** `src/test/operation-registry-sync.test.ts` or a worker test
- **Change:** For every key in `OP_LANES`, check that `dispatch` does not answer "Unknown operation", using handlers replaced by stubs. Check that every key has a display name, a counter rule and a resume rule, or is named in a short list of exceptions with the reason.
- **Behavior when done:** A job missing any part fails a named test.
- **Depends on:** step 1
- **You'll know it worked when:** the test passes, and removing one case by hand makes it fail
- **Who:** `helper-ok` — the list to check and the expected answer are given
- **Stop and ask the lead if:** a job other than `backfill-sku-names` turns out to have a gap

### Step 3. Build the shared table

- **Where:** `supabase/functions/_shared/operation-policy.js` and its `.d.ts`; `operation-constants.ts`; `diagnostics/types.ts`
- **Change:** Move display names and the facts in section 8 into one record per job. Build `OP_LANES`, `OP_CONFLICTS` and `OP_NAMES` from it, so existing imports keep working. Keep one list of reason texts, taking the longer wording where they differ. Delete `OP_ACTIONS` after a search confirms nothing reads it. Copy the file to `apps/worker/vendor/` in the way issue 2061 sets.
- **Behavior when done:** The names, lanes and conflicts are exactly what they are today.
- **Depends on:** step 2 and issue 2058
- **You'll know it worked when:** a test compares the built lists with a saved copy of today's lists, and the existing registry tests pass
- **Who:** `lead-only` — a wrong conflict lets two jobs write the same rows

### Step 4. Use the table in the worker

- **Where:** `dispatch`, `operationBatchLimit`, `getLane` and the name checks listed in section 5; `isValidAutoResumeCursor`
- **Change:** Replace the `switch` with a table from key to handler. Replace each name check that expresses a fact in the table. A rule that belongs to one provider, such as Meta reservations, stays as named code. Keep `sg-embed-search` in its own worker lane and keep the `ai-tag-single-…` keys working.
- **Behavior when done:** The general loop names no job except where a comment says why.
- **Depends on:** step 3
- **You'll know it worked when:** all worker tests pass without being edited, except the text search in `operation-registry-sync.test.ts`
- **Who:** `lead-only` — it decides how paid jobs resume

### Step 5. Use the same resume rule in the browser

- **Where:** `src/hooks/usePersistentOperation.ts` `isResumableOperationCursor`
- **Change:** Read the position kind from the shared table. Test both sides with the same examples: number, file id, each tagging form, damaged text.
- **Behavior when done:** The browser and the worker agree on what can resume.
- **Depends on:** step 4
- **You'll know it worked when:** one shared list of examples passes on both sides
- **Who:** `helper-ok` — the examples and both functions are named
- **Stop and ask the lead if:** the two sides disagree on an example today

### Step 6. Rewrite the guide

- **Where:** `docs/BULK_JOBS.md:127` onward; `docs/ADMIN_OPERATIONS.md` `backfill-sku-names`
- **Change:** Describe the new steps: one record, one handler, one counter rule. Move the backfill entry from server actions to worker jobs. After the live proof, remove the unused server action.
- **Behavior when done:** A newcomer can add a job from the guide alone.
- **Depends on:** step 4
- **You'll know it worked when:** each step of the guide names the file and the test that catches a mistake
- **Who:** `helper-ok` — the text to replace is named
- **Stop and ask the lead if:** the server action still has a caller

### Step 7. Prove it live

- **Where:** Settings, Operations, Maintenance
- **Change:** Count files whose Licensor or Property name equals its code. Press the button, let it finish, count again. Start one other job and check it is unchanged.
- **Behavior when done:** The count falls by the number the job reports.
- **Depends on:** step 1, and again after step 4
- **You'll know it worked when:** both counts and the job's message are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A: the jobs read PopDAM's own records and fixed job names. An unknown job name is the one hostile case, and step 2 tests it.

## 10. Tests required

- The tests named in steps 1, 2, 3 and 5.
- `src/test/operation-registry-sync.test.ts` and all worker tests: `npm run build --prefix apps/worker && npm test --prefix apps/worker`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Licensor and Property names come from the shared records. Look names up; never invent or correct one.
- `backfill-sku-names` conflicts with `erp-enrichment`, because both write the same columns. Keep that rule.
- A change to `operation-policy.js` publishes the website and, through its worker copy, the worker. Both must be updated in the same pull request.
- `operation-registry-sync.test.ts` reads the text of `operation-loop.ts`.
- Each worker deployment interrupts running jobs. Check the Operations page first.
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

- [x] The "Backfill SKU Names" button finishes and reports true counts.
- [x] A test fails when any job lacks a handler, a name, a counter rule or a resume rule.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A wrong conflict or resume rule could let two jobs write the same rows or stop one resuming. The comparison with today's lists in step 3 exists to catch that.

**Rollback:** Revert the pull request. Saved jobs do not change format.

**Open questions:** How many files still hold a code where a name should be. Step 7 counts them. If none do, the button is still repaired, and the count is recorded.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2105 (Define each background job in one place, and repair the dead "Backfill SKU Names" button).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 3, 4, 7. Hand these to your helper, in this order, once their dependencies are met: 2, 5, 6.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Section 9 also says which other issues must land first.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
