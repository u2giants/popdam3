---
summary: "Issue 2211 plan, performance review rank 15 of 17. Reload Master Data once after a burst of new rows, not once per row. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2211, or changing how Master Data stays up to date
---

# Plan: Reload Master Data once after a burst of new rows, not once per row (issue 2211)

Issue: https://github.com/u2giants/popdam3/issues/2211

Handoff: [HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md](../../HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md) · Review report: [audit-2026-12-24-performance.md](../audit-2026-12-24-performance.md)

Impact rank: **15 of 17** in the performance review. Severity: **Low**. One new row makes every open Master Data page download its whole sheet again, up to 25 MB.

Written December 24, 2026 by Claude from the December 24, 2026 performance review. Plan only; nothing has been changed. Code references are to `main` at `7be17764f`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Record the reloads in a test | ✅ done | helper-ok | `master-data-realtime.test.ts`. On the old page 20 added rows caused 20 reloads and returning to the tab caused 1; the edited-row case passed |
| 2 | Wait for the burst to end | ✅ done | lead-only | PR #2302, merged 12:29 AM EST December 25, 2026. All 12 cases pass. Added beyond the plan: a sheet reloads when reopened (only the open sheet is listened to), and a row edited during a load is fetched again when it ends; the 5-minute fresh time would otherwise have kept old data on screen |
| 2b | Show added and deleted rows at once; one reload in the window that acts | 🔄 in review | lead-only | Added December 25, 2026 after the first live check. `master-data-realtime.test.ts`, "show at once" |
| 3 | Check it in the real app | ⬜ not finished | lead-only | First check: live version `4501c78f`, 12:56 to 1:01 AM EST December 25, 2026, one marked test row in two open pages. Watching page: added row 1 reload, edited cell 0 reloads and 1 single-row request (shown in under a second), deleted row 1 reload, returning to the tab 0 requests. The row is gone from the database. Not met: "within about two seconds" holds for edits only; for added and deleted rows the reload starts after 1 to 1.5 seconds, but the sheet download then takes 10 seconds or more. The page that adds or deletes still reloads twice. A second pull request fixes both; then this check is repeated |

- [ ] live proof

## 1. The goal

Master Data stays up to date for everyone without downloading the whole sheet again for each new row or each return to the tab.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`), which scans the files; Windows render agents (`apps/windows-agent/`), which make pictures of them; a desktop helper (`apps/popdam-helper/`); and two Python embedding services. Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a performance review of this repository, with a plan filed for each finding. The review read the code and compared it with ten days of production database statistics and one day of server logs, read-only. The page was found to treat its data as old after a few seconds and to reload everything on each added row.

## 4. Scope

**In:**

- `src/pages/StylesPage.tsx`: the query's fresh time and the live-update handler.

**NOT in this plan:**

- Loading only the visible rows; the grid's filters and totals work on the full sheet today.
- Edits to existing rows, which already refresh only that row.
- Orders, which already waits for a burst to end.

## 5. Current state of the code

- `rowsQuery` (`src/pages/StylesPage.tsx`, about line 69) loads the sheet page by page and sets no fresh time, so the app-wide 5 seconds applies.
- The live-update handler (about line 168) reloads all pages for each added or deleted row, at once. An edited row is fetched alone (`refreshEditedRow`).
- `src/pages/OrdersPage.tsx` (about line 122) waits 500 ms after the last change before it reloads. It is the pattern to copy.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

- The largest sheet has 13,259 rows, about 25 MB and about 140 requests for each full load.
- About 43 full loads were seen in ten days, so the total cost today is modest.
- Bursts of 19 to 35 added rows a minute were seen. During a burst each open page restarts its download again and again.

## 7. Approaches considered and rejected

- Turning off live updates: two people editing would see old data.
- Adding a new row directly to the page from the live message: the message does not contain the joined and computed columns, and sorting would be wrong.
- Loading by scrolling: a redesign of the page.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Wait 500 ms after the last added or deleted row, then reload once.
- Never wait more than 5 seconds in a long burst.
- The sheet stays fresh for 5 minutes when someone returns to the tab, because live updates already report changes.
- After a lost live connection is restored, reload once.

**Open, for the implementer to decide:**

- Whether to skip the reload while the tab is hidden and do it on return. Suggested: yes, as Orders does.

## 9. The plan

One pull request. Re-read the later steps before starting each one.

### Step 1. Record the reloads in a test

- **Where:** `src/test/master-data-realtime.test.ts`
- **Change:** With fake timers send 20 added-row messages in two seconds and count reloads; send one edited-row message and check that only that row is fetched; return to the tab after 10 seconds and count.
- **Behavior when done:** Today's code reloads 20 times, and once on return.
- **Depends on:** nothing
- **You'll know it worked when:** the first and third cases fail on unchanged code; the second passes
- **Who:** `helper-ok` — messages and counts are given
- **Stop and ask the lead if:** the page's handler cannot be reached without drawing the full grid

### Step 2. Wait for the burst to end

- **Where:** `StylesPage.tsx`, the query (about line 69) and the live-update effect (about line 160)
- **Change:** Add the wait, the 5-second limit, and clean-up when the sheet changes or the page closes. Refresh the row count in the same moment. Set the fresh time to 5 minutes. On a restored connection reload once.
- **Behavior when done:** One reload per burst.
- **Depends on:** step 1
- **You'll know it worked when:** all cases pass, plus: changing sheets during the wait reloads nothing for the old sheet
- **Who:** `lead-only` — a missed update would show staff old data

### Step 3. Check it in the real app

- **Where:** Master Data in two browser windows, after deployment
- **Change:** Add and delete a test row in one window and watch the other. Edit a cell and watch it. Remove the test row.
- **Behavior when done:** The other window follows within about two seconds.
- **Depends on:** step 2
- **You'll know it worked when:** request counts and a screenshot are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A for outside input. The odd cases are tested in step 2: a change message without a sheet name, which is treated as this sheet as today, and a connection lost during a burst.

## 10. Tests required

- The cases in steps 1 and 2.
- These must stay green: `master-data-realtime.test.ts`, `master-data-loading.test.ts`, `master-data-pagination.test.ts`, `master-data-user-created-row.test.ts`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- The person who adds a row expects to see it at once. Check that their own window still reloads directly after saving.
- A reload starts again from the first page so that all pages agree with each other. Keep that.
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

- [x] A burst causes one reload, returning to the tab causes none, and changes still appear in other windows.
- [ ] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** Another person's new row appears up to five seconds later in a long burst.

**Rollback:** Revert the pull request.

**Open questions:** None.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2211 (Reload Master Data once after a burst of new rows, not once per row).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2, 3. Hand these to your helper, in this order, once their dependencies are met: 1.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names the place, the change and a gate for every step and says what must land first, and section 12 covers access.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and marks what was estimated or not checked, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
