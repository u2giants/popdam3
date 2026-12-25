---
summary: "Issue 2106 plan, architecture review rank 3 of 8. Republish the website when a rule it shares with the server changes. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2106, or changing the code its section 5 names
---

# Plan: Republish the website when a rule it shares with the server changes (issue 2106)

Issue: https://github.com/u2giants/popdam3/issues/2106

Handoff: [HANDOFF.d/2026-12-24T2002Z-916-alien-claude-architecture-plans.md](../../HANDOFF.d/2026-12-24T2002Z-916-alien-claude-architecture-plans.md) · Review report: [audit-2026-12-24-architecture.md](../audit-2026-12-24-architecture.md)

Impact rank: **3 of 8** in the architecture review. Severity: **Medium**. The website is built partly from server rule files. For 11 of the 12, a change updates the server and not the website.

Written December 24, 2026 by Claude from the December 24, 2026 architecture review. Plan only; nothing has been changed. Code references are to `main` at `39dda186c`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Write the test first | ✅ done | helper-ok | #2273. It failed first and named 10 files. In CI it only warns; it named a real new import on #2331 |
| 2 | Add the missing files | ✅ done | helper-ok | #2273. `model-pool-core.ts` and `direct-batch-model.ts` are no longer built into the website, so they are left out. `path-rules.generated.ts`, new since #2331, is added with this update |
| 3 | Say it where people look | ✅ done | helper-ok | #2273. `docs/deployment.md`, CI path filters |
| 4 | Prove it live | ✅ done | lead-only | #2298 changed only `semantic-floor.ts` and started [website release 51726862368](https://github.com/u2giants/popdam3/actions/runs/51726862368) and [function deployment 51726862212](https://github.com/u2giants/popdam3/actions/runs/51726862212). Both succeeded; the live site served `72c1193d`, the merged commit, at 12:23 AM EST on December 25, 2026 |

- [x] live proof

## 1. The goal

When a shared rule changes, the server and the website always change together. Staff never see a screen that follows an old rule.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for an architecture review of this repository, with a plan filed for each finding. The review listed every file that ends up in the website and compared it with the list of files that cause the website to be published. The gap was found by reading and by building the website's file list. No wrong result on a live screen was found.

## 4. Scope

**In:**

- The list of files that trigger `.github/workflows/publish-frontend.yml`.
- An advisory test that keeps the list right.

**NOT in this plan:**

- Copies of rules in the agents and the worker: [issue 2061](https://github.com/u2giants/popdam3/issues/2061).
- The sandbox site, which already watches the whole shared folder.
- Moving the shared files to a new folder.
- Any change to `ci.yml`.

## 5. Current state of the code

- The website's code is in `src/`, but it also imports rules from `supabase/functions/_shared/`.
- Building the file list from `src/main.tsx` shows 12 shared files in the website: `operation-policy.js`, `search-access.ts`, `image-similarity-config.ts`, `product-code.ts`, `folder-rules/core.mjs`, `folder-rules/guard.mjs`, `folder-rules/rules.json`, `mg-lookup.ts`, `config-utils.ts`, `semantic-floor.ts`, `ingestion-rules.ts`, `model-pool-core.ts`. `src/hooks/useSecretFingerprint.ts` also imports `direct-batch-model.ts`, though that file did not end up in the built list.
- `publish-frontend.yml` watches only `operation-policy.js` and its `.d.ts`.
- `publish-sandbox.yml` watches `supabase/functions/_shared/**`.
- `deploy-supabase.yml` deploys the server functions when a shared file changes. So the server gets the new rule at once and the website keeps the old one until some other website change is merged.
- `scripts/frontend-publish/workflow-contracts.test.mjs` already reads both lists and runs in `npm test` through `pretest`.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

Six merged changes since October 1, 2026 touched one of these files and did not publish the website: `10a5025cc`, `6fa6e1928` (formatting only), `bf244ee37`, `298a2bf1c`, `c76ce3c3c` and `747611e3d`. In the case checked, another website change was merged 19 minutes later (December 4, `747611e3d` then `8bd41676b`), which hid the gap. That is luck, not protection.

About 127 of the 261 changes to the shared folder since October 1 touched nothing else that publishes the website. Watching the whole folder would add up to that many releases, most with no difference.

## 7. Approaches considered and rejected

- Watching `supabase/functions/_shared/**`, as the sandbox does: up to about 127 extra production releases in 12 weeks, nearly all identical.
- Copying the rules into `src/`: creates the hand-kept copies issue 2061 is removing.
- Publishing the website on every merge: same cost, and it hides which change caused a problem.
- Relying on someone to remember: that is how the gap appeared.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- The list names exact files, or a folder when the website uses all of it (`folder-rules/**`).
- A test keeps the list right. It works from the website's real imports, including imports of imports.
- The test is advisory. It may not block a merge by itself (owner ruling, October 30, 2026).

**Open, for the implementer to decide:**

- How the test finds imports. Suggested: `esbuild` with `metafile`, already installed with Vite; it takes a few seconds. A text search misses imports of imports.

## 9. The plan

One pull request is enough for steps 1 to 3. Re-read the later steps before starting each one.

### Step 1. Write the test first

- **Where:** `scripts/frontend-publish/workflow-contracts.test.mjs`
- **Change:** Build the list of files the website uses from `src/main.tsx` with `esbuild` (`bundle: true`, `write: false`, `metafile: true`, alias `@` to `src`, image and font files loaded as data). Keep the ones outside `src/` and `node_modules/`. Add `direct-batch-model.ts` by name. Each must be matched by the production list, using the `pushPaths` helper already in the file.
- **Behavior when done:** The test names every file that is missing.
- **Depends on:** nothing
- **You'll know it worked when:** it fails today and names the files in section 5 other than `operation-policy.js`
- **Who:** `helper-ok` — the method, file and expected result are given
- **Stop and ask the lead if:** the list differs from section 5

### Step 2. Add the missing files

- **Where:** `.github/workflows/publish-frontend.yml`, `on.push.paths`
- **Change:** Add each file the test names. Use `supabase/functions/_shared/folder-rules/**` for that folder.
- **Behavior when done:** A change to any of them publishes the website.
- **Depends on:** step 1
- **You'll know it worked when:** the step 1 test passes and the existing "every file that publishes production also publishes the sandbox" test still passes
- **Who:** `helper-ok` — the exact lines are named by the test
- **Stop and ask the lead if:** another open pull request changes this file

### Step 3. Say it where people look

- **Where:** `docs/deployment.md`, the website section
- **Change:** Add two sentences: which shared files publish the website, and that the test keeps the list.
- **Behavior when done:** A reader learns that the shared folder feeds the website.
- **Depends on:** step 2
- **You'll know it worked when:** the sentences name the test file
- **Who:** `helper-ok` — the content is given
- **Stop and ask the lead if:** the guide says something that contradicts it

### Step 4. Prove it live

- **Where:** The Actions page and the live site
- **Change:** After the merge, wait for the next change to one of these files, or make a harmless comment change to `semantic-floor.ts` if none is due that day. Check that the website is published and that its version is the merged one.
- **Behavior when done:** Server and website carry the same change.
- **Depends on:** step 2
- **You'll know it worked when:** the run link and the live version are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A: the only inputs are this repository's own files.

## 10. Tests required

- The test in step 1: `node --test scripts/frontend-publish/workflow-contracts.test.mjs`.
- `scripts/frontend-publish/publish-frontend-contract.test.mjs` must stay green.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- `npm test` runs `pretest`, which includes this test file. If the new check would make a required check fail, print the missing files as a warning in CI and fail only when run by hand, so it stays advisory.
- [Issue 2056](https://github.com/u2giants/popdam3/issues/2056) holds `ci.yml`. This plan does not need it.
- Publishing the website replaces the page people are using on their next load.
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

- [x] Every shared file the website uses is in the publishing list.
- [x] A new shared import that is not in the list is reported by a test.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A few more website releases. About six in 12 weeks would have been added.

**Rollback:** Revert the pull request.

**Open questions:** None that block the work.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2106 (Republish the website when a rule it shares with the server changes).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 4. Hand these to your helper, in this order, once their dependencies are met: 1, 2, 3.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Section 9 also says which other issues must land first.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
