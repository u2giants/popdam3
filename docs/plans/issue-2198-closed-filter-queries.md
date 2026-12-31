---
summary: "Issue 2198 plan, performance review rank 2 of 17. Load the Library's filter lists only when the filter panel is open. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2198, or changing what the Library page loads
---

# Plan: Load the Library's filter lists only when the filter panel is open (issue 2198)

Issue: https://github.com/u2giants/popdam3/issues/2198

Handoff: [HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md](../../HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md) · Review report: [audit-2026-12-24-performance.md](../audit-2026-12-24-performance.md)

Impact rank: **2 of 17** in the performance review. Severity: **High**. Every fresh visit to the Library runs about three seconds of database work for a panel that is closed.

Written December 24, 2026 by Claude from the December 24, 2026 performance review. Implementation and verification completed December 31, 2026. Code references are to `main` at `7be17764f`. Line numbers drift, so find the named function first.

## STATUS

All three steps passed.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Record the wasted requests in a test | ✅ done | helper-ok | New tests failed on the old code: all four asked while the panel was closed ([PR 2238](https://github.com/u2giants/popdam3/pull/2238)) |
| 2 | Ask only when the panel is open | ✅ done | helper-ok | Same tests pass; merged as `7875809a1` ([PR 2238](https://github.com/u2giants/popdam3/pull/2238)) |
| 3 | Check it in the real app | ✅ done | lead-only | [Signed-in check](https://github.com/u2giants/popdam3/issues/2198#issuecomment-8050959420) and [December 28–30 counts](https://github.com/u2giants/popdam3/issues/2198#issuecomment-8259875819). Across 140 Library counts, Customer, Materials and folder programs averaged 0.221, 0.143 and 0.236 requests each. All three passed the 0.5 limit. |

- [x] live proof

## 1. The goal

The Library opens without asking the database for lists nobody can see. Opening the filter panel loads them, and opening it again is instant.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`), which scans the files; Windows render agents (`apps/windows-agent/`), which make pictures of them; a desktop helper (`apps/popdam-helper/`); and two Python embedding services. Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a performance review of this repository, with a plan filed for each finding. The review read the code and compared it with ten days of production database statistics and one day of server logs, read-only. The database's own statistics for the previous ten days showed two of the Library's slowest questions being asked hundreds of times. Reading the page showed that their answers are used only by the filter panel, which starts closed.

## 4. Scope

**In:**

- Four queries in `src/pages/Index.tsx`: filter options, folder programs, materials and customers.
- Their hooks in `src/hooks/useAssets.ts` and `src/hooks/useDamCustomers.ts`.

**NOT in this plan:**

- The database functions themselves; speeding them up belongs to [issue 804](https://github.com/u2giants/popdam3/issues/804).
- The two whole-library counts ([issue 2203](https://github.com/u2giants/popdam3/issues/2203)) and the double first load ([issue 2208](https://github.com/u2giants/popdam3/issues/2208)).
- The look or behaviour of the filter panel.

## 5. Current state of the code

- `src/pages/Index.tsx:52` starts `filtersOpen` as false. The panel is drawn only when it is true (about `:281`).
- Lines 102 and 121-123 call `useFilterOptions`, `usePathFacets`, `useProductMaterials` and `useDamCustomerFacets` on every visit. Their results go only to `<FilterSidebar>` (`:281-295`).
- `useFilterCounts` (about `:113`) is already limited to an open panel. It is the pattern to copy.
- Hooks: `useProductMaterials`, `usePathFacets` and `useFilterOptions` at `src/hooks/useAssets.ts:581-627`; `useDamCustomerFacets` at `src/hooks/useDamCustomers.ts:49`.
- The panel uses materials only when the Library shows single files (`FilterSidebar.tsx`, about line 786).
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

Measured in production over about ten days:

| Question | Times asked | Average | Slowest |
|---|---|---|---|
| Materials (`get_dam_material_facets`) | 373 | 2,183 ms | 7,041 ms |
| Customers (`get_dam_customer_facets`) | 488 | 884 ms | not recorded |
| Folder programs (`get_path_facets`) | not recorded | 69 ms | not recorded |

Together that is about 3.1 seconds of database time for a first visit and about 1,280 seconds over the ten days. The list of cards takes 204 ms on average. The page does not wait for these answers, so the cost is load on the database, not a blank screen. The API stops any question after 8 seconds, so a 7-second one is close to failing.

## 7. Approaches considered and rejected

- Longer caching alone: the first visit would still pay in full.
- Moving the calls inside `FilterSidebar`: it changes the panel and its tests for the same result.
- Loading them a few seconds after the page opens: the work still happens for people who never open the panel.
- Rewriting the database functions first: worth doing under issue 804, but not asking is cheaper.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Closed panel, no request. Open panel, one request each.
- Materials are requested only when the panel is open and the Library shows single files.
- Filters already chosen keep working after the panel is closed.

**Open, for the implementer to decide:**

- Whether to start loading when the pointer rests on the Filters button. Add it only if opening the panel feels slow in step 3.

## 9. The plan

Steps 1 and 2 are one pull request. [issue 2203](https://github.com/u2giants/popdam3/issues/2203) and [issue 2208](https://github.com/u2giants/popdam3/issues/2208) edit the same page: one session should do all three, this one first. Re-read the later steps before starting each one.

### Step 1. Record the wasted requests in a test

- **Where:** `src/test/library-mode-queries.test.tsx`
- **Change:** This file replaces these hooks with stand-ins. Add a test that uses the real hooks with a counting stand-in for the database client. Open the page and count calls to the four questions; open the panel and count again; close and reopen it.
- **Behavior when done:** On today's code all four are asked while the panel is closed.
- **Depends on:** nothing
- **You'll know it worked when:** the new test fails on unchanged code for that reason
- **Who:** `helper-ok` — file, cases and expected counts are given
- **Stop and ask the lead if:** the page cannot be drawn with the real hooks without changing other tests

### Step 2. Ask only when the panel is open

- **Where:** the four hooks named in section 5; `src/pages/Index.tsx:102`, `:121-123`
- **Change:** Give each hook an `enabled` argument, default true, passed to `useQuery`. The page passes `filtersOpen`; for materials, `filtersOpen` and single-file mode. Set the time an answer stays fresh to five minutes for all four, as materials already has.
- **Behavior when done:** No request while closed. The panel shows its normal loading state on first opening and is instant afterwards.
- **Depends on:** step 1
- **You'll know it worked when:** the new test passes: none while closed, one each on opening, none on reopening within five minutes
- **Who:** `helper-ok` — the edit is the same in four named places
- **Stop and ask the lead if:** any other caller of these hooks depends on them loading at once

### Step 3. Check it in the real app

- **Where:** https://dam.designflow.app after deployment
- **Change:** Open the Library with the browser's network list showing. Confirm the four requests are absent, open the panel, confirm they appear, then choose a customer, a program, a Licensor and a Property and confirm the lists narrow as before. A week later compare the call counts in the database statistics.
- **Behavior when done:** Same filters, fewer requests.
- **Depends on:** step 2
- **You'll know it worked when:** a screenshot of the open panel and the before and after counts are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A: no outside input changes. The panel shows the same server answers as today, only later.

## 10. Tests required

- The new test from step 1.
- These must stay green: `library-mode-queries.test.tsx`, `library-groups-single-search.test.tsx`, `library-group-count.test.tsx`, `library-search-error.test.tsx`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- `useFilterOptions` returns empty lists while it has no answer. Check that a chosen Licensor or Property still shows its name wherever active filters are listed while the panel is closed. If a name comes from this list, keep that one request while such a filter is active.
- Search has its own rule for a closed panel (issue 1430, comment at about `Index.tsx:108`). Do not change it.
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

- [x] Opening the Library sends none of the four requests.
- [x] The panel's lists, scoping and active filters behave as before.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** The first opening of the panel shows a short wait, up to a few seconds for materials.

**Rollback:** Revert the pull request. Nothing is stored.

**Open questions:** None that block the work.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2198 (Load the Library's filter lists only when the filter panel is open).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 3. Hand these to your helper, in this order, once their dependencies are met: 1, 2.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names the place, the change and a gate for every step and says what must land first, and section 12 covers access.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and marks what was estimated or not checked, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
