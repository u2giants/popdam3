---
summary: "Issue 2185 plan, best-practices review rank 3 of 11. Show a message instead of a blank page when the website fails. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2185, or changing the code its section 5 names
---

# Plan: Show a message instead of a blank page when the website fails (issue 2185)

Issue: https://github.com/u2giants/popdam3/issues/2185

Handoff: [HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md](../../HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md) · Review report: [audit-2026-12-24-best-practices.md](../audit-2026-12-24-best-practices.md)

Impact rank: **3 of 11** in the best-practices review. Severity: **Medium**. If any screen hits an error, or a page file is missing after a release, the whole website goes blank, with no message and no record.

Written December 24, 2026 by Claude from the December 24, 2026 best-practices review. Plan only; nothing has been changed. Code references are to `main` at `4af2d58d9`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Add the error screens | ✅ done | lead-only | [#2343](https://github.com/u2giants/popdam3/pull/2343), live December 25, 2026, about 2:02 AM EST; [live check](https://github.com/u2giants/popdam3/issues/2185#issuecomment-8069311580), both sites, desktop and phone |
| 2 | Handle a missing page file | ✅ done | lead-only | [#2343](https://github.com/u2giants/popdam3/pull/2343), live December 25, 2026, about 2:02 AM EST; [old-tab proof](https://github.com/u2giants/popdam3/issues/2185#issuecomment-8069438978): one reload, right page, both sites |
| 3 | Say something when an in-page file fails | ✅ done | helper-ok | [#2343](https://github.com/u2giants/popdam3/pull/2343), live December 25, 2026, about 2:02 AM EST; one test per in-page import |
| 4 | Show that a page is loading | ✅ done | helper-ok | [#2343](https://github.com/u2giants/popdam3/pull/2343), live December 25, 2026, about 2:02 AM EST; test, and checked in a browser at desktop and phone width |
| 5 | Tell us when it happens | ✅ done | lead-only | [#2335](https://github.com/u2giants/popdam3/pull/2335), live December 25, 2026, 12:17 AM EST; [log proof](https://github.com/u2giants/popdam3/issues/2185#issuecomment-8057303377) |
| 6 | Prove it live | ✅ done | lead-only | [Server](https://github.com/u2giants/popdam3/issues/2185#issuecomment-8057303377), [screens and reports](https://github.com/u2giants/popdam3/issues/2185#issuecomment-8069311580), [old tab](https://github.com/u2giants/popdam3/issues/2185#issuecomment-8069438978) |

- [x] live proof

## 1. The goal

When something in the website breaks, the person sees a short message and a way to continue, the rest of the site keeps working, and we find out about it.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); a Windows render agent (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a review of this repository against current best practices, with a plan filed for each finding. The review looked for an error boundary, which React needs to survive an error while drawing a screen, and found none.

## 4. Scope

**In:**

- Errors while drawing a screen, page files that fail to load, and reporting both.
- A visible "loading" state when a page is being fetched.

**NOT in this plan:**

- Loads that fail but do not crash the screen: [issue 2183](https://github.com/u2giants/popdam3/issues/2183).
- Upgrading React or the router. Router upgrades are part of [issue 2036](https://github.com/u2giants/popdam3/issues/2036).
- Buying an outside error-tracking service.

## 5. Current state of the code

- `src/App.tsx` loads about 20 pages with `lazy()` inside one `<Suspense fallback={null}>`. There is no error boundary anywhere in `src/`.
- `src/main.tsx` has no handler for failed page files, no error reporting and no `<StrictMode>`.
- `Dockerfile.ci` ships only the current build. `nginx.conf` answers a missing file under `/assets/` with 404, and correctly tells browsers not to store `index.html`.
- `vite.config.ts` writes `/version.json` with the released commit. Nothing in `src/` reads it. The running page knows its own commit as `__APP_COMMIT__`.
- The project uses React 18.3.
- Nothing for this plan is started.

## 6. Findings and root cause

- **Reproduced:** a test rendered the real `App` at `/privacy` and made that page's import fail. The whole app became empty. The failure was made with a stand-in, not a truly missing file on the server.
- **Why it happens in real life:** page files have names that change with each build, and the server keeps only the newest. A tab left open across a release asks for a file that is gone. The website was released 14 times on December 24, 2026 (UTC), so an open tab will often be behind.
- Browsers may still hold a page file they already fetched, so the fault appears only on pages not yet visited. That makes it look random.
- React removes the whole screen when an error is not caught by a boundary. This is documented React behavior.
- Files also load on demand inside pages: `buy-sheet-import.ts` and `sell-through-export.ts` (`exceljs`), `bamboo-rose-sheet.ts` (`jszip`), `UsersTab.tsx` and `PairingAndPaths.tsx`. A person may have unsaved work on those screens.

## 7. Approaches considered and rejected

- Reloading on Vite's `vite:preloadError` event for every failure: Vite's guide suggests it, but the event also fires for the in-page files above, where a reload would lose unsaved work.
- Keeping old page files on the server: helps, but each image would have to fetch the previous builds, and it does nothing for other errors.
- React 19's `onUncaughtError` and `onCaughtError`: not available in React 18.
- Checking `/version.json` on a timer and nagging people to reload: disturbs everyone to solve a rare problem.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- A reload happens by itself only when a person is moving to a new page, the released version really differs, and it has not just been tried. In every other case show a message with a button.
- An error in one page leaves the header and menu working.
- Reports carry no page contents, names, search text or tokens.

**Decided while building (December 24, 2026):**

- The PopSG reconciliation panel and the chart in the agent settings are parts of a page, not pages. They show a message and never reload by themselves, because the page may hold unsaved work. Step 2 named the PopSG panel for the automatic reload; the locked rule above wins.
- `<StrictMode>` stays off: it could not be tried against live data.
- `UsersTab.tsx` is unchanged: the file it asks for is always part of the main bundle. `PairingAndPaths.tsx` now imports its file normally.

## 9. The plan

### Step 1. Add the error screens

- **Where:** new `src/components/AppErrorBoundary.tsx` with a test; `src/App.tsx`; `src/components/AppLayout.tsx`
- **Change:** Write one class component, which React still requires for this. Use it twice: around the whole app, and around the page area inside `AppLayout`, reset when the address changes. Show "Something went wrong on this page", a Try again button, a Reload button, and the short commit for support. Match the existing design tokens.
- **Behavior when done:** An error in one page shows a message there. The menu still works, and going elsewhere clears it.
- **Depends on:** nothing
- **You'll know it worked when:** tests show a throwing page leaves the header visible, moving to another page recovers, and a throwing header reaches the outer screen
- **Who:** `lead-only` — placement decides what survives

### Step 2. Handle a missing page file

- **Where:** new `src/lib/lazy-page.ts` with a test; every `lazy()` in `src/App.tsx` and the one in `src/pages/popsg/PopSGSettingsPage.tsx`
- **Change:** `lazyPage(importer)` wraps `lazy`. On failure, fetch `/version.json` without caching and compare its `commit` with `__APP_COMMIT__`. If they differ and no reload was tried for that new commit (remember it in `sessionStorage`), reload once. Otherwise throw, so step 1's screen appears.
- **Behavior when done:** A person on an old tab lands on the page they asked for after one quick reload. It can never loop.
- **Depends on:** step 1
- **You'll know it worked when:** tests cover: new version (one reload), same version (message), second failure (message, no reload), `/version.json` unreachable (message), and storage blocked by the browser (message)
- **Who:** `lead-only` — a mistake here could reload forever

### Step 3. Say something when an in-page file fails

- **Where:** the in-page imports listed in section 6
- **Change:** Check that each caller shows a message when the import fails, and add one where it does not: "Could not load this tool. Save your work, then reload." Do not reload by itself.
- **Behavior when done:** No unsaved work is lost to a release.
- **Depends on:** nothing
- **You'll know it worked when:** one test per caller makes the import fail and finds the message
- **Who:** `helper-ok` — five named places and one message
- **Stop and ask the lead if:** the caller has no place to show a message

### Step 4. Show that a page is loading

- **Where:** `src/App.tsx`, the `Suspense` fallback
- **Change:** Replace `null` with the spinner already used in `ProtectedRoute.tsx`, moved to a shared component. Place it so the header stays on screen. Delay it about 200 ms so quick loads do not flash.
- **Behavior when done:** A slow page load looks like loading, not like a fault.
- **Depends on:** step 1
- **You'll know it worked when:** a test finds the spinner during a slow import, and screenshots show it on desktop and mobile widths
- **Who:** `helper-ok` — it reuses an existing part
- **Stop and ask the lead if:** the layout jumps

### Step 5. Tell us when it happens

- **Where:** new edge function `supabase/functions/report-client-error/`, `src/lib/report-error.ts`
- **Change:** The function accepts signed-in people only, checks PopDAM access as the other services do, limits each text to 2,000 characters and each request to 10 KB, masks email addresses with `_shared/log-redact.ts`, and writes one structured error line. The website sends the message, the stack, the page path without its query, and the commit. Call it from the error screens and from `window` `error` and `unhandledrejection` events, at most 5 times per page load. A failed report is ignored on purpose.
- **Behavior when done:** Website errors can be searched in the function logs beside server errors.
- **Depends on:** step 1; follow the access rule from [issue 2035](https://github.com/u2giants/popdam3/issues/2035)
- **You'll know it worked when:** server tests cover signed out, no access, too large, and masked email; a website test shows the limit of 5
- **Who:** `lead-only` — it opens a new way into the server

### Step 6. Prove it live

- **Where:** https://dam.designflow.app and https://sg.designflow.app
- **Change:** Open the site in a tab before a release. After the release, open a page not visited yet and confirm it loads after one reload. Then block one page file in the browser's developer tools, and confirm the message, the working menu and one line in the logs.
- **Behavior when done:** As described in section 1.
- **Depends on:** steps 1 to 5 deployed
- **You'll know it worked when:** screenshots, the log line and both commits are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| Outside input | Hostile case | Test |
|---|---|---|
| `/version.json` | missing, an HTML page, or no `commit` | `lazy-page.test.ts`: message, no reload |
| Page file | fails again after the reload | `lazy-page.test.ts`: message, no second reload |
| Error report | huge text, or not JSON | function test: 413 or 400, nothing logged |
| Error report | contains line breaks or an email address | function test: one JSON line, address masked |
| Error report | sent signed out, or in a flood | function test: 401; website test: at most 5 |

## 10. Tests required

- `AppErrorBoundary.test.tsx`, `lazy-page.test.ts`, one test per in-page import, and the function tests in step 5.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- `__APP_COMMIT__` and `commit` in `/version.json` are both the short hash. `git_sha` is the long one. Compare like with like.
- An error boundary does not catch errors in click handlers or in awaited code. The `window` events in step 5 cover those.
- `src/main.tsx` waits for `sandboxAutoLogin()` before drawing. Keep that order.
- The same build serves PopDAM and PopSG. Check both addresses.
- Use a fresh worktree, a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Declare the task class with `ai-task-gates` before editing. Load the `shared-db-change` skill before any database structure work; structure changes go through `popcre/shared-db`, never a migration in this repository and never an edit under `shared-db/`.
- Merging deploys: `supabase/functions/**` deploys the edge functions, `apps/worker/**` the worker, `apps/windows-agent/**` and `apps/popdam-helper/**` publish new versions, and web changes publish the web app. The bridge agent ships only with a version bump. Merge one step at a time so a problem has one cause.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- Only checks that stop production-data damage or secret leaks may block a merge (owner ruling, October 30, 2026). Any other new check is advisory.
- No step may add a hold, delay or timeout longer than 30 minutes.
- Check visible changes in a browser, on desktop and mobile widths.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or file-server paths.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run lint`, `npm run typecheck`, `npm test`. The root suite also needs `npm ci --prefix apps/windows-agent`, the `packages/path-filters` build, and `npm ci` plus `npm run pretest` in `apps/bridge-agent`; copy the exact order from `.github/workflows/ci.yml`. Run the web app with `npm run dev` (port 8080).
- Supabase and Railway connections are available to AI sessions. Use them to read logs and settings only.
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value.

## 13. Definition of done, risks and open questions

**Done when:**

- [x] An error in one page leaves the menu usable.
- [x] An old tab recovers by itself once, and never loops.
- [x] Website errors appear in the logs without personal details.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A wrong reload rule could loop. The stored marker and its tests exist for that reason.

**Rollback:** Revert the pull request. The reporting function can stay; nothing depends on it.

**Open questions:** How often this happens today. It is not recorded anywhere, and step 5 will show it.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2185 (Show a message instead of a blank page when the website fails).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 5, 6. Hand these to your helper, in this order, once their dependencies are met: 3, 4.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. "Depends on" lines and section 4 name the other issues involved.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. Section 6 says which part was reproduced with a stand-in and not in a real browser.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
