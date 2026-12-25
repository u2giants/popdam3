---
summary: "Issue 2059 plan, maintainability review rank 7 of 10. Turn on the web app's safety checks and remove unused code. Read its STATUS first."
kind: plan
status: done
read-when: Asking why the web type check is strict or a web file was removed, or how issue 2059 was proved
---

# Plan: Turn on the web app's safety checks and remove unused code (issue 2059)

Issue: https://github.com/u2giants/popdam3/issues/2059

Handoff: [HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md](../../HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md) · Review report: [audit-2026-12-24-maintainability.md](../audit-2026-12-24-maintainability.md)

Impact rank: **7 of 10** in the maintainability review. Severity: **Medium**. The web app's compiler is told to ignore missing values, a common cause of blank screens. Only 24 places need fixing to turn that on.

Written December 24, 2026 by Claude from the December 24, 2026 maintainability review. Plan only; nothing has been changed. Code references are to `main` at `d09e8137`. Line numbers drift, so find the named function first.

## STATUS

All steps are done.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Fix the 24 missing-value errors | ✅ done | helper-ok | [#2094](https://github.com/u2giants/popdam3/pull/2094), `cf22cd81`. 27 places, not 24: `noImplicitAny: false` had hidden three. Live and seen signed in |
| 2 | Remove the 63 unused items | ✅ done | helper-ok | [#2095](https://github.com/u2giants/popdam3/pull/2095), `8b09d54f`. Live and seen signed in |
| 3 | Turn the settings on | ✅ done | helper-ok | [#2120](https://github.com/u2giants/popdam3/pull/2120), `fa7de6de`. A throwaway unused import makes the type check fail. Live and seen signed in |
| 4 | Remove unused files | ✅ done | lead-only | Server file: [#2101](https://github.com/u2giants/popdam3/pull/2101), `b15309aa`, live, agents calling normally. Web files: [#2122](https://github.com/u2giants/popdam3/pull/2122), `648a562f`, live and seen signed in |
| 5 | Review the 13 effect warnings | ✅ done | lead-only | [#2123](https://github.com/u2giants/popdam3/pull/2123), `e8ec5cc0`. 0 effect warnings left. Two real faults fixed: the scan monitor could show the older of two finished scans, and Master Data's delete check could read an old state. Live and seen signed in |
| 6 | Prove it live | ✅ done | lead-only | Both sites serve `e8ec5cc0`; [signed-in check](https://github.com/u2giants/popdam3/issues/2059#issuecomment-8047641263) |

- [x] live proof: [signed-in check on `e8ec5cc0`](https://github.com/u2giants/popdam3/issues/2059#issuecomment-8047641263), December 24, 2026

## 1. The goal

The compiler warns before release when a screen could fail on missing information. Developers no longer read code that nothing uses.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a principal-engineer review of this repository's long-term maintainability, with a plan filed for each finding. The review switched on the stricter compiler settings in a scratch copy and counted the results.

## 4. Scope

**In:**

- Compiler and lint settings for `src/`.
- The 24 strict errors and 63 unused items.
- Files that nothing uses.

**NOT in this plan:**

- The 334 lint warnings about the loose type `any`.
- The server functions (see [Type-check the server functions before they deploy](https://github.com/u2giants/popdam3/issues/2055)).
- Dividing large screens (see [Break up the three largest screens](https://github.com/u2giants/popdam3/issues/2060)).
- Visual changes.

## 5. Current state of the code

- `tsconfig.app.json` has `strict`, `noImplicitAny`, `noUnusedLocals` and `noUnusedParameters` set to false. `eslint.config.js:23` turns `no-unused-vars` off. The worker and agents already use strict settings.
- `npm run typecheck` passes with 0 errors. Adding `--strict` gives 24 errors in 12 files, all about missing or unknown values.
- The 24: `AppHeader.tsx:396,401`; `StyleGroupDetailPanel.productionOrders.test.tsx:93,148`; `AiTaggingSection.tsx:206` (two); `DirectoryBrowserTab.tsx:89,90,94`; `PdfBackfillCard.tsx:195,196`; `StyleGuideCrawlTab.tsx:102,127`; `AgentStatus.tsx:185`; `SpacesAndFolders.tsx:228`; `Index.tsx:250,251`; `PopSGLibraryPage.tsx:187`; `AgentStatusSection.tsx:357,358,362,367,370`; `StylesPage.tsx:1242`.
- Adding the two unused-code settings gives 63 unused items in 42 files, mostly leftover imports and variables.
- Lint reports 0 errors and 380 warnings: 334 loose types, 30 about refresh exports, 13 about effect dependencies and 3 others.
- Nothing uses `src/App.css`, `src/components/ui/skeleton.tsx`, `toast.tsx` or `toggle.tsx`.
- Only tests use `src/components/settings/ai-settings/AiFeaturesTab.tsx` (593 lines), `src/hooks/useSecretFingerprint.ts` and `supabase/functions/_shared/ai-provider-catalog.ts`. `docs/plans/issue-1551-shared-admin-portal.md` names the first and third as the source for the shared admin portal. Issue 1551 is closed.
- Not dead, although they look it: `maintenance-controller.ts` (started from the command line), `live-migration-contract.ts` (test helper) and `generated-psg2-fixture.ts` (used by the PopSG settings page).
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

The settings are the relaxed defaults of the starter template the web app began with. They were never tightened, although the rest of the repository was. The cost is now small: 24 errors. It grows with every new screen.

Unused code collected because both tools that would report it are switched off.

## 7. Approaches considered and rejected

- Silencing the 24 with `!` or `any`: it keeps the blank-screen risk and removes the warning.
- Turning the settings on file by file: 24 errors do not need a gradual scheme.
- Removing all 334 loose types at the same time: large, and most come from missing database types.
- Deleting every file with no import: several are started in other ways, as listed above.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Fix each strict error by deciding what the screen shows when the value is missing. Normally that is the empty state it already has.
- After the clean-up, `strict`, `noUnusedLocals` and `noUnusedParameters` stay on. They run in the existing type check, so no new required check is added.
- A parameter that must stay but is unused starts with an underscore.

**Open, for the implementer to decide:**

- Whether the three files used only by tests go. Step 4 gives the test: they go if the shared admin portal has replaced them.

## 9. The plan

### Step 1. Fix the 24 missing-value errors

- **Where:** the 12 files listed in section 5
- **Change:** Handle the missing value in each. Do not use `!`, `any` or a cast to hide it.
- **Behavior when done:** Each screen looks the same with data and shows its empty state without it.
- **Depends on:** nothing
- **You'll know it worked when:** `npx tsc --noEmit -p tsconfig.app.json --strict` reports 0 errors and `npm test` passes
- **Who:** `helper-ok` — the compiler names each place and confirms each fix
- **Stop and ask the lead if:** it is not clear what the screen should show, or the fix would change a save or a query

### Step 2. Remove the 63 unused items

- **Where:** files listed by `npx tsc --noEmit -p tsconfig.app.json --noUnusedLocals --noUnusedParameters`
- **Change:** Delete unused imports, variables and functions. If the unused value comes from a call, keep the call when it does something, such as fetch or subscribe.
- **Behavior when done:** No screen changes.
- **Depends on:** nothing; use a separate pull request from step 1
- **You'll know it worked when:** the command reports 0 and `npm run build` passes
- **Who:** `helper-ok` — the compiler lists each item
- **Stop and ask the lead if:** the unused item looks like an unfinished feature, or its call has an effect

### Step 3. Turn the settings on

- **Where:** `tsconfig.app.json`
- **Change:** Set `strict`, `noUnusedLocals` and `noUnusedParameters` to true and remove the separate `noImplicitAny: false`.
- **Behavior when done:** New code is held to the same standard as the rest of the repository.
- **Depends on:** steps 1 and 2
- **You'll know it worked when:** `npm run typecheck` passes, and a throwaway unused import makes it fail
- **Who:** `helper-ok` — it is a three-line change with a clear test
- **Stop and ask the lead if:** new errors appear beyond those fixed

### Step 4. Remove unused files

- **Where:** the files named in section 5
- **Change:** Delete the four that nothing uses, and the packages `@radix-ui/react-toast` and `@radix-ui/react-toggle` if nothing else imports them. For the three used only by tests, check that the live AI Settings page does not need them and that the shared admin portal has its own copy. If so, delete each with its test. If not, record why it stays.
- **Behavior when done:** Every remaining file is used, or has a written reason.
- **Depends on:** step 3
- **You'll know it worked when:** `npm run build` passes, and searching for each name finds nothing outside `docs/`
- **Who:** `lead-only` — it must confirm another application no longer needs the code

### Step 5. Review the 13 effect warnings

- **Where:** the files named by the lint rule `react-hooks/exhaustive-deps`
- **Change:** For each, decide whether the effect can use an old value. Fix those that can. For the rest, add a comment that says why the list is right.
- **Behavior when done:** No screen acts on out-of-date information.
- **Depends on:** step 3
- **You'll know it worked when:** the rule reports 0 warnings without a comment
- **Who:** `lead-only` — adding a dependency can cause repeated requests

### Step 6. Prove it live

- **Where:** https://dam.designflow.app and the PopSG site
- **Change:** After deployment open the library, a style group, Master Data, and the Settings pages touched in step 1, with the browser console open. Take screenshots before and after.
- **Behavior when done:** Screens look the same and the console shows no new errors.
- **Depends on:** steps 1 to 5 deployed
- **You'll know it worked when:** the screenshots and console result are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A: no outside input is handled differently. Missing values come from PopDAM's own services and are covered by the tests in section 10.

## 10. Tests required

- For each file in step 1 that shows data, one test that renders it with the value missing, unless an existing test does so. Start with `AgentStatusSection` and `DirectoryBrowserTab`.
- The compiler settings are the lasting test for the rest.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- `npm run build` runs the type check, so a new error stops the web release. Land step 3 on its own.
- Other open branches may add code the stricter settings reject. Rebase just before merging step 3.
- Some tests read source files as text. Removing an import can break one without a real fault.
- The PopSG site is built from the same `src/`. Check both.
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

- [x] The three settings are on in `tsconfig.app.json`.
- [x] Every file listed as unused is gone or has a written reason to stay.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A removed "unused" call that did have an effect. Reviewing each removed call and the live check cover it.

**Rollback:** Revert the pull request. Settings and deletions are separate, so each can be reverted alone.

**Open questions:** none. The POP Admin Portal has its own copy of the AI features screen and the provider catalog, so the files used only by tests were removed (step 4).

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2059 (Turn on the web app's safety checks and remove unused code).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 4, 5, 6. Hand these to your helper, in this order, once their dependencies are met: 1, 2, 3.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. All 24 places are listed, and the command that lists the 63 is given.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. Files that look dead but are not are named, and the 334 loose types are kept out on purpose.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
