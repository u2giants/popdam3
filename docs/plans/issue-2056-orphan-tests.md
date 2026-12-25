---
summary: "Issue 2056 plan, maintainability review rank 4 of 10. Run the tests that exist but never run. Read its STATUS first."
kind: plan
status: done
read-when: Asking why a test file must have a runner, or how issue 2056 was proved
---

# Plan: Run the tests that exist but never run (issue 2056)

Issue: https://github.com/u2giants/popdam3/issues/2056

Handoff: [HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md](../../HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md) · Review report: [audit-2026-12-24-maintainability.md](../audit-2026-12-24-maintainability.md)

Impact rank: **4 of 10** in the maintainability review. Severity: **Medium**. About 38 test files protect live features and data loads on paper only. No automated check runs them.

Written December 24, 2026 by Claude from the December 24, 2026 maintainability review. Plan only; nothing has been changed. Code references are to `main` at `d09e8137`. Line numbers drift, so find the named function first.

## STATUS

All steps are done.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Add the "every test has a runner" check | ✅ done | lead-only | [#2100](https://github.com/u2giants/popdam3/pull/2100); 425 test files, 15 runners, no exceptions; [CI on main](https://github.com/u2giants/popdam3/actions/runs/51666126256) |
| 2 | Run the Node tests | ✅ done | helper-ok | [#2100](https://github.com/u2giants/popdam3/pull/2100); 151 tests in 23 files, none skipped; [CI on main](https://github.com/u2giants/popdam3/actions/runs/51666126256) |
| 3 | Fix the two known Node failures | ✅ done | lead-only | [#2100](https://github.com/u2giants/popdam3/pull/2100) and [#2099](https://github.com/u2giants/popdam3/pull/2099); routing 17 of 17, thumbnail cache 19 of 19, on Windows and Linux |
| 4 | Run the Python script tests | ✅ done | lead-only | [#2100](https://github.com/u2giants/popdam3/pull/2100); 15 files, 249 tests, none skipped; [CI on main](https://github.com/u2giants/popdam3/actions/runs/51666126256) |
| 5 | Run the embedding-service tests | ✅ done | helper-ok | [#2100](https://github.com/u2giants/popdam3/pull/2100); image service 56 of 56, text service 13 of 13; [embedding tests on main](https://github.com/u2giants/popdam3/actions/runs/51666126238) |
| 6 | Replace the hand-kept lists | ✅ done | helper-ok | [#2102](https://github.com/u2giants/popdam3/pull/2102); same files and counts before and after |

- [x] live proof: [CI on main](https://github.com/u2giants/popdam3/actions/runs/51666126256) and [embedding tests on main](https://github.com/u2giants/popdam3/actions/runs/51666126238), December 24, 2026

## 1. The goal

Every test in the repository runs automatically, so a change that breaks something is noticed the same day. A new test cannot be forgotten.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a principal-engineer review of this repository's long-term maintainability, with a plan filed for each finding. The review compared every test file with the workflows and package scripts, then ran the ones that could run on one computer.

## 4. Scope

**In:**

- The files listed in section 5.
- Replacing hand-kept lists of test files with patterns.
- A check that every test file has a runner.

**NOT in this plan:**

- Writing new product tests.
- Reaching a coverage percentage.
- Tests inside `shared-db/`, which belong to `popcre/shared-db`.
- Making these checks block merges.

## 5. Current state of the code

- There are 387 test files outside `shared-db/`. `.github/workflows/ci.yml` runs the web, edge-function, agent and worker suites, five named scripts and `tools/folder-rename/*.test.mjs`.
- **Node, never run (19):** in `scripts/`: `exact-ingest-names`, `native-character-resolver-client`, `reconcile-primary-thumbnail-cache`, `relink-existing-ai-characters-safety`, `shared-db-live-proof`, `sync-coldlion-prepacks` (all `.test.mjs`), `test-buy-sheet-pack-dates.mjs`, `test-mockup-spaces-route.mjs`, `tests/atomic-ai-character-relink.pg17.test.mjs`, `tests/sg-crawl-replies.test.mjs`; in `supabase/functions/_shared/`: `admin-action-access.test.mjs`, `asset-lookup-groups.test.mjs`, `admin-handlers/sibling-scan-handlers.test.mjs`; in `tests/`: `ai-provider-routing`, `asset-display-name`, `asset-retirement-identity`, `export-table`, `factory-approval-routes`, `hires-backfill`. The review counted by file name, so recount in step 1.
- **Python, never run (19):** fourteen `scripts/test-*.py`; three in `apps/image-embed-worker/tests/`; `apps/text-embed/test_main.py`; `scripts/colab/test_vision_proxy.py`.
- **Node results on the review computer:** all that ran pass, except two. `ai-provider-routing` has 2 passes and 1 failure, because plain Node cannot load a TypeScript parameter property. `reconcile-primary-thumbnail-cache` passes 18 of 19; the failure is a Windows path-to-address conversion.
- **Python results on Linux:** eleven of the thirteen `scripts/test-*.py` that need no database pass. `test-style-tracker-overflow-dates.py` needs the `openpyxl` package. `test-orderlist-settled-exception-executor.py` had 3 errors in 34 tests. All three tests concern the task-gate launcher, which is installed on staff AI machines and not on the test computer. That is the likely cause; it was not confirmed.
- **Not run by the review:** the two Postgres tests, the two `test-*.mjs` scripts, the embedding-service tests (they need machine-learning packages) and the vision proxy test.
- Three Node tests need flags: `exact-ingest-names`, `export-table` and `sibling-scan-handlers` pass with `--experimental-test-module-mocks` and the `tsx` loader.
- `apps/bridge-agent/package.json` and `apps/windows-agent/package.json` list test files by hand. All present files are listed, but a new one would be skipped without a word.
- `.github/workflows/publish-text-embed.yml` builds and deploys the text service without running its tests.

**Corrected during the work (the points above are the review's, kept as written):**

- Sixteen of the 19 Node files remained. `native-character-resolver-client`, `relink-existing-ai-characters-safety` and `atomic-ai-character-relink.pg17` were retired in #2072. `observe-style-group-drift` ran only in its own scheduled workflow, so it was added.
- `ai-provider-routing` hid more than a loading problem. Five cases described the routing used before direct calls came first, and one was a real defect: the worker sent PopDAM's own `:batch` marker to the provider. #2099 fixed it.
- The text service's tests already ran inside its image build when it was published, so its publish workflow did not change. They now run on pull requests too.
- `test:node` does not need the `tsx` loader.

## 6. Findings and root cause

The repository has several test runners, and each one is told which files to take. A file in a folder no runner covers simply never runs, and nothing reports it. `vitest.config.ts` has comments describing two earlier rounds of the same problem.

The lasting fix is not only to add these files. It is a small check that fails when any test file has no runner.

## 7. Approaches considered and rejected

- Rewriting all of them for one test runner: large, and it risks weakening tests that pass today.
- Deleting tests for finished data loads: they guard scripts that can still change shared data. Retire a script and its test together, as a separate decision.
- Adding each file by name to the workflow: that is the pattern that failed.
- Installing the full machine-learning stack in the main CI job: slow. Give those tests their own job.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Every test file is run by a pattern, or is on a short exceptions list with a reason.
- New jobs are advisory and run beside the existing job, so the main check gets no slower.
- A failing test is fixed or explained here. It is not skipped to turn the job green.

**Open, for the implementer to decide:**

- Whether slow embedding tests run on every pull request or only when their folders change. Prefer only when they change.

## 9. The plan

### Step 1. Add the "every test has a runner" check

- **Where:** new `scripts/check-test-runners.mjs`, its test, and `scripts/test-runners.json`
- **Change:** List tracked test files by name pattern (`.test.*`, `.spec.*`, `.vitest.ts`, `test-*.mjs`, `test-*.py`, `test_*.py`), leaving out `shared-db/`. `test-runners.json` maps patterns to the command that runs them, plus exceptions with reasons. Fail when a file matches nothing or an exception no longer exists.
- **Behavior when done:** It prints exactly the orphan files, which replaces the review's estimate.
- **Depends on:** nothing
- **You'll know it worked when:** it lists the files in section 5, or this issue is updated with the corrected list
- **Who:** `lead-only` — its rules decide what counts as covered

### Step 2. Run the Node tests

- **Where:** `package.json` (new script `test:node`) and a new job in `.github/workflows/ci.yml`
- **Change:** Run `node --test` with the `tsx` loader and `--experimental-test-module-mocks` over `tests/*.test.mjs`, `scripts/*.test.mjs`, `scripts/tests/*.test.mjs`, `supabase/functions/_shared/**/*.test.mjs` and the two `scripts/test-*.mjs`. Give the Postgres test the same database service the measurement tests use.
- **Behavior when done:** All Node tests run together from one command.
- **Depends on:** step 1
- **You'll know it worked when:** the job runs every listed file and shows a pass count
- **Who:** `helper-ok` — the files, flags and an example job are named
- **Stop and ask the lead if:** a test fails for a reason other than the two in step 3, or wants a real service or key

### Step 3. Fix the two known Node failures

- **Where:** `tests/ai-provider-routing.test.mjs`; `scripts/reconcile-primary-thumbnail-cache.test.mjs` and its script
- **Change:** For the first, make the module load under the job's loader. With `tsx` it failed because the loader did not see `applyCentralAiKeys`, although the worker exports it. Find out why, or move that test into the worker's own suite. For the second, convert paths with `pathToFileURL`.
- **Behavior when done:** Both pass on Windows and Linux, and still test what they did before.
- **Depends on:** step 2
- **You'll know it worked when:** both files pass in CI and on Windows
- **Who:** `lead-only` — the first cause is not fully understood

### Step 4. Run the Python script tests

- **Where:** a new job in `.github/workflows/ci.yml`
- **Change:** On Linux, install pinned `openpyxl` and run every `scripts/test-*.py`. Give the Postgres one a database service. First settle the 3 errors in the settled-exception test: if the missing task-gate launcher is the cause, give the test a stand-in launcher rather than installing the real one.
- **Behavior when done:** All fourteen run on every pull request.
- **Depends on:** step 1
- **You'll know it worked when:** the job shows a test count for each file, and none reports zero tests
- **Who:** `lead-only` — one failure needs a decision about its stand-in

### Step 5. Run the embedding-service tests

- **Where:** `apps/image-embed-worker/tests/`, `apps/text-embed/test_main.py`, `scripts/colab/test_vision_proxy.py`, `.github/workflows/publish-text-embed.yml`
- **Change:** Add a job that installs each service's own requirements with processor-only builds and runs its tests when its folder changes. In the publish workflow, run the text service's tests before building.
- **Behavior when done:** A broken embedding service is caught before it is published.
- **Depends on:** step 1
- **You'll know it worked when:** the jobs pass on a pull request that touches each folder
- **Who:** `helper-ok` — each folder has its own requirements file
- **Stop and ask the lead if:** a test needs a graphics card, downloads a model over 1 GB, or takes over 10 minutes

### Step 6. Replace the hand-kept lists

- **Where:** `apps/bridge-agent/package.json`, `apps/windows-agent/package.json`
- **Change:** Replace the named files in each `test` script with patterns. Compare the number of tests before and after. Keep the factory-approval test on Windows only, through the exceptions list.
- **Behavior when done:** A new agent test runs without editing a list.
- **Depends on:** step 1
- **You'll know it worked when:** test counts are equal or higher, and an added sample test is picked up
- **Who:** `helper-ok` — the before-and-after count proves it
- **Stop and ask the lead if:** the count falls or a newly included test fails

### Adversarial cases

N/A: this plan runs existing tests and handles no outside input in the product.

## 10. Tests required

- `check-test-runners` tests: reports an uncovered file, accepts a covered file, rejects an exception with no reason, rejects an exception for a deleted file.
- Every file in section 5 appears in a CI log with a pass count.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- `node --test` exits 0 when a pattern matches no files. Check the count, not only the color.
- `test-apply-orderlist-production-date-plan.py` prints extra text after its result; read its exit code.
- Several Python tests need Unix file permissions and fail on Windows for that reason alone.
- No test may use production addresses or keys. `shared-db-live-proof.test.mjs` tests the tool and does not contact a database.
- Root tests need the agents' packages installed first; copy the order from the existing job.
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

- [x] `check-test-runners` passes with no unexplained exceptions.
- [x] Each former orphan shows a pass count in CI.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** Tests that were never run may fail for old reasons and cause noise. The jobs are advisory, and each failure is recorded here.

**Rollback:** Remove the new jobs. No product code depends on them.

**Open questions, answered:** The missing launcher did cause the 3 errors; those tests now use a stand-in. Every test the review could not run now runs and passes.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2056 (Run the tests that exist but never run).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 3, 4. Hand these to your helper, in this order, once their dependencies are met: 2, 5, 6.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Every file, its measured result and the flags it needs are listed.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. It separates what passed, what failed and what was not run.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
