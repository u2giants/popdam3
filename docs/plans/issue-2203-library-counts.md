---
summary: "Issue 2203 plan, performance review rank 7 of 17. Stop recounting the whole library each time someone returns to the tab. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2203, or changing the Library's total counts
---

# Plan: Stop recounting the whole library each time someone returns to the tab (issue 2203)

Issue: https://github.com/u2giants/popdam3/issues/2203

Handoff: [HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md](../../HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md) · Review report: [audit-2026-12-24-performance.md](../audit-2026-12-24-performance.md)

Impact rank: **7 of 17** in the performance review. Severity: **Medium**. Two counts of every file record run again whenever someone comes back to the Library after 30 seconds.

Written December 24, 2026 by Claude from the December 24, 2026 performance review. Plan only; nothing has been changed. Code references are to `main` at `7be17764f`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Lengthen the fresh time and fix Refresh | ✅ done | helper-ok | PR #2470 (`b3476b2d`), live on `b3476b2d`, first live check on #2203 (December 25, 2026, 10:05 AM EST) |
| 2 | Compare a week later | ✅ done | lead-only | Jan 1, 2027 10:10 AM EST check on [#2203](https://github.com/u2giants/popdam3/issues/2203#issuecomment-8284028918): since Dec 26 6:22 PM EST `stats_reset` (5.66d), total count 194 calls (34.3/day, 96.3 s, 17.0 s/day, avg 496.6 ms) and ungrouped 194 calls (34.3/day, 77.3 s, 13.7 s/day, avg 398.3 ms) vs baseline ~54.7 / ~55.3 calls/day (~93 s/day combined); 0 stale-total complaints; live Refresh check #2502 Dec 25; holiday-week (Dec 28–30 avg 54.7/day HTTP) and halved avg ms caveats noted |

- [x] live proof

## 1. The goal

The Library's two totals are counted at most once every five minutes per person, or when that person presses Refresh.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`), which scans the files; Windows render agents (`apps/windows-agent/`), which make pictures of them; a desktop helper (`apps/popdam-helper/`); and two Python embedding services. Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a performance review of this repository, with a plan filed for each finding. The review read the code and compared it with ten days of production database statistics and one day of server logs, read-only. In ten days of database statistics the two counts used more time than the Library's list of cards.

## 4. Scope

**In:**

- `useUngroupedCount` and `useTotalAssetCount` in `src/hooks/useStyleGroups.ts:388-417`.
- `handleRefresh` in `src/pages/Index.tsx` (about line 184).

**NOT in this plan:**

- Making the counts faster in the database ([issue 804](https://github.com/u2giants/popdam3/issues/804)).
- The filter lists ([issue 2198](https://github.com/u2giants/popdam3/issues/2198)) and the double first load ([issue 2208](https://github.com/u2giants/popdam3/issues/2208)).

## 5. Current state of the code

- Both hooks ask the database for an exact count of live files, one of them limited to files without a Style Group. Both answers are treated as old after 30 seconds, and TanStack Query asks again when the browser tab is focused.
- `src/pages/Index.tsx:99-100` uses them on every visit.
- `handleRefresh` refreshes `ungrouped-asset-count` but not `total-asset-count`, so Refresh can leave an old total on screen.
- `ScanAndOutputSettings.tsx` (about line 100) refreshes the ungrouped count after a rebuild. `Index.tsx` (about line 135) uses it to suggest a rebuild when the Library is empty.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

Measured over about ten days: 547 calls averaging 901 ms and 553 averaging 787 ms, the slowest about 6.7 seconds, about 930 seconds in total. Both read a large part of a table with 193,000 rows. The numbers change by a few hundred a day, so a five-minute-old number is as useful as a new one.

## 7. Approaches considered and rejected

- An approximate count: the database's estimate can be far off after large changes, and staff would see totals jump.
- Keeping running totals in the database: triggers on the busiest table to save a count every five minutes.
- Removing the numbers: they are shown to staff.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Five minutes, set on these two hooks only.
- Refresh always recounts both.
- A finished rebuild still refreshes the ungrouped count.

**Open, for the implementer to decide:**

- None.

## 9. The plan

One small pull request, by the session that did [issue 2198](https://github.com/u2giants/popdam3/issues/2198). Re-read the later steps before starting each one.

### Step 1. Lengthen the fresh time and fix Refresh

- **Where:** `src/hooks/useStyleGroups.ts:388-417`; `handleRefresh` in `src/pages/Index.tsx`; a new test beside `src/test/library-group-count.test.tsx`
- **Change:** Set `staleTime` to five minutes on both hooks. Add `["total-asset-count"]` to `handleRefresh`. Test with fake timers and a counting stand-in: focus after 31 seconds sends no count; focus after five minutes sends one each; Refresh sends both.
- **Behavior when done:** Coming back to the tab is quiet, and Refresh shows true totals.
- **Depends on:** [issue 2198](https://github.com/u2giants/popdam3/issues/2198) merged, or agreed turns
- **You'll know it worked when:** the first and third cases fail on unchanged code and pass after the change
- **Who:** `helper-ok` — three named edits and three named cases
- **Stop and ask the lead if:** another screen turns out to depend on the 30-second time

### Step 2. Compare a week later

- **Where:** database statistics
- **Change:** Record calls and total time for both counts over seven days and compare with section 6 per day.
- **Behavior when done:** Fewer counts with no complaint about old numbers.
- **Depends on:** step 1 deployed
- **You'll know it worked when:** the before and after figures are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A: no outside input is read.

## 10. Tests required

- The three cases in step 1.
- These must stay green: `library-group-count.test.tsx`, `library-mode-queries.test.tsx`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- `library-group-count.test.tsx` replaces both hooks with stand-ins; the new test needs the real ones.
- Uploads and deletes elsewhere may refresh these keys by name. Search for both keys before changing them.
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

- [x] Refocusing within five minutes sends no count.
- [x] Refresh updates both totals.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A total can be up to five minutes old.

**Rollback:** Revert the pull request.

**Open questions:** None.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2203 (Stop recounting the whole library each time someone returns to the tab).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2. Hand these to your helper, in this order, once their dependencies are met: 1.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names the place, the change and a gate for every step and says what must land first, and section 12 covers access.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and marks what was estimated or not checked, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
