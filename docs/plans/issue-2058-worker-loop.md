---
summary: "Issue 2058 plan, maintainability review rank 6 of 10. Divide the background worker's main loop into testable parts. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2058, or changing the code its section 5 names
---

# Plan: Divide the background worker's main loop into testable parts (issue 2058)

Issue: https://github.com/u2giants/popdam3/issues/2058

Handoff: [HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md](../../HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md) · Review report: [audit-2026-12-24-maintainability.md](../audit-2026-12-24-maintainability.md)

Impact rank: **6 of 10** in the maintainability review. Severity: **Medium**. One 766-line function runs every paid tagging and rebuild job, so a small change can stall jobs or spend money twice.

Written December 24, 2026 by Claude from the December 24, 2026 maintainability review. The plan is finished; see STATUS. Code references are to `main` at `d09e8137`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Record today's progress behavior | ✅ done | helper-ok | [PR 2098](https://github.com/u2giants/popdam3/pull/2098): 175 tests, every case reached |
| 2 | Turn the simple counters into a table | ✅ done | lead-only | [PR 2098](https://github.com/u2giants/popdam3/pull/2098): step 1 tests pass unedited; same result as the old code on 96,000 random inputs |
| 3 | Record today's loop behavior | ✅ done | lead-only | [PR 2098](https://github.com/u2giants/popdam3/pull/2098): 38 tests fix the order and content of every save |
| 4 | Move the stages before the batch loop | ✅ done | lead-only | [PR 2115](https://github.com/u2giants/popdam3/pull/2115): step 3 tests pass unedited |
| 5 | Move the batch loop | ✅ done | lead-only | [PR 2117](https://github.com/u2giants/popdam3/pull/2117): step 3 tests pass unedited; same result as the old loop on 2,400 random situations |
| 6 | Prove it live | ✅ done | lead-only | [Live test](https://github.com/u2giants/popdam3/issues/2058#issuecomment-8052468563): started, stopped, resumed and finished; 123 of 123 records written |

- [x] live proof

## 1. The goal

Someone can change how one background job is resumed, queued or counted without risking the others. Jobs keep running, stopping and resuming exactly as they do now, and nothing is paid for twice.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a principal-engineer review of this repository's long-term maintainability, with a plan filed for each finding. The worker's main function and its progress function were the second and first most tangled in the worker by a branch-count measure made for the review.

## 4. Scope

**In:**

- `tick()` in `apps/worker/src/operation-loop.ts`.
- `mergeProgress()` in `apps/worker/src/operation-progress.ts`.

**NOT in this plan:**

- The job handlers in `apps/worker/src/handlers/`.
- Any change to when jobs run, conflict, resume, stop or are retried.
- Provider payment and submission rules.
- The saved state format and the shared-database functions.

## 5. Current state of the code

- `apps/worker/src/operation-loop.ts` has 1,665 lines. `tick()` starts at `:900` and is 766 lines long.
- In order, `tick()` does: optional maintenance (`:903-920`); load all jobs (`:922-938`); mark stale runs (`:940-966`); resume interrupted runs (`:968-1011`); let parallel tagging give way (`:1013-1046`); promote queued jobs (`:1048-1072`); choose one job (`:1074-1120`); prepare its state (`:1122-1138`); then loop over batches (`:1140-1664`), which covers stop checks, submission leases, provider receipts, the failure stop, checkpoints and completion.
- The loop builds job-state objects by hand in at least six places, at `:1109`, `:1254`, `:1484`, `:1515`, `:1593` and `:1635`.
- Smaller decisions are already separate and tested: `isDueAutoResume`, `detectStaleRun`, `runningTagConflict`, `getLane`, `detectFailureKillSwitch`, `persistOpState`, `boundProviderReceipt`.
- `apps/worker/src/operation-progress.ts:37` `mergeProgress` is 228 lines: one `case` per job, repeating the same "old number plus new number" expression dozens of times.
- There is no test file for `operation-progress.ts` itself. It is covered through `ai-tagging.test.ts`, `popsg-ai-tag.test.ts` and `operation-loop.test.ts`.
- Issue 1200 item 11 moved progress into this file and decided to keep its behavior and not to make a class per job.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

Rules were added to `tick()` after each incident, and the comments explain why. The rules are sound. The trouble is that they share about a dozen changing variables in one function, so none can be tested without setting up all of them.

In `mergeProgress` the repetition hides real differences: some lists keep the last 200 samples and some 100; some values add, some take the largest and some the latest; some treat zero as missing and some do not. A tidy-up that misses one of these changes a count or the automatic stop.

## 7. Approaches considered and rejected

- A class or plug-in per job: already rejected in issue 1200 item 11, and it would move the complexity rather than reduce it.
- Replacing the loop with a queue product: a far larger change with new running costs.
- Rewriting `mergeProgress` first and testing after: the differences above are easy to lose.
- Making all counters behave the same: it would change stored totals and the automatic stop.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Tests that record today's behavior are written before any move.
- The order of actions in `tick()` stays the same.
- Each new function takes what it needs and returns a result. It does not reach back into shared variables.
- In `mergeProgress`, simple counters become a table. Special rules, such as the exact rebuild counts, stay as code.
- The comments that explain past incidents move with their code.

**Open, for the implementer to decide:**

- File names for the new parts. Suggested: `operation-schedule.ts` for steps before the batch loop and `operation-run.ts` for the loop.

## 9. The plan

Steps 1 and 2 stand alone and can ship first. Each later step is its own pull request. Re-read the later steps before starting each one.

### Step 1. Record today's progress behavior

- **Where:** new `apps/worker/src/operation-progress.test.ts`
- **Change:** For every `case` in `mergeProgress` and for an unknown job, test: empty start, normal add, missing numbers, zero, a total supplied late, and sample lists one over their limit. Copy the expected values from the present function's output and check each against the code.
- **Behavior when done:** Any later difference fails a named test.
- **Depends on:** nothing
- **You'll know it worked when:** the tests pass on unchanged code, and a branch-coverage run shows every case reached
- **Who:** `helper-ok` — the cases and inputs are listed, and the code is not changed
- **Stop and ask the lead if:** a recorded result looks wrong; report it, do not fix it

### Step 2. Turn the simple counters into a table

- **Where:** `apps/worker/src/operation-progress.ts:37-265`
- **Change:** For each job, list its fields and how each combines: add, largest, latest, first total wins, or last N samples. Apply the table with one small function. Keep the exact rebuild counts, the rich-PDF rule and the parallel-tagging catch-up mark as named functions.
- **Behavior when done:** The rules for a job can be read in a few lines, and the results are identical.
- **Depends on:** step 1
- **You'll know it worked when:** the step 1 tests pass without being edited
- **Who:** `lead-only` — small differences decide the automatic stop

### Step 3. Record today's loop behavior

- **Where:** `apps/worker/src/operation-loop.test.ts`
- **Change:** Add a test for each stage in section 5 that lacks one. Check the exact sequence of saves and the state in each: stale run, refused save, resume at the limit, parallel tagging giving way and being refused, queue promotion with a conflict, held acknowledgement, old job without a cursor, automatic stop, failed batch, refused clear, outside stop and completion.
- **Behavior when done:** The order of saves is fixed by tests.
- **Depends on:** nothing; can run beside step 2
- **You'll know it worked when:** each named situation has a test that passes on unchanged code
- **Who:** `lead-only` — it must be certain which situations matter

### Step 4. Move the stages before the batch loop

- **Where:** `operation-loop.ts:903-1120` to `apps/worker/src/operation-schedule.ts`
- **Change:** Create `runMaintenance`, `loadOperations`, `markStaleRuns`, `resumeInterrupted`, `yieldParallelTagging`, `promoteQueued` and `chooseRun`. Each returns the updated job list or a clear "stop this round".
- **Behavior when done:** `tick()` reads as a list of named stages.
- **Depends on:** step 3
- **You'll know it worked when:** step 3 tests pass without being edited
- **Who:** `lead-only` — it reshapes logic that decides which paid job runs

### Step 5. Move the batch loop

- **Where:** `operation-loop.ts:1122-1664` to `apps/worker/src/operation-run.ts`
- **Change:** Create `runOperation(opKey, state)` with parts for the submission lease, applying a result, and finishing. Replace the hand-built state objects with `failedState`, `interruptedState`, `runningState` and `completedState`. Keep each one's exact fields.
- **Behavior when done:** No function in the two new files is over about 150 lines. Saves are identical.
- **Depends on:** step 4
- **You'll know it worked when:** step 3 tests, `provider-submission-recovery.test.ts`, `accepted-acknowledgement.test.ts`, `operation-lease.test.ts` and `terminal-stop-guard.test.ts` pass without being edited
- **Who:** `lead-only` — it protects against paying a provider twice

### Step 6. Prove it live

- **Where:** Settings, Operations page, and the worker's logs
- **Change:** After each deployment check that running jobs resume. After step 5, start one small job, stop it, resume it and let it finish. Compare one job's counts with the records it changed.
- **Behavior when done:** Jobs behave as before, and no provider job is sent twice.
- **Depends on:** each merged step
- **You'll know it worked when:** job name, start and end counts and log lines are on this issue
- **Who:** `lead-only` — it is a live-proof judgment and may use paid work

### Adversarial cases

N/A: the loop reads PopDAM's own saved state and its handlers' results, not outside input. The hostile cases that matter here (refused save, crash in the middle, expired lease) are the situations named in step 3.

## 10. Tests required

- New `operation-progress.test.ts` (step 1) and the situations listed in step 3.
- All existing worker tests: `npm run build --prefix apps/worker && npm test --prefix apps/worker`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Each worker deployment interrupts running jobs, which resume by themselves a limited number of times. Do not deploy several times during a long paid run; check the Operations page first.
- `tick()` keeps some receipts only in memory (`acceptedAcknowledgements`, `submissionLeaseTokens`, `preparedPayloads`). They must stay one shared copy, or a job could be sent twice.
- `erp-classify` saves with a stricter revision check than other jobs.
- A save that returns false means someone pressed Stop. The code after it must not save again.
- `src/test/operation-registry-sync.test.ts` reads the text of `operation-loop.ts`; update where it looks.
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

- [x] `tick()` is a short list of named stages.
- [x] Stored counts and saved states are unchanged for every job.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A lost in-memory receipt or a changed save order could stall or repeat paid work. Steps 1 and 3 exist to catch that.

**Rollback:** Revert the pull request. The saved state format does not change, so the previous worker can continue.

**Open questions:** None that block the work.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2058 (Divide the background worker's main loop into testable parts).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2, 3, 4, 5, 6. Hand these to your helper, in this order, once their dependencies are met: 1.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Every stage has a line range and every new function a name.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. The earlier decision in issue 1200 item 11 and the in-memory receipts are included.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
