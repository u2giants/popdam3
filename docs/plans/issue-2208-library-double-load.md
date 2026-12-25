---
summary: "Issue 2208 plan, performance review rank 12 of 17. Load the Library's first page once, not twice. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2208, or changing the Library's visibility date
---

# Plan: Load the Library's first page once, not twice (issue 2208)

Issue: https://github.com/u2giants/popdam3/issues/2208

Handoff: [HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md](../../HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md) · Review report: [audit-2026-12-24-performance.md](../audit-2026-12-24-performance.md)

Impact rank: **12 of 17** in the performance review. Severity: **Medium**. Each fresh visit to the Library downloads the first 200 cards and their count two times.

Written December 24, 2026 by Claude from the December 24, 2026 performance review. Plan only; nothing has been changed. Code references are to `main` at `7be17764f`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Apply the default before the queries | ✅ done | helper-ok | December 25, 2026: [#2263](https://github.com/u2giants/popdam3/pull/2263) (`4ac89a687`). The two same-date tests fail on the old code with two requests and pass now, in both modes |
| 2 | Check it in the real app | ✅ done | lead-only | December 25, 2026, about 12:55 AM EST, live version `4501c78f2`: one request for cards and one for the count on each of two fresh loads; one file-list request in All files. Counts are on the issue |

- [x] live proof

## 1. The goal

Opening the Library sends one request for the cards and one for the count.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`), which scans the files; Windows render agents (`apps/windows-agent/`), which make pictures of them; a desktop helper (`apps/popdam-helper/`); and two Python embedding services. Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a performance review of this repository, with a plan filed for each finding. The review read the code and compared it with ten days of production database statistics and one day of server logs, read-only. A test with the page's real hooks, made during the review, logged two identical requests for the cards and two for the count.

## 4. Scope

**In:**

- How `src/pages/Index.tsx` passes the visibility date to its queries.

**NOT in this plan:**

- The meaning or value of the visibility date setting.
- The filter lists ([issue 2198](https://github.com/u2giants/popdam3/issues/2198)) and the whole-library counts ([issue 2203](https://github.com/u2giants/popdam3/issues/2203)).

## 5. Current state of the code

- `useVisibilityDate` (`src/hooks/useAssets.ts:40`) loads a setting. Until it arrives the page passes nothing (`Index.tsx:96-98`).
- `useStyleGroups` and `useStyleGroupCount` (`src/hooks/useStyleGroups.ts`, about lines 187 and 335) use "2020-01-01" when they get nothing, but keep "nothing" in the name under which the answer is stored.
- The setting then arrives. Its value is also "2020-01-01". The stored name changes, so the same question is asked again.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

The second pair costs about 204 ms and 319 ms of database time and about 448 KB on each fresh load. The first answer is thrown away or replaced by the same data, which can also redraw the cards.

The cause is that the default value is applied after the name is made and not before.

## 7. Approaches considered and rejected

- Waiting for the setting before loading cards: every visit would be slower by one round trip.
- Removing the date from the stored name: if the setting changes, old cards would stay on screen.
- Writing the date into the code: it is a setting that administrators can change.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- The default is applied where the page reads the setting.
- If the setting differs from the default, the page asks again. That is correct.

**Open, for the implementer to decide:**

- Whether to keep the last known setting in the browser so even a different value causes one load. Not needed while the setting equals the default.

## 9. The plan

One small pull request, by the session doing [issue 2198](https://github.com/u2giants/popdam3/issues/2198) and [issue 2203](https://github.com/u2giants/popdam3/issues/2203). Re-read the later steps before starting each one.

### Step 1. Apply the default before the queries

- **Where:** `src/pages/Index.tsx:96`; the default in `useStyleGroups.ts`; a new test in `src/test/library-mode-queries.test.tsx`
- **Change:** Export one constant for the default date and use it in both places. In the page: `const { data: visibilityDate = DEFAULT_VISIBILITY_DATE } = useVisibilityDate();`. The test uses the real hooks, lets the setting arrive late, and counts requests for cards and count, once with the same date and once with another.
- **Behavior when done:** One request each when the setting equals the default; two when it differs, and the second answer is shown.
- **Depends on:** [issue 2198](https://github.com/u2giants/popdam3/issues/2198) merged, or agreed turns
- **You'll know it worked when:** the first case fails on unchanged code with two and two; both pass after the change
- **Who:** `helper-ok` — the line, the constant and the counts are given
- **Stop and ask the lead if:** another query on the page also depends on the date being empty

### Step 2. Check it in the real app

- **Where:** https://dam.designflow.app after deployment
- **Change:** Open the Library in a new private window with the network list showing and count the two requests, in Style Group mode and in single-file mode.
- **Behavior when done:** One each.
- **Depends on:** step 1
- **You'll know it worked when:** a screenshot of the network list for both modes is on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A: the only input is PopDAM's own setting. The odd case, a setting that differs from the default, is in step 1.

## 10. Tests required

- The two cases in step 1.
- These must stay green: `library-mode-queries.test.tsx`, `library-groups-single-search.test.tsx`, `library-group-count.test.tsx`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- `library-group-count.test.tsx` returns an empty setting; its expectations may include the empty date.
- `useAssets` for single files takes the same date. Fix both modes together.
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

- [x] A fresh visit sends one request for cards and one for the count.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** Very low.

**Rollback:** Revert the pull request.

**Open questions:** None.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2208 (Load the Library's first page once, not twice).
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
