---
issue: 1231
status: OPEN
owner: antigravity/cbad8078-issue-1231-windows-launcher
---

# Handoff: Fix Windows `popdam://` Folder Launcher (`//E:JScript` & `.bat` CRLF) and Re-Prove Issue #1231

- **Written:** December 3, 2026, 1:23 PM EST (`2026-12-03T1823Z`) on `edge-dev` by Antigravity (`cbad8078`).
- **Repository:** https://github.com/u2giants/popdam3 (`main`)
- **Open Issue Covered Here:** [#1231](https://github.com/u2giants/popdam3/issues/1231) (latest live-proof failure comment: [`#issuecomment-7347530935`](https://github.com/u2giants/popdam3/issues/1231#issuecomment-7347530935))
- **Plan File:** [`docs/plans/issue-1231-windows-folder-launcher-followups.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1231-windows-folder-launcher-followups.md)
- **Retired Predecessor Handoff:** `HANDOFF.d/2026-12-02T1332Z-edge-dev-antigravity-ten-issues-live-proof.md` (retired in this wrap-up PR under the successor rule after 6 of 7 deployed issues closed and `#1231` carried forward here).

---

## 0. Business Decisions Only the Owner Can Make

None — nothing in this workstream needs the owner. All remaining work is a small technical fix for two Windows runtime failures found during live proof of issue `#1231`, followed by re-deploying and re-proving on Windows.

### Already settled — do NOT re-ask
- **Dec 1–2, 2026:** Albert authorized running the remaining live-proof checks for `#918`, `#1174`, `#1231`, `#830`, `#1116`, `#1166`, and `#1606`, posting signed proof on each issue, and closing each issue once proven live.
- **Standing rule:** Live proof in production is required before closing any deployed application issue. Until verified live, leave `- [ ] live proof` on the same issue rather than closing early or opening a second ticket.
- **Note on `#1606` (already closed):** Another session closed `#1606` at 8:32 AM EST Dec 2 based on code & unit tests ([`#issuecomment-7347218995`](https://github.com/u2giants/popdam3/issues/1606)); our session verified live Railway worker health through 6:39 PM EST Dec 2 and recorded zero organic failover or missing-key events ([`#issuecomment-7347422865`](https://github.com/u2giants/popdam3/issues/1606#issuecomment-7347422865)). Do not force live-key outages in production.

---

## 1. What This Application Is

PopDAM (Digital Asset Management for POP Creations) lets internal creative, product, and operations users browse artwork libraries, search assets, manage PO order lists (`OrderList`), and open NAS folders directly from the web UI via the `popdam://` Windows/macOS protocol launcher or the desktop PopDAM Helper app.

- **Repository:** https://github.com/u2giants/popdam3 (`main`)
- **Live App:** https://dam.designflow.app (served by Coolify from `ghcr.io/u2giants/popdam-frontend`, built by [`publish-frontend.yml`](https://github.com/u2giants/popdam3/blob/main/.github/workflows/publish-frontend.yml))
- **Supabase Edge Functions:** `admin-api`, `helper-api`, etc. deployed from `main` via [`deploy-supabase.yml`](https://github.com/u2giants/popdam3/blob/main/.github/workflows/deploy-supabase.yml)
- **Cloud Worker:** Node/TypeScript worker in [`apps/worker`](https://github.com/u2giants/popdam3/tree/main/apps/worker), auto-deployed by Railway on `main` pushes matching worker inputs

---

## 2. What We Set Out to Do This Session, and Why

We ran the remaining live production proof checks for the seven open PopDAM issues left by the retired `2026-12-02T1332Z` handoff (`#830`, `#918`, `#1116`, `#1166`, `#1174`, `#1231`, `#1606`), verified each fix safely in production, posted signed proof comments, and closed each issue whose live proof passed.

---

## 3. Current State — What Is True Right Now

Five issues passed every live production check on Dec 2, 2026 and are **CLOSED**; `#1606` was closed by another session (with zero organic outage events seen live through 6:39 PM EST Dec 2); only **`#1231` remains OPEN** after live Windows testing uncovered two real bugs.

| Issue | Component | Live Proof Outcome (Dec 2, 2026 EST) | GitHub Evidence & State |
|---|---|---|---|
| `#830` | `admin-api` `set-user-apps` | Passed at 8:40 AM EST on isolated QA user (`granted_by: null`, baseline restored) | **CLOSED** — [`#issuecomment-7347276565`](https://github.com/u2giants/popdam3/issues/830#issuecomment-7347276565) |
| `#1116` | `helper-api` `/checkouts/complete-checkin` | Passed at 8:41 AM EST (`CHECKIN_VERIFICATION_ENABLED = true`, matching hash HTTP 200, mismatch HTTP 409, zero DB writes) | **CLOSED** — [`#issuecomment-7347301493`](https://github.com/u2giants/popdam3/issues/1116#issuecomment-7347301493) |
| `#1166` | Worker SeaDrive mirror | Passed at 8:43 AM EST (Railway `7f988b3f` / `7faf208e`, `SEADRIVE_LATEST` `mirrored: true`, Spaces HTTP 200 HEAD, live `HeadObject` skip-reupload & save-failure log verified, `/downloads` links verified) | **CLOSED** — [`#issuecomment-7347466368`](https://github.com/u2giants/popdam3/issues/1166#issuecomment-7347466368) |
| `#1174` | Library search cache reset | Passed at 8:46 AM EST on `https://dam.designflow.app` ([`c1986f67`](https://github.com/u2giants/popdam3/commit/c1986f67)): live `Retry` in Style Groups & Files modes issued fresh `dam-search-ai` requests | **CLOSED** — [`#issuecomment-7347468038`](https://github.com/u2giants/popdam3/issues/1174#issuecomment-7347468038) |
| `#918` | OrderList voided lines | Passed at 8:48 AM EST on `/orders` ([`c1986f67`](https://github.com/u2giants/popdam3/commit/c1986f67)): `25,088` active lines (`79` voided excluded), all 11 requests had `line_voided_at=is.null`, PO `62012008` showed 4 `BRG62*` & 0 `AAH62*`, Find `AAH62DCJK02` returned `[]` | **CLOSED** — [`#issuecomment-7347496461`](https://github.com/u2giants/popdam3/issues/918#issuecomment-7347496461) |
| `#1606` | Worker Straitly telemetry | Healthy `openrouter-call` telemetry verified (`7faf208e` / `7f988b3f` / `8baa4a60`); 0 organic failover or missing-key events through 6:39 PM EST | **CLOSED** (by another session at 8:32 AM EST; telemetry note [`#issuecomment-7347422865`](https://github.com/u2giants/popdam3/issues/1606#issuecomment-7347422865)) |
| **`#1231`** | **Windows `popdam://` launcher** | **Failed live Windows proof at 8:48 AM EST** ([`c1986f67`](https://github.com/u2giants/popdam3/commit/c1986f67)): missing `//E:JScript` breaks `.js` execution when Node owns `.js`; served `.bat` has `CRLF=0 bareLF=43` | **OPEN** — [`#issuecomment-7347530935`](https://github.com/u2giants/popdam3/issues/1231#issuecomment-7347530935) |

- **Workstation & repo state:** `HKCU\Software\Classes\popdam\shell\open\command` on `edge-dev` was restored verbatim to the PopDAM Helper executable, temporary `C:\PopDAM` test files were removed, and no uncommitted application changes exist.

---

## 4. Everything We Tried That Did NOT Work

1. **Built-in browser subagent on `https://dam.designflow.app`:** Returned `NEEDS_LOGIN` (unauthenticated session). **Resolution:** Ran headless Playwright directly using the administrator AI tester account from 1Password (`vibe_coding`, item `7s5uzpbjenka4fpvrqogh44bre`) without printing secrets.
2. **Looking for a manual Refresh button in `LibraryTopBar` (`#1174`):** [`src/components/library/LibraryTopBar.tsx`](https://github.com/u2giants/popdam3/blob/main/src/components/library/LibraryTopBar.tsx#L172-L204) no longer destructures or renders `onRefresh` (removed in the [`e4795e6f`](https://github.com/u2giants/popdam3/commit/e4795e6f) redesign). `LibrarySearchError`'s `Retry` button ([`src/pages/Index.tsx#L282`](https://github.com/u2giants/popdam3/blob/main/src/pages/Index.tsx#L282)) is the live UI control wired to `handleRefresh`.
3. **Executing the registered `wscript.exe` / `cscript.exe` command on Windows (`#1231`):** Failed with exit code `1` and `Input Error: There is no script engine for file extension ".js".` because `HKCU\Software\Classes\.js` is set to `jsfile_node` (Node.js file association overrides `HKLM\Software\Classes\.js = JSFile`). Note that without `//E:JScript`, even an injection test exits `1` for the wrong reason (engine-not-found before parsing `popdam-open.js`). Adding `//E:JScript` immediately resolved script execution (`cscript.exe //E:JScript //nologo popdam-open.js <valid-uri>` exited `0`; injection URI exited `1`).
4. **Executing `install-popdam-protocol.bat` downloaded from live `https://dam.designflow.app/downloads/install-popdam-protocol.bat`:** The served file had `CRLF=0, bareLF=43`. Running it in `cmd.exe` printed `'PopDAM' is not recognized as an internal or external command`, `'Registers' is not recognized...`, and `'Usage:' is not recognized...` on the `::` comment lines before `reg add` ran.
5. **Detecting Explorer windows from a background non-interactive terminal session via `Shell.Application.Windows()`:** Even when `cscript.exe //E:JScript //nologo popdam-open.js <valid-uri>` exited `0`, `Shell.Application.Windows()` in the background terminal session did not list a new Explorer window within 1.5 s. When re-proving `#1231`, test `popdam://` launch in an interactive desktop/Playwright/Windows-session context (or check `explorer.exe` / `Shell.Application` with sufficient delay and interactive desktop verification).

---

## 5. Root Causes and Key Findings

1. **Missing `//E:JScript` engine flag in Windows protocol registration:**
   Windows Script Host relies on the `.js` file-extension ProgID unless `//E:JScript` is specified. Any Windows workstation with Node.js or an editor registered for `.js` under `HKCU\Software\Classes\.js` breaks `wscript.exe "C:\PopDAM\popdam-open.js" "%1"`.
   Affected sites:
   - [`public/downloads/install-popdam-protocol.ps1#L10`](https://github.com/u2giants/popdam3/blob/main/public/downloads/install-popdam-protocol.ps1#L10) and [`#L47`](https://github.com/u2giants/popdam3/blob/main/public/downloads/install-popdam-protocol.ps1#L47) (`Set-ItemProperty ... -Value "`"$scriptHost`" //E:JScript `"$scriptPath`" `"%1`""`)
   - [`public/downloads/install-popdam-protocol.bat#L31`](https://github.com/u2giants/popdam3/blob/main/public/downloads/install-popdam-protocol.bat#L31) (`reg add ... /d "\"%SystemRoot%\System32\wscript.exe\" //E:JScript \"C:\PopDAM\popdam-open.js\" \"%%1\""`)
   - [`src/pages/DownloadsPage.tsx#L89`](https://github.com/u2giants/popdam3/blob/main/src/pages/DownloadsPage.tsx#L89) (`winStep2`: `'"{0}\System32\wscript.exe" //E:JScript "C:\PopDAM\popdam-open.js" "%1"' -f $env:SystemRoot`)
   - [`public/downloads/install-popdam-protocol.reg#L16`](https://github.com/u2giants/popdam3/blob/main/public/downloads/install-popdam-protocol.reg#L16) (comment example; check line ~16 and any active registry entry if present)
   - Automated snippet tests to update alongside: [`src/test/downloads-snippets.test.ts`](https://github.com/u2giants/popdam3/blob/main/src/test/downloads-snippets.test.ts)
2. **Served `.bat` normalized to LF during Linux Git checkout / Docker build:**
   The repository has no `.gitattributes` file, so Linux CI (`publish-frontend.yml`) checks out `public/downloads/install-popdam-protocol.bat` with LF line endings (`CRLF=0, bareLF=43` in the served container copy). Additionally, `::` comments in LF-only `.bat` files are misparsed by `cmd.exe`. Adding `*.bat text eol=crlf` to `.gitattributes` (and optionally `*.reg text eol=crlf`) plus using `REM` instead of `::` prevents both issues.

---

## 6. Exact Next Steps

1. **Create a fresh feature worktree from `origin/main` and run `ai-task-gates start --class ui-live-workflow`:**
   - **You'll know it worked when** the new worktree is on a feature branch off `origin/main` and `git var GIT_COMMITTER_IDENT` reports `Albert Hazan <u2giants@users.noreply.github.com>`.
2. **Add `//E:JScript` to all Windows protocol command strings and update unit tests:**
   - Update [`public/downloads/install-popdam-protocol.ps1`](https://github.com/u2giants/popdam3/blob/main/public/downloads/install-popdam-protocol.ps1#L47), [`public/downloads/install-popdam-protocol.bat`](https://github.com/u2giants/popdam3/blob/main/public/downloads/install-popdam-protocol.bat#L31), [`src/pages/DownloadsPage.tsx`](https://github.com/u2giants/popdam3/blob/main/src/pages/DownloadsPage.tsx#L89), and check [`public/downloads/install-popdam-protocol.reg`](https://github.com/u2giants/popdam3/blob/main/public/downloads/install-popdam-protocol.reg#L16) + [`docs/POPDAM_HELPER.md`](https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md).
   - Update [`src/test/downloads-snippets.test.ts`](https://github.com/u2giants/popdam3/blob/main/src/test/downloads-snippets.test.ts) to assert `//E:JScript` is present in `DownloadsPage.tsx` `winStep2`, `.ps1`, and `.bat`.
   - **You'll know it worked when** targeted Vitest tests (`downloads-snippets.test.ts`, `popdam-open-handler.test.ts`) and `npm run typecheck` pass.
3. **Fix `.bat` CRLF line endings permanently:**
   - Add root `.gitattributes` with `*.bat text eol=crlf` (and renormalize `public/downloads/install-popdam-protocol.bat` if needed) and replace `::` comments in `install-popdam-protocol.bat` with `REM`.
   - Verify with a test or build check that `install-popdam-protocol.bat` preserves `\r\n` (zero bare LF) when checked out/built on Linux (`git ls-files --eol` shows `w/crlf`).
   - **You'll know it worked when** `git ls-files --eol public/downloads/install-popdam-protocol.bat` shows `i/crlf w/crlf` and `install-popdam-protocol.bat` contains zero `::` lines and zero bare LF.
4. **PR, CI, merge, and verify frontend deploy:**
   - Open PR referencing `#1231`, wait for CI checks, merge with `gh pr merge <pr> --merge --delete-branch` (never `--admin` or `--squash`), wait for [`publish-frontend.yml`](https://github.com/u2giants/popdam3/blob/main/.github/workflows/publish-frontend.yml) to succeed, and verify `https://dam.designflow.app/version.json` serves the merge SHA.
   - **You'll know it worked when** `/version.json` reports the new merge SHA and `curl`/PowerShell download of `/downloads/install-popdam-protocol.bat` shows `CRLF > 0, bareLF = 0` and `//E:JScript`.
5. **Re-run Windows live proof on a Windows PC (with backup & restore) and close `#1231`:**
   - Export `HKCU\Software\Classes\popdam` first, run the live `/downloads` Step 1 + `.ps1` + `.bat` installers, verify `wscript.exe //E:JScript "C:\PopDAM\popdam-open.js" "%1"` is registered and executes cleanly even when `HKCU\Software\Classes\.js = jsfile_node`, verify `popdam://open-folder?path=...` opens the target folder in Explorer without errors, and restore `HKCU\Software\Classes\popdam` + remove `C:\PopDAM` afterward.
   - Post the signed live-proof comment (with EST timestamp) on [`#1231`](https://github.com/u2giants/popdam3/issues/1231), update [`docs/plans/issue-1231-windows-folder-launcher-followups.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1231-windows-folder-launcher-followups.md) `status: done`, close `#1231`, and retire this handoff file (`HANDOFF.d/2026-12-03T1823Z-edge-dev-antigravity-issue-1231-windows-launcher.md`) under the successor rule.
   - **You'll know it worked when** `#1231` is closed with live Windows proof, `HKCU\Software\Classes\popdam` is restored, and this handoff file is deleted from `main`.

---

## 7. Constraints and Gotchas in Force

- **Never push directly to `main`:** Branch, PR, wait for CI, then `gh pr merge <pr> --merge --delete-branch` (never `--admin` or `--squash`; `popdam3` has no merge queue).
- **Never edit root `HANDOFF.md` or another session's `HANDOFF.d/` file.**
- **Registry backup/restore mandatory on developer Windows machines:** On `edge-dev`, `HKCU\Software\Classes\popdam\shell\open\command` normally points to the desktop PopDAM Helper executable; always export before testing the protocol installer and restore immediately afterward.
- **No shared-db DDL in `popdam3`:** All DB structure changes belong in `popcre/shared-db`.
- **Secrets & signatures:** Never print secret values; sign GitHub comments with `ai-gh-signature` and quote times in EST/EDT.

---

## 8. Access and Environment

- **GitHub CLI (`gh`):** Authenticated as `u2giants`.
- **1Password (`vibe_coding` vault):**
  - `Supabase Runtime Keys - shared POP database (production)` (`3hhxwrljnaq2tykxi7hplq5ryi`)
  - `DAM AI tester login - PopDAM (administrator, dam.designflow.app, production)` (`7s5uzpbjenka4fpvrqogh44bre`)
  - `Railway API` (`ousrmts4sg6p3k62th2qmbpfvu`, field `RAILWAY_TOKEN_popdam_production`)
- **Live endpoints:** `https://dam.designflow.app`, `https://dam.designflow.app/downloads`, `https://dam.designflow.app/version.json`.

---

## 9. Open Questions and Risks

- **Linux-built Docker container CRLF preservation:** Verify [`Dockerfile.ci`](https://github.com/u2giants/popdam3/blob/main/Dockerfile.ci) / [`Dockerfile`](https://github.com/u2giants/popdam3/blob/main/Dockerfile) copies `public/downloads/install-popdam-protocol.bat` unchanged after `.gitattributes` `*.bat text eol=crlf` is added, and assert `bareLF = 0` against the live deployed URL before closing `#1231`.
- **Interactive Explorer detection:** In Step 6.5, test `popdam://` launch in an interactive desktop context (or verify both `wscript.exe //E:JScript` process execution and Explorer window opening) so background session isolation does not cause a false negative.
