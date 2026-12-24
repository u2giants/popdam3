---
issue: 2183
status: OPEN
owner: claude/d2db7488
---

# Best-practices review: eleven improvement plans, none started

The review is complete. Every finding has an issue and a plan. No fix has been written.

## 0. Business decisions only the owner can make

None.

## 1. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. It has a React website (https://dam.designflow.app), Supabase edge functions on a database shared with other POP applications, a Railway worker, a bridge agent on the office file server, a Windows render agent and a desktop helper.

## 2. What we set out to do, and why

On December 24, 2026 the owner asked for a review against current best practices (outdated parts, error handling, type safety, concurrency, configuration, logging), with a plan for each finding filed as a GitHub issue. The report is [docs/audit-2026-12-24-best-practices.md](https://github.com/u2giants/popdam3/blob/main/docs/audit-2026-12-24-best-practices.md).

## 3. Current state

| # | Severity | Issue | Plan |
|---|---|---|---|
| 1 | High | [Stop Settings from overwriting saved values when they fail to load](https://github.com/u2giants/popdam3/issues/2183) | [plan](../docs/plans/issue-2183-settings-load-guard.md) |
| 2 | Medium | [Make Windows agent updates deliver the runtime and packages, not only the code](https://github.com/u2giants/popdam3/issues/2184) | [plan](../docs/plans/issue-2184-windows-agent-full-updates.md) |
| 3 | Medium | [Show a message instead of a blank page when the website fails](https://github.com/u2giants/popdam3/issues/2185) | [plan](../docs/plans/issue-2185-website-error-screen.md) |
| 4 | Medium | [Move the desktop helper off unsupported Electron 31, and builds off Node 20](https://github.com/u2giants/popdam3/issues/2186) | [plan](../docs/plans/issue-2186-supported-electron-and-node.md) |
| 5 | Medium | [Give every agent, helper and server network call a time limit](https://github.com/u2giants/popdam3/issues/2187) | [plan](../docs/plans/issue-2187-network-time-limits.md) |
| 6 | Medium | [Make the worker and agents stop and crash cleanly](https://github.com/u2giants/popdam3/issues/2188) | [plan](../docs/plans/issue-2188-clean-stop-and-crash.md) |
| 7 | Medium | [Stop server-function deploys from overlapping or skipping changes](https://github.com/u2giants/popdam3/issues/2189) | [plan](../docs/plans/issue-2189-function-deploy-order.md) |
| 8 | Medium | [Make the text search service report when half of it has failed](https://github.com/u2giants/popdam3/issues/2190) | [plan](../docs/plans/issue-2190-text-search-health.md) |
| 9 | Medium | [Return clear errors and searchable logs from the server functions](https://github.com/u2giants/popdam3/issues/2191) | [plan](../docs/plans/issue-2191-function-errors-and-logs.md) |
| 10 | Low | [Have lint catch forgotten async failures, and fix the ones people see](https://github.com/u2giants/popdam3/issues/2192) | [plan](../docs/plans/issue-2192-async-lint.md) |
| 11 | Low | [Check worker and agent settings when they start](https://github.com/u2giants/popdam3/issues/2193) | [plan](../docs/plans/issue-2193-validated-settings.md) |

All plans are at step 1. Code references are to `main` at `4af2d58d9`.

## 4. What did not work

- Railway keeps 7 days of logs. The last busy period of the worker was older, so its behavior when stopped mid-job could not be read from logs.
- The Supabase deploy tool's version could not be read from the last run's summary. Issue 2189 step 4 reads it from the full log.
- `packages/agent-common/sync.mjs` run from the root writes a stray `src/common/`. Run it inside an agent's folder.

## 5. Root causes and key findings

- Screens treat "failed to load" as "never set", then save (issue 2183). Reproduced with three real screens.
- What an update delivers and what a program reports about itself can differ (issues 2184 and 2190).
- Failures are often swallowed on purpose without telling anyone (issues 2185, 2190, 2191, 2192).
- Node waits about 5 minutes for a silent server. Nothing in the Windows agent or helper shortens that (issue 2187).
- Continuing after a rejected promise is deliberate, from the June 2026 bridge agent incident. Keep it (issue 2188).

## 6. Exact next steps

One session owns one issue from step 1 to live proof.

| Issue | May start | Why |
|---|---|---|
| [2183](https://github.com/u2giants/popdam3/issues/2183) | steps 1, 2, 4 and 5 at once; step 3 in turn on `admin-api/index.ts` | highest harm; mostly website files. Agree with the session on 2062 about shared Settings screens |
| [2184](https://github.com/u2giants/popdam3/issues/2184) | at once; step 2 in turn on `agent-api/index.ts` | issue 2036 needs it for its Windows proof |
| [2185](https://github.com/u2giants/popdam3/issues/2185) | at once | website only, plus one new function |
| [2189](https://github.com/u2giants/popdam3/issues/2189) | at once, in turn with 2055 and 2109 | same workflow file |
| [2190](https://github.com/u2giants/popdam3/issues/2190) | at once | the package locks it waited for are merged |
| [2186](https://github.com/u2giants/popdam3/issues/2186) | at once | the helper lock file it waited for is merged |
| [2187](https://github.com/u2giants/popdam3/issues/2187) | steps 1, 2 and 6 at once; step 3 in turn with 2184; steps 4 and 5 in turn with 2186 | same updater and helper files |
| [2188](https://github.com/u2giants/popdam3/issues/2188) | steps 1 and 6 at once; step 2 before 2104 step 4 | same worker files |
| [2191](https://github.com/u2giants/popdam3/issues/2191) | steps 1 and 2 at once; step 3 in turn; step 5 for the two large services after 2057 | same server files |
| [2192](https://github.com/u2giants/popdam3/issues/2192) | steps 1 and 2 at once; agents after 2188 step 6 | same command files |
| [2193](https://github.com/u2giants/popdam3/issues/2193) | after 2188; check 2111 first | same start-up files |

**Turns on shared files.** One session at a time edits each of these:

- `supabase/functions/admin-api/index.ts`: 2033, 2032, 2035, 2041, 2040, then 2183 step 3 and 2191 step 3. Issue 2054 also works there, with open pull requests on December 24, 2026.
- `supabase/functions/agent-api/index.ts`, `.github/workflows/ci.yml` and `deploy-supabase.yml`: agree on the issue before starting.

The [maintainability](2026-12-24T1751Z-916-alien-claude-maintainability-plans.md) and [architecture](2026-12-24T2002Z-916-alien-claude-architecture-plans.md) handoffs hold the rules for their own issues.

Finished when all eleven issues are closed with live proof. Then delete this file.

## 7. Constraints and gotchas

- Use a branch and pull request; never push to `main`. Database structure changes start in `popcre/shared-db`.
- Every merge under `supabase/functions/`, `apps/worker/`, `apps/windows-agent/` and `apps/popdam-helper/` ships. The bridge agent ships only with a version bump.
- Never modify the bridge agent's self-updater.
- Never retry a paid call or an email after a timeout.
- New checks are advisory (owner ruling, October 30, 2026).
- The repository is public: no secret values, staff names, licensed names, SKUs or file-server paths.

## 8. Access and environment

- GitHub: `gh` is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Supabase and Railway connections work for reading logs and settings.
- Secrets are in the 1Password vault `vibe_coding`. Never print a value.

## 9. Open questions and risks

- Why about five searches a day fail. Issue 2190 step 5 answers it.
- Whether two workers can do the same batch during a release. Issue 2188 step 1 answers it.
- Whether staff computers are new enough for a supported Electron version. Issue 2186 step 2 answers it.
- Line numbers will drift. Find the named function first.
