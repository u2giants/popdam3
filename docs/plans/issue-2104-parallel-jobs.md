---
summary: "Issue 2104 plan, architecture review rank 1 of 8. Let independent background jobs run side by side. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2104, or changing the code its section 5 names
---

# Plan: Let independent background jobs run side by side (issue 2104)

Issue: https://github.com/u2giants/popdam3/issues/2104

Handoff: [HANDOFF.d/2026-12-24T2002Z-916-alien-claude-architecture-plans.md](../../HANDOFF.d/2026-12-24T2002Z-916-alien-claude-architecture-plans.md) · Review report: [audit-2026-12-24-architecture.md](../audit-2026-12-24-architecture.md)

Impact rank: **1 of 8** in the architecture review. Severity: **High**. A long job can block every other job for hours, and a job that is only waiting its turn can be written off as dead and never run.

Written December 24, 2026 by Claude from the December 24, 2026 architecture review. Plan only; nothing has been changed. Code references are to `main` at `39dda186c`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Record the fault in tests | ✅ done | lead-only | `operation-turns.test.ts`: on the old code the 20-second and 12-minute cases failed with the waiting job at 0 batches, stopped 11 times and left interrupted |
| 2 | Make turns fair and stop false "stale" reports | ✅ done | lead-only | `operation-turns.ts`, 5-minute turns; all worker tests pass with none edited |
| 3 | Prove step 2 live | ✅ done | lead-only | December 25, 2026, 1:00 to 1:53 AM EST, worker `bc919c96`: the nightly Style Group rebuild and PopSG tagging took turns (19 rebuild turns), both saved progress throughout, 0 jobs marked stale. Figures on issue 2104 |
| 4 | Run jobs side by side, still set to one | ✅ done | lead-only | PR 2285: `WORKER_MAX_CONCURRENT_RUNS`, default 1; `operation-parallel.test.ts` |
| 5 | Allow more at once and measure | ⬜ open | lead-only | Allowed: 4 by day, 20 from 10 PM to 5 AM EST ([ruling](../decisions/2026-12-25-how-many-jobs-run-together.md)). **Now:** 4 by day since December 26, 2026, 7:22 PM EST, not worse ([figures](https://github.com/u2giants/popdam3/issues/2104#issuecomment-8122273856)); 1 at night, because #2206 needs the nights alone. **Seen:** one real overlap, December 28, 6:38:51 to 6:39:00 PM EST: new-file tagging moved on one step while ERP Classify had its turn. Too short to show steady progress beside a long job ([evidence](https://github.com/u2giants/popdam3/issues/2104#issuecomment-8169434271)). **Still to do:** when #2206 posts on #2053 that its run is finished, folder step included, and #2209 has said whether it wants its weekly rebuild night at 1: night limit 4 ([steps](https://github.com/u2giants/popdam3/issues/2104#issuecomment-8130514857)), see two jobs progress together, then decide on 20 |
| 6 | Correct the jobs guide | ✅ done | helper-ok | `docs/BULK_JOBS.md`, PRs 2278 and 2285; update it once more if step 5 changes the setting |

- [ ] live proof

## 1. The goal

An administrator can start a second, unrelated job while a long one is running, and it makes steady progress. A job that is only waiting is never reported as broken. Nothing is paid for twice.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for an architecture review of this repository, with a plan filed for each finding. The review compared how the jobs guide says work is scheduled with what the worker does, then ran the worker's real scheduling function with a simulated clock. The fault was reproduced that way. How often it happens in production was not measured.

## 4. Scope

**In:**

- The turn-taking, waiting and stale-job rules in `apps/worker/src/operation-loop.ts` and the main loop in `apps/worker/src/index.ts`.
- Running a small, fixed number of jobs at the same time inside the one worker process.
- The scheduling part of `docs/BULK_JOBS.md`.

**NOT in this plan:**

- Dividing `tick()` into parts: [issue 2058](https://github.com/u2giants/popdam3/issues/2058) does that and comes before step 4.
- The job handlers, provider payment rules and saved state format.
- More copies of the worker, or a new queue product.
- Database speed ([issue 804](https://github.com/u2giants/popdam3/issues/804)).
- The stopped new-file tagging in [issue 2091](https://github.com/u2giants/popdam3/issues/2091), which has its own cause to find. If this fault turns out to be the cause, say so there.

## 5. Current state of the code

- The worker is one process with one copy (`.railway/railway.ts`). `apps/worker/src/index.ts:83-96` loops: heartbeat, `tick()`, search-embedding upkeep, ERP auto-classify check, sleep.
- `tick()` (`apps/worker/src/operation-loop.ts:900`) picks one job and runs up to `MAX_BATCHES_PER_TICK = 50` batches of it before anything else happens. Only two jobs have a smaller limit (`operationBatchLimit:399`): `ai-tag-bakeoff` 1 and `ai-tag-popsg` 5. The comment there says 50 PopSG pages "would hold the single worker loop for ~2.5 h and starve the whole-library run".
- The job to run is the one whose `updated_at` is oldest (`:1074-1086`).
- `detectStaleRun` (`:449`) marks any `running` job whose `updated_at` is over 10 minutes old as interrupted, reason `stale_run`. It does not ask whether the worker was busy with another job.
- An interrupted job resumes by itself at most 10 times (`AUTO_RESUME_MAX_ATTEMPTS`). Only `sg-embed-search` and `erp-classify` reset that count after success (`:1581`). Promoting or resuming a job sets its `updated_at` to now.
- `supabase/functions/_shared/operation-policy.js` gives every job a lane and a list of conflicting jobs. `docs/BULK_JOBS.md:87-99` says jobs in different lanes "may run in parallel". They are marked running together, but only one ever executes.
- Paid-work receipts live in this process's memory, in maps keyed by job: `submissionLeaseTokens`, `acceptedAcknowledgements`, `acceptedBindingReceipts`, `preparedPayloads` in the loop, and the Meta reservations in `meta-model-api.ts`.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

Three rules that are each reasonable alone combine badly: a turn is counted in batches and not in time; the next job is chosen by when its row was last saved; and a row not saved for 10 minutes is called dead.

The real `tick()` was run with a simulated clock, one long job (`reconcile-style-group-stats`) and one waiting job in another lane (`embed-dam-search`):

| Time per batch of the long job | Length of its turn | What happened to the waiting job |
|---|---|---|
| 5 seconds | about 4 minutes | ran on turn 2 and finished |
| 20 seconds | about 17 minutes | never ran in 30 turns (8.3 simulated hours); marked stale again and again; used all 10 automatic resumes by turn 21; stayed interrupted for good |

In the second case the waiting job is resumed with `updated_at` set to now, so the long job always looks older and always wins.

The upkeep that runs between turns (search embedding, ERP auto-classify check) waits for the whole turn too.

Because only one job has ever executed at a time, the lane and conflict rules have never been tested by two jobs truly overlapping. Treat that as unproven.

## 7. Approaches considered and rejected

- More copies of the worker: receipts for paid work are held in memory, so a second copy could send the same paid batch twice.
- A queue product or a separate service per lane: new running cost and a second place to look, for a load one process can carry.
- Only raising the 10-minute limit: the waiting job would still never be chosen, and a job that is really stuck would be noticed later.
- Only lowering 50 batches to a smaller number: batch length varies from under a second to about 3 minutes, so no single number is right. Time is the correct measure.
- Running jobs together before issue 2058 lands: `tick()` shares about a dozen changing variables, and splitting it and overlapping it at once cannot be checked.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- One worker process only.
- The lane and conflict rules decide what may overlap. No job is moved between lanes here.
- Steps 1 and 2 ship first and alone. They fix the proven fault.
- The number of jobs at once is a setting. It starts at 1, then 2. It is not raised further in this plan.
- Every limit on calls to an AI provider stays shared by the whole process.

**Open, for the implementer to decide:**

- The exact turn length in step 2. Suggested: 5 minutes. It must stay well under the 10-minute stale limit.
- Whether the between-turn upkeep needs its own timer once step 2 has shortened turns. Decide from the measured delay.

## 9. The plan

Steps 1 and 2 stand alone and ship first. Do not start step 4 until issue 2058 steps 3 to 5 are merged. Each step is its own pull request. Re-read the later steps before starting each one.

### Step 1. Record the fault in tests

- **Where:** `apps/worker/src/operation-loop.test.ts`
- **Change:** Build a test with a fake clock and an in-memory job store that calls the real `tick()` repeatedly. Use two jobs in different lanes that do not conflict. Cover three cases: 5 seconds per batch, 20 seconds per batch, and a batch that alone takes 12 minutes. Record how often each job runs and what state it ends in. Add one case where a job is really stuck: running, not chosen by any turn, no other job busy.
- **Behavior when done:** The 20-second and 12-minute cases fail on today's code, because the waiting job never runs.
- **Depends on:** nothing
- **You'll know it worked when:** the 5-second case passes and the 20-second case fails on unchanged code, with the waiting job left interrupted
- **Who:** `lead-only` — it defines what fair means for every later step

### Step 2. Make turns fair and stop false "stale" reports

- **Where:** `operation-loop.ts`: `detectStaleRun:449`, the stale pass `:940-966`, the choice at `:1074-1086`, and the end-of-batch check in the batch loop
- **Change:** (a) Remember in memory when each job last had a turn, and choose the job that has waited longest. A job with no turn yet goes first; ties use `updated_at`. (b) End a turn after the turn length when another job is ready to run. A job running alone keeps its 50 batches. (c) Measure staleness from the later of the job's own `updated_at` and the moment the previous turn ended, so waiting time caused by another job does not count.
- **Behavior when done:** Every running job gets a turn in order. A waiting job stays "running" on screen and is not interrupted. A job that is really stuck is still caught 10 minutes after the worker was free to run it.
- **Depends on:** step 1
- **You'll know it worked when:** all step 1 cases pass, and the existing worker tests pass without being edited
- **Who:** `lead-only` — it decides which paid job runs next

### Step 3. Prove step 2 live

- **Where:** Settings, Operations page, and the worker logs
- **Change:** After deployment, start one long unpaid job (`reconcile-style-group-stats`) and one short one in another lane. Watch both make progress. Count `stale_run` interruptions in the 24 hours before and after.
- **Behavior when done:** Both jobs move, and no waiting job is marked stale.
- **Depends on:** step 2
- **You'll know it worked when:** job names, times, start and end counts, and the two counts of `stale_run` are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Step 4. Run jobs side by side, still set to one

- **Where:** `apps/worker/src/index.ts`, the scheduling and run files issue 2058 creates, `apps/worker/src/config.ts`
- **Change:** Keep a map of active runs, one promise per job. Each scheduling pass, once a second: load jobs, do the once-per-pass work (`reconcileHeldAcknowledgement`, `synchronizeMetaReservations`, stale pass, resume, promote), then start ready jobs until the limit is reached. Never start a job already in the map, two jobs in one lane, or two that conflict. The stale pass skips active jobs. Add the setting `WORKER_MAX_CONCURRENT_RUNS`, default 1. First list every module-level variable in the loop, the run code and the handlers, and state for each: per job, shared on purpose, or needs changing. Put that list in the pull request.
- **Behavior when done:** With the setting at 1 the worker behaves as after step 2. One job failing never stops another. On shutdown no new batch starts and active batches save as they do today.
- **Depends on:** step 3 and issue 2058 steps 3 to 5
- **You'll know it worked when:** new tests pass: limit respected, same lane refused, conflict refused, one job throwing leaves the other running, stop pressed on one of two jobs, shutdown with two active
- **Who:** `lead-only` — a shared variable missed here could pay a provider twice

### Step 5. Allow two at once and measure

- **Where:** The worker's setting on Railway, declared in `.railway/railway.ts`
- **Change:** Before the change, record for one busy hour: database statement timeouts, average time per batch for each job, and worker memory. Set the limit to 2 and record the same hour with two unrelated unpaid jobs running. Then repeat with one paid job and one unpaid job.
- **Behavior when done:** Two unrelated jobs progress together, and neither slows by more than about a third.
- **Depends on:** step 4
- **You'll know it worked when:** both sets of figures are on this issue. If timeouts rise, set the limit back to 1 and record why; step 2 still stands
- **Who:** `lead-only` — it weighs live load and involves paid work

### Step 6. Correct the jobs guide

- **Where:** `docs/BULK_JOBS.md:14`, `:87-99`, `:123`
- **Change:** State what now happens: how turns work, how many jobs run at once, when a job is stale. Remove "next 5-second poll"; the default is 1 second.
- **Behavior when done:** The guide matches the code.
- **Depends on:** step 5
- **You'll know it worked when:** each statement names the function or setting it describes
- **Who:** `helper-ok` — the statements and lines are listed
- **Stop and ask the lead if:** the code does not match one of the statements above

### Adversarial cases

N/A for outside input: the loop reads PopDAM's own saved state and its handlers' results. The hostile situations that matter are timing ones, and each has a test in step 1 or step 4: a batch longer than the stale limit, a job that throws, a stop pressed during another job's batch, a shutdown with two jobs active, and two jobs that conflict.

## 10. Tests required

- The cases named in steps 1 and 4, in `operation-loop.test.ts` or the file issue 2058 moves them to.
- These must pass without being edited: `provider-submission-recovery.test.ts`, `accepted-acknowledgement.test.ts`, `operation-lease.test.ts`, `terminal-stop-guard.test.ts`.
- All worker tests: `npm run build --prefix apps/worker && npm test --prefix apps/worker`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Each worker deployment interrupts running jobs, which resume by themselves a limited number of times. Check the Operations page before merging, and do not deploy several times during a long paid run.
- `erp-classify` saves with a stricter revision check, and skips the pass in which it was just promoted. Keep both.
- A save that returns false means someone pressed Stop. The code after it must not save again.
- Search-embedding work has one allowed claimer; see `docs/decisions/2026-08-24-worker-is-sole-embedding-lease-claimer.md`.
- Batch work belongs in the Railway worker, not in edge functions: `docs/decisions/2026-07-29-batch-operations-run-in-railway-worker.md`.
- The worker's test script sets variables in Unix style. On Windows, run it from Git Bash.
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

- [ ] A waiting job is never marked stale because another job was busy.
- [ ] Two unrelated jobs progress at the same time in production, or the measured reason they may not is recorded.
- [ ] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** Two overlapping jobs could expose a missing conflict rule and raise database load. The limit setting is the control.

**Rollback:** Step 2: revert the pull request; the saved format does not change. Steps 4 and 5: set the limit to 1.

**Open questions:** How often jobs were wrongly marked stale before the fix. Step 3 counts it.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2104 (Let independent background jobs run side by side).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 3, 4, 5. Hand these to your helper, in this order, once their dependencies are met: 6.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Section 9 also says which other issues must land first.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
