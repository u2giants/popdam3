---
issue: 2186
status: BLOCKED
owner: antigravity/issue-2186
---

# Handoff: Issue 2186 — real-Mac Helper proof snoozed until January 15, 2027

- Issue: https://github.com/u2giants/popdam3/issues/2186
- Plan: https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2186-supported-electron-and-node.md
- Helper guide: https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md#runtime-and-oldest-supported-computers-2186
- Parent coordinator handoff: https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md

## 0. Business decisions only the owner can make

**None — nothing in this workstream needs the owner before January 15, 2027.**

**Already settled — do NOT re-ask:**

- **Installers stay unsigned forever** (owner ruling, June 25, 2026; documented in https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md#going-back-to-an-earlier-version). SmartScreen / Gatekeeper warnings are accepted UX.
- **New CI checks are advisory and never block merges** (owner ruling, October 30, 2026; documented in https://github.com/u2giants/popdam3/blob/main/docs/decisions/2026-10-29-reviews-advisory-only.md).
- **All Mac-related tasks and checks are snoozed until January 15, 2027** (owner ruling, December 24, 2026: "snooze all Mac-related issues/tasks until Jan 15th."; recorded on https://github.com/u2giants/popdam3/issues/2186). Do not ask Albert about or for a Mac before then.

## 1. What this application is

PopDAM is POP Creations' internal library of product artwork and design documents; PopSG is its style-guide side and shares the same codebase (`https://github.com/u2giants/popdam3`, branch `main`). The web app runs at `https://dam.designflow.app`. The stack consists of a React/Vite frontend, Supabase Deno edge functions on a shared PostgreSQL database (structure owned by `https://github.com/popcre/shared-db`), a Railway cloud worker, a NAS bridge agent, a Windows render agent, two Python embedding services, and the Electron desktop Helper (`https://github.com/u2giants/popdam3/tree/main/apps/popdam-helper`) that lets staff check artwork files out and back in. Published Helper installers live on the GitHub release `https://github.com/u2giants/popdam3/releases/tag/popdam-helper-latest`.

## 2. What we set out to do this session, and why

Best-practices review rank 4 of 11 (issue #2186): move the desktop Helper off unsupported Electron 31 (EOL January 14, 2025), move builds and workflows off unsupported Node 20 (EOL April 30, 2026), add an automated weekly check so future EOL runtimes are caught in weeks rather than years, unblock issue #2187 (network time limits in the Helper and agents), and prove the update live on Windows and Mac without losing sign-in, checked-out files, or waiting uploads.

## 3. Current state — what is true right now

Steps 1 through 5 are **complete, merged on `main`, and verified live**. Step 6 Windows proof is complete. **Only Step 6 real-Mac verification remains open**, blocked/snoozed until January 15, 2027.

- **Steps 1, 2, 3 (Helper on Electron 45.8.2, version 1.4.31) — MERGED & LIVE (done before this session):**
  - https://github.com/u2giants/popdam3/pull/2324 (Helper 1.4.30 self-update fix, merged December 25, 2026).
  - https://github.com/u2giants/popdam3/pull/2330 (Helper 1.4.31 on Electron `45.8.2`, Vite 8, electron-vite 6, electron-builder 26, `sandbox: true`, macOS unsigned-notification fallback via `osascript`, Helper workflows on Node 24; merged December 25, 2026).
  - Verified live release `https://github.com/u2giants/popdam3/releases/tag/popdam-helper-latest` serves `version: 1.4.31` in both `latest.yml` and `latest-mac.yml`, with Windows `.exe`, Mac `arm64.dmg`, and Mac `x64.dmg` matching links in https://github.com/u2giants/popdam3/blob/main/src/pages/DownloadsPage.tsx.
  - Windows live proof (installed 1.4.29 and 1.4.30 updated from the real 1.4.31 release): https://github.com/u2giants/popdam3/actions/runs/51732085278.
  - Issue #2187 is unblocked (branch `claude/issue-2187-server-limits` already exists on origin).
- **Step 4 (remaining workflows moved from Node 20 to Node 24) — MERGED & VERIFIED:**
  - https://github.com/u2giants/popdam3/pull/2479 (commit https://github.com/u2giants/popdam3/commit/0f278b7ca, merged December 25, 2026) updated:
    - https://github.com/u2giants/popdam3/blob/main/.github/workflows/observe-style-group-drift.yml (lines 27, 42)
    - https://github.com/u2giants/popdam3/blob/main/.github/workflows/orderlist-integration-live-proof.yml (line 43)
    - https://github.com/u2giants/popdam3/blob/main/.github/workflows/shared-db-live-proof.yml (line 32)
  - https://github.com/u2giants/popdam3/pull/2489 (commit https://github.com/u2giants/popdam3/commit/b99ba40ed, merged December 25, 2026) pinned `orderlist-integration-live-proof.yml` to `runs-on: ubuntu-24.04` so pinned `playwright@1.56.1` installs.
  - Zero `node-version: 20` entries remain in `.github/workflows/`. The Windows render agent also moved to Node `24.24.0` in closed issue #2184.
  - Live `main` runs:
    - `observe-style-group-drift.yml`: **success** on Node `v24.24.0` — https://github.com/u2giants/popdam3/actions/runs/51804778404
    - `shared-db-live-proof.yml` (`issue=2911`): **success** on Node `v24.24.0` — https://github.com/u2giants/popdam3/actions/runs/51804780960
    - `orderlist-integration-live-proof.yml`: steps 1–10 (including Playwright/Chromium install and production generated-types verification) and initial Playwright login/OrderList/Find checks succeeded on Node `v24.22.3`; step 11 timed out on the historical October 2026 `#4111` assertion — https://github.com/u2giants/popdam3/actions/runs/51813858418. Unit test `scripts/orderlist-integration-proof.test.mjs` passed 8/8 on Node 24 in CI.
- **Step 5 (weekly advisory runtime support check) — MERGED & LIVE:**
  - https://github.com/u2giants/popdam3/pull/2488 (commit https://github.com/u2giants/popdam3/commit/8fc0d9e87, merged December 25, 2026) added:
    - https://github.com/u2giants/popdam3/blob/main/scripts/check-runtime-support.mjs (zero external deps, exits 0 on findings or unreachable `endoflife.date`, ignores `@types/node`)
    - https://github.com/u2giants/popdam3/blob/main/scripts/check-runtime-support.test.mjs (9/9 passing, registered via `scripts/check-test-runners.mjs`)
    - https://github.com/u2giants/popdam3/blob/main/.github/workflows/check-runtime-support.yml (Mondays 6:30 AM EST + `workflow_dispatch`, advisory)
    - Updated https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md and https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2186-supported-electron-and-node.md.
  - Live `main` run: **success** on Node `v24.24.0` — https://github.com/u2giants/popdam3/actions/runs/51806901451 (`electron 45`: 123d remaining, `nodejs 24`: 492d remaining, `nodejs 26`: 857d remaining, 0 findings, `{"action":"none"}`).
- **Issue & wrap-up docs:**
  - Issue #2186 body STATUS table and Section 13 checkboxes synced with the plan and left **OPEN**; proof comment posted at https://github.com/u2giants/popdam3/issues/2186#issuecomment-8071105113.
  - Section 5 of the plan was de-staled and this handoff file was added in the wrap-up PR on branch `docs/issue-2186-wrapup-handoff` (merged to `main` after CI).
  - Pre-existing remote branches `claude/issue-2186-electron-45`, `claude/issue-2186-helper-proof`, and `claude/issue-2186-helper-update` belong to an earlier Claude session and were left untouched.

## 4. Everything we tried that did NOT work

- **`orderlist-integration-live-proof.yml` on `ubuntu-latest` (https://github.com/u2giants/popdam3/actions/runs/51804783824):** Failed at step 8 (`Install pinned Playwright and Chromium`) because `ubuntu-latest` moved to Ubuntu 26.04 and pinned `playwright@1.56.1` rejects `ubuntu26.04-x64`. Fixed by pinning the runner to `ubuntu-24.04` in PR #2489 without touching `playwright@1.56.1`.
- **`orderlist-integration-live-proof.yml` step 11 on `ubuntu-24.04` (https://github.com/u2giants/popdam3/actions/runs/51813858418):** Passed steps 1–10 and initial Playwright login/OrderList/Find checks on Node `v24.22.3`, then failed with `FAIL: accept at Administrator: current Unknown distinct from imported history: TimeoutError`. This is a historical October 2026 (`#4111`) live-data check (and https://github.com/u2giants/popdam3/blob/main/docs/orderlist-exception-tools.md forbids replaying the completed Sheets integration). Deliberately not modified.
- **First draft of `parseMajorCycle` in `scripts/check-runtime-support.mjs`:** Regex `(?:\.[\dx*]+)?` matched only one dot segment (`24.24`), failing on `24.24.0`, `26.13.1-bookworm-slim`, and `^45.8.2`. Fixed to `(?:\.[\dx*]+)*` before PR #2488.
- **First draft of dynamic import in `.github/workflows/check-runtime-support.yml`:** Relative `import('./scripts/check-runtime-support.mjs')` inside `actions/github-script` resolves relative to the wrapper rather than cwd. Fixed with `pathToFileURL(path.resolve('scripts/check-runtime-support.mjs')).href` before PR #2488.
- **Local `npm test` on Node 26:** Fails 13 unrelated web tests unless `NODE_OPTIONS=--no-experimental-webstorage` is set (documented in https://github.com/u2giants/popdam3/blob/main/docs/development.md#frontend-react-web-app). CI runs Node 24 and is unaffected.
- **`ai-gh pr merge <pr> --auto`:** Exited 1 because this repo does not use a merge queue (`--merge, --rebase, or --squash required`). Merged PRs using `gh pr merge <pr> --repo u2giants/popdam3 --merge --delete-branch`.
- **`ai-pr-wait` without `--repo`:** Exited 1 (`cannot determine the repository; pass --repo`). Also hit shared GitHub throttle-lock contention during the 60-minute wait for PR #2489; checking `gh pr view` directly confirmed all checks were already green.

## 5. Root causes and key findings

- **Electron 45.8.2** is supported until April 27, 2027 (verified against `endoflife.date` on December 25, 2026); **Node 24** until April 30, 2028; **Node 26** until April 30, 2029.
- **macOS requirements changed with Electron 45:** macOS 13 or later is required. The server record (`helper-api` `register-device`) stores only `"windows"` or `"macos"`, not the OS version. One Mac is registered (last seen July 20, 2026, no check-out in the prior 60 days). Macs never auto-update, so macOS refuses the hand-installed 1.4.31+ DMG on macOS 12 or older and leaves the previous version working.
- **Unsigned Mac Keychain prompt:** After hand-installing a new unsigned version, macOS asks once for permission to read `"popdam-helper Safe Storage"`. Choosing **Always Allow** lets the Helper open; what happens immediately afterward has not been tested on a real Mac.
- **Electron 42+ notification change:** macOS refuses native desktop notifications from unsigned apps; `showNotification` in https://github.com/u2giants/popdam3/blob/main/apps/popdam-helper/src/main/tray.ts falls back to macOS's `osascript`.
- **Upcoming Electron 46 requirement:** `safeStorage` direct methods used in https://github.com/u2giants/popdam3/blob/main/apps/popdam-helper/src/main/credentials.ts are deprecated in Electron 45 and removed in Electron 46; move to the `...Async` methods before upgrading to Electron 46.
- **Accepted build-only audit exception:** `tar` 7 inside `electron-builder` 26 is rated high (build machine download unpacking only, not shipped in installers); remove the exception in https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md#runtime-and-oldest-supported-computers-2186 once `electron-builder` 27 ships with `tar` 8.

## 6. Exact next steps (wait until January 15, 2027 or later)

1. **Do NOT start before January 15, 2027** (owner snooze ruling, December 24, 2026). Check https://github.com/u2giants/popdam3/issues/2186 for any newer Helper version or comments first.
   - *You'll know it worked when:* today is on or after January 15, 2027 and you know the current Helper version on `popdam-helper-latest`.
2. **Locate a reachable Mac running macOS 13 or later** (Apple Silicon or Intel). If staff participation is needed, never message a staff member privately — ask in the shared `<Name>+Claude+Albert` Teams group chat (https://github.com/popcre/shared-db/blob/main/docs/business-rules/company-operations-and-systems-of-record.md#ops-10-ai-asks-staff-only-in-a-shared-group-chat). If no Mac is reachable, leave issue #2186 open and report `Blocked —` naming what is missing.
   - *You'll know it worked when:* you have an authenticated macOS 13+ machine with an existing signed-in PopDAM Helper (with one file checked out and one waiting upload).
3. **Hand-install the current Helper DMG** (`POP-DAM-Helper-Mac-arm64.dmg` or `POP-DAM-Helper-Mac-x64.dmg`) from https://github.com/u2giants/popdam3/releases/tag/popdam-helper-latest over the existing install and verify:
   - The macOS Keychain prompt (`popdam-helper Safe Storage`) appears; choose **Always Allow** and confirm the Helper opens without crashing.
   - Still signed in, previously checked-out file is still listed, waiting upload finishes, a new check-out and check-in succeed, a `popdam://` link opens the Helper, and a desktop notification shows via the `osascript` fallback.
   - *You'll know it worked when:* every item above is observed on the real Mac and recorded with the Helper version and macOS version (no staff names, licensed names, SKUs, or private paths).
4. **Record proof, retire this handoff, and close out:**
   - Post the Mac checklist on https://github.com/u2giants/popdam3/issues/2186.
   - Open a PR on `main` updating `STATUS` row 6 to `✅ done`, checking the remaining Section 13 checkboxes in https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2186-supported-electron-and-node.md, and deleting this `HANDOFF.d/` file under the successor rule.
   - Sync the issue #2186 body `STATUS` table and checkboxes (checking `- [x] live proof`) and report to the best-practices coordinator to close issue #2186.
   - *You'll know it worked when:* the docs PR is merged, this handoff file is deleted from `main`, issue #2186 has the Mac proof comment and synced checkboxes, and the coordinator closes #2186.

## 7. Constraints and gotchas in force

- **Never cache the `electron-builder` tool directory in CI** (caused broken Windows uninstallers; see https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md#windows-uninstall--nsis-error-error-launching-installer-fixed-2026-06-25).
- **Any merge under `apps/popdam-helper/` publishes to staff.** Do not edit `apps/popdam-helper/` unless shipping a tested release.
- **Public repository:** no secrets, staff names, licensed names, SKUs, private addresses, or file-server paths in commits, issues, PRs, or tests.
- **Branch + PR policy:** never push directly to `main`; use a fresh worktree and PR. Do not wait on optional AI review or review-fixer.
- **Do not touch `popcre/shared-db` or bridge-agent self-updater.** Shared database structure changes belong only in `https://github.com/popcre/shared-db`.
- **Ask staff only in a shared `<Name>+Claude+Albert` Teams group**, never privately.
- **Scope-freeze / deferred items from wrap-up:**
  - `docs/KNOWN_QUIRKS.md` is 61,134 bytes (pre-existing `ai-doc-health` fault, over 60,000-byte budget) — untouched, belongs to docs upkeep.
  - `HANDOFF.d/2026-11-24T1621Z-hetz-claude-1272-brazil-mac-pilot.md` is 31 days old (pre-existing `ai-doc-health` fault) — untouched, belongs to its owner.
  - Historical October 2026 `orderlist-integration-live-proof.yml` step 11 timeout (run `51813858418`) — untouched, unrelated to Node 24.
  - Windows first-install crash is tracked separately in https://github.com/u2giants/popdam3/issues/2370.
  - `ai-housekeeping` GitHub probe timed out due to shared call throttle; re-run when quieter (report-only).

## 8. Access and environment

- GitHub CLI (`gh`) authenticated as `u2giants`. Sign all GitHub posts with `Posted by ...` from `ai-gh-signature`.
- Secrets live in 1Password vault `vibe_coding` (credentials only — never values in files or chat).
- Supabase and Railway connections are read-only for diagnostics.
- Node 24 is used by CI and all workflows except the worker and bridge-agent images (Node 26). On Node 26 locally, set `NODE_OPTIONS=--no-experimental-webstorage` for Vitest.

## 9. Open questions and risks

- **Unknown macOS version** on the one registered Mac (last seen July 20, 2026). If it runs macOS 12 or older, Helper 1.4.31+ will refuse to launch and the old version stays installed.
- **Unsigned Mac Keychain prompt follow-through** (`popdam-helper Safe Storage`, Always Allow) is untested on a real Mac (discovered December 25, 2026).
- **Windows Helper check-in against the real file server** and a real staff computer auto-updating were not directly watched in PR #2330 (stand-in server tested).
- **Windows first-install crash on clean machines** remains open in https://github.com/u2giants/popdam3/issues/2370.
- **Electron 46 `safeStorage` breaking change** (must migrate `credentials.ts` to `...Async` before Electron 46).
- **`tar` 7 build-only audit exception** in `electron-builder` 26 (track `electron-builder` 27 release).

## Self-audit (session-docs-update completeness gate)

1. **Comprehensive enough for a brand-new developer with no project or session context?** Yes — Sections 1–3 define PopDAM, the Helper, issue #2186, every merged PR/commit/run URL, and the exact remaining snoozed item.
2. **Detailed enough to continue as effectively as this session?** Yes — Section 4 documents every failed attempt and dead end (Ubuntu 26.04 Playwright failure, OrderList step 11 timeout, `parseMajorCycle` regex, `github-script` import URL, Node 26 localStorage, `ai-gh pr merge --auto`, `ai-pr-wait` throttle contention), and Section 5 captures all version EOL, macOS 13, Keychain, notification, and Electron 46 findings.
3. **Every relevant detail included with verifiable next actions?** Yes — Section 6 gives numbered post-January-15 steps with explicit "you'll know it worked when" gates, Section 7 lists every constraint and scope-freeze item, Section 8 gives access/env, Section 9 lists risks/questions, and Section 0 explicitly states no owner decision is pending before January 15, 2027.
