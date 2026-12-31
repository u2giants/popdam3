---
summary: "Issue 2057 plan, maintainability review rank 5 of 10. Split the agent and admin services by feature. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2057, or changing the code its section 5 names
---

# Plan: Split the agent and admin services by feature (issue 2057)

Issue: https://github.com/u2giants/popdam3/issues/2057

Handoff: [HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md](../../HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md) · Review report: [audit-2026-12-24-maintainability.md](../audit-2026-12-24-maintainability.md)

Impact rank: **5 of 10** in the maintainability review. Severity: **Medium**. One 5,359-line file answers about 70 kinds of request from every agent, so any change to it puts all of them at risk.

Written December 24, 2026 by Claude from the December 24, 2026 maintainability review. Done December 31, 2026. Code references are to `main` at `d09e8137`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Pin the routes and the text-reading tests | ✅ done | lead-only | [2797](https://github.com/u2giants/popdam3/pull/2797) |
| 2 | Move the style-guide handlers | ✅ done | helper-ok | [2798](https://github.com/u2giants/popdam3/pull/2798) |
| 3 | Move PDF, clean-up, audit and check-in handlers | ✅ done | helper-ok | [2799](https://github.com/u2giants/popdam3/pull/2799) [2800](https://github.com/u2giants/popdam3/pull/2800) [2801](https://github.com/u2giants/popdam3/pull/2801) [2802](https://github.com/u2giants/popdam3/pull/2802) [2803](https://github.com/u2giants/popdam3/pull/2803) |
| 4 | Move assets, rendering, scanning and registration | ✅ done | lead-only | [2804](https://github.com/u2giants/popdam3/pull/2804) [2805](https://github.com/u2giants/popdam3/pull/2805) [2806](https://github.com/u2giants/popdam3/pull/2806) [2807](https://github.com/u2giants/popdam3/pull/2807) [2808](https://github.com/u2giants/popdam3/pull/2808) [2809](https://github.com/u2giants/popdam3/pull/2809) |
| 5 | Move and divide the heartbeat | ✅ done | lead-only | [2810](https://github.com/u2giants/popdam3/pull/2810) moved, [2811](https://github.com/u2giants/popdam3/pull/2811) divided |
| 6 | Finish admin-api | ✅ done | helper-ok | [2812](https://github.com/u2giants/popdam3/pull/2812) [2813](https://github.com/u2giants/popdam3/pull/2813) [2814](https://github.com/u2giants/popdam3/pull/2814) |
| 7 | Prove it live | ✅ done | lead-only | a line per release in the comments of the issue |

- [x] live proof: December 31, 2026, in the comments of the issue

## 1. The goal

A change to one agent feature, such as rendering, can be made and tested without reading or risking the others. Agents and Settings screens notice nothing.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a principal-engineer review of this repository's long-term maintainability, with a plan filed for each finding. The two service files were the largest hand-written files found in the server code, and the check-in function was the most tangled function in the repository.

## 4. Scope

**In:**

- Moving handlers out of `agent-api/index.ts` and `admin-api/index.ts` into feature files.
- Dividing `handleHeartbeat` into named parts after it is moved.

**NOT in this plan:**

- Changing any request, response, status code or permission.
- Fixing dropped errors (see [Report database failures instead of treating them as "nothing found"](https://github.com/u2giants/popdam3/issues/2054)) or the status record (see [Stop agent status updates from erasing settings and commands](https://github.com/u2giants/popdam3/issues/2053)).
- Splitting into separately deployed functions.
- Database changes.

## 5. Current state of the code

- `supabase/functions/agent-api/index.ts` has 5,359 lines. The router is at about `:5195-5359`. `handleHeartbeat` (`:302`) has 714 lines; `handleIngest` (`:1125`) 429; `handleCompleteStyleGuideCrawl` (`:3510`) 342.
- `supabase/functions/admin-api/index.ts` has 2,091 lines. The router is at `:1708-2091` and contains three inline handlers (`dismiss-ai-sentinel`, `snooze-ai-sentinel`, `reset-pdf-text-sample`). Tagging-comparison and PDF handlers are still inline at `:950-1705`.
- The pattern to copy exists: the TIFF agent handlers live in `_shared/agent-handlers/tiff.ts` (issue 1200 item 10, pull request 1220), and most admin handlers live in `_shared/admin-handlers/`.
- Permissions for admin actions are held in one place, `_shared/admin-action-access.ts`, and an unlisted action requires an administrator.
- Eleven test files read or name the text of `agent-api/index.ts`, including `heartbeat-command-deferral.test.ts`, `heartbeat-config-keys.test.ts`, `claim-identity.test.ts`, `agent-update-asset-retry.test.ts`, `style-grouping.test.ts`, `sg-nas-handlers.test.ts`, `snapshot-handlers.test.ts`, both `style-group-assignment.test.ts` files, `core-licensor-property-contract.test.ts` and `sibling-scan-claim.test.ts`.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

Each agent feature was added to the same file because the router was there. The file now mixes sign-in, scanning, rendering, style guides, PDF work, clean-up jobs and check-in proof. Helpers in the middle are used by several of them, so nobody can see what a change touches.

`handleHeartbeat` scored 181 on a branch-count measure made for this review. Read that as "far more paths than anyone can test", not as an exact figure. It saves status, claims six kinds of work and builds the reply in one pass.

## 7. Approaches considered and rejected

- Separate deployed functions per feature: agents call one address, and installed agents cannot all change at once.
- Rewriting while moving: a pure move can be checked by comparison; a rewrite cannot.
- One large move: a mistake would be hard to find, and it would conflict with other open work.
- A web framework for routing: it adds a dependency and solves none of the size problem.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Each pull request moves one feature and changes no behavior.
- Agent handlers go in `_shared/agent-handlers/<feature>.ts`; admin handlers go in `_shared/admin-handlers/<feature>-handlers.ts`.
- The routers and sign-in stay in the two `index.ts` files. The action names stay as they are.
- Tests that cut code out of `index.ts` as text are changed to import the function.

**Open, for the implementer to decide:**

- Exact file names, if a clearer one appears.
- Whether a helper used by two features gets its own file. Prefer that over one feature importing another.

## 9. The plan

Each step is its own pull request and a natural place to stop. Re-read the later steps before starting each one. Do [Stop agent status updates from erasing settings and commands](https://github.com/u2giants/popdam3/issues/2053) before step 5 if possible, so the heartbeat is not changed twice.

### Step 1. Pin the routes and the text-reading tests

- **Where:** new `supabase/functions/_shared/agent-routes.test.ts`; the tests listed in section 5
- **Change:** Write down every action name of both services in a test. Move `acceptedCommandDeferral`, `getConfigKeysForAgent` and the style-group assignment helpers to `_shared/agent-handlers/` files, and make the tests import them. For a test that checks wording in the source, point it at the folder, not one file.
- **Behavior when done:** Moving code later cannot lose a route or break a test for no reason.
- **Depends on:** nothing
- **You'll know it worked when:** `agent-api keeps every action` and `admin-api keeps every action` pass, and no test slices text out of `index.ts`
- **Who:** `lead-only` — it decides what the safety net checks

### Step 2. Move the style-guide handlers

- **Where:** `agent-api/index.ts:3437-4175` to `_shared/agent-handlers/style-guides.ts`
- **Change:** Move the crawl, style-guide render and style-guide PDF text handlers with their private helpers. Change only imports and exports.
- **Behavior when done:** Style-guide work is in one file.
- **Depends on:** step 1
- **You'll know it worked when:** `git diff --color-moved=dimmed-zebra` shows only moved lines plus imports, and all tests pass
- **Who:** `helper-ok` — it is a move that a comparison proves
- **Stop and ask the lead if:** a helper is also used elsewhere, or a moved line must change

### Step 3. Move PDF, clean-up, audit and check-in handlers

- **Where:** `agent-api/index.ts:4175-5195` to `pdf-backfill.ts`, `pdf-text-sample.ts`, `maintenance-scans.ts`, `compat-audit.ts` and `checkin-verification.ts` in `_shared/agent-handlers/`
- **Change:** One pull request per file, same rules as step 2. Include the inline `load-ai-ignore-list` and `mark-ai-ignored` cases with the maintenance scans.
- **Behavior when done:** The end of the file is only the router.
- **Depends on:** step 1
- **You'll know it worked when:** the same comparison and tests, per file
- **Who:** `helper-ok` — it is a move that a comparison proves
- **Stop and ask the lead if:** a helper is also used elsewhere, or a moved line must change

### Step 4. Move assets, rendering, scanning and registration

- **Where:** `agent-api/index.ts:163-206`, `:1019-3435` to `registration.ts`, `ingest.ts`, `asset-changes.ts`, `render-queue.ts`, `scan-control.ts` and `sibling-hygiene.ts`
- **Change:** Same rules. Move `handleIngest` last, by itself. Do not divide it yet.
- **Behavior when done:** Each file covers one feature and `index.ts` holds sign-in, the router and the heartbeat.
- **Depends on:** steps 2 and 3
- **You'll know it worked when:** the same comparison and tests, per file
- **Who:** `lead-only` — shared helpers here need placement decisions

### Step 5. Move and divide the heartbeat

- **Where:** `handleHeartbeat` to `_shared/agent-handlers/heartbeat.ts`
- **Change:** First move it unchanged. In a second pull request divide it into: save status, load settings, claim work (one function per kind of request), build commands, clear delivered commands. Before dividing, add tests that record the full reply for a bridge agent and a Windows agent when idle and with each kind of pending request.
- **Behavior when done:** Each kind of work can be read and tested alone. Replies are identical.
- **Depends on:** step 1; best after [Stop agent status updates from erasing settings and commands](https://github.com/u2giants/popdam3/issues/2053)
- **You'll know it worked when:** `heartbeat reply is unchanged` passes for every recorded case before and after
- **Who:** `lead-only` — it controls every production agent

### Step 6. Finish admin-api

- **Where:** `admin-api/index.ts:950-1705` and the inline cases at `:2031-2081`
- **Change:** Move the tagging-comparison handlers, PDF handlers and three inline cases to `_shared/admin-handlers/`. Leave `requiredAuth` and the router alone.
- **Behavior when done:** `admin-api/index.ts` holds sign-in, settings, users and the router.
- **Depends on:** step 1
- **You'll know it worked when:** the comparison, the route test and the permission tests pass
- **Who:** `helper-ok` — it follows the existing pattern in that folder
- **Stop and ask the lead if:** a permission or an action name would change

### Step 7. Prove it live

- **Where:** https://dam.designflow.app and the agent pages in Settings
- **Change:** After each deployment, watch every agent check in, then use the feature that moved: a scan, a render, a style-guide crawl, a PDF run or a check-in.
- **Behavior when done:** All agents stay connected and each feature works.
- **Depends on:** each merged step
- **You'll know it worked when:** a line per step is recorded on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A: requests, sign-in and permission checks do not change. The route tests in step 1 and the existing `admin-action-access` test prove that no action is lost or opened to more people.

## 10. Tests required

- `agent-api keeps every action`, `admin-api keeps every action`, `heartbeat reply is unchanged`.
- Existing permission tests, including `admin-action-access.test.mjs`, which CI does not run today (see [Run the tests that exist but never run](https://github.com/u2giants/popdam3/issues/2056)). Run it by hand until it does.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Merging deploys at once to all agents. Merge one move at a time, in working hours, while someone can watch.
- Code that runs when a file loads, such as caches and constants, must still run once. Move it with its only user or give it its own file.
- `apps/bridge-agent/src/sg-ingest-filter.ts` refers to this file in a comment; update it.
- Imports in edge functions need the `.ts` ending.
- Run `deno fmt` before pushing: the format workflow otherwise adds a commit to the branch.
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

- [x] `agent-api/index.ts` and `admin-api/index.ts` hold no feature handlers beyond those named above.
- [x] No new handler file is over about 900 lines, or the reason is written here.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A missed import stops the whole service at start. Type-checking first (see [Type-check the server functions before they deploy](https://github.com/u2giants/popdam3/issues/2055)) and the immediate live check cover it.

**Rollback:** Revert the one pull request that moved the feature.

**Decided:** `handleIngest` is not divided. It is the one long function left (its file has 498 lines), but it does one job, and nothing asks for a change there now. Divide it with recorded replies, as `heartbeat-reply.test.ts` does, when a change needs it.

**What differs from the plan:** the list of agent messages is `_shared/agent-contract.ts` (issue 2108), so step 1 added only the list for `admin-api`, `_shared/admin-routes.test.ts`. `handleRegister` receives the sign-in as an argument, because sign-in stays in `index.ts`. `_shared/admin-handlers/agent-handlers.ts` (1,381 lines) was there before and is not part of this plan.

**Left over:** a comment in `apps/bridge-agent/src/sg-ingest-filter.ts` still says the server's list of file types is in `agent-api/index.ts`; it is in `_shared/agent-handlers/style-guides.ts`. Changing it publishes a bridge release, so change it with the next one.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2057 (Split the agent and admin services by feature).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 4, 5, 7. Hand these to your helper, in this order, once their dependencies are met: 2, 3, 6.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Line ranges, target files and the proof for each move are given.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. The text-reading tests, which are the main trap, are named.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
