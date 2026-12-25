---
summary: "Issue 2055 plan, maintainability review rank 3 of 10. Type-check the server functions before they deploy. Read its STATUS first."
kind: plan
status: done
read-when: Asking why a server-function type check fails, or how issue 2055 was proved
---

# Plan: Type-check the server functions before they deploy (issue 2055)

Issue: https://github.com/u2giants/popdam3/issues/2055

Handoff: [HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md](../../HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md) · Review report: [audit-2026-12-24-maintainability.md](../audit-2026-12-24-maintainability.md)

Impact rank: **3 of 10** in the maintainability review. Severity: **Medium**. About 33,000 lines of server code go live on merge without the compiler ever checking them.

Written December 24, 2026 by Claude from the December 24, 2026 maintainability review. Plan only; nothing has been changed. Code references are to `main` at `d09e8137`. Line numbers drift, so find the named function first.

## STATUS

All steps are done.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Fix the shared files | ✅ done | helper-ok | [#2300](https://github.com/u2giants/popdam3/pull/2300), `0e6f80dc` (it contains #2267). The compiled code is identical |
| 2 | Fix agent-api | ✅ done | lead-only | [#2300](https://github.com/u2giants/popdam3/pull/2300), `0e6f80dc`. `deno check` passes for every function; the compiled code is identical. None of the 37 errors was a live fault |
| 3 | Add the advisory check | ✅ done | helper-ok | [#2300](https://github.com/u2giants/popdam3/pull/2300). [Passes on `main`](https://github.com/u2giants/popdam3/actions/runs/51717231921); [fails on a misspelled field](https://github.com/u2giants/popdam3/actions/runs/51717252903) |
| 4 | Run the desktop helper's check | ✅ done | lead-only | [#2269](https://github.com/u2giants/popdam3/pull/2269): it had one error, not a live fault; `helper-typecheck` passes in CI |
| 5 | Prove it live | ✅ done | lead-only | [Deployment](https://github.com/u2giants/popdam3/actions/runs/51717231880) of `0e6f80dc`, December 24, 2026, 10:46 PM EST. One export, one render and one check-out with check-in worked; both agents check in ([proof](https://github.com/u2giants/popdam3/issues/2055#issuecomment-8055209436)) |

- [x] live proof

## 1. The goal

A simple mistake in the server code, such as a misspelled field, is caught before it goes live rather than by an employee.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a principal-engineer review of this repository's long-term maintainability, with a plan filed for each finding. The review ran the Deno compiler over the server functions for the first time. It reported 37 errors. None was shown to be a live fault.

## 4. Scope

**In:**

- A clean `deno check` for every function in `supabase/functions/`.
- An advisory CI job that runs it.
- Running the desktop helper's existing `typecheck` script in CI.

**NOT in this plan:**

- Stricter compiler settings than today's.
- Generating new database types.
- Moving code (see [Split the agent and admin services by feature](https://github.com/u2giants/popdam3/issues/2057)).
- The web app's compiler settings (see [Turn on the web app's safety checks and remove unused code](https://github.com/u2giants/popdam3/issues/2059)).

## 5. Current state of the code

- `supabase/functions/` has about 200 TypeScript files. `.github/workflows/deploy-supabase.yml` deploys them on merge with no type check.
- `.github/workflows/edge-functions-format.yml` runs Deno, but only to format. `supabase/functions/deno.json` holds only format settings.
- `npm run typecheck` covers the web app only.
- From `supabase/functions`, `deno check --no-lock */index.ts` exits 1 with 37 errors: 29 in `agent-api/index.ts`, 4 in `_shared/export-tables.ts`, 2 in `_shared/shared-ai-config.ts` (`:101`, `:115`), 1 in `helper-api/index.ts:412`, 1 in `_shared/coldlion.ts:47`. Some are repeated through functions that import them, such as `export-table`, `export-sql-dump` and `_shared/dam-render-completion.ts`.
- `apps/popdam-helper/package.json` has a `typecheck` script that no workflow runs. Its build (`electron-vite build`) does not type-check.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

The functions are written in TypeScript, but no step compiles them with checking on, so the types are only comments. The errors group into four causes:

- **Column lists built by joining strings** (`agent-api` `:1403-1486`, `:1570-1627`): the client cannot read the column names, so rows have no known type.
- **`null` against `undefined`** (`agent-api` `:2042`, `:2349`).
- **Schemas that are not in the client's type** (`export-tables.ts`, for `core` and `api`).
- **Newer compiler rules** for byte arrays (`shared-ai-config.ts`) and very deep types (`helper-api:412`).

The desktop helper's own check was not measured: installing its packages failed on the review computer, and the cause was not read.

## 7. Approaches considered and rejected

- Marking the files as unchecked or adding ignore comments everywhere: it hides the errors this plan exists to show.
- Generating full database types first: useful, but a separate and larger job.
- Making the check block merges: the owner ruling of October 30, 2026 allows only data-damage and secret-leak checks to block.
- Turning on strict rules for all functions now: it mixes new findings with the existing 37.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Fix the types without changing what the code does when it runs.
- The new CI job is advisory and runs on every pull request that touches `supabase/functions/**`.
- Pin the Deno version in the job to the one the format workflow uses (`v2.x`), and use the committed `deno.lock`.

**Open, for the implementer to decide:**

- For joined column lists, either write one literal string or give the result an explicit row type. Prefer the literal string where it stays readable.

## 9. The plan

### Step 1. Fix the shared files

- **Where:** `_shared/export-tables.ts`, `_shared/shared-ai-config.ts:101,115`, `_shared/coldlion.ts:47`, `helper-api/index.ts:412`, and the errors reported from `_shared/dam-render-completion.ts`
- **Change:** Correct the types. For the two schemas, use a client typed loosely for those calls only. For byte arrays, use the exact array type the compiler names. For the deep type, give the result an explicit row type.
- **Behavior when done:** These files check cleanly and run exactly as before.
- **Depends on:** nothing
- **You'll know it worked when:** `deno check --no-lock export-table/index.ts export-sql-dump/index.ts helper-api/index.ts` reports nothing
- **Who:** `helper-ok` — the compiler names each place and confirms each fix
- **Stop and ask the lead if:** a fix would change a value, a query or a condition

### Step 2. Fix agent-api

- **Where:** `supabase/functions/agent-api/index.ts`, the lines the compiler names
- **Change:** Work through the errors by cause as grouped in section 6. If an error turns out to be a real fault, stop, record it here and fix it in its own pull request with a test.
- **Behavior when done:** The largest function checks cleanly.
- **Depends on:** step 1
- **You'll know it worked when:** `deno check --no-lock */index.ts` exits 0 from `supabase/functions`, and the edge-function tests stay green
- **Who:** `lead-only` — telling noise from a real fault needs judgment

### Step 3. Add the advisory check

- **Where:** new `.github/workflows/edge-functions-typecheck.yml`
- **Change:** Copy the trigger paths, read permission and pinned action versions from `edge-functions-format.yml`, but not its write permission. Run `deno check */index.ts` in `supabase/functions`. Do not add it to required checks.
- **Behavior when done:** A pull request with a type error in a function shows a red advisory check.
- **Depends on:** step 2
- **You'll know it worked when:** a throwaway branch with a misspelled field fails the job and `main` passes
- **Who:** `helper-ok` — it copies an existing workflow
- **Stop and ask the lead if:** the job needs a secret or a write permission

### Step 4. Run the desktop helper's check

- **Where:** `apps/popdam-helper`, and a job in `.github/workflows/ci.yml`
- **Change:** In a clean Linux or Windows environment run `npm ci --prefix apps/popdam-helper` and `npm run typecheck --prefix apps/popdam-helper`. Record the result here. Fix what it reports, then add it as an advisory step.
- **Behavior when done:** The helper is checked on every pull request.
- **Depends on:** nothing; can run beside steps 1 to 3
- **You'll know it worked when:** the script exits 0 in CI
- **Who:** `lead-only` — its present state is unknown

### Step 5. Prove it live

- **Where:** the deploy workflow and https://dam.designflow.app
- **Change:** After steps 1 and 2 merge, confirm all functions deployed. Then run one export, one render completion and one desktop check-out.
- **Behavior when done:** Everything behaves as before.
- **Depends on:** steps 1 to 3
- **You'll know it worked when:** the deploy run and results are linked on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A: this plan changes types and checks, not how outside input is handled. If a step does change handling, stop and add a test for it.

## 10. Tests required

- No new product tests are needed for type-only edits. Any real fault found in step 2 gets its own failing test first.
- The check itself is proved by the throwaway failing branch in step 3.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Merging any change under `supabase/functions/` deploys every function.
- `supabase/functions/_shared` is also read by the web tests and copied into the worker image. A type change there must also pass `npm test` and the worker build.
- Several tests read the text of `agent-api/index.ts`. A reformatted line can break them; see `heartbeat-command-deferral.test.ts`.
- Column lists must stay exactly the same. Compare them before and after.
- The files copied to `apps/worker/vendor/` must match their originals; `src/test/worker-*-contract-sync.test.ts` checks some of them.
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

- [x] `deno check` is clean for every function on `main`.
- [x] Both new checks run on pull requests and are advisory.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A type fix that quietly changes a query. Reviewing column lists and conditions line by line covers it.

**Rollback:** Revert the pull request. The checks can be removed without effect on the product.

**Open questions:** none. The desktop helper had one error (step 4).

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2055 (Type-check the server functions before they deploy).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2, 4, 5. Hand these to your helper, in this order, once their dependencies are met: 1, 3.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. The exact command, the 37 errors by place and their four causes are given.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. It says plainly that no live fault was shown and that the helper was not measured.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
