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

All plans are at step 1. Code references are to `main` at `39dda186c`.

## 4. What did not work

- The Supabase connection was down during the review, so no production data was read.
- Worker tests cannot be run from PowerShell; their script sets variables in Unix style. Use Git Bash.
- A text search for shared imports misses imports of imports. Building the website's file list gave the right answer.

## 5. Root causes and key findings

- Turns are counted in batches, the next job is chosen by last save, and a job not saved for 10 minutes is called dead. Together these starve a waiting job (issue 2104).
- Work and rules pass between programs through hand-kept copies and settings rows (issues 2105 to 2108).
- The job lanes have never been tested by two jobs truly overlapping.
- When PopSG joined PopDAM's database, its old connection screen and agent mode were left behind (issue 2111).

## 6. Exact next steps

One session owns one issue from step 1 to live proof.

| Issue | May start | Why |
|---|---|---|
| [2106](https://github.com/u2giants/popdam3/issues/2106) | at once | one publishing list and its test |
| [2110](https://github.com/u2giants/popdam3/issues/2110) | at once | guides and one screen |
| [2111](https://github.com/u2giants/popdam3/issues/2111) step 1 | at once | read-only look at the machines |
| [2104](https://github.com/u2giants/popdam3/issues/2104) steps 1 to 3 | first of the worker jobs; agree turns with the session on 2058 | fixes the proven fault, small change in the same file |
| [2105](https://github.com/u2giants/popdam3/issues/2105) steps 1 and 2 | after 2104 step 2 | same file |
| [2104](https://github.com/u2giants/popdam3/issues/2104) steps 4 to 6, then [2105](https://github.com/u2giants/popdam3/issues/2105) steps 3 to 7 | after 2058 | they build on its new files |
| [2111](https://github.com/u2giants/popdam3/issues/2111) step 2 | after 2059, taking turns with 2062 | same Settings screens |
| [2109](https://github.com/u2giants/popdam3/issues/2109) | steps 1 and 2 at once; step 3 after 2059; step 4 after 2058; step 5 after 2055 | same files |
| [2107](https://github.com/u2giants/popdam3/issues/2107) | steps 1 to 3 at once; step 4 after 2053, taking turns with 2057 | same check-in function |
| [2108](https://github.com/u2giants/popdam3/issues/2108) | steps 1 and 2 at once; step 3 after 2057 | same server file |

Issues 2053 to 2062 have [their own handoff](2026-12-24T1751Z-916-alien-claude-maintainability-plans.md), and the security issues 2032 to 2042 have theirs. Its rules on who may edit `agent-api/index.ts`, `admin-api/index.ts`, `agent-handlers.ts` and `ci.yml` apply here too. On December 24, 2026 sessions were working on 2053, 2056, 2058 and 2059. Check their state first.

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
- Whether the Windows machine or the second file server uses the old agent mode. Issue 2111 step 1 answers it.
- Two jobs truly overlapping may show a missing conflict rule or raise database load (issue 804).
- Line numbers will drift. Find the named function first.
