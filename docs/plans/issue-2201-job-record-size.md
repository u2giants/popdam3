---
summary: "Issue 2201 plan, performance review rank 5 of 17. Remove finished one-picture jobs from the shared job record. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2201, or changing how background job state is stored
---

# Plan: Remove finished one-picture jobs from the shared job record (issue 2201)

Issue: https://github.com/u2giants/popdam3/issues/2201

Handoff: [HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md](../../HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md) · Review report: [audit-2026-12-24-performance.md](../audit-2026-12-24-performance.md)

Impact rank: **5 of 17** in the performance review. Severity: **Medium**. One settings row, 93% old finished jobs, is read and rewritten tens of thousands of times a day.

Written December 24, 2026 by Claude from the December 24, 2026 performance review. Plan only; nothing has been changed. Code references are to `main` at `7be17764f`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | List what must be protected | ✅ done | lead-only | [counts and source lines](https://github.com/u2giants/popdam3/issues/2201#issuecomment-8050518789) |
| 2 | Add the removal function | ✅ done | lead-only | [popcre/shared-db#8274](https://github.com/popcre/shared-db/pull/8274), live December 24, 2026 |
| 3 | Run it and measure | ✅ done (one-day and one-week checks passed December 25 and 31, 2026) | lead-only | [first removal](https://github.com/u2giants/popdam3/issues/2201#issuecomment-8053411430), [one-day check](https://github.com/u2giants/popdam3/issues/2201#issuecomment-8082636188), [one-week check](https://github.com/u2giants/popdam3/issues/2201#issuecomment-8272713002) |

- [x] live proof

## 1. The goal

The record that says what background jobs are doing holds only jobs that matter. Every screen and the worker read a small record, and it stays small by itself.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`), which scans the files; Windows render agents (`apps/windows-agent/`), which make pictures of them; a desktop helper (`apps/popdam-helper/`); and two Python embedding services. Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a performance review of this repository, with a plan filed for each finding. The review read the code and compared it with ten days of production database statistics and one day of server logs, read-only. Saving job state was one of the largest uses of database time. The saved row turned out to be mostly finished "tag this one picture" jobs from months ago.

## 4. Scope

**In:**

- Safe automatic removal of old finished `ai-tag-single-*` entries from the `BULK_OPERATIONS` row in `admin_config`.
- A test that the protected entries can never be removed.

**NOT in this plan:**

- Moving job state out of the settings table into its own table. That is a design change, not this fix.
- How often screens read the record ([issue 2202](https://github.com/u2giants/popdam3/issues/2202)).
- Job definitions ([issue 2105](https://github.com/u2giants/popdam3/issues/2105)) and turn-taking ([issue 2104](https://github.com/u2giants/popdam3/issues/2104)).

## 5. Current state of the code

- All job state is one JSON value under the key `BULK_OPERATIONS` in `admin_config`.
- `src/hooks/useSingleAssetTagging.ts:12` creates a new entry, `ai-tag-single-<asset id>`, each time someone tags one picture. Its comment says the finished entry is kept on purpose: overwriting it with "idle" could erase a pointer to paid provider work, and the database refuses that. Nothing ever removes it.
- The worker reads the whole row in `loadOperations` and again around each save (`apps/worker/src/operation-schedule.ts`, `operation-state.ts`, `operation-run.ts`). Screens read it through the server or directly.
- Every save goes through the shared database function `update_bulk_operation`, which locks the row and returns the whole record. It holds strict rules that protect paid work: `external_job`, submission leases, revisions, and `ambiguous_submission`.
- `src/hooks/useBulkOperationWaiter.ts` treats a missing entry as finished. It waits at most 90 seconds.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

Measured on December 24, 2026:

| Fact | Value |
|---|---|
| Size of the record as text | 325,304 bytes |
| Entries | 587, of which 564 are one-picture jobs |
| One-picture jobs older than 14 days | 563 |
| Those still holding a provider pointer | 1 |
| Everything else in the record | about 21 KB |
| Reads by the worker | about 16,400 a day |
| Saves | about 24,800 in ten days, 60.6 ms each on average, 1,504 seconds in total |

Before compression that is an estimated 6.6 GB a day of job state moved around, nearly all of it history nobody reads. The cause is that entries are added per picture and there is no removal rule.

## 7. Approaches considered and rejected

- Deleting entries from the browser when a job finishes: that is the case the existing comment warns about, and people close the page.
- Editing the row from the app with an ordinary update: it would race with the worker's saves and skip the protection rules.
- One shared key for all one-picture jobs: two people tagging at once would overwrite each other.
- A new jobs table now: it touches the worker, the screens and several database functions, for a problem removal solves.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Removal happens inside the database, under the same lock as `update_bulk_operation`.
- Only keys starting `ai-tag-single-`, only with status completed, failed or interrupted, and only when last updated more than 14 days ago.
- Never remove an entry that has `external_job`, a submission lease, any ambiguous or reconciled-ambiguous mark, or a missing or unreadable date.
- The change is made in `popcre/shared-db` through its normal process.

**Open, for the implementer to decide:**

- What starts it: a scheduled database task or one call a day from the worker. Prefer whichever that repository already uses for upkeep.
- Whether `update_bulk_operation` should later return only the saved job. Decide after step 3; several callers read the full answer.

## 9. The plan

Load the `shared-db-change` skill first and claim `update_bulk_operation` and the new function on the shared-db issue. [issue 2202](https://github.com/u2giants/popdam3/issues/2202) is easier after this one but does not depend on it. Re-read the later steps before starting each one.

### Step 1. List what must be protected

- **Where:** the live definition of `update_bulk_operation` in `popcre/shared-db`; `apps/worker/src/provider-submission-recovery.ts` and the worker code that calls it
- **Change:** Write down every field that marks an entry as protected, with the line that proves it. Query the live row for how many one-picture entries carry each field. Post counts only.
- **Behavior when done:** The removal rule can be checked against a complete list.
- **Depends on:** nothing
- **You'll know it worked when:** the list and counts are on this issue, and every protected field has a source line
- **Who:** `lead-only` — a missed field could lose track of paid work

### Step 2. Add the removal function

- **Where:** `popcre/shared-db`, a new migration with its own tests
- **Change:** Add a function, callable only by the service role, that takes an age with a floor of one day, locks the row, removes entries that meet every rule in section 8, raises the record's revision the way the existing function does, and returns how many it removed. Add the daily call.
- **Behavior when done:** One quick locked update a day.
- **Depends on:** step 1
- **You'll know it worked when:** database tests pass: old completed entry removed; recent, running, queued, provider-pointer, leased, ambiguous and undated entries kept; other keys untouched; a save at the same moment is not lost
- **Who:** `lead-only` — it deletes shared state beside paid-work records

### Step 3. Run it and measure

- **Where:** production, through the shared-db promotion workflow
- **Change:** Save a copy of the record to a private file first. After promotion run it once, then record the size, the number of entries, and the average time of a save for the next day.
- **Behavior when done:** The record drops from about 325 KB to about 25 KB.
- **Depends on:** step 2
- **You'll know it worked when:** before and after figures are on this issue, running jobs continued, and no protected entry is gone
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| Input | Hostile or odd case | Test |
|---|---|---|
| Entry date | missing, in the future, or not a date | step 2: kept |
| Entry status | unknown word | step 2: kept |
| Entry key | starts like a one-picture job but is another job | step 2: only the exact prefix followed by an id is removed |
| Age argument | zero or negative | step 2: refused |
| Timing | the worker saves while removal runs | step 2: both changes survive |

## 10. Tests required

- The database tests in step 2, in `popcre/shared-db`.
- In this repository these must stay green: `provider-submission-recovery.test.ts`, `accepted-acknowledgement.test.ts`, `operation-lease.test.ts` and the `useBulkOperationWaiter` tests.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- The worker compares revisions before saving. If removal changes the record without following the same revision rule, the next save is refused or, worse, overwrites.
- One very old entry still points at provider work. Leave it, and mention it in the closing note.
- Use a fresh worktree, a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Declare the task class with `ai-task-gates` before editing. Load the `shared-db-change` skill before any database structure work; structure changes go through `popcre/shared-db`, never a migration in this repository and never an edit under `shared-db/`.
- Merging deploys: `supabase/functions/**` deploys the edge functions, `apps/worker/**` the worker, `apps/windows-agent/**` a new Windows agent, and web changes publish the web app. The bridge agent ships only with a version bump and an update on the file server. Merge one step at a time so a problem has one cause.
- Production is read-only except through the normal deployment and the live steps named above. No silent failures, no hard-coded values, no workaround that removes a working feature.
- Only checks that stop production-data damage or secret leaks may block a merge (owner ruling, October 30, 2026). Any other new check is advisory.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or file-server paths.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run lint`, `npm run typecheck`, `npm test`. The root suite also needs `npm ci --prefix apps/windows-agent`, the `packages/path-filters` build, and `npm ci` plus `npm run pretest` in `apps/bridge-agent`; copy the exact order from `.github/workflows/ci.yml`.
- Production figures: read-only questions through the Supabase connection, project `qsllyeztdwjgirsysgai`. The statistics view `pg_stat_statements` was last reset on December 14, 2026 at 5:42 PM EST; compare per day, not totals.
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value.

## 13. Definition of done, risks and open questions

**Done when:**

- [x] The record holds no finished one-picture job older than 14 days without protection, and stays that way for a week.
- [x] No running or paid job was affected.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** Removing an entry that recovery still needs. The rules in section 8 and the saved copy cover it.

**Rollback:** Stop the daily call. Restore single entries from the saved copy through `update_bulk_operation`.

**Open questions:** None that block the work.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2201 (Remove finished one-picture jobs from the shared job record).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 3. No step goes to a helper.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names the place, the change and a gate for every step and says what must land first, and section 12 covers access.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and marks what was estimated or not checked, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
