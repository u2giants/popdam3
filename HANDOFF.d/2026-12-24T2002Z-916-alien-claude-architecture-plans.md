---
issue: 2104
status: OPEN
owner: claude/db593558
---

# Architecture review: eight improvement plans, none started

The review is complete. Every finding has an issue and a plan. No fix has been written.

## 0. Business decisions only the owner can make

None.

## 1. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. It has a React website (https://dam.designflow.app), Supabase edge functions on a database shared with other POP applications, a Railway worker, a bridge agent on the office file server, Windows render agents and a desktop helper.

## 2. What we set out to do, and why

On December 24, 2026 the owner asked for an architecture review (structure, separation, coupling, dependency direction, scaling, missing or excess abstractions, fit with the business), with a plan for each finding filed as a GitHub issue. The report is [docs/audit-2026-12-24-architecture.md](https://github.com/u2giants/popdam3/blob/main/docs/audit-2026-12-24-architecture.md).

## 3. Current state

| # | Severity | Issue | Plan |
|---|---|---|---|
| 1 | High | [Let independent background jobs run side by side](https://github.com/u2giants/popdam3/issues/2104) | [plan](../docs/plans/issue-2104-parallel-jobs.md) |
| 2 | Medium | [Define each background job in one place, and repair the dead button](https://github.com/u2giants/popdam3/issues/2105) | [plan](../docs/plans/issue-2105-job-definitions.md) |
| 3 | Medium | [Republish the website when a shared rule changes](https://github.com/u2giants/popdam3/issues/2106) | [plan](../docs/plans/issue-2106-site-republish.md) |
| 4 | Medium | [Give the agents their work through one safe request list](https://github.com/u2giants/popdam3/issues/2107) | [plan](../docs/plans/issue-2107-agent-requests.md) |
| 5 | Medium | [Write the messages between server and agents once](https://github.com/u2giants/popdam3/issues/2108) | [plan](../docs/plans/issue-2108-agent-contract.md) |
| 6 | Medium | [Check database calls against the real database](https://github.com/u2giants/popdam3/issues/2109) | [plan](../docs/plans/issue-2109-typed-database.md) |
| 7 | Low | [Correct the guides and one screen](https://github.com/u2giants/popdam3/issues/2110) | [plan](../docs/plans/issue-2110-stale-design-docs.md) |
| 8 | Low | [Retire the unused agent mode and dead screen](https://github.com/u2giants/popdam3/issues/2111) | [plan](../docs/plans/issue-2111-retire-unused-agent-mode.md) |

All plans are at step 1. Code references are to `main` at `39dda186c`. Checked again on December 24, 2026 at 5:30 PM EST: every file the plans name still exists, except new files a plan creates and one website file that has since been deleted. Issue 2058 moved the worker's main loop into smaller files (section 5).

## 4. What did not work

- The Supabase connection was down during the review, so no production data was read.
- Worker tests cannot be run from PowerShell; their script sets variables in Unix style. Use Git Bash.
- A text search for shared imports misses imports of imports. Building the website's file list gave the right answer.

## 5. Root causes and key findings

- Turns are counted in batches, the next job is chosen by last save, and a job not saved for 10 minutes is called dead. Together these starve a waiting job (issue 2104).
- Work and rules pass between programs through hand-kept copies and settings rows (issues 2105 to 2108).
- The job lanes have never been tested by two jobs truly overlapping.
- When PopSG joined PopDAM's database, its old connection screen and agent mode were left behind (issue 2111).
- Issue 2058 moved code that issues 2104 and 2105 name in `operation-loop.ts`. Under `apps/worker/src/`, the stale pass, lanes, automatic resume and the choice of next job are now in `operation-schedule.ts`; the batch loop and its end-of-batch check are in `operation-run.ts`; `dispatch` is in `operation-dispatch.ts`. `operation-loop.ts` keeps only `tick`.

## 6. Exact next steps

On December 24, 2026 the owner asked for a new session "to act as coordinator and have individual nested opus 5.6 low subsessions fix each". One nested session owns one issue from step 1 to live proof. The coordinator writes no fix itself. Run at most four at once.

| Issue | May start | Why |
|---|---|---|
| [2104](https://github.com/u2giants/popdam3/issues/2104) | at once | fixes the one serious fault. The issue 2058 code it waits for is merged |
| [2106](https://github.com/u2giants/popdam3/issues/2106) | at once | one publishing list and its test |
| [2109](https://github.com/u2giants/popdam3/issues/2109) steps 1 to 3 | at once | website part; issue 2059 is done |
| [2110](https://github.com/u2giants/popdam3/issues/2110) | at once | guides, one screen and one test |
| [2105](https://github.com/u2giants/popdam3/issues/2105) steps 1 and 2 | after 2104 step 2 is merged | same worker files |
| [2105](https://github.com/u2giants/popdam3/issues/2105) steps 3 to 7 | after 2104 step 4 is merged | same worker files |
| [2111](https://github.com/u2giants/popdam3/issues/2111) | when a place is free; step 2 takes turns with 2062 | step 1 only looks at the machines; step 2 edits a Settings screen |
| [2107](https://github.com/u2giants/popdam3/issues/2107) steps 1 to 3 | when a place is free | step 2 is made in `popcre/shared-db` |
| [2108](https://github.com/u2giants/popdam3/issues/2108) steps 1 and 2 | when a place is free | no running code |
| [2109](https://github.com/u2giants/popdam3/issues/2109) step 4 | after 2104 and 2105 are merged | same worker files |
| [2107](https://github.com/u2giants/popdam3/issues/2107) step 4 onward, [2108](https://github.com/u2giants/popdam3/issues/2108) step 3 onward | after 2057, or by agreed turns with it | same server file |
| [2109](https://github.com/u2giants/popdam3/issues/2109) step 5 | after 2055 | same server files |

Rules for the coordinator:

1. A second coordinator, the chat "2. Code Quality & Maintainability FIX - PopDAM", runs issues 2054 to 2062 from [its own handoff](2026-12-24T1751Z-916-alien-claude-maintainability-plans.md). Security issues 2032 to 2042 are run by other sessions from [theirs](2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md). Do not start or edit those issues. Issues 2053, 2056 and 2059 are closed. Issue 2058 has only its live job test left.
2. Only one session at a time, across all coordinators, edits `supabase/functions/agent-api/index.ts`, `supabase/functions/admin-api/index.ts`, `_shared/admin-handlers/agent-handlers.ts` or `.github/workflows/ci.yml`. Turns are agreed in comments on [2053](https://github.com/u2giants/popdam3/issues/2053), which is still used for this although it is closed. Read the latest comments there, post before merging and post when the deployment finishes.
3. Merges under `supabase/functions/` deploy at once. Merge one at a time and check the agents after each.
4. Each worker merge interrupts running jobs. Check that no long or paid job is running first.
5. Close an issue only when section 13 of its plan is met, with live proof on the issue. Keep the STATUS table in the plan file and the issue the same.
6. Keep one progress comment on [2104](https://github.com/u2giants/popdam3/issues/2104), edited in place.

Finished when all eight issues are closed with live proof. Then delete this file.

## 7. Constraints and gotchas

- Use a branch and pull request; never push to `main`. Database structure changes start in `popcre/shared-db`.
- One worker process only. Receipts for paid work are held in its memory.
- Each worker merge interrupts running jobs. Check the Operations page first.
- Installed agents update separately from the server. Never remove a field one of them reads.
- New checks are advisory (owner ruling, October 30, 2026).
- The repository is public: no secret values, staff names, licensed names, SKUs or file-server paths.

## 8. Access and environment

- GitHub: `gh` is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Secrets are in the 1Password vault `vibe_coding`. Never print a value.

## 9. Open questions and risks

- How often jobs were wrongly given up in production. Issue 2104 step 3 counts it.
- Live proof for issues 2104, 2105, 2107 and 2111 starts jobs or changes settings in production. The owner has not been asked about this yet. The session on issue 2058 stopped at the same point and asked.
- Whether the Windows machine or the second file server uses the old agent mode. Issue 2111 step 1 answers it.
- Two jobs truly overlapping may show a missing conflict rule or raise database load (issue 804).
- Line numbers will drift. Find the named function first.
