---
issue: 1231
status: OPEN
owner: antigravity/9d77509f-consolidated-popdam-backlog
---

# Consolidated Handoff: PopDAM Open Backlog Across Three Antigravity Sessions (Coordinator + Subagent Tracks)

- **Written:** December 3, 2026, 6:49 PM EST (`2026-12-03T2349Z`) on `edge-dev` by Antigravity (`9d77509f`).
- **Repository:** https://github.com/u2giants/popdam3 (`main`)
- **Live App:** https://dam.designflow.app (PopSG shares the same frontend container at https://sg.designflow.app)
- **Source Sessions Consolidated Here:**
  1. **This chat (`9d77509f`):** Resolved, tested, and merged 10 PopDAM issues + prerequisite PR `#1622`; retired its initial `2026-12-02T1332Z` handoff via `cbad8078`.
  2. **"PopDAM Live Proof Checks" (`cbad8078`):** Executed live production proofs for 6 of those fixes (`#830`, `#918`, `#1116`, `#1166`, `#1174`, `#1606` verified/closed), caught 2 real Windows runtime bugs on `#1231`, and wrote companion handoff [`HANDOFF.d/2026-12-03T1823Z-edge-dev-antigravity-issue-1231-windows-launcher.md`](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-03T1823Z-edge-dev-antigravity-issue-1231-windows-launcher.md) (**do not edit or delete that companion file until `#1231` closes**).
  3. **"GitHub Issues Resolution with Subagents" (`7ac2b84b`):** Resolved and merged 9 additional issues (`#1188`, `#1221`, `#1285`, `#1304`, `#1310`, `#1329`, `#1412`, `#1416`, `#1487`) plus 2 automated follow-ups (`#1709` / PR `#1734`, `#1712` / PR `#1735`, both closed), leaving live production proof and remaining plan steps across those 9 open issues.
- **Open Issues Consolidated Here (10 Total):**
  [#1231](https://github.com/u2giants/popdam3/issues/1231),
  [#1188](https://github.com/u2giants/popdam3/issues/1188),
  [#1221](https://github.com/u2giants/popdam3/issues/1221),
  [#1285](https://github.com/u2giants/popdam3/issues/1285),
  [#1304](https://github.com/u2giants/popdam3/issues/1304),
  [#1310](https://github.com/u2giants/popdam3/issues/1310),
  [#1329](https://github.com/u2giants/popdam3/issues/1329),
  [#1412](https://github.com/u2giants/popdam3/issues/1412),
  [#1416](https://github.com/u2giants/popdam3/issues/1416),
  [#1487](https://github.com/u2giants/popdam3/issues/1487).

---

## 0. Business Decisions Only the Owner Can Make

None — nothing in this workstream needs the owner. Every open item is either technical remediation (`#1231`, remaining `#1304` credential audit, `#1310` folder-rename rule fixes & preview rehearsal) or live production verification of already-merged fixes.

### Already settled — do NOT re-ask
- **Dec 1–3, 2026:** All 9 earlier closed issues from chat `9d77509f` and chat `cbad8078` are **DONE and CLOSED**: `#1027` (PR `#1619`), `#1605` (PR `#1620`), `#1208` (PR `#1621`), `#1606` (PR `#1629`, Railway live check through Dec 2 6:39 PM EST showed zero organic outage events), `#830` (PR `#1623`), `#1116` (PR `#1625`), `#1166` (PR `#1626`), `#1174` (PR `#1627`), and `#918` (PR `#1624`), plus prerequisite CI fix PR `#1622`.
- **Dec 3, 2026 (`7ac2b84b`):** Automated follow-ups [`#1709`](https://github.com/u2giants/popdam3/issues/1709) (merged in [PR #1734](https://github.com/u2giants/popdam3/pull/1734)) and [`#1712`](https://github.com/u2giants/popdam3/issues/1712) (merged in [PR #1735](https://github.com/u2giants/popdam3/pull/1735)) are **DONE and CLOSED**.
- **Standing owner rules:** Live proof in production/preview is required before closing deployed issues (keep `- [ ] live proof` on the same issue until proven); never force artificial live outages or mutate production customer/business rows to prove telemetry paths (`#1606`, `#1416`, `#1487`).

---

## 1. What This Application Is

PopDAM (Digital Asset Management for POP Creations) lets internal creative, product, and operations teams browse artwork libraries, search assets with full-text/relevance/AI tagging, inspect PO production orders (`OrderList` + style panels), render artwork previews, and open/check out NAS folders from the web UI via the desktop PopDAM Helper or the Windows/macOS `popdam://` protocol launcher.

- **Repository:** https://github.com/u2giants/popdam3 (`main`)
- **Frontend:** React + Vite + TypeScript deployed via [`publish-frontend.yml`](https://github.com/u2giants/popdam3/blob/main/.github/workflows/publish-frontend.yml) to GHCR + Coolify (`https://dam.designflow.app`).
- **Supabase Edge Functions:** Deployed from `main` via [`deploy-supabase.yml`](https://github.com/u2giants/popdam3/blob/main/.github/workflows/deploy-supabase.yml).
- **Cloud Worker:** Node/TypeScript worker in [`apps/worker`](https://github.com/u2giants/popdam3/tree/main/apps/worker), auto-deployed by Railway (`popdam / production` deployment status on GitHub).
- **Desktop / Render / NAS Agents:**
  - Windows Render Agent (`apps/windows-agent`, [`publish-windows-agent.yml`](https://github.com/u2giants/popdam3/blob/main/.github/workflows/publish-windows-agent.yml))
  - NAS Bridge Agent (`apps/bridge-agent`, [`publish-bridge-agent.yml`](https://github.com/u2giants/popdam3/blob/main/.github/workflows/publish-bridge-agent.yml))
  - PopDAM Helper (`apps/popdam-helper`, [`publish-popdam-helper.yml`](https://github.com/u2giants/popdam3/blob/main/.github/workflows/publish-popdam-helper.yml))
  - Folder Rename Engine & Executor ([`tools/folder-rename`](https://github.com/u2giants/popdam3/tree/main/tools/folder-rename), [`supabase/functions/_shared/folder-rules/core.mjs`](https://github.com/u2giants/popdam3/blob/main/supabase/functions/_shared/folder-rules/core.mjs))
- **Deploy Reference:** [`docs/deployment.md`](https://github.com/u2giants/popdam3/blob/main/docs/deployment.md).

---

## 2. What We Set Out to Do Across These Sessions, and Why

Across three Antigravity coordinator sessions (`9d77509f`, `cbad8078`, `7ac2b84b`), Albert authorized fixing two batches of 10 GitHub issues with subagents and running live production proofs for every merged change. This consolidated handoff captures the 10 remaining open issues so a fresh coordinator can spawn disjoint subagents—one per independent workstream/host—without duplicating already-closed work or losing discoveries already verified.

---

## 3. Current State — What Is True Right Now

All code PRs from all three sessions have **already merged to `main`**, and the latest publish/deploy workflows succeeded as of December 3, 2026:
- **Live frontend:** [`publish-frontend.yml`](https://github.com/u2giants/popdam3/actions/runs/47217326924) (`80427419`) succeeded; `https://dam.designflow.app/version.json` serves `80427419440f2636aca02bd58830c01fddca1f30`.
- **Railway worker:** GitHub Deployment `popdam / production` for [`f740e6e7`](https://github.com/u2giants/popdam3/commit/f740e6e7) (`#1735`) reports `state=success` (3:14 PM EST Dec 3).
- **Agents published:** [`publish-windows-agent.yml`](https://github.com/u2giants/popdam3/actions/runs/47092596108) (`0d9efee0`), [`publish-bridge-agent.yml`](https://github.com/u2giants/popdam3/actions/runs/47090520104) (`49c55eb0`), [`publish-popdam-helper.yml`](https://github.com/u2giants/popdam3/actions/runs/47034021090) (`712c3b22`) all succeeded.

### Summary of 10 Open Issues & What Remains

| Issue | Track | Merged PR(s) & Commit(s) | Current State & Remaining Work |
|---|---|---|---|
| [#1231](https://github.com/u2giants/popdam3/issues/1231) | 1 (Windows launcher) | [PR #1628](https://github.com/u2giants/popdam3/pull/1628) ([`3fb3c523`](https://github.com/u2giants/popdam3/commit/3fb3c523)) | Live Windows proof **failed** (`#issuecomment-7347530935`). Needs `//E:JScript` flag, root `.gitattributes` CRLF rule + `REM` comments, PR/deploy, and Windows live re-proof. |
| [#1285](https://github.com/u2giants/popdam3/issues/1285) | 2 (Railway worker) | [PR #1700](https://github.com/u2giants/popdam3/pull/1700) ([`264e5ac2`](https://github.com/u2giants/popdam3/commit/264e5ac2)) | Code merged & deployed; needs live Railway worker check (Node 24+ runtime & Meta model discovery). |
| [#1416](https://github.com/u2giants/popdam3/issues/1416) | 2 (Railway worker) | [PR #1703](https://github.com/u2giants/popdam3/pull/1703) ([`029d8d3f`](https://github.com/u2giants/popdam3/commit/029d8d3f)) | Code merged & deployed; needs live Railway log inspection of Tier 1 kill-switch small-batch window & failure sample telemetry. |
| [#1487](https://github.com/u2giants/popdam3/issues/1487) | 2 (Railway worker) | [PR #1704](https://github.com/u2giants/popdam3/pull/1704) ([`cc9c877e`](https://github.com/u2giants/popdam3/commit/cc9c877e)), [PR #1735](https://github.com/u2giants/popdam3/pull/1735) ([`f740e6e7`](https://github.com/u2giants/popdam3/commit/f740e6e7)) | Follow-up `#1712` merged & deployed (`f740e6e7`); needs live Railway PopSG tagging log check for `ai-tag-popsg: hosts served` with upstream provider names. |
| [#1188](https://github.com/u2giants/popdam3/issues/1188) | 3 (Windows render box) | [PR #1699](https://github.com/u2giants/popdam3/pull/1699) ([`7c91eb09`](https://github.com/u2giants/popdam3/commit/7c91eb09)) | Code merged (`0.17.2`+); needs live Windows render box verification of an 8.3 short-name SMB folder render job. |
| [#1329](https://github.com/u2giants/popdam3/issues/1329) | 3 (Windows render box) | [PR #1705](https://github.com/u2giants/popdam3/pull/1705) ([`2d77a7f2`](https://github.com/u2giants/popdam3/commit/2d77a7f2)) | Code merged (`0.17.2`+); needs live render box startup check for `OCR engine: Indra (ready)` and zero stale lock files. |
| [#1221](https://github.com/u2giants/popdam3/issues/1221) | 4 (Bridge + Helper) | [PR #1708](https://github.com/u2giants/popdam3/pull/1708) ([`34ece542`](https://github.com/u2giants/popdam3/commit/34ece542)) | Code merged (`1.17.7`+ / `1.4.27`+); needs NAS Bridge update check (`AGENT_UPDATE_REQUEST`) + one live Helper check-in end-to-end. |
| [#1412](https://github.com/u2giants/popdam3/issues/1412) | 4 (PopDAM Helper) | [PR #1702](https://github.com/u2giants/popdam3/pull/1702) ([`fc5fb5d3`](https://github.com/u2giants/popdam3/commit/fc5fb5d3)) | Code merged (`1.4.27`+); needs live Helper verification that sign-in refreshes cleanly past 1-hour JWT expiry. |
| [#1304](https://github.com/u2giants/popdam3/issues/1304) | 5 (Web PO read path) | [PR #1706](https://github.com/u2giants/popdam3/pull/1706) ([`194268f9`](https://github.com/u2giants/popdam3/commit/194268f9)) | Plan [`issue-1304-production-orders-read-path-followups.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1304-production-orders-read-path-followups.md) Steps 0–3 & 5 done; needs Step 4 (read-only retired-credential check), Step 6 deploy check, Step 7 live PO lookup/loading/error/retry UI proof. |
| [#1310](https://github.com/u2giants/popdam3/issues/1310) | 6 (Folder rename) | [PR #1701](https://github.com/u2giants/popdam3/pull/1701) ([`dd92c31e`](https://github.com/u2giants/popdam3/commit/dd92c31e)), [PR #1734](https://github.com/u2giants/popdam3/pull/1734) ([`0da5b71c`](https://github.com/u2giants/popdam3/commit/0da5b71c)) | Plan [`issue-1310-folder-rename-engine-and-executor.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1310-folder-rename-engine-and-executor.md) Steps 3–8 done (including `#1709`); needs Step 1 Phase 5 hold confirm, Step 2 CI test wiring, Steps 9–13 engine rules + list regen, Step 14 PR + `_folder_rename_rehearsal` preview rehearsal, Step 15 issue closures. |

---

## 4. Everything We Tried That Did NOT Work (Avoid Repeating These Mistakes)

1. **`#1231` Windows Script Host engine failure (`cbad8078`):** Running `wscript.exe` / `cscript.exe` without `//E:JScript` failed with `Input Error: There is no script engine for file extension ".js".` because `HKCU\Software\Classes\.js` is `jsfile_node` (Node.js file association). Adding `//E:JScript` immediately resolved execution (`cscript.exe //E:JScript //nologo popdam-open.js ...` exited `0`; injection URI exited `1`). Note: without `//E:JScript`, even an injection test exits `1` for the wrong reason!
2. **`#1231` served `.bat` bare LF & `::` errors (`9d77509f` + `cbad8078`):** Because `popdam3` lacks a `.gitattributes` rule, Linux CI builds served `install-popdam-protocol.bat` with `CRLF=0, bareLF=43`. Executing it under `cmd.exe` threw `'PopDAM' is not recognized...` / `'Registers' is not recognized...` on `::` comment lines before `reg add`. Root `.gitattributes` (`*.bat text eol=crlf`) plus `REM` comments is required.
3. **`#1231` Explorer detection from background non-interactive shells (`cbad8078`):** `Shell.Application.Windows()` inside a non-interactive background shell did not report Explorer windows spawned by `popdam-open.js` within 1.5s; verify interactive desktop launch or Explorer window state cleanly in an interactive context.
4. **`#1174` UI button naming mismatch (`cbad8078`):** `LibraryTopBar.tsx` removed `onRefresh` in commit [`e4795e6f`](https://github.com/u2giants/popdam3/commit/e4795e6f); `LibrarySearchError`'s `Retry` button ([`src/pages/Index.tsx#L282`](https://github.com/u2giants/popdam3/blob/main/src/pages/Index.tsx#L282)) is what triggers `handleRefresh` (already verified and closed `#1174`, noted so later testers don't search for a removed button).
5. **Built-in browser subagent on `https://dam.designflow.app` (`cbad8078`):** Hit `NEEDS_LOGIN` unauthenticated screen; use Playwright / automated tester credentials from 1Password (`vibe_coding`, item `7s5uzpbjenka4fpvrqogh44bre` / `mbspkosvp2rf25qxhqufipxqca`) instead of asking Albert to sign in.
6. **GitHub merge queue assumption (`9d77509f`):** `u2giants/popdam3` has no GitHub merge queue (`rules/branches/main` is `[]`); wait for required CI checks, then run `gh pr merge <pr> --merge --delete-branch` (never `--admin` or `--squash`).
7. **Windows worktree NTFS junction drive-casing trap (`9d77509f`):** Creating `node_modules` NTFS junctions inside worktrees with lowercase `d:` caused Vite/Vitest `No test suite found` due to ESM module-cache casing mismatch (`d:` vs `D:`). Always match uppercase `D:`, and ALWAYS run `cmd /c rmdir "<worktree>\node_modules"` BEFORE `worktree remove`.

---

## 5. Root Causes and Key Findings (File & Plan Pointers)

- **#1231 exact edit targets:**
  - [`public/downloads/install-popdam-protocol.ps1#L10`](https://github.com/u2giants/popdam3/blob/main/public/downloads/install-popdam-protocol.ps1#L10) and [`#L47`](https://github.com/u2giants/popdam3/blob/main/public/downloads/install-popdam-protocol.ps1#L47)
  - [`public/downloads/install-popdam-protocol.bat#L31`](https://github.com/u2giants/popdam3/blob/main/public/downloads/install-popdam-protocol.bat#L31) (plus replace `::` with `REM`)
  - [`src/pages/DownloadsPage.tsx#L89`](https://github.com/u2giants/popdam3/blob/main/src/pages/DownloadsPage.tsx#L89) (`winStep2`)
  - [`public/downloads/install-popdam-protocol.reg#L16`](https://github.com/u2giants/popdam3/blob/main/public/downloads/install-popdam-protocol.reg#L16) and [`docs/POPDAM_HELPER.md`](https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md)
  - [`src/test/downloads-snippets.test.ts`](https://github.com/u2giants/popdam3/blob/main/src/test/downloads-snippets.test.ts) + new root `.gitattributes` (`*.bat text eol=crlf`)
- **#1304 plan & gaps:** [`docs/plans/issue-1304-production-orders-read-path-followups.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1304-production-orders-read-path-followups.md) — Steps 0–3 and 5 are checked off; Step 4 (prove every retired sync credential from [`plan_shared_data_no_copies.md`](https://github.com/u2giants/popdam3/blob/main/plan_shared_data_no_copies.md) is gone in read-only inventory), Step 6 (update STATUS to reflect PR #1706 merged & deployed at `80427419`+), and Step 7 (live UI proof) remain.
- **#1310 plan & gaps:** [`docs/plans/issue-1310-folder-rename-engine-and-executor.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1310-folder-rename-engine-and-executor.md) — Steps 3–8 (`execute.mjs` & tests, plus `#1709`) are done; Step 1 (confirm Phase 5 batch hold), Step 2 (wire folder-rename tests into CI), Steps 9–13 (`supabase/functions/_shared/folder-rules/core.mjs` fixes for `#985`, `#1007`, `#1012` + regenerated rename list), Step 14 (PR, merge, preview rehearsal on `_folder_rename_rehearsal`), and Step 15 (close completed issues) remain. Related sibling handoff: [`2026-11-25T1511Z-hetz-claude-folder-shortening-phase5-batches.md`](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-11-25T1511Z-hetz-claude-folder-shortening-phase5-batches.md).

---

## 6. Exact Next Steps — Coordinator + 6 Parallel Subagent Workstreams

A fresh coordinator session should pull latest `main`, read this handoff and [`2026-12-03T1823Z-edge-dev-antigravity-issue-1231-windows-launcher.md`](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-03T1823Z-edge-dev-antigravity-issue-1231-windows-launcher.md), and **delegate every track below to dedicated subagents** (grouped by shared host/files so no two subagents edit the same files or collide on Windows registry / NAS / render box state):

1. **Subagent Track 1 — Issue `#1231` (Windows Launcher Code Fix + Deploy + Windows Live Proof):**
   - Create an isolated worktree branch from `origin/main` (`ai-task-gates start --class ui-live-workflow`), add `//E:JScript` to `install-popdam-protocol.ps1`, `install-popdam-protocol.bat`, `DownloadsPage.tsx`, `.reg`, and `docs/POPDAM_HELPER.md`, update `downloads-snippets.test.ts`, add root `.gitattributes` (`*.bat text eol=crlf`), replace `::` with `REM` in `.bat`, and verify `git ls-files --eol public/downloads/install-popdam-protocol.bat` shows `i/crlf w/crlf`.
   - Open PR, wait for CI, merge (`--merge --delete-branch`), wait for `publish-frontend.yml` + `/version.json`, verify downloaded `.bat` serves `CRLF > 0, bareLF = 0`.
   - Export `HKCU\Software\Classes\popdam` backup first, test live `/downloads` Step 1 + `.ps1` + `.bat` + `popdam://` launch on Windows (testing with `.js` -> `jsfile_node`), restore `HKCU\Software\Classes\popdam`, post signed proof on [`#1231`](https://github.com/u2giants/popdam3/issues/1231), mark [`docs/plans/issue-1231-windows-folder-launcher-followups.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1231-windows-folder-launcher-followups.md) `status: done`, and close `#1231`.
   - **You'll know it worked when** `/downloads/install-popdam-protocol.bat` serves `bareLF = 0` with `//E:JScript`, live Windows execution succeeds end-to-end with developer registry restored, and `#1231` is closed.

2. **Subagent Track 2 — Issues `#1285`, `#1416`, `#1487` (Railway Worker Live Proof — Read-Only):**
   - Using Railway token (`vibe_coding`, item `ousrmts4sg6p3k62th2qmbpfvu`, field `RAILWAY_TOKEN_popdam_production`) and read-only worker telemetry/logs:
     - `#1285`: Verify Railway deployment includes `264e5ac2`+ on Node 24+ and Meta model discovery completes without errors.
     - `#1416`: Inspect live worker logs/telemetry for Tier 1 kill-switch small-batch window + `batch_size` / `seen` failure sample stamping (without forcing production outages).
     - `#1487`: Inspect Railway logs after a PopSG tagging run showing `ai-tag-popsg: hosts served` with real upstream provider names (from PR `#1704` + `#1735` / `f740e6e7`).
   - Post signed live-proof comments with EST timestamps and close each verified issue.
   - **You'll know it worked when** live Railway logs/telemetry confirm all three behaviors cleanly and `#1285`, `#1416`, `#1487` are closed.

3. **Subagent Track 3 — Issues `#1188`, `#1329` (Windows Render Box Agent `0.17.2`+ Live Proof):**
   - Confirm Windows Render Agent `0.17.2`+ (`publish-windows-agent.yml` run `47092596108`) is running on the render box.
   - Verify `#1188` (a render job whose NAS path needs 8.3 short-name SMB resolution succeeds) and `#1329` (startup logs `OCR engine: Indra (ready)` and leaves zero stale provisioning lock files).
   - Post signed live-proof comments and close both issues.
   - **You'll know it worked when** live render box logs/job results prove `#1188` and `#1329` and both issues are closed.

4. **Subagent Track 4 — Issues `#1221`, `#1412` (NAS Bridge Agent `1.17.7`+ & PopDAM Helper `1.4.27`+ Live Proof):**
   - Confirm or trigger NAS Bridge Agent update (`1.17.7`+ via `AGENT_UPDATE_REQUEST`) and run one live PopDAM Helper `1.4.27`+ end-to-end check-in verifying `quickHashV1` fail-closed behavior (`#1221`).
   - Verify PopDAM Helper `1.4.27`+ refreshes authentication cleanly past 1-hour token expiration (`#1412`).
   - Post signed live-proof comments and close `#1221` and `#1412`.
   - **You'll know it worked when** live NAS Bridge check-in and >1h Helper auth refresh are observed in production telemetry/logs and both issues are closed.

5. **Subagent Track 5 — Issue `#1304` (Production POs Step 4 Credential Audit + Live UI Proof):**
   - Follow [`docs/plans/issue-1304-production-orders-read-path-followups.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1304-production-orders-read-path-followups.md): execute Step 4 (read-only audit confirming every retired sync credential from [`plan_shared_data_no_copies.md`](https://github.com/u2giants/popdam3/blob/main/plan_shared_data_no_copies.md) is absent from active envs/configs/GitHub/1Password references as specified in the plan), run Step 7 live UI check of Production PO lookup, loading, failure, and retry states on `https://dam.designflow.app`, update plan STATUS Steps 4/6/7 (via PR to `main`), post signed proof on [`#1304`](https://github.com/u2giants/popdam3/issues/1304), and close `#1304`.
   - **You'll know it worked when** retired credentials are confirmed gone, live UI PO lookup + error/retry path is proven, plan STATUS is updated on `main`, and `#1304` is closed.

6. **Subagent Track 6 — Issue `#1310` (Folder Rename Engine & Preview Rehearsal):**
   - Read [`docs/plans/issue-1310-folder-rename-engine-and-executor.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1310-folder-rename-engine-and-executor.md) carefully and execute its remaining steps in a fresh worktree:
     - Step 1 (confirm Phase 5 batch handoff holds pending batches until this lands) & Step 2 (wire `tools/folder-rename/*.test.mjs` into CI).
     - Steps 9–13 (fix `supabase/functions/_shared/folder-rules/core.mjs` for `#985`, `#1007`, `#1012`, add engine-level planner tests, regenerate rename list & explain changed rows).
     - Step 14 (PR, CI, merge, then run `_folder_rename_rehearsal` preview rehearsal and attach run log as live proof).
     - Step 15 (post signed comments and close `#1310` / `#985` / `#1007` / `#1012` / `#1328` findings as specified).
   - **You'll know it worked when** CI runs folder-rename tests, the `core.mjs` fixes and regenerated plan merge to `main`, preview rehearsal passes on `_folder_rename_rehearsal`, and `#1310` is closed with live rehearsal proof.

7. **Coordinator Final Step — Verify & Retire Handoffs:**
   - Re-verify all 10 issues are `CLOSED` with live proof comments, then merge a PR deleting:
     - `HANDOFF.d/2026-12-03T1823Z-edge-dev-antigravity-issue-1231-windows-launcher.md`
     - `HANDOFF.d/2026-12-03T2349Z-edge-dev-antigravity-consolidated-popdam-subagent-backlog.md` (this file).
   - **You'll know it worked when** all 10 issues are closed and both handoff files are deleted from `main`.

---

## 7. Constraints and Gotchas in Force

- **Coordinator discipline:** Coordinator delegates implementation, PR prep, and verification work to subagents per track, verifies evidence and merges/checks cleanly, and ensures shared hosts/files never collide across concurrent subagents.
- **Never push directly to `main`:** Always work in a fresh worktree branch, open a PR, let required CI checks pass, and merge with `gh pr merge <pr> --merge --delete-branch` (never `--admin` or `--squash`).
- **Task gates:** Declare task class (`ai-task-gates start --class <class>`) and check gates (`ai-task-gates check --before <action>`) before deployments, production ops, or shipments.
- **No shared-db DDL in `popdam3`:** Any database structure change goes in `popcre/shared-db`, never here.
- **Live proof & production safety:** Keep production read-only aside from authorized test fixtures or explicitly required rehearsal schemas (`_folder_rename_rehearsal`); never mutate production business rows or break config to force errors.
- **GitHub signatures & EST times:** Sign all PR descriptions and issue comments with `ai-gh-signature` (`Posted by Antigravity chat ... on <machine>`) and quote human-facing times in EST/EDT.

---

## 8. Access and Environment

- **GitHub CLI (`gh`):** Authenticated as `u2giants`.
- **1Password (`vibe_coding` vault — item references only, NEVER values):**
  - `3hhxwrljnaq2tykxi7hplq5ryi` — `Supabase Runtime Keys - shared POP database (production)`
  - `7s5uzpbjenka4fpvrqogh44bre` — `DAM AI tester login - PopDAM (administrator, dam.designflow.app, production)`
  - `mbspkosvp2rf25qxhqufipxqca` — Viewer test user (`POPDAM_VIEWER_TEST_USER`)
  - `ousrmts4sg6p3k62th2qmbpfvu` — `Railway API` (`RAILWAY_TOKEN_popdam_production`)
- **Live URLs:** `https://dam.designflow.app`, `https://dam.designflow.app/downloads`, `https://dam.designflow.app/version.json`.

---

## 9. Open Questions and Risks

- **`#1231` Linux container CRLF retention:** After adding `.gitattributes`, verify that [`Dockerfile.ci`](https://github.com/u2giants/popdam3/blob/main/Dockerfile.ci) actually delivers CRLF bytes (`bareLF = 0`) over HTTPS on `dam.designflow.app` before closing `#1231`.
- **`#1412` 1-hour expiry timing:** Verifying >1h JWT refresh live requires either an expired/near-expiry test session or inspecting a genuine >1h active session log on Helper `1.4.27`+; do not fake or weaken auth verification.
- **`#1310` Phase 5 batch coordination:** Ensure no live Phase 5 NAS rename batch runs against customer folders while Steps 9–14 are still open (check `HANDOFF.d/2026-11-25T1511Z-hetz-claude-folder-shortening-phase5-batches.md`).

---

## Part (b) — Provenance Summary Across the Three Source Chats

1. **Chat 1 (`9d77509f` — this session):** Resolved 10 issues + PR `#1622` via 10 disjoint subagents (`#1027`, `#1208`, `#1605`, `#830`, `#918`, `#1116`, `#1166`, `#1174`, `#1231`, `#1606`). All 11 PRs merged Dec 1; `#1027`, `#1208`, `#1605` closed immediately; temporary worktrees/branches removed cleanly.
2. **Chat 2 (`cbad8078` — "PopDAM Live Proof Checks"):** Ran production live proofs Dec 2–3 on `#830`, `#918`, `#1116`, `#1166`, `#1174` (all passed and closed) and noted `#1606` already closed with clean worker health; diagnosed two Windows bugs on `#1231` (`//E:JScript` missing when `.js` is associated with Node, plus `.bat` bare LF & `::` comments); wrote [`HANDOFF.d/2026-12-03T1823Z-edge-dev-antigravity-issue-1231-windows-launcher.md`](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-03T1823Z-edge-dev-antigravity-issue-1231-windows-launcher.md) and retired `2026-12-02T1332Z`.
3. **Chat 3 (`7ac2b84b` — "GitHub Issues Resolution with Subagents"):** Resolved and merged PRs for 9 issues (`#1188` PR #1699, `#1285` PR #1700, `#1310` PR #1701, `#1412` PR #1702, `#1416` PR #1703, `#1487` PR #1704, `#1329` PR #1705, `#1304` PR #1706, `#1221` PR #1708) plus closed automated follow-ups `#1709` (PR #1734) and `#1712` (PR #1735). Remaining live proofs and remaining `#1304` / `#1310` plan steps were captured in its closing prompt and merged here into Tracks 2–6.
