---
issue: 830
status: OPEN
owner: antigravity/9d77509f-ten-issues-live-proof
---

# Handoff: Ten PopDAM Issues Merged — Remaining Live Proof Checks

- **Written:** December 2, 2026, 8:32 AM EST (`2026-12-02T1332Z`) on `edge-dev` by Antigravity (`9d77509f`).
- **Repository:** https://github.com/u2giants/popdam3 (`main`)
- **Live App:** https://dam.designflow.app (PopSG shares the same frontend container at https://sg.designflow.app)
- **Open Issues Covered Here:** [#830](https://github.com/u2giants/popdam3/issues/830), [#918](https://github.com/u2giants/popdam3/issues/918), [#1116](https://github.com/u2giants/popdam3/issues/1116), [#1166](https://github.com/u2giants/popdam3/issues/1166), [#1174](https://github.com/u2giants/popdam3/issues/1174), [#1231](https://github.com/u2giants/popdam3/issues/1231), [#1606](https://github.com/u2giants/popdam3/issues/1606)
- **Already Closed No-Deploy Issues:** [#1027](https://github.com/u2giants/popdam3/issues/1027), [#1208](https://github.com/u2giants/popdam3/issues/1208), [#1605](https://github.com/u2giants/popdam3/issues/1605)

---

## 0. Business Decisions Only the Owner Can Make

None — nothing in this workstream needs the owner. All remaining work is live production verification of already-merged fixes and closing each issue once its `- [ ] live proof` gate passes.

### Already settled — do NOT re-ask
- **Dec 1–2, 2026:** Albert authorized selecting 10 disjoint open GitHub issues in `u2giants/popdam3`, resolving them with subagents, testing, merging, and verifying deploys; all 10 fix PRs plus 1 prerequisite CI-unblock PR are merged on `main`.
- **Standing rule (preserved):** Live proof in production is required before closing any deployed application issue. Until verified live, leave `- [ ] live proof` on the same issue rather than closing early or opening a second ticket.

---

## 1. What This Application Is

PopDAM (Digital Asset Management for POP Creations) lets internal creative, product, and operations users browse artwork libraries, search assets with full-text/relevance/AI tagging, manage PO order lists (`OrderList`), and check files out/in through a local desktop helper and Windows/macOS protocol launcher (`popdam://`).

- **Repository:** https://github.com/u2giants/popdam3
- **Frontend:** React + Vite + TypeScript deployed via GitHub Actions ([`publish-frontend.yml`](https://github.com/u2giants/popdam3/blob/main/.github/workflows/publish-frontend.yml)) to GHCR + Coolify, live at https://dam.designflow.app.
- **Backend Edge Functions:** Supabase Edge Functions (`admin-api`, `helper-api`, etc.) deployed automatically from `main` via [`deploy-supabase.yml`](https://github.com/u2giants/popdam3/blob/main/.github/workflows/deploy-supabase.yml).
- **Cloud Worker:** Persistent Node/TypeScript worker in [`apps/worker`](https://github.com/u2giants/popdam3/tree/main/apps/worker), automatically built and deployed on pushes to `main` by Railway (reported on GitHub Deployments under `popdam / production`).
- **Deployment Reference:** [`docs/deployment.md`](https://github.com/u2giants/popdam3/blob/main/docs/deployment.md).

---

## 2. What We Set Out to Do This Session, and Why

Albert asked to pull the latest `u2giants/popdam3` repository, pick 10 open GitHub issues, and have subagents resolve them under coordinator supervision. We selected 10 completely disjoint issues across verification logs, edge-function tests, search-eval harness, OpenRouter/Straitly worker failover, SeaDrive mirror resilience, `admin-api` service-role UUID handling, `helper-api` check-in retries, library ranked-cache refresh, `OrderList` voided-line filtering, and the Windows folder launcher.

---

## 3. Current State — What Is True Right Now

All 11 PRs from this effort (1 prerequisite CI fix + all 10 issue PRs) passed CI and merged into `main` on December 1, 2026 between 3:23 PM EST and 3:32 PM EST. Deployments for the website, Supabase Edge Functions, and Railway worker all completed. Three documentation/test-only issues are **CLOSED**; seven deployed fixes remain **OPEN** solely for production live proof.

### Prerequisite CI Fix (Merged & Closed)
- **PR #1622** ([https://github.com/u2giants/popdam3/pull/1622](https://github.com/u2giants/popdam3/pull/1622)) — Synced vendored [`apps/worker/vendor/operation-policy.js`](https://github.com/u2giants/popdam3/blob/main/apps/worker/vendor/operation-policy.js) from [`supabase/functions/_shared/operation-policy.js`](https://github.com/u2giants/popdam3/blob/main/supabase/functions/_shared/operation-policy.js) after prior `deno fmt` commit [`b8a66943`](https://github.com/u2giants/popdam3/commit/b8a66943) broke [`src/test/operation-policy.test.ts`](https://github.com/u2giants/popdam3/blob/main/src/test/operation-policy.test.ts) on `main`. Merged at [`027abdf2`](https://github.com/u2giants/popdam3/commit/027abdf2).

### Three No-Deploy Issues — **CLOSED**
1. **#1027** ([issue](https://github.com/u2giants/popdam3/issues/1027), [PR #1619](https://github.com/u2giants/popdam3/pull/1619), commit [`1a749faa`](https://github.com/u2giants/popdam3/commit/1a749faa), CI run [`46737291336`](https://github.com/u2giants/popdam3/actions/runs/46737291336)): Redacted licensed filename in [`verification/469-heavy/backfill-run-log.json`](https://github.com/u2giants/popdam3/blob/main/verification/469-heavy/backfill-run-log.json), added [`verification/no-licensed-filenames.test.mjs`](https://github.com/u2giants/popdam3/blob/main/verification/no-licensed-filenames.test.mjs), wired into [`ci.yml`](https://github.com/u2giants/popdam3/blob/main/.github/workflows/ci.yml), updated plan [`issue-1027-redact-licensed-filename-469-heavy.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1027-redact-licensed-filename-469-heavy.md).
2. **#1605** ([issue](https://github.com/u2giants/popdam3/issues/1605), [PR #1620](https://github.com/u2giants/popdam3/pull/1620), commit [`2b5b16c7`](https://github.com/u2giants/popdam3/commit/2b5b16c7), CI run [`46737299649`](https://github.com/u2giants/popdam3/actions/runs/46737299649)): Documented empty-result retry picture leg in [`docs/SEARCH_EVAL.md`](https://github.com/u2giants/popdam3/blob/main/docs/SEARCH_EVAL.md) and added retry payload + concurrent `getToken()` tests in [`scripts/search-eval/run.test.mjs`](https://github.com/u2giants/popdam3/blob/main/scripts/search-eval/run.test.mjs) and [`scripts/search-eval/viewer-session.test.mjs`](https://github.com/u2giants/popdam3/blob/main/scripts/search-eval/viewer-session.test.mjs).
3. **#1208** ([issue](https://github.com/u2giants/popdam3/issues/1208), [PR #1621](https://github.com/u2giants/popdam3/pull/1621), commit [`3083aff1`](https://github.com/u2giants/popdam3/commit/3083aff1), CI run [`46737295214`](https://github.com/u2giants/popdam3/actions/runs/46737295214)): Proved `admin-utils` re-export identity and named validator cases in [`supabase/functions/_shared/validators.test.ts`](https://github.com/u2giants/popdam3/blob/main/supabase/functions/_shared/validators.test.ts) (plus mutation probe against `requireString` confirming failure when wrapped); updated plan [`issue-1208-validator-test-proof.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1208-validator-test-proof.md).

### Seven Deployed Issues — **OPEN Pending `- [ ] live proof`**
1. **#830 (Edge Function: `admin-api`)** — [PR #1623](https://github.com/u2giants/popdam3/pull/1623), commit [`4dd4dba7`](https://github.com/u2giants/popdam3/commit/4dd4dba7), CI [`46737413458`](https://github.com/u2giants/popdam3/actions/runs/46737413458), `deploy-supabase.yml` run [`46738529910`](https://github.com/u2giants/popdam3/actions/runs/46738529910) succeeded.
2. **#1116 (Edge Function: `helper-api`)** — [PR #1625](https://github.com/u2giants/popdam3/pull/1625), commit [`1f55256c`](https://github.com/u2giants/popdam3/commit/1f55256c), CI [`46737426701`](https://github.com/u2giants/popdam3/actions/runs/46737426701), `deploy-supabase.yml` run [`46738389329`](https://github.com/u2giants/popdam3/actions/runs/46738389329) succeeded.
3. **#918 (Frontend: `OrderList`)** — [PR #1624](https://github.com/u2giants/popdam3/pull/1624), commit [`84efe1bf`](https://github.com/u2giants/popdam3/commit/84efe1bf), CI [`46737419451`](https://github.com/u2giants/popdam3/actions/runs/46737419451), `publish-frontend.yml` run [`46738577564`](https://github.com/u2giants/popdam3/actions/runs/46738577564) succeeded (`https://dam.designflow.app/version.json` confirmed [`d3c5bfa6`](https://github.com/u2giants/popdam3/commit/d3c5bfa6) at 3:36 PM EST Dec 1).
4. **#1174 (Frontend: Library Refresh Cache)** — [PR #1627](https://github.com/u2giants/popdam3/pull/1627), commit [`d3c5bfa6`](https://github.com/u2giants/popdam3/commit/d3c5bfa6), CI [`46737439585`](https://github.com/u2giants/popdam3/actions/runs/46737439585), `publish-frontend.yml` run [`46738577564`](https://github.com/u2giants/popdam3/actions/runs/46738577564) succeeded.
5. **#1231 (Frontend: Windows Folder Launcher)** — [PR #1628](https://github.com/u2giants/popdam3/pull/1628), commit [`3fb3c523`](https://github.com/u2giants/popdam3/commit/3fb3c523), CI [`46737445495`](https://github.com/u2giants/popdam3/actions/runs/46737445495), `publish-frontend.yml` run [`46738577564`](https://github.com/u2giants/popdam3/actions/runs/46738577564) succeeded. Live HTTP download endpoints verified at 3:36 PM EST Dec 1 (see §5); interactive Windows installer/protocol test still needed.
6. **#1606 (Railway Worker: OpenRouter → Straitly Failover)** — [PR #1629](https://github.com/u2giants/popdam3/pull/1629), commit [`96aac0ed`](https://github.com/u2giants/popdam3/commit/96aac0ed), CI [`46737453263`](https://github.com/u2giants/popdam3/actions/runs/46737453263). Superseded cleanly by `popdam / production` deploy at `ffa510cc`.
7. **#1166 (Railway Worker: SeaDrive Mirror)** — [PR #1626](https://github.com/u2giants/popdam3/pull/1626), commit [`ffa510cc`](https://github.com/u2giants/popdam3/commit/ffa510cc), CI [`46737435515`](https://github.com/u2giants/popdam3/actions/runs/46737435515). GitHub Deployment `popdam / production` for [`ffa510cc`](https://github.com/u2giants/popdam3/commit/ffa510cc) reported `state=success` at 3:32 PM EST Dec 1 (`2026-12-01T20:32:11Z`).

---

## 4. Everything We Tried That Did NOT Work

1. **Workspace path assumption:** The workspace folder first opened (`popdam`) was not a Git repository; we checked `popdam3` alongside it and verified `https://github.com/u2giants/popdam3.git` as the canonical Git checkout.
2. **Lowercase Windows drive letter in NTFS junction:** Linking `node_modules` inside Windows worktrees with lowercase drive letter caused `vite-node` ESM module cache duplication (`d:` vs `D:`) and Vitest `Error: No test suite found`. **Fix:** Recreated junctions using uppercase `D:` drive path matching `vitest` invocation.
3. **`ai-gh pr merge --auto` without strategy on `popdam3`:** Failed because `u2giants/popdam3` has no GitHub merge queue (`rules/branches/main` returned `[]`). **Fix:** Waited for required CI checks first, then ran `gh pr merge <pr> --merge --delete-branch` (never `--admin` or `--squash`).
4. **Pre-existing `main` CI failure (`operation-policy.test.ts`):** Initial pushes for PRs #1619 and #1620 failed `lint-test-build` on `src/test/operation-policy.test.ts` due to pre-existing drift between `supabase/functions/_shared/operation-policy.js` and `apps/worker/vendor/operation-policy.js` from [`b8a66943`](https://github.com/u2giants/popdam3/commit/b8a66943). **Fix:** Shipped PR #1622 first and rebased all 10 branches onto `origin/main`.
5. **PowerShell double-quoted here-string backtick escaping:** Posting initial comments on `#1027`, `#1208`, `#1605`, `#830`, `#1116`, `#1166`, and `#1606` with `@"..."@` turned `` `n `` and `` `a `` inside Markdown code spans into control characters. **Fix:** Patched all 7 comments via `gh api --method PATCH` using single-quoted `@'...'@` strings.

---

## 5. Root Causes and Key Findings

- **Issue #1231 live download check finding (important):** When testing `https://dam.designflow.app/downloads/` at 3:36 PM EST Dec 1 (after [`d3c5bfa6`](https://github.com/u2giants/popdam3/commit/d3c5bfa6) went live):
  - [`install-popdam-protocol.ps1`](https://github.com/u2giants/popdam3/blob/main/public/downloads/install-popdam-protocol.ps1) returned HTTP 200 (2,280 bytes, `application/octet-stream`, updated `"Installation complete! Restart your browser for changes to take effect."` message present).
  - [`popdam-open.js`](https://github.com/u2giants/popdam3/blob/main/public/downloads/popdam-open.js) returned HTTP 200 (1,365 bytes, `application/javascript`).
  - [`install-popdam-protocol.bat`](https://github.com/u2giants/popdam3/blob/main/public/downloads/install-popdam-protocol.bat) returned HTTP 200 (1,418 bytes, `application/octet-stream`), **but the raw HTTP response had `CRLF=0, bareLF=43`** (even though the committed file has CRLF; likely normalized during Linux checkout or container build). Do not change anything before checking live Windows `cmd.exe` behavior during #1231 live proof; only open/fix if Windows `cmd.exe` mishandles bare LF on multi-line batch blocks.
- **Non-blocking `Supabase Preview` integration:** Edge-function PRs (`#1623`, `#1625`) show `Supabase Preview` failing at the project integration level because `popdam3` is not where migrations originate (`popcre/shared-db` is); `deploy-supabase.yml` on `main` is the actual edge-function deployment gate and succeeded for both [`46738389329`](https://github.com/u2giants/popdam3/actions/runs/46738389329) and [`46738529910`](https://github.com/u2giants/popdam3/actions/runs/46738529910).
- **Windows local test environment notes:** CI runs Linux Node 20 (`deno` installed). Locally on Windows, `npm run test --prefix apps/worker` uses POSIX inline env vars (`tsx --test` with PowerShell env vars works instead) and `scripts/search-eval/run.test.mjs` POSIX `0o600` permission assertion fails only on NTFS.

---

## 6. Exact Next Steps

Run safe, non-destructive live production verification for each of the 7 open issues below, post the signed live proof comment on the **same issue** (include EST time from system clock and `Posted by Antigravity chat ...`), and close each issue only when proven:

1. **Verify #918 (`OrderList` voided lines on single-list load):** Check https://github.com/u2giants/popdam3/issues/918 and [`src/hooks/useOrderList.ts`](https://github.com/u2giants/popdam3/blob/main/src/hooks/useOrderList.ts); inspect an order list in https://dam.designflow.app that has both active and voided lines (`line_voided_at` non-null) using read-only authenticated inspection or `orderlist-integration-live-proof.yml` guidance in [`docs/deployment.md`](https://github.com/u2giants/popdam3/blob/main/docs/deployment.md). **You'll know it worked when** opening the single order list hides voided lines consistently with the summary view, the evidence comment is posted, and `#918` is closed.
2. **Verify #1174 (Library Refresh/Retry drops ranked caches):** Check https://github.com/u2giants/popdam3/issues/1174 and [`src/lib/full-text-search.ts`](https://github.com/u2giants/popdam3/blob/main/src/lib/full-text-search.ts); in https://dam.designflow.app/library run a ranked search, click Refresh (and Retry if applicable), and inspect network requests in browser/Playwright to confirm a fresh server fetch occurs instead of returning stale client-cached pages. **You'll know it worked when** Refresh/Retry triggers fresh network fetches, the signed live proof comment is posted, and `#1174` is closed.
3. **Verify #1231 (Windows `popdam://` launcher & installers):** Check https://github.com/u2giants/popdam3/issues/1231, [`docs/POPDAM_HELPER.md`](https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md), and test the downloaded [`install-popdam-protocol.bat`](https://dam.designflow.app/downloads/install-popdam-protocol.bat) + [`install-popdam-protocol.ps1`](https://dam.designflow.app/downloads/install-popdam-protocol.ps1) on Windows plus launching a `popdam://` folder link from the live `/downloads` / UI flow (pay special attention to the `bareLF=43` finding in §5). **You'll know it worked when** Windows protocol registration and `popdam://` folder launch succeed end-to-end (or any `cmd.exe` CRLF bug is recorded/fixed cleanly), the proof comment is posted, and `#1231` is closed.
4. **Verify #830 (`admin-api` `set-user-apps` service-role `granted_by` = `NULL`):** Check https://github.com/u2giants/popdam3/issues/830 and [`supabase/functions/admin-api/index.ts`](https://github.com/u2giants/popdam3/blob/main/supabase/functions/admin-api/index.ts); exercise a safe non-destructive `set-user-apps` check against a test account (preserving existing app grants) using service-role auth from authorized credentials. **You'll know it worked when** the call succeeds with HTTP 200 and stores `granted_by = NULL` without a UUID syntax error, the comment is posted, and `#830` is closed.
5. **Verify #1116 (`helper-api` `/checkouts/complete-checkin` idempotent retry):** Check https://github.com/u2giants/popdam3/issues/1116 and [`supabase/functions/helper-api/complete-checkin.ts`](https://github.com/u2giants/popdam3/blob/main/supabase/functions/helper-api/complete-checkin.ts); exercise a safe retry on a test checkout record (or read-only state replay if a test fixture exists) against deployed `helper-api`. **You'll know it worked when** duplicate `/checkouts/complete-checkin` calls converge idempotently regardless of verification flag, the comment is posted, and `#1116` is closed.
6. **Verify #1166 (Worker SeaDrive mirror resilience):** Check https://github.com/u2giants/popdam3/issues/1166 and [`apps/worker/src/handlers/seadrive-mirror.ts`](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/seadrive-mirror.ts); inspect live Railway worker logs / `admin_config` installer state for commit `ffa510cc` and confirm SeaDrive mirror skips already-mirrored objects in Spaces cleanly. **You'll know it worked when** live Railway logs/telemetry confirm `ffa510cc` behavior, the proof comment is posted, and `#1166` is closed.
7. **Verify #1606 (Worker OpenRouter → Straitly failover metadata):** Check https://github.com/u2giants/popdam3/issues/1606 and [`apps/worker/src/openrouter.ts`](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/openrouter.ts); inspect Railway worker logs / telemetry for [`96aac0ed`](https://github.com/u2giants/popdam3/commit/96aac0ed)/[`ffa510cc`](https://github.com/u2giants/popdam3/commit/ffa510cc) covering `host: "straitly"` and failover call metadata. **You'll know it worked when** live telemetry/logs confirm accurate provider metadata, the proof comment is posted, and `#1606` is closed.
8. **Retire this handoff file under the successor rule:** Once all 7 issues (`#830`, `#918`, `#1116`, `#1166`, `#1174`, `#1231`, `#1606`) are verified live and closed, open a PR deleting `HANDOFF.d/2026-12-02T1332Z-edge-dev-antigravity-ten-issues-live-proof.md`. **You'll know it worked when** all 7 issues are closed with live proof and this handoff file is removed from `main`.

---

## 7. Constraints and Gotchas in Force

- **Never push directly to `main`:** Branch, open a PR, let required checks pass, and merge with `gh pr merge <pr> --merge --delete-branch` (never `--admin` or `--squash`).
- **Never edit root `HANDOFF.md` or other sessions' `HANDOFF.d/` files.**
- **Live proof before closing:** Do not close any deployed issue (`#830`, `#918`, `#1116`, `#1166`, `#1174`, `#1231`, `#1606`) without real live proof on production. Keep `- [ ] live proof` on the same issue until proven.
- **No shared-db structure edits in `popdam3`:** Any schema/RLS/migration change belongs exclusively in `popcre/shared-db`.
- **Production safety:** Production is read-only unless performing authorized, reversible/non-destructive verification on existing test fixtures documented in [`docs/deployment.md`](https://github.com/u2giants/popdam3/blob/main/docs/deployment.md). Do not mutate customer or business rows.
- **GitHub comments:** Sign every comment/PR with session signature (`Posted by ... on <machine>`) and quote human-facing times in EST/EDT (`America/New_York`).
- **Windows worktree cleanup rule:** If creating NTFS `node_modules` junctions in worktrees, always remove the junction with `cmd /c rmdir "<worktree>\node_modules"` BEFORE removing the worktree directory so root `node_modules` is never touched.

---

## 8. Access and Environment

- **GitHub CLI (`gh`):** Authenticated for `u2giants/popdam3`.
- **1Password Vault (`vibe_coding`):** Automated test user item IDs and deploy credentials are indexed by reference in [`docs/deployment.md`](https://github.com/u2giants/popdam3/blob/main/docs/deployment.md) (lines 64–70) and [`docs/deployment.md`](https://github.com/u2giants/popdam3/blob/main/docs/deployment.md) (lines 32–34) — never store or print secret values in files, chat, or logs.
- **Railway & Supabase logs:** Check GitHub Deployments (`popdam / production`), Supabase Dashboard/Logs Explorer, or authorized CLI tooling per machine environment.

---

## 9. Open Questions and Risks

- **#1231 served `.bat` bare LF risk:** As observed at 3:36 PM EST Dec 1, `https://dam.designflow.app/downloads/install-popdam-protocol.bat` served `bareLF=43`. Windows `cmd.exe` can misparse labels or `if (...)` blocks when `.bat` files use LF without CR. Verify actual execution on Windows during Step 6.3 and file/fix `.gitattributes` or Docker image copy only if live Windows testing reproduces a failure.
- **Railway failover/SeaDrive error paths (`#1606`, `#1166`):** Triggering artificial production errors (like breaking `admin_config` or `STRAITLY_API_KEY`) must NEVER be done on live production. Verify normal post-`ffa510cc` worker telemetry/logs and Spaces skip behavior safely without degrading production config.

---

## Part (b) — Subagent Workstream Blocks (10 Subagents)

1. **Issue #1027 Resolver (`639c63c1-3efa-43f8-a41b-74f68432b690`)**
   - **Assigned:** Redact licensed filename in `verification/469-heavy/backfill-run-log.json`, add guard test wired into CI, update plan.
   - **Did & Found:** Redacted log entry, added [`verification/no-licensed-filenames.test.mjs`](https://github.com/u2giants/popdam3/blob/main/verification/no-licensed-filenames.test.mjs) (failed 1/2 pre-fix, passed 2/2 post-fix), wired into `ci.yml`, updated plan.
   - **PR/Commit:** [PR #1619](https://github.com/u2giants/popdam3/pull/1619), commit [`1a749faa`](https://github.com/u2giants/popdam3/commit/1a749faa). Worktree removed; issue CLOSED.
   - **Deliberately omitted:** Findings 2–3 in plan already marked moot; no live deploy needed.
2. **Issue #1208 Resolver (`6557d6d1-2b22-411f-8b54-f2c5d06470fe`)**
   - **Assigned:** Prove `admin-utils` re-export identity and add undefined/named validator cases in `validators.test.ts`.
   - **Did & Found:** Added identity + named test cases (`29/29` pass); coordinator ran Step 2 mutation probe wrapping `requireString` in `admin-utils.ts` -> failed with `AssertionError`, restored clean.
   - **PR/Commit:** [PR #1621](https://github.com/u2giants/popdam3/pull/1621), commit [`3083aff1`](https://github.com/u2giants/popdam3/commit/3083aff1). Worktree removed; issue CLOSED.
   - **Deliberately omitted:** Kept existing mocks required for Deno shim import; test-only, no live deploy needed.
3. **Issue #1605 Resolver (`9c2b0afb-f698-42b1-8290-24b465aea90e`)**
   - **Assigned:** Document PopSG empty-result retry picture leg and add retry payload + concurrent `getToken()` tests.
   - **Did & Found:** Updated [`docs/SEARCH_EVAL.md`](https://github.com/u2giants/popdam3/blob/main/docs/SEARCH_EVAL.md), [`scripts/search-eval/run.test.mjs`](https://github.com/u2giants/popdam3/blob/main/scripts/search-eval/run.test.mjs), and [`scripts/search-eval/viewer-session.test.mjs`](https://github.com/u2giants/popdam3/blob/main/scripts/search-eval/viewer-session.test.mjs) (`7/7` viewer-session pass; `29/30` on Windows where 1 failure was POSIX `0o600` NTFS quirk, green on Linux CI).
   - **PR/Commit:** [PR #1620](https://github.com/u2giants/popdam3/pull/1620), commit [`2b5b16c7`](https://github.com/u2giants/popdam3/commit/2b5b16c7). Worktree removed; issue CLOSED.
   - **Deliberately omitted:** Harness/test/docs only; no runtime change.
4. **Issue #830 Resolver (`5e0d397f-8c59-4d64-b0c3-062e2f8bad36`)**
   - **Assigned:** Fix `handleSetUserApps` storing `"system"` into `granted_by` UUID column for service-role callers.
   - **Did & Found:** Changed to `null` in [`supabase/functions/admin-api/index.ts`](https://github.com/u2giants/popdam3/blob/main/supabase/functions/admin-api/index.ts), added CRLF-safe assertions in [`src/test/invite-user-service-role.test.ts`](https://github.com/u2giants/popdam3/blob/main/src/test/invite-user-service-role.test.ts) (`2/2` pass, failed on revert probe), updated plan.
   - **PR/Commit:** [PR #1623](https://github.com/u2giants/popdam3/pull/1623), commit [`4dd4dba7`](https://github.com/u2giants/popdam3/commit/4dd4dba7). Worktree removed; deployed, issue OPEN pending live proof.
   - **Deliberately omitted:** Live `admin-api` call left for post-deploy verification.
5. **Issue #918 Resolver (`89974bef-4286-47b6-a5dc-211a1a0b447c`)**
   - **Assigned:** Filter voided lines in `fetchOrderListRowsById` + add 5 void-filter unit tests.
   - **Did & Found:** Added `.is("line_voided_at", null)` in [`src/hooks/useOrderList.ts`](https://github.com/u2giants/popdam3/blob/main/src/hooks/useOrderList.ts), added 5 tests in [`src/test/order-list-block-count.test.ts`](https://github.com/u2giants/popdam3/blob/main/src/test/order-list-block-count.test.ts) (`61/61` pass), verified read-only migration mirror parity, updated plan.
   - **PR/Commit:** [PR #1624](https://github.com/u2giants/popdam3/pull/1624), commit [`84efe1bf`](https://github.com/u2giants/popdam3/commit/84efe1bf). Worktree removed; deployed, issue OPEN pending live proof.
   - **Deliberately omitted:** Live UI/acceptance run left for post-deploy verification.
6. **Issue #1116 Resolver (`b98d2ef1-b16a-400f-9554-a6416c74dfff`)**
   - **Assigned:** Make `helper-api` `/checkouts/complete-checkin` retry idempotent from stored state regardless of verification flag.
   - **Did & Found:** Extracted handler to [`supabase/functions/helper-api/complete-checkin.ts`](https://github.com/u2giants/popdam3/blob/main/supabase/functions/helper-api/complete-checkin.ts), wired [`supabase/functions/helper-api/index.ts`](https://github.com/u2giants/popdam3/blob/main/supabase/functions/helper-api/index.ts), expanded [`complete-checkin.test.ts`](https://github.com/u2giants/popdam3/blob/main/supabase/functions/helper-api/complete-checkin.test.ts) (`11/11` pass), updated plan.
   - **PR/Commit:** [PR #1625](https://github.com/u2giants/popdam3/pull/1625), commit [`1f55256c`](https://github.com/u2giants/popdam3/commit/1f55256c). Worktree removed; deployed, issue OPEN pending live proof.
   - **Deliberately omitted:** Live edge-function retry left for post-deploy verification.
7. **Issue #1166 Resolver (`60601a8f-a3ce-4147-9a65-e89bd0de2c1a`)**
   - **Assigned:** Harden SeaDrive installer mirror against `admin_config` read/save failures and skip existing Spaces objects.
   - **Did & Found:** Updated [`apps/worker/src/handlers/seadrive-mirror.ts`](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/seadrive-mirror.ts) and [`seadrive-mirror.test.ts`](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/seadrive-mirror.test.ts) (`13/13` pass), updated plan.
   - **PR/Commit:** [PR #1626](https://github.com/u2giants/popdam3/pull/1626), commit [`ffa510cc`](https://github.com/u2giants/popdam3/commit/ffa510cc). Worktree removed; deployed on Railway, issue OPEN pending live proof.
   - **Deliberately omitted:** Live worker log check left for post-deploy verification.
8. **Issue #1174 Resolver (`63284132-bb34-42d5-8f38-ee2ac5c61796`)**
   - **Assigned:** Move style-group ranked cache reset to `src/lib/full-text-search.ts` and add library Refresh/Retry cache-reset tests.
   - **Did & Found:** Updated [`src/lib/full-text-search.ts`](https://github.com/u2giants/popdam3/blob/main/src/lib/full-text-search.ts), [`useStyleGroups.ts`](https://github.com/u2giants/popdam3/blob/main/src/hooks/useStyleGroups.ts), [`useAssets.ts`](https://github.com/u2giants/popdam3/blob/main/src/hooks/useAssets.ts); expanded [`library-mode-queries.test.tsx`](https://github.com/u2giants/popdam3/blob/main/src/test/library-mode-queries.test.tsx) and [`relevance-page-fetch.test.ts`](https://github.com/u2giants/popdam3/blob/main/src/test/relevance-page-fetch.test.ts) (`10/10` pass); updated plan.
   - **PR/Commit:** [PR #1627](https://github.com/u2giants/popdam3/pull/1627), commit [`d3c5bfa6`](https://github.com/u2giants/popdam3/commit/d3c5bfa6). Worktree removed; deployed, issue OPEN pending live proof.
   - **Deliberately omitted:** Live browser Refresh/Retry network verification left for post-deploy verification.
9. **Issue #1231 Resolver (`01817378-170b-4de8-a074-88a7c1f34621`)**
   - **Assigned:** Add `node:vm` handler test for `popdam-open.js`, verify download headers/origin in `DownloadsPage.tsx`, update installer scripts/docs.
   - **Did & Found:** Added [`popdam-open-handler.test.ts`](https://github.com/u2giants/popdam3/blob/main/src/test/popdam-open-handler.test.ts) (`11` pass) and [`downloads-snippets.test.ts`](https://github.com/u2giants/popdam3/blob/main/src/test/downloads-snippets.test.ts) (`2` pass), updated [`DownloadsPage.tsx`](https://github.com/u2giants/popdam3/blob/main/src/pages/DownloadsPage.tsx), installer scripts (`.bat` saved with CRLF), and [`docs/POPDAM_HELPER.md`](https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md). Coordinator later noted live HTTP `.bat` copy had `bareLF=43`.
   - **PR/Commit:** [PR #1628](https://github.com/u2giants/popdam3/pull/1628), commit [`3fb3c523`](https://github.com/u2giants/popdam3/commit/3fb3c523). Worktree removed; deployed, issue OPEN pending Windows runtime live proof.
   - **Deliberately omitted:** Interactive Windows installer + `popdam://` execution left for post-deploy verification.
10. **Issue #1606 Resolver (`673f1cd9-9505-474d-a71c-561d065af2f6`)**
    - **Assigned:** Record blank `STRAITLY_API_KEY` under `host: "straitly"` and clear `callMeta.ignored` on OpenRouter-to-Straitly failover.
    - **Did & Found:** Updated [`apps/worker/src/openrouter.ts`](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/openrouter.ts) and added tests in [`openrouter.test.ts`](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/openrouter.test.ts) (`44/44` targeted suite pass).
    - **PR/Commit:** [PR #1629](https://github.com/u2giants/popdam3/pull/1629), commit [`96aac0ed`](https://github.com/u2giants/popdam3/commit/96aac0ed). Worktree removed; deployed on Railway, issue OPEN pending live proof.
    - **Deliberately omitted:** Live worker log check left for post-deploy verification.
