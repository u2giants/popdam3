---
issue: 2053
status: OPEN
owner: claude/660442c2
---

# Maintainability review: ten improvement plans, none started

The review is complete. Every finding has an issue and a plan. No fix has been written.

## 0. Business decisions only the owner can make

None needed to start. One is optional and holds nothing up: whether every program should ignore folders named `TEMP`, `__OLD`, `_old`, `sample` and `recovered` ([issue 2061](https://github.com/u2giants/popdam3/issues/2061), section 13).

## 1. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. It has a React website (https://dam.designflow.app), Supabase edge functions on a database shared with other POP applications, a Railway worker, a bridge agent on the office file server, Windows render agents and a desktop helper.

## 2. What we set out to do, and why

On December 24, 2026 the owner asked for a principal-engineer review of long-term maintainability, with a plan for each finding filed as a GitHub issue. The report is [docs/audit-2026-12-24-maintainability.md](https://github.com/u2giants/popdam3/blob/main/docs/audit-2026-12-24-maintainability.md).

## 3. Current state

| # | Severity | Issue | Plan |
|---|---|---|---|
| 1 | High | [Stop agent status updates from erasing settings and commands](https://github.com/u2giants/popdam3/issues/2053) | [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2053-agent-status-record.md) |
| 2 | High | [Report database failures instead of treating them as "nothing found"](https://github.com/u2giants/popdam3/issues/2054) | [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2054-db-errors.md) |
| 3 | Medium | [Type-check the server functions before they deploy](https://github.com/u2giants/popdam3/issues/2055) | [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2055-edge-typecheck.md) |
| 4 | Medium | [Run the tests that exist but never run](https://github.com/u2giants/popdam3/issues/2056) | [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2056-orphan-tests.md) |
| 5 | Medium | [Split the agent and admin services by feature](https://github.com/u2giants/popdam3/issues/2057) | [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2057-agent-api-split.md) |
| 6 | Medium | [Divide the background worker's main loop into testable parts](https://github.com/u2giants/popdam3/issues/2058) | [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2058-worker-loop.md) |
| 7 | Medium | [Turn on the web app's safety checks and remove unused code](https://github.com/u2giants/popdam3/issues/2059) | [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2059-web-safety.md) |
| 8 | Medium | [Break up the three largest screens](https://github.com/u2giants/popdam3/issues/2060) | [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2060-big-screens.md) |
| 9 | Medium | [Keep one copy of each shared rule](https://github.com/u2giants/popdam3/issues/2061) | [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2061-shared-rules.md) |
| 10 | Low | [Share the repeated logic behind the Settings job screens](https://github.com/u2giants/popdam3/issues/2062) | [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2062-settings-hooks.md) |

All plans are at step 1. Code references are to `main` at `d09e8137`.

## 4. What did not work

- Installing the desktop helper's packages failed on the review computer, so its type check is unknown.
- Several Python tests failed on Windows only because of Unix file permissions. They pass on Linux.
- Counting unused files by import alone gave false results. The files that only look dead are named in the plan.

## 5. Root causes and key findings

- Whole-record writes are the root of the agent status fault (issue 2053).
- The database client reports errors without stopping, and nothing objects when they are dropped (issue 2054).
- Checks exist for some programs and not others (issues 2055, 2056 and 2059).
- Large files grew because each new feature was added where the state or router already was.

## 6. Exact next steps

The owner asked on December 24, 2026 for a new session to act as coordinator and "have individual nested subsessions fix each". One nested session owns one issue from step 1 to live proof. The coordinator writes no fix itself.

Start a session as soon as the sessions it waits for have merged and proved the work named here. Run at most four at once.

| Issue | May start | Why |
|---|---|---|
| [2053](https://github.com/u2giants/popdam3/issues/2053) | at once | server functions; stops stored settings from being erased |
| [2056](https://github.com/u2giants/popdam3/issues/2056) | at once | tests and `ci.yml` only |
| [2058](https://github.com/u2giants/popdam3/issues/2058) | at once | nobody else edits the worker's main loop |
| [2059](https://github.com/u2giants/popdam3/issues/2059) | at once | small web edits in many files, so it goes before other web work |
| [2054](https://github.com/u2giants/popdam3/issues/2054) | after 2053 | same server files |
| [2062](https://github.com/u2giants/popdam3/issues/2062) | after 2059 | same Settings screens |
| [2060](https://github.com/u2giants/popdam3/issues/2060) | after 2059 | same large screens |
| [2055](https://github.com/u2giants/popdam3/issues/2055) | after 2054 steps 1 and 2 | same server files |
| [2061](https://github.com/u2giants/popdam3/issues/2061) | after 2054 steps 1 and 2 | same agent handler file |
| [2057](https://github.com/u2giants/popdam3/issues/2057) | after 2055 and 2061 | moves the code the others edit, so it goes last |

Rules for the coordinator:

1. Only one session at a time edits `supabase/functions/agent-api/index.ts`, `supabase/functions/admin-api/index.ts` or `_shared/admin-handlers/agent-handlers.ts`. Step 3 of issue 2054 (the file-by-file sweep) must not touch a file another session holds.
2. Only one session at a time edits `.github/workflows/ci.yml`. Issues 2054, 2055, 2056 and 2061 all need it. Open pull request 1850 also changes it.
3. The security issues 2032 to 2041 have their own plans and are not part of this job. Issues 2032, 2033, 2035 and 2041 edit the same two server files. Before each server-file session starts, check whether one is being worked on and take turns.
4. Open pull request 842 changes `agent-api/index.ts`. Check its state before starting 2053.
5. Merges under `supabase/functions/` deploy at once. Merge one at a time and check the agents after each.
6. Before a worker merge, check that no long paid job is running.
7. Close an issue only when section 13 of its plan is met, with live proof on the issue. Keep the STATUS table in the plan file and the issue the same.
8. Keep one progress comment on issue 2053, edited in place.

Finished when all ten issues are closed with live proof. Then delete this file.

## 7. Constraints and gotchas

- Use a branch and pull request; never push to `main`. Database structure changes start in `popcre/shared-db`.
- New checks are advisory (owner ruling, October 30, 2026).
- Several tests read source files as text and break when code moves. Each plan names its own.
- The repository is public: no secret values, staff names, licensed names, SKUs or file-server paths.

## 8. Access and environment

- GitHub: `gh` is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Secrets are in the 1Password vault `vibe_coding`. Never print a value.

## 9. Open questions and risks

- How often database reads fail today. The logs do not show it.
- Whether the shared admin portal has replaced three files used only by tests (issue 2059, step 4).
- Line numbers will drift. Find the named function first.
