---
summary: "Issue 2186 plan, best-practices review rank 4 of 11. Move the desktop helper off unsupported Electron 31, and builds off Node 20. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2186, or changing the code its section 5 names
---

# Plan: Move the desktop helper off unsupported Electron 31, and builds off Node 20 (issue 2186)

Issue: https://github.com/u2giants/popdam3/issues/2186

Handoff: [HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md](../../HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md) · Review report: [audit-2026-12-24-best-practices.md](../audit-2026-12-24-best-practices.md)

Impact rank: **4 of 11** in the best-practices review. Severity: **Medium**. The desktop helper on staff computers runs on Electron 31, which stopped getting security fixes in January 2025, and several builds use Node 20, which stopped in April 2026.

Written December 24, 2026 by Claude from the December 24, 2026 best-practices review. Plan only; nothing has been changed. Code references are to `main` at `4af2d58d9`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | List what will break | ✅ done | lead-only | [list on the issue](https://github.com/u2giants/popdam3/issues/2186#issuecomment-8054600617) |
| 2 | Check that staff computers are new enough | ✅ done | lead-only | Same comment. Windows unchanged; the one registered Mac never updates by itself, and its system version is unknown |
| 3 | Upgrade and test | ✅ done | lead-only | [#2330](https://github.com/u2giants/popdam3/pull/2330), Electron 45.8.2, Helper 1.4.31, merged December 25, 2026 |
| 4 | Replace Node 20 in the other workflows | ✅ done | helper-ok | [#2479](https://github.com/u2giants/popdam3/pull/2479) moved all three remaining workflows to Node 24 (`0f278b7ca`); zero Node 20 entries left in `.github/workflows/`; live runs on `main` recorded in the issue comments |
| 5 | Notice the next one in time | ✅ done | helper-ok | `scripts/check-runtime-support.mjs`, `scripts/check-runtime-support.test.mjs` and `.github/workflows/check-runtime-support.yml` (weekly Monday check against `endoflife.date`, advisory); PR and live run recorded in the issue comments |
| 6 | Prove it live | 🟡 Windows done | lead-only | Windows: installed 1.4.29 and 1.4.30 updated from the real release ([run](https://github.com/u2giants/popdam3/actions/runs/51732085278)); `popdam-helper-latest` serves 1.4.31 for Windows and both Mac DMGs. A real Mac: not before January 15, 2027 (owner decision, December 24, 2026) |

- [ ] live proof

## 1. The goal

The program staff use to check files out and in runs on software that still gets security fixes, and moving to it costs them nothing: they stay signed in, and no file is lost or stuck.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); a Windows render agent (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a review of this repository against current best practices, with a plan filed for each finding. The review compared each runtime with its maker's support dates. It also answers a question left open in [issue 2037](https://github.com/u2giants/popdam3/issues/2037): whether Electron 31 is still supported. It is not.

## 4. Scope

**In:**

- Upgrading Electron and its build tools in `apps/popdam-helper/`.
- Replacing Node 20 in the helper build and in three other workflows.

**NOT in this plan:**

- The lock file and repeatable helper build: [issue 2037](https://github.com/u2giants/popdam3/issues/2037), done by pull request [2166](https://github.com/u2giants/popdam3/pull/2166), merged December 24, 2026. This plan builds on that lock file.
- The Windows render agent's runtime: [issue 2184](https://github.com/u2giants/popdam3/issues/2184).
- Signing the installers. The owner ended that work on June 25, 2026 (`docs/POPDAM_HELPER.md`).
- Time limits on the helper's network calls: [issue 2187](https://github.com/u2giants/popdam3/issues/2187).

## 5. Current state of the code

**✅ UPDATED December 25, 2026 — do not redo steps 1–5:**

- `apps/popdam-helper/package.json`: `electron ^45.8.2`, `electron-builder ^26.18.0`, `electron-updater ^6.8.11`, `electron-vite ^6.0.0`, `vite ^8.4.6`, `@types/node ^24.19.5`. Version `1.4.31`, matching `HELPER_VERSION` in `src/shared/constants.ts`. (Historical pre-fix baseline on December 24, 2026: `electron ^31.7.7`, `electron-builder ^24.13.3`, `electron-updater ^6.3.9`, `electron-vite ^2.3.0`, `vite ^5.4.6`, `@types/node ^20.14.0`, version `1.4.29`.) Updated by [#2330](https://github.com/u2giants/popdam3/pull/2330) after the self-update fix in [#2324](https://github.com/u2giants/popdam3/pull/2324).
- `apps/popdam-helper/src/main/tray.ts`: `sandbox: true` and macOS unsigned-notification fallback through `osascript` (updated by [#2330](https://github.com/u2giants/popdam3/pull/2330); previously `sandbox: false`).
- `.github/workflows/publish-popdam-helper.yml`, `.github/workflows/popdam-helper-installer-test.yml`, and the `helper-typecheck` job in `.github/workflows/ci.yml`: Node 24 (updated by [#2330](https://github.com/u2giants/popdam3/pull/2330); previously Node 20).
- `.github/workflows/observe-style-group-drift.yml`, `.github/workflows/orderlist-integration-live-proof.yml`, and `.github/workflows/shared-db-live-proof.yml`: Node 24 (updated by [#2479](https://github.com/u2giants/popdam3/pull/2479); `orderlist-integration-live-proof.yml` runner pinned to `ubuntu-24.04` in [#2489](https://github.com/u2giants/popdam3/pull/2489)). Zero Node 20 workflows remain; the Windows agent also moved to Node `24.24.0` in [#2184](https://github.com/u2giants/popdam3/issues/2184).
- Weekly advisory runtime support check added at `scripts/check-runtime-support.mjs`, `scripts/check-runtime-support.test.mjs`, and `.github/workflows/check-runtime-support.yml` ([#2488](https://github.com/u2giants/popdam3/pull/2488); live run [51806901451](https://github.com/u2giants/popdam3/actions/runs/51806901451) passed on Node `v24.24.0`).
- Sign-ins are stored with Electron's `safeStorage` (`src/main/credentials.ts`). Direct methods work in Electron 45 and must move to `...Async` before Electron 46.
- Waiting uploads are kept on disk by `queueStore.ts`.
- Only remaining open item: step 6 real-Mac verification, snoozed until January 15, 2027 by owner decision (December 24, 2026).

## 6. Findings and root cause

| Runtime | Support ended or ends | Used in |
|---|---|---|
| Electron 31 | January 14, 2025 | desktop helper |
| Electron 42 | October 20, 2026 | not used |
| Electron 43, 44, 45 | supported now, all with Node 24 | target |
| Node 20 | April 30, 2026 | helper build, three workflows, Windows agent |
| Node 24 | April 30, 2028 | target for builds |
| Node 26 | April 30, 2029 | worker and bridge agent |

Source: endoflife.date, read December 24, 2026.

- Electron contains a full browser engine. The helper shows only its own pages, which lowers the risk. It still handles sign-in addresses and data from the server.
- Electron supports only its newest few versions, so this will recur. That is why step 5 exists.
- Moving 12 or more major versions was not tried. Breaking changes are in Electron's own upgrade notes and must be read, not remembered.

## 7. Approaches considered and rejected

- Staying on 31 because the helper shows only local pages: it also reads outside data, and each year makes the move harder.
- Rewriting in another framework: large, and nothing is wrong with the design.
- Going one major version at a time: many releases for staff with no extra safety. One move with a full check is better.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Move to a version Electron supports on the day of the work, preferably not the one released that month.
- Staff keep their sign-in, their checked-out files and their waiting uploads.
- Installers stay unsigned.
- The version number changes in both `package.json` and `src/shared/constants.ts`.

**Open, for the implementer to decide:**

- Whether `electron-builder` and `electron-vite` need a new major version. Use the lowest that supports the chosen Electron.
- `sandbox: true`: do it if the preload needs nothing but `contextBridge` and `ipcRenderer`, which is what it imports today.

## 9. The plan

### Step 1. List what will break

- **Where:** Electron's breaking-changes page for versions 32 to the target; `apps/popdam-helper/src/`
- **Change:** For each change, note whether the helper uses it. Look closely at `safeStorage`, custom links (`protocol.ts`), the tray, file access, notifications and the oldest Windows and macOS versions supported. Post the list on this issue.
- **Behavior when done:** The work is known before any code changes.
- **Depends on:** nothing
- **You'll know it worked when:** every breaking change has a yes or no with the file it touches
- **Who:** `lead-only` — a missed item reaches staff

### Step 2. Check that staff computers are new enough

- **Where:** the devices the helper registers through `helper-api` `register-device`, read-only
- **Change:** Count registered computers by system and version, and compare with step 1. If the version is not stored, first add that one field to the helper's registration.
- **Behavior when done:** Nobody is cut off by surprise.
- **Depends on:** step 1
- **You'll know it worked when:** counts, without names, are on this issue
- **Who:** `lead-only` — the result can change the target version

### Step 3. Upgrade and test

- **Where:** `apps/popdam-helper/package.json` and lock file, `electron.vite.config.ts`, `electron-builder.yml`, `publish-popdam-helper.yml`, `src/main/tray.ts`
- **Change:** Move Electron and the build tools, set Node 24 in the workflow and `@types/node`, apply step 1's list, and set `sandbox: true` if it works. Change nothing else in the same pull request.
- **Behavior when done:** The helper builds for Windows and for each Mac type built today.
- **Depends on:** steps 1 and 2
- **You'll know it worked when:** `npm run typecheck`, `npm run build` and the helper's vitest files pass, and every installer builds
- **Who:** `lead-only` — it changes what staff run

### Step 4. Replace Node 20 in the other workflows

- **Where:** the three workflows in section 5
- **Change:** Set the Node version `ci.yml` uses for the same kind of script.
- **Behavior when done:** No workflow uses an unsupported Node.
- **Depends on:** nothing
- **You'll know it worked when:** a search for Node 20 in `.github/workflows/` finds only the helper workflow (until step 3) and the Windows agent workflow, and each changed workflow has one green run
- **Who:** `helper-ok` — four one-line edits
- **Stop and ask the lead if:** a script behaves differently, or a workflow can only run against production

### Step 5. Notice the next one in time

- **Where:** new `scripts/check-runtime-support.mjs` with a test, run weekly by a small workflow
- **Change:** Read the Electron and Node versions the repository uses, compare them with endoflife.date, and keep one open issue when anything is within 60 days of its end. Close it when fixed. Never block a merge.
- **Behavior when done:** Unsupported software is noticed in weeks, not years.
- **Depends on:** step 4
- **You'll know it worked when:** tests cover supported, nearly ended, ended, and the site being unreachable (no issue, a warning in the log)
- **Who:** `helper-ok` — the rule is fully described
- **Stop and ask the lead if:** a version is written in a form the script cannot read

### Step 6. Prove it live

- **Where:** one Windows computer and one Mac, then everyone
- **Change:** Install the new version over the old one while signed in, with one file checked out and one upload waiting. Confirm: still signed in, the file still listed, the upload finishes, a new check-out and check-in work, the popdam link opens the helper, and the helper can find its next update.
- **Behavior when done:** Staff notice nothing.
- **Depends on:** step 3
- **You'll know it worked when:** the checklist for both systems and the version is on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| Outside input | Hostile case | Test |
|---|---|---|
| Stored sign-in from the old version | cannot be read by the new one | `session.vitest.ts`: asks to sign in again, no crash |
| Saved upload queue | written by the old version, or damaged | `queueStore.vitest.ts`: read, or set aside and reported |
| Local requests to the helper | wrong origin | `localServerSecurity.vitest.ts` stays green |
| endoflife.date answer | unreachable or a new format | `check-runtime-support` test: warning only |

## 10. Tests required

- All existing `apps/popdam-helper/src/**/*.vitest.ts` files stay green without edits, apart from test stand-ins for changed Electron parts.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Never cache the electron-builder tool folder in CI. It once shipped a broken uninstaller (`docs/incident-log.md`; `docs/POPDAM_HELPER.md`).
- Any merge under `apps/popdam-helper/` publishes to staff. Build and test the installer from the branch first.
- An unsigned Mac app may ask again for access to stored passwords after an update. Test this before release.
- PopDAM's download page and version notice use the published version. Check them after release.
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

- [x] The released helper runs on a supported Electron version.
- [ ] Sign-in, check-out, check-in and waiting uploads survive the update on Windows and Mac. (Windows done; real Mac snoozed until January 15, 2027.)
- [x] No workflow except the Windows agent's (issue 2184) uses Node 20. (The Windows agent also moved to Node 24, so none use Node 20.)
- [x] The weekly check runs. (Advised in `.github/workflows/check-runtime-support.yml`; live run recorded on the issue.)
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue. (Pending real-Mac proof after January 15, 2027.)
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** Staff could be signed out or an upload could stick. Step 6 tests both before the general release.

**Rollback:** Publish the previous version again with a higher version number, because the helper only moves forward. Keep the last Electron 31 installer until one week after release.

**Open questions:** The oldest system versions in use (step 2), and whether a Mac will ask again for password access (step 6).

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2186 (Move the desktop helper off unsupported Electron 31, and builds off Node 20).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 3, 6. Hand these to your helper, in this order, once their dependencies are met: 4, 5.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. "Depends on" lines and section 4 name the other issues involved.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. The support dates in section 6 name their source and the day they were read.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
