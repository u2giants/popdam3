---
summary: "Issue 2188 plan, best-practices review rank 6 of 11. Make the worker and agents stop and crash cleanly. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2188, or changing the code its section 5 names
---

# Plan: Make the worker and agents stop and crash cleanly (issue 2188)

Issue: https://github.com/u2giants/popdam3/issues/2188

Handoff: [HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md](../../HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md) · Review report: [audit-2026-12-24-best-practices.md](../audit-2026-12-24-best-practices.md)

Impact rank: **6 of 11** in the best-practices review. Severity: **Medium**. The worker ignores a stop request until a long job gives up its turn, and the worker and bridge agent keep running after an error that leaves a program in an unknown state.

Written December 24, 2026 by Claude from the December 24, 2026 best-practices review. Plan only; nothing has been changed. Code references are to `main` at `4af2d58d9`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Prove the problem in tests | ✅ done | lead-only | [#2242](https://github.com/u2giants/popdam3/pull/2242): the old loop ran all 50 batches after a stop, and two workers did one 50-batch job twice |
| 2 | Stop between batches | ✅ done | lead-only | [#2242](https://github.com/u2giants/popdam3/pull/2242), live December 24, 2026, 9:10 PM EST |
| 3 | Give it time to stop | ✅ done | lead-only | [#2242](https://github.com/u2giants/popdam3/pull/2242): 600 seconds to finish and no overlap, both read back from Railway; the longest measured batch was 270 seconds |
| 4 | Close the overlap, if step 1 shows it is real | ✅ done | lead-only | [#2242](https://github.com/u2giants/popdam3/pull/2242): it was real. Saves check the revision, and a new worker waits for the old one to leave |
| 5 | Restart after an uncaught exception | ✅ done | lead-only | Worker [#2255](https://github.com/u2giants/popdam3/pull/2255) live December 25, 2026, 12:06 AM EST; Windows [#2256](https://github.com/u2giants/popdam3/pull/2256) live December 24, 10:13 PM EST; bridge 1.17.22 live December 26, 9:17 AM EST. The restart itself is proved by tests; no live program was crashed on purpose |
| 6 | Handle failures of background commands | ✅ done | helper-ok | [#2241](https://github.com/u2giants/popdam3/pull/2241): Windows live December 24, 8:22 PM EST; bridge live December 26, 9:17 AM EST, with 1.17.22 |
| 7 | Prove it live | ✅ done | lead-only | Worker handover with a job running proved December 25, 2026, 12:06 AM EST, on the issue. The Windows agent's one-day watch ended December 25, 10:23 PM EST, without a crash. The bridge's ended December 27, 9:17 AM EST: no crash or unplanned restart found; [evidence, and the short stretches it does not cover](https://github.com/u2giants/popdam3/issues/2188#issuecomment-8122773972) |

- [x] live proof

## 1. The goal

A release or a crash never leaves a background job half-done, done twice or silently stuck. A program that can no longer trust itself restarts and says why.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); a Windows render agent (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a review of this repository against current best practices, with a plan filed for each finding. The review compared how each program stops and crashes with Node's documentation.

## 4. Scope

**In:**

- The worker's stop handling and its Railway settings.
- What the worker, bridge agent and Windows agent do after an uncaught exception.
- Background commands in both agents that have no failure handler.

**NOT in this plan:**

- Running jobs side by side: [issue 2104](https://github.com/u2giants/popdam3/issues/2104). Its step 4 covers stopping with two jobs. This plan covers stopping with one, and should land first.
- Automatic tagging being stopped since December 17: [issue 2091](https://github.com/u2giants/popdam3/issues/2091).
- The bridge agent's self-updater, which must not be modified.

## 5. Current state of the code

- **Worker stop:** `apps/worker/src/index.ts:26-35` sets `running = false`. Only the outer loop reads it. `apps/worker/src/operation-run.ts:299` `runOperation` loops `while (run) run = await runBatch(run)` for up to 50 batches and never looks at it. The sleep between rounds cannot be cut short either.
- Progress is saved after every batch, so a stopped job continues from its last saved place.
- `.railway/railway.ts` sets no `drainingSeconds` or `overlapSeconds`. The installed `railway` package supports both. The restart policy is `ON_FAILURE` with at most 5 retries.
- **Worker crash:** `index.ts:39-50` logs both unhandled rejections and uncaught exceptions, then carries on.
- **Bridge crash:** `apps/bridge-agent/src/index.ts:1817-1824` does the same. Its container restarts by itself (`restart: unless-stopped` in the install bundle).
- **Windows crash:** two pairs of handlers with opposite messages. `apps/windows-agent/src/index.ts:799-806` logs "kept alive"; `:1511-1528` logs and exits with code 77. Both run, so the log says it stayed alive just before it restarts.
- **Background commands** use `.finally()` with no `.catch()`: bridge `commands/heartbeat-commands.ts:159,174,218,231,246`; Windows `commands/heartbeat-commands.ts:70,185,198`.
- Nothing for this plan is started.

## 6. Findings and root cause

- Node's documentation says: "It is not safe to resume normal operation after 'uncaughtException'."
- **The current behavior was a choice with a reason.** In June 2026 one rejected promise crashed the bridge agent in a loop for hours (`docs/incident-log.md`, "Bridge agent crash loop"). The rule written then says every background call in the check-in needs both `.catch()` and `.finally()`. The commands above do not follow it.
- A rejected promise is different from an uncaught exception. The worker abandons slow work on purpose, so late rejections are expected there and are safe to log.
- **Live logs:** on December 24 the worker restarted 11 times, each stopping within 5 seconds. Automatic tagging had been off for a week, so this says little about a busy worker. Railway keeps 7 days of logs, so the busy period could not be checked.
- The same logs show the new worker starting 3 to 12 seconds before the old one is told to stop. For that time two workers are alive.
- Two workers can pick the same job. `saveCheckpoint` compares revisions only for `erp-classify`; other jobs check only that the job is still marked running. Whether both could do one batch was not tested.
- Railway's default time between "stop" and "forced stop" is not stated in the pages read.

## 7. Approaches considered and rejected

- Removing the handlers so any rejection stops the program: repeats the June incident.
- Exiting the moment a stop arrives: loses the batch in progress, which may be paid work.
- A long drain time so a whole job can finish: jobs can run for hours, and nothing may wait more than 30 minutes.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- After a stop, the batch in progress finishes and is saved. No new batch starts. The job stays "running" and the next worker continues it.
- An unhandled rejection is logged and the program continues.
- An uncaught exception is logged, then the program exits and is restarted.
- Only one worker replica.

**Open, for the implementer to decide:**

- The drain time. Start at 120 seconds and check it against the longest batch in the logs.
- Whether the restart policy should become `ALWAYS`. With 5 retries, repeated crashes leave the worker down. The live check would report that within about 20 minutes.

## 9. The plan

### Step 1. Prove the problem in tests

- **Where:** new `apps/worker/src/shutdown.test.ts`, using the stand-ins in `operation-loop.test.ts`
- **Change:** Write three tests that fail today or answer an open question: a stop during batch 1 of a 50-batch job; a stop during the sleep; and two workers holding the same running job for one batch.
- **Behavior when done:** It is known whether a batch can be done twice during a release.
- **Depends on:** nothing
- **You'll know it worked when:** the first test shows batches 2 to 50 still running, and the third result is written on this issue
- **Who:** `lead-only` — the third result decides step 4

### Step 2. Stop between batches

- **Where:** new `apps/worker/src/shutdown.ts`; `index.ts`; `operation-run.ts` `runBatch`
- **Change:** `shutdown.ts` holds one `AbortController` and `isStopping()`. Check it where `stoppedByUser` is checked, before starting a batch. Let the stop cut the sleep short. Keep the final log and health flush.
- **Behavior when done:** The worker finishes one batch, saves and leaves.
- **Depends on:** step 1; agree turns with issue 2104, which edits the same files
- **You'll know it worked when:** the first two tests pass, and a test shows a new worker continuing at the saved place
- **Who:** `lead-only` — it changes the job loop

### Step 3. Give it time to stop

- **Where:** `.railway/railway.ts`, `tests/railway-config.test.mjs`, `docs/deployment.md`
- **Change:** Set `drainingSeconds: 120` and `overlapSeconds: 0`, and check both in the test. Railway marks one style of configuration file as deprecated; confirm this file is the current style before adding to it.
- **Behavior when done:** Railway waits for the batch to be saved before forcing a stop.
- **Depends on:** step 2
- **You'll know it worked when:** the live service shows both settings, and a release logs "shutdown signal received", a saved batch, then "shutdown complete"
- **Who:** `lead-only` — it is a production setting, and must follow the normal release path

### Step 4. Close the overlap, if step 1 shows it is real

- **Where:** `operation-run.ts` `saveCheckpoint`, `operation-schedule.ts` `chooseRun`
- **Change:** If two workers can do the same batch, use the revision comparison that `erp-classify` already uses for every job, so the second save is refused and that worker drops the job. If they cannot, record why and mark this step not needed.
- **Behavior when done:** Two workers alive for some seconds cannot both save the same work.
- **Depends on:** step 1
- **You'll know it worked when:** the third test passes
- **Who:** `lead-only` — it protects paid work

### Step 5. Restart after an uncaught exception

- **Where:** worker `index.ts:45-50`; bridge `index.ts:1822-1824`; Windows `index.ts:799-806` (remove both handlers there) and `:1511-1528` (keep)
- **Change:** Log the error, allow up to 5 seconds for logs and the last receipt to be written, then exit: code 1 for the worker and bridge, 77 for Windows as now. Leave the rejection handlers.
- **Behavior when done:** One clear log line, a clean restart, and one pair of handlers per program.
- **Depends on:** step 6 first for the agents, so an ordinary fault cannot become a restart loop
- **You'll know it worked when:** a child-process test per program throws outside any promise and sees the log line and the exit code; another rejects a promise and sees the program still running
- **Who:** `lead-only` — it changes how production programs fail

### Step 6. Handle failures of background commands

- **Where:** the eight lines in section 5
- **Change:** Add `.catch()` that logs the command name and the error, before `.finally()`. Where the command has a status in PopDAM, report it as failed.
- **Behavior when done:** A failed command is named in the log and does not look finished.
- **Depends on:** nothing
- **You'll know it worked when:** one test per command makes it fail and finds the named log line
- **Who:** `helper-ok` — eight named places and one pattern
- **Stop and ask the lead if:** a command has a status but no way to say "failed"

### Step 7. Prove it live

- **Where:** Railway worker logs, both agents
- **Change:** Release the worker while a small unpaid job is running. Confirm it stops within the drain time and the next worker continues without repeating or skipping. Watch both agents for one day after their releases.
- **Behavior when done:** As described in section 1.
- **Depends on:** steps 2 to 6 deployed
- **You'll know it worked when:** the log lines, with times in EST, and the job's counts are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A for outside input: this handles signals and faults, not data. The hostile situations are timing ones, and each has a test: a stop during the first batch, during a sleep and during a save (step 2), two workers on one job (step 1), an exception while a paid batch is being recorded (step 5), and a stop signal sent twice (step 2).

## 10. Tests required

- `shutdown.test.ts`, the child-process tests in step 5, one test per command in step 6. The worker, bridge and Windows suites stay green.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Receipts for paid work are held in the worker's memory until saved (`holdsAcceptedAcknowledgement`). Exiting on an exception must try to save them first. A normal release already carries the same risk today.
- Worker tests set variables in Unix style. Run them from Git Bash, not PowerShell.
- `docs/incident-log.md` holds the reason for the current handlers. Update that entry's rule when the behavior changes.
- The bridge ships only with a version bump. The Windows agent updates itself after a merge.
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

- [x] A stop during a long job ends within the drain time with the batch saved.
- [x] An uncaught exception restarts each program; a rejection does not.
- [x] Every background command logs its failure by name.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A fault that happens at every start would now restart the program repeatedly where it used to limp on. Step 6 and the live check cover this.

**Rollback:** Revert that program's pull request. The Railway settings can be reverted separately.

**Open questions:** Whether two workers can do one batch twice (step 1), and the longest batch time (step 3).

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2188 (Make the worker and agents stop and crash cleanly).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 3, 4, 5, 7. Hand these to your helper, in this order, once their dependencies are met: 6.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. "Depends on" lines and section 4 name the other issues involved.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. Section 6 says what comes from reading the code and what the live logs could not show.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
