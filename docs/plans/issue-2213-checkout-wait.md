---
summary: "Issue 2213 plan, performance review rank 17 of 17. Remove the six-second wait when checking out a file that is already on the computer. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2213, or changing how the desktop helper waits for SeaDrive files
---

# Plan: Remove the six-second wait when checking out a file that is already on the computer (issue 2213)

Issue: https://github.com/u2giants/popdam3/issues/2213

Handoff: [HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md](../../HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md) · Review report: [audit-2026-12-24-performance.md](../audit-2026-12-24-performance.md)

Impact rank: **17 of 17** in the performance review. Severity: **Low**. Every checkout through SeaDrive waits at least six seconds, even when the file is already there. Checkouts are rare today.

Written December 24, 2026 by Claude from the December 24, 2026 performance review. Plan only; nothing has been changed. Code references are to `main` at `7be17764f`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | See how SeaDrive behaves | ✅ done (December 25, 2026) | lead-only | [Measurements](https://github.com/u2giants/popdam3/issues/2213#issuecomment-8070129694): the size is full before the download starts, so it proves nothing |
| 2 | Check space on disk first | ✅ released (December 25, 2026) | helper-ok | Helper 1.4.32, [PR 2507](https://github.com/u2giants/popdam3/pull/2507); [release proof](https://github.com/u2giants/popdam3/issues/2213#issuecomment-8071967388). Replaced the same day by 1.4.33 (#2187), which contains it. Out for [Windows and Mac](https://github.com/u2giants/popdam3/issues/2213#issuecomment-8072698418); Mac behaviour is unchanged |
| 3 | Check one real checkout | ⬜ open | lead-only | [Starting states verified on Windows](https://github.com/u2giants/popdam3/issues/2213#issuecomment-8127354605). Resume from the signed-in desktop on AL8960OFC using the [handoff](../../HANDOFF.d/2026-12-27T1825Z-edge-dev4-codex-checkout-proof-blocked.md). |

- [ ] live proof

## 1. The goal

Checking out a file that is already on the computer feels immediate. A file still being downloaded is still waited for.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`), which scans the files; Windows render agents (`apps/windows-agent/`), which make pictures of them; a desktop helper (`apps/popdam-helper/`); and two Python embedding services. Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a performance review of this repository, with a plan filed for each finding. The review read the code and compared it with ten days of production database statistics and one day of server logs, read-only. Reading the helper's checkout path showed a fixed pause between checks.

## 4. Scope

**In:**

- `ensureHydrated` in `apps/popdam-helper/src/main/seafileAdapter.ts:389`.

**NOT in this plan:**

- Checkouts through Synology, and choosing between the two.
- How SeaDrive downloads files.

## 5. Current state of the code

- `ensureHydrated` reads the file's size, waits 3 seconds, and repeats until the size was the same for three readings in a row. That is two waits, so six seconds, even for a file that is complete. Its comment promises two readings.
- It gives up after 60 readings, about three minutes. While a file is not local it reads one byte to make SeaDrive fetch it.
- It is called from `checkoutManager.ts` (about line 246) before the file is copied.
- There is no test for it.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

The delay follows directly from the code: `stable >= 2` with `intervalMs = 3000`. Only one checkout record from the last 14 days exists, so few people meet it now. It matters if checkouts grow. Step 1 has since measured how SeaDrive reports a file it is still downloading (section 8).

## 7. Approaches considered and rejected

- Removing the check when the file looks local: a half-downloaded file could be checked out and later saved over the good one.
- One long wait and one reading: no faster and less safe.

## 8. Design decisions

**Replaced on December 25, 2026.** The first design read the size quickly, every 250 ms. [Step 1](https://github.com/u2giants/popdam3/issues/2213#issuecomment-8070129694) showed that this is unsafe. On a Windows computer with SeaDrive 3.0.28:

- A file of 446,614,502 bytes showed its full size in all 212 readings, while its space on disk grew from nothing. Equal sizes prove nothing at any interval.
- The first one-byte read did not return until the whole file had arrived: 73.2 seconds for 520,400,671 bytes. Space on disk reached the full size at that same reading, and never before the file was complete.
- A copy started 6 seconds into that download waited for the rest and was identical to the source.

**Locked (December 25, 2026, agreed with the coordinator of this group of plans):**

- On Windows, a file with a size above zero and all of it on disk is ready at once, without a read.
- Otherwise the first read is done as before and the disk is checked again, then at each later reading.
- Whatever the check cannot confirm is handled as before: three equal readings 3 seconds apart, the same errors, the same limit. This covers small or compressed files, whose space on disk can be below their size, and a disk figure that cannot be read.
- A Mac keeps the former behaviour exactly, because it was not measured.
- The limit is not made stricter. The first read has no limit today, and a strict three minutes would fail large files that download correctly.
- The copy step is not changed. It waits for the whole file, and that is what protects a checkout.

**Open, for the implementer to decide:** none.

## 9. The plan

One pull request and one helper release. Re-read the later steps before starting each one.

### Step 1. See how SeaDrive behaves

- **Where:** a computer with SeaDrive and the helper
- **Change:** Pick one file already on the computer and one large file that is not. Write down the state and size every 250 ms from opening until complete.
- **Behavior when done:** It is known whether a file in progress can show the same size three times in 500 ms.
- **Depends on:** nothing
- **You'll know it worked when:** both lists of times and sizes, without file names, are on this issue
- **Who:** `lead-only` — it decides whether quick readings are safe

### Step 2. Check space on disk first

- **Where:** `ensureHydrated` in `seafileAdapter.ts`; a new `seafileAdapter.hydration.vitest.ts`; the version in `package.json`, `package-lock.json` and `src/shared/constants.ts`
- **Change:** The design in section 8. Correct the comments.
- **Behavior when done:** On Windows, a complete file is ready at once, and a file that had to be downloaded is ready when its download ends.
- **Depends on:** step 1
- **You'll know it worked when:** tests with fake timers: complete file ready at once with no read; partly downloaded file not ready; file complete after the first read; small or compressed file, unreadable disk figure and Mac take the former path; empty file is nudged again; a file that disappears and a file that never finishes give the present errors
- **Who:** `helper-ok` — the design and cases are given
- **Stop and ask the lead if:** the code does not fit the design

### Step 3. Check one real checkout

- **Where:** the released helper
- **Change:** Check out and check in one test file that is local, and one that is not. Record the seconds.
- **Behavior when done:** The local one is about six seconds faster.
- **Depends on:** step 2
- **You'll know it worked when:** both times are on this issue and both files are intact after check-in
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| Input | Hostile or odd case | Test |
|---|---|---|
| File size from SeaDrive | full before the content has arrived | step 1 on a real file, and the partly downloaded case |
| File | disappears while waiting | step 2: unavailable case |
| File | zero bytes | step 2: empty-file case |

## 10. Tests required

- The cases in step 2, and the helper's existing suite.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- The helper's version is written in `package.json`, `package-lock.json` and `src/shared/constants.ts`. Change all three.
- A wrong "ready" is worse than a slow one: the copy is what the designer edits.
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

- [ ] A local file is checked out in about a second and a remote one is still complete.
- [ ] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** Copying an incomplete file. Step 1 is the control.

**Rollback:** Release a version with the former interval.

**Open questions:** How a Mac reports a file SeaDrive has not finished downloading.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2213 (Remove the six-second wait when checking out a file that is already on the computer).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 3. Hand these to your helper, in this order, once their dependencies are met: 2.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names the place, the change and a gate for every step and says what must land first, and section 12 covers access.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and marks what was estimated or not checked, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
