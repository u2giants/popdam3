---
summary: "Issue 2109 plan, architecture review rank 6 of 8. Check database calls against the real database. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2109, or changing the code its section 5 names
---

# Plan: Check database calls against the real database (issue 2109)

Issue: https://github.com/u2giants/popdam3/issues/2109

Handoff: [HANDOFF.d/2026-12-24T2002Z-916-alien-claude-architecture-plans.md](../../HANDOFF.d/2026-12-24T2002Z-916-alien-claude-architecture-plans.md) · Review report: [audit-2026-12-24-architecture.md](../audit-2026-12-24-architecture.md)

Impact rank: **6 of 8** in the architecture review. Severity: **Medium**. A 6,411-line description of the database is generated and never used, so a misspelled or removed column is found only when a person or a job hits it.

Written December 24, 2026 by Claude from the December 24, 2026 architecture review. Plan only; nothing has been changed. Code references are to `main` at `39dda186c`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Describe the schemas the code uses | ✅ done | lead-only | [#2275](https://github.com/u2giants/popdam3/pull/2275) |
| 2 | Switch on the website | ✅ done | helper-ok | [#2275](https://github.com/u2giants/popdam3/pull/2275), [live check](https://github.com/u2giants/popdam3/issues/2109#issuecomment-8057809343) |
| 3 | Remove the casts in the website | ✅ done | helper-ok | [#2286](https://github.com/u2giants/popdam3/pull/2286), [#2287](https://github.com/u2giants/popdam3/pull/2287), [#2288](https://github.com/u2giants/popdam3/pull/2288), [#2309](https://github.com/u2giants/popdam3/pull/2309), [#2310](https://github.com/u2giants/popdam3/pull/2310), [#2404](https://github.com/u2giants/popdam3/pull/2404), [#2454](https://github.com/u2giants/popdam3/pull/2454); [live check of the last two parts](https://github.com/u2giants/popdam3/issues/2109#issuecomment-8068000296) |
| 4 | Switch on the worker, in one pull request | ✅ done | lead-only | 57 errors, not 125, after `core` and `api` joined the description. Fixed in [#2476](https://github.com/u2giants/popdam3/pull/2476), the last line in [#2563](https://github.com/u2giants/popdam3/pull/2563). A job at 2:05 PM EST on December 25, 2026 read 11,660 rows and saved 13 on this code |
| 5 | Switch on the server functions | ✅ done | lead-only | 90 errors, [counted per folder](https://github.com/u2giants/popdam3/issues/2109#issuecomment-8071121114), none a real fault. [#2561](https://github.com/u2giants/popdam3/pull/2561), then [#2569](https://github.com/u2giants/popdam3/pull/2569) for nine shared files that still took an unchecked client (one keeps unchecked filters, see `docs/architecture.md`). Live since December 25, 2026, 3:51 PM EST |
| 6 | Keep it switched on | ✅ done | helper-ok | [#2565](https://github.com/u2giants/popdam3/pull/2565): a lint warning for a client without a type. [#2569](https://github.com/u2giants/popdam3/pull/2569): `scripts/check-db-columns.mjs` for the names the client's own types accept, such as a column in a filter. Both are advisory |
| 7 | Prove it live | ✅ done | lead-only | [Final proof](https://github.com/u2giants/popdam3/issues/2109#issuecomment-8076192973): a misspelled column in each program, the running versions, and three screens |

- [x] live proof

## 1. The goal

When a database column is renamed, removed or misspelled in code, the build says so before staff or a background job run into it.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for an architecture review of this repository, with a plan filed for each finding. The review found that no program passes the generated description to its database client. It then switched the description on, in a private copy, for the website and the worker, and counted the errors. The server functions were not tried.

## 4. Scope

**In:**

- The generated file `src/integrations/supabase/types.ts` and the step that makes it.
- The database clients in the website, the worker and the server functions.

**NOT in this plan:**

- Any change to the database itself.
- Type-checking the server functions in general: [issue 2055](https://github.com/u2giants/popdam3/issues/2055).
- Missing-value checks in the website: [issue 2059](https://github.com/u2giants/popdam3/issues/2059).
- Dropped database errors: [issue 2054](https://github.com/u2giants/popdam3/issues/2054).
- The agents and desktop helper, which do not call the database directly for their work.

## 5. Current state of the code

- `.github/workflows/deploy-supabase.yml` ("Generate TypeScript types") rebuilds `src/integrations/supabase/types.ts` when server functions change. The last refresh on `main` was December 23, 2026.
- The command names no schema, so the file describes only `public` and `graphql_public`. Code also reads `core`, `api`, `dam` and `plm`.
- No client uses it: `src/lib/external-supabase.ts:14`, `supabase/functions/_shared/service-client.ts:11` and `apps/worker/src/supabase.ts:14` all call `createClient` without a type.
- There are about 960 database calls: website 95 table and 32 function calls, server functions 587 and 71, worker 140 and 35. These counts come from a text search.
- About 66 places cast the client to `any`.
- Trial result, website with the type switched on: 2 errors, both in `src/pages/DownloadsPage.tsx:73-74`, where a stored value is treated as a known shape.
- Trial result, worker: 125 errors. The most are in `ai-tagging-shared` (34), `popsg-tags` (13), `ai-tag-bakeoff` (13), `operation-loop` (10) and `ai-tagging` (10). Most come from the missing `core` and `api` schemas and from stored values treated as a known shape.
- Nothing for this plan is started. The trial edits were not kept.

## 6. Findings and root cause

The file was set up with an earlier tool, and the clients were later rewritten by hand without it. Nothing complained, because a client without a type accepts anything.

The two website errors are small, so the website can be switched on almost at once. It would find mistakes only in calls that are not cast to `any`, so the casts must go too.

No wrong column name was found in the website trial. The worker's 125 errors were grouped but not read one by one, so whether one of them is a real fault is unknown.

## 7. Approaches considered and rejected

- Deleting the generated file: it throws away the one automatic description we have.
- A database tool with its own model (an ORM): a rewrite of 960 calls, and the structure is owned by another repository.
- Switching every program on in one change: the worker alone has 125 errors.
- Keeping a hand-written description: it would drift, which is the fault being fixed.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- The order is website, worker, server functions.
- The description is generated, never edited by hand. Where a program needs its own copy, the same step writes the same bytes. The worker is the exception (step 4).
- No error is silenced with `any` or `@ts-ignore`. A stored value of open shape is checked by a small function that returns a known shape or nothing.
- The `dam` schema stays reached through its public wrappers (`docs/decisions/2026-10-25-dam-schema-reached-through-public-wrappers.md`).
- New checks are advisory (owner ruling, October 30, 2026).

**Open, for the implementer to decide:**

- Which schemas to add. Suggested: `public`, `core` and `api`. This repository is public, so add a schema only if its structure is already published in the `shared-db/` copy here. For anything else, write a small type for just the columns used.
- Nothing about copies: the server functions need none (step 5), and the worker copy is `apps/worker/src/database.types.ts` (step 4).

## 9. The plan

Steps 1 to 3 are the website and can ship first. Each worker or server group is its own pull request. Re-read the later steps before starting each one.

### Step 1. Describe the schemas the code uses

- **Where:** `.github/workflows/deploy-supabase.yml`, "Generate TypeScript types"
- **Change:** Check section 8 for which schemas may be published. Add them to the command with `--schema`. Run it once by hand through the workflow's own option and compare the result with the present file.
- **Behavior when done:** The `public` part is unchanged and the new schemas are added.
- **Depends on:** nothing
- **You'll know it worked when:** the pull request shows only added schemas, and lists any column whose name reveals something not already public
- **Who:** `lead-only` — it publishes structure in a public repository

### Step 2. Switch on the website

- **Where:** `src/lib/external-supabase.ts:14`; `src/pages/DownloadsPage.tsx:73`
- **Change:** Pass `Database` to `createClient`. Replace the cast in `DownloadsPage.tsx` with a function that checks the stored value and returns the version and links, or nothing.
- **Behavior when done:** The page shows the same links. A damaged stored value gives the standard download link.
- **Depends on:** step 1
- **You'll know it worked when:** `npm run typecheck` passes; a test covers a good, an empty and a damaged value
- **Who:** `helper-ok` — both edits are named and small
- **Stop and ask the lead if:** more than the two known errors appear

### Step 3. Remove the casts in the website

- **Where:** places found by searching `src/` for `supabase as any` and `as any).from`
- **Change:** Remove each cast and fix what the compiler reports. If it reports a column that does not exist, stop: that is a real fault, so give it a test and mention it on this issue.
- **Behavior when done:** Every website call is checked.
- **Depends on:** step 2 and issue 2059
- **You'll know it worked when:** the search finds none, and the type check and tests pass
- **Who:** `helper-ok` — the search and the rule are given
- **Stop and ask the lead if:** a reported column or function does not exist in the database

### Step 4. Switch on the worker, group by group

- **Where:** `apps/worker/src/supabase.ts`; the files in section 5
- **Change:** Type `db()` itself, in one pull request. Every worker merge restarts the worker, and 57 errors fit in one review.
- **The worker's copy:** `apps/worker/src/database.types.ts` is a copy of the website's file. The automatic refresh does not write it, because any change in `apps/worker/` can restart the worker, and the refresh runs several times a day. Instead, `ci.yml` checks the worker against the newest description. When that step fails, run `npm run types:refresh` in `apps/worker` and fix what the build reports.
- **Behavior when done:** No behavior changes.
- **Depends on:** step 1; after issue 2058 for `operation-loop.ts`
- **You'll know it worked when:** the worker build passes and its tests pass without being edited
- **Who:** `lead-only` — the files hold paid-work rules, and an error may be a real fault

### Step 5. Switch on the server functions

- **Where:** `supabase/functions/_shared/typed-client.ts`; each folder moves to it from `service-client.ts`, which is typed last
- **No copy of the description:** `typed-client.ts` imports the types of the website's file, and none of it is in the released code. Do not let the automatic refresh write under `supabase/functions/`: a waiting release would take that commit for newer code and skip itself.
- **Change:** Count the errors first and put the number on this issue. Then use the same method, one function folder per pull request. Folders with no errors get no pull request of their own: typing `service-client.ts` at the end covers them. The client does not refuse an unknown column in an update when the table is one of two; give such an update an explicit type, as `scoped-tag-review-handlers.ts` does. It also accepts a misspelled name for an optional function argument; `satisfies RpcArgs<"name">` from `_shared/db-values.ts` refuses it. Most calls do not have that yet.
- **Behavior when done:** No behavior changes.
- **Depends on:** step 4 and issue 2055
- **You'll know it worked when:** `deno check` passes for each folder, and its tests pass
- **Who:** `lead-only` — each merge deploys at once

### Step 6. Keep it switched on

- **Where:** `eslint.config.js`
- **Change:** Add a warning for a client created without a type or cast to `any`.
- **Behavior when done:** A new unchecked call is visible in review.
- **Depends on:** steps 3 to 5
- **You'll know it worked when:** a deliberate example gives the warning
- **Who:** `helper-ok` — the rule and result are given
- **Stop and ask the lead if:** the rule reports many existing places

### Step 7. Prove it live

- **Where:** The website, the worker and the agents
- **Change:** After each merge, open the Library, a Style Group and Downloads; run one small unpaid job; see both agents check in.
- **Behavior when done:** Everything works as before.
- **Depends on:** each merged step
- **You'll know it worked when:** the deployed version and what was checked are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A: this changes how code is checked, not what it accepts. The one outside value touched, the stored download record, has its damaged case tested in step 2.

## 10. Tests required

- The test in step 2, and a test for each stored-value check added in steps 4 and 5.
- Website, worker and server test suites stay green without edits.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- The workflow commits the generated file straight to `main` with `[skip ci]`. Do not change that arrangement here.
- A wrong description is worse than none. If a column is missing from it, refresh it first and do not write it in by hand.
- Shared Licensor, Property and order records are owned by other systems. This plan reads them only.
- Issue 2059 edits many website files. Wait for it before step 3.
- Generated types say a database view's columns may be empty even when they never are. Handle the empty case and do not force it.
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

- [x] Every database client in the website, worker and server functions uses the generated description.
- [x] A misspelled column fails the type check. (In a filter: the column check, because the client accepts it.)
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** Low. A fix made only to please the compiler could change behavior, so tests are not edited in the same pull request.

**Rollback:** Revert the pull request for that program.

**Open questions:** None. The server functions had 90 errors. `docs/architecture.md` says what the check does not cover.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2109 (Check database calls against the real database).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 4, 5, 7. Hand these to your helper, in this order, once their dependencies are met: 2, 3, 6.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Section 9 also says which other issues must land first.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
