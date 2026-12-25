---
summary: "Issue 2062 plan, maintainability review rank 10 of 10. Share the repeated logic behind the Settings job screens. Read its STATUS first."
kind: plan
status: done
read-when: Asking why the Settings job screens share two hooks, or how issue 2062 was proved
---

# Plan: Share the repeated logic behind the Settings job screens (issue 2062)

Issue: https://github.com/u2giants/popdam3/issues/2062

Handoff: [HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md](../../HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md) · Review report: [audit-2026-12-24-maintainability.md](../audit-2026-12-24-maintainability.md)

Impact rank: **10 of 10** in the maintainability review. Severity: **Low**. Two screens hold the same 70 lines, and both start a job when the check for a conflicting job fails.

Written December 24, 2026 by Claude from the December 24, 2026 maintainability review. Finished December 25, 2026; section 5 describes the code before the work. Code references are to `main` at `d09e8137`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Write the job start hook | ✅ done | lead-only | [#2271](https://github.com/u2giants/popdam3/pull/2271), live in `ddf53a39`; [live check](https://github.com/u2giants/popdam3/issues/2062#issuecomment-8053624047) |
| 2 | Use it on both screens | ✅ done | helper-ok | same pull request and live check, which also lists the other screens that start jobs |
| 3 | Write the scan status hook | ✅ done | lead-only | [#2306](https://github.com/u2giants/popdam3/pull/2306), live in `40b4ac52`; [live check](https://github.com/u2giants/popdam3/issues/2062#issuecomment-8058390082) |
| 4 | Use it on both hygiene screens | ✅ done | helper-ok | #2306, and [#2403](https://github.com/u2giants/popdam3/pull/2403) so the scan panel follows the same rule |
| 5 | Prove it live | ✅ done | lead-only | [Final live check](https://github.com/u2giants/popdam3/issues/2062#issuecomment-8060054307) on `e232f447`, December 25, 2026, 2:47 AM EST; it names what stays unproved |

- [x] live proof

## 1. The goal

Starting a job from any Settings screen follows the same rules. If PopDAM cannot tell whether another job is running, it says so rather than starting anyway.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a principal-engineer review of this repository's long-term maintainability, with a plan filed for each finding. Repetition is low overall: 1.8% of lines. This is the largest repeated block that also contains a fault. The fault was found by reading; it was not triggered on purpose.

## 4. Scope

**In:**

- The job start check and queue display on the AI Tagging and Operations screens.
- The scan status logic on the File Hygiene and TIFF Hygiene screens.

**NOT in this plan:**

- How the worker decides which jobs may run together.
- Merging the two hygiene screens.
- The desktop helper's repeated panels and the agents' PDF code (issue 708).
- Visual changes.

## 5. Current state of the code

- `src/components/settings/AiTaggingTab.tsx:21-93` and `src/components/settings/OperationsTab.tsx:13-85` are the same line for line, apart from the function's opening and the start of the page markup.
- The block holds `requestOp`, which reads running jobs and looks for a conflict, and a five-second refresh of the queued list.
- In both, `catch { startFn(); }` starts the job when reading the running jobs fails.
- The conflict tables are already shared: `getLane`, `OP_CONFLICTS` and `OP_NAMES` in `src/components/settings/diagnostics/types.ts`.
- `FileHygieneTab.tsx:108-143` and `TiffHygieneTab.tsx:144-189` repeat the logic that follows an agent scan. TIFF also treats a scan claimed more than 10 minutes ago as stale. File Hygiene does not, so after an agent crash it keeps showing "scanning" and keeps asking the server.
- None of the four screens has a test.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

The Operations screen was made by copying the AI Tagging screen, so the fault was copied too. The empty `catch` treats "could not check" as "no conflict".

The worker has its own conflict rules, so the likely effect is a job that starts at an unexpected time or waits, rather than damaged data. That effect was not tested.

The hygiene screens drifted apart: a fix for crashed scans reached one and not the other.

## 7. Approaches considered and rejected

- One general "job screen" component: the four screens show different things.
- Moving the check to the server in this plan: worthwhile later, but it changes the rules for every caller.
- Retrying the check without telling the user: they would click again and start two.
- Copying the stale check into File Hygiene: that adds a third copy of the same logic.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- If the check fails, no job starts. The user sees "Could not check for running jobs. Nothing was started. Please try again."
- Shared logic is two hooks. The screens keep their own layout.
- File Hygiene gets the same 10-minute stale rule as TIFF Hygiene.
- The screen refreshes every five seconds, as now.

**Open, for the implementer to decide:**

- Whether other screens that start jobs should use the first hook. List them in step 2 and move only those with the same rules.

## 9. The plan

### Step 1. Write the job start hook

- **Where:** new `src/components/settings/diagnostics/useOperationLauncher.ts` and its test
- **Change:** Move the shared block into `useOperationLauncher()`, which returns `requestOp`, `conflictState`, `setConflictState`, `queuedItems`, `showQueue` and `setShowQueue`. Replace the `catch` with the error message from section 8.
- **Behavior when done:** One place decides whether a job may start from Settings.
- **Depends on:** nothing
- **You'll know it worked when:** the first five tests in section 10 pass
- **Who:** `lead-only` — it changes what happens when the check fails

### Step 2. Use it on both screens

- **Where:** `AiTaggingTab.tsx`, `OperationsTab.tsx`
- **Change:** Replace the repeated block with the hook. Search `src/` for other uses of `getLane(` and `OP_CONFLICTS` and list them on this issue.
- **Behavior when done:** Both screens look and work the same, except for the failed check.
- **Depends on:** step 1
- **You'll know it worked when:** neither file contains `BULK_OPERATIONS`, and lint, type check and tests pass
- **Who:** `helper-ok` — it is a direct replacement
- **Stop and ask the lead if:** the screens turn out to need different behavior

### Step 3. Write the scan status hook

- **Where:** new `src/components/settings/useAgentScanStatus.ts` and its test
- **Change:** Input: the setting name, a function that refreshes results, and the stale limit. Output: `isScanning`, `isStale`, `status`, `error`, the raw value and `markStarted()`. Build it from the TIFF version, which is the fuller one.
- **Behavior when done:** One place knows when an agent scan is waiting, running, stale or finished.
- **Depends on:** nothing; can run beside step 1
- **You'll know it worked when:** the last five tests in section 10 pass
- **Who:** `lead-only` — the order of state changes is easy to get wrong

### Step 4. Use it on both hygiene screens

- **Where:** `FileHygieneTab.tsx:108-143`, `TiffHygieneTab.tsx:144-189`
- **Change:** Replace the repeated block. Leave TIFF's own job refresh (`:284`), row selection and delete actions alone.
- **Behavior when done:** A crashed scan is shown as stale on both screens, and a new one can be started.
- **Depends on:** step 3
- **You'll know it worked when:** neither file creates its own scan timer, and tests pass
- **Who:** `helper-ok` — the lines and the replacement are named
- **Stop and ask the lead if:** a screen needs a status the hook does not return

### Step 5. Prove it live

- **Where:** https://dam.designflow.app, Settings
- **Change:** As an administrator, open all four screens. Start one small job and one hygiene scan and watch them finish. In the browser's developer tools, block the settings request once and press Start.
- **Behavior when done:** The blocked start shows the message and nothing starts.
- **Depends on:** steps 2 and 4 deployed
- **You'll know it worked when:** screenshots of the four screens and the message are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A: these screens show and start PopDAM's own jobs and take no outside input. A failed or empty server answer is the hostile case that matters, and section 10 covers it.

## 10. Tests required

- `useOperationLauncher`: `starts when nothing conflicts`, `asks when the same lane is busy`, `asks when a conflicting lane is queued`, `does not start when the check fails`, `sorts queued jobs by position`.
- `useAgentScanStatus`: `scanning while pending or claimed`, `stale thirty minutes after a claim`, `recovers by itself when a quiet scan reports again`, `refreshes once when the scan ends`, `stops asking after the screen closes`, `clears the local mark when the server reports an end`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- The setting can arrive as `{ value: ... }` or as the plain value. Keep both forms.
- A scan's local "started" mark must clear when the server reports an end, or the screen asks forever. Comments in both files explain this.
- **Changed while building:** a scan is stale after 30 minutes without a report, not 10, and the later of `claimed_at` and `updated_at` counts. Agents report by files found; a healthy live scan was silent for 12 min 39 s on December 24, 2026.
- `isStale` depends on the clock. It must update while the screen is open, not only when data changes.
- `src/test/operation-registry-sync.test.ts` compares the list of jobs in the web app and the worker.
- Load the `modern-web-guidance` skill before editing screens.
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

- [x] Each piece of logic exists once and has tests.
- [x] A failed check never starts a job.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A user who relied on starting a job during a server problem now sees a message instead. That is intended.

**Rollback:** Revert the pull request. No stored data changes.

**Open questions:** none. The live check of step 2 lists the other screens that start jobs.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2062 (Share the repeated logic behind the Settings job screens).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 3, 5. Hand these to your helper, in this order, once their dependencies are met: 2, 4.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Both repeated blocks have line ranges, and every test is named.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. It says which effect was not tested, and why the hygiene screens are not merged.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
