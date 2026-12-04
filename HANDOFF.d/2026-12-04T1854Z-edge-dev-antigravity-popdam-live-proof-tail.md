---
issue: 1412
status: OPEN
owner: antigravity/3a0720de-popdam-live-proof-tail
---

# Successor Handoff: PopDAM Live-Proof Tail (`#1412`, `#1221`, `#1285`, `#1416`, `#1487`)

- **Written:** December 4, 2026, 1:54 PM EST (`2026-12-04T1854Z`) on `edge-dev` by Antigravity (`3a0720de`).
- **Repository:** https://github.com/u2giants/popdam3 (`main` at [`43d283b5`](https://github.com/u2giants/popdam3/commit/43d283b57f40371401a72dd2f1eab69be51c5aff))
- **Live App:** https://dam.designflow.app (PopSG shares the same frontend container at https://sg.designflow.app)
- **Retired Predecessor Handoffs (deleted in this PR under the successor rule):**
  - `HANDOFF.d/2026-12-03T1823Z-edge-dev-antigravity-issue-1231-windows-launcher.md` (`#1231` resolved, deployed, live-proven on Windows, and closed)
  - `HANDOFF.d/2026-12-03T2349Z-edge-dev-antigravity-consolidated-popdam-subagent-backlog.md` (5 of 10 consolidated issues + `#985`, `#1007`, `#1012` resolved and closed; remaining 5 live-proof-only items carried forward here)
- **Open Issues Carried Forward (5 Total, Code Already Merged & Deployed):**
  - [`#1412`](https://github.com/u2giants/popdam3/issues/1412) — PopDAM Helper `1.4.28` >1h JWT refresh (signed in at 1:48:43 PM EST Dec 4; first automatic refresh due ~2:46–2:49 PM EST)
  - [`#1221`](https://github.com/u2giants/popdam3/issues/1221) — NAS Bridge `1.17.9` `checkin-verifier.ts` `quickHashV1` verification on a Seafile/SeaDrive WFH check-in (Helper-side check-in on `1.4.28` + Bridge `1.17.9` deploy already verified)
  - [`#1285`](https://github.com/u2giants/popdam3/issues/1285) — Live post-deploy `meta-direct/*` worker request on Node `26.13.1` or fresh Meta catalog refresh (`core.ai_provider_catalog_cache` `meta` last fetched Nov 30, 2026)
  - [`#1416`](https://github.com/u2giants/popdam3/issues/1416) — Live post-deploy Railway telemetry for Tier 1 small-batch kill-switch / `seen` + `batch_size` `failure_samples` (zero organic failure bursts since Dec 2 deploy)
  - [`#1487`](https://github.com/u2giants/popdam3/issues/1487) — Live post-`f740e6e7` Railway `ai-tag-popsg: hosts served` log line (including upstream provider attribution when OpenRouter or failures run; 0 untagged PopSG vision files remain)

---

## 0. Business Decisions Only the Owner Can Make

None — nothing in this workstream needs the owner. Every remaining item is live production verification of already-merged code (`#1412` awaits a >1h active session log; `#1221` awaits a Seafile/SeaDrive WFH check-in; `#1285`, `#1416`, `#1487` await natural production traffic or a non-mutating run).

### Already settled — do NOT re-ask
- **Dec 4, 2026 — 5 of 10 backlog issues + 3 folder-rename findings CLOSED with live proof:**
  - [`#1231`](https://github.com/u2giants/popdam3/issues/1231): [PR #1751](https://github.com/u2giants/popdam3/pull/1751) ([`28311523`](https://github.com/u2giants/popdam3/commit/2831152319ce0e78b529113ea664f7775492013e)) + [PR #1755](https://github.com/u2giants/popdam3/pull/1755) ([`6590f823`](https://github.com/u2giants/popdam3/commit/6590f823b0b37d0572956f52764e63384fb7dd72)), proven live on Windows (`CRLF=43, bareLF=0`, `//E:JScript`, registry restored), [`#issuecomment-7420775951`](https://github.com/u2giants/popdam3/issues/1231#issuecomment-7420775951).
  - [`#1188`](https://github.com/u2giants/popdam3/issues/1188): Render agent `0.17.2.237` on `edge-alien` resolved `12"` → `1736GU~Y` and rendered thumbnail HTTP 200, [`#issuecomment-7420475393`](https://github.com/u2giants/popdam3/issues/1188#issuecomment-7420475393).
  - [`#1329`](https://github.com/u2giants/popdam3/issues/1329): Render agent `0.17.2.237` on `edge-alien` logged `Indra OCR: ready` and `metadata.ocr_indra.state = "ready"` with zero stale lock files, [`#issuecomment-7420419152`](https://github.com/u2giants/popdam3/issues/1329#issuecomment-7420419152).
  - [`#1304`](https://github.com/u2giants/popdam3/issues/1304): Retired `PROD_ORDER_*` credentials audited empty across Supabase secrets, `admin_config`, 1Password active vault, and GCP IAM; live UI lookup + error/Retry proven on `AA062VMAT03`, [`#issuecomment-7420379717`](https://github.com/u2giants/popdam3/issues/1304#issuecomment-7420379717); plan marked `done` in [PR #1752](https://github.com/u2giants/popdam3/pull/1752) ([`bf53094a`](https://github.com/u2giants/popdam3/commit/bf53094a10a2bc0eb019e39d53706fcff1053cc5)).
  - [`#1310`](https://github.com/u2giants/popdam3/issues/1310) (and [`#985`](https://github.com/u2giants/popdam3/issues/985), [`#1007`](https://github.com/u2giants/popdam3/issues/1007), [`#1012`](https://github.com/u2giants/popdam3/issues/1012)): N1–N5 rules, CI wiring, and regenerated list merged in [PR #1754](https://github.com/u2giants/popdam3/pull/1754) ([`b9fa5f33`](https://github.com/u2giants/popdam3/commit/b9fa5f33b73cee2f06022fce850b0824f471493f)); preview two-stage rehearsal & reverts merged in [PR #1757](https://github.com/u2giants/popdam3/pull/1757) ([`43d283b5`](https://github.com/u2giants/popdam3/commit/43d283b57f40371401a72dd2f1eab69be51c5aff)); [`#1310` comment](https://github.com/u2giants/popdam3/issues/1310#issuecomment-7421080123); `#963` notified that the tool is ready ([`#963` comment](https://github.com/u2giants/popdam3/issues/963#issuecomment-7421082143)).
- **Standing owner rules:** Live proof in production is required before closing deployed issues (keep `- [ ] live proof` on the issue until proven); never force artificial live outages or mutate production customer/business rows to prove telemetry paths (`#1416`, `#1487`).

---

## 1. What This Application Is

PopDAM (Digital Asset Management for POP Creations) lets internal creative, product, and operations teams browse artwork libraries, search assets with full-text/AI tagging, view production purchase orders, render previews on a Windows render box (`edge-alien`), and check out / check in NAS design files via the desktop PopDAM Helper (`apps/popdam-helper`) and the NAS Bridge Agent (`apps/bridge-agent`, `synology-bridge-1`).

- **Repository:** https://github.com/u2giants/popdam3 (`main`)
- **Frontend:** https://dam.designflow.app (and https://sg.designflow.app for PopSG)
- **Cloud Worker:** [`apps/worker`](https://github.com/u2giants/popdam3/tree/main/apps/worker) running on Railway (`popdam / production`)
- **NAS Bridge Agent:** [`apps/bridge-agent`](https://github.com/u2giants/popdam3/tree/main/apps/bridge-agent) (`synology-bridge-1`)
- **Desktop Helper:** [`apps/popdam-helper`](https://github.com/u2giants/popdam3/tree/main/apps/popdam-helper)

---

## 2. What We Set Out to Do This Session, and Why

Session `3a0720de` picked up the 10-issue consolidated backlog in `HANDOFF.d/2026-12-03T2349Z-edge-dev-antigravity-consolidated-popdam-subagent-backlog.md` and `HANDOFF.d/2026-12-03T1823Z-edge-dev-antigravity-issue-1231-windows-launcher.md`, executing 6 parallel subagent tracks so each host/file track remained disjoint. Five consolidated issues (`#1231`, `#1188`, `#1329`, `#1304`, `#1310`) plus `#985`/`#1007`/`#1012` passed every verification and closed. Five issues remain open solely for live runtime proof in production (`#1412`, `#1221`, `#1285`, `#1416`, `#1487`), with readiness already set up (`#1412` signed in on `edge-dev`; `#1221` Bridge updated to `1.17.9` and Helper `1.4.28` checked in locally).

---

## 3. Current State — What Is True Right Now

- **`#1412` (PopDAM Helper `1.4.28` >1h JWT refresh):**
  - `edge-dev` is running Helper `1.4.28` (auto-updated Dec 4, 2026 8:02 AM EST; includes [PR #1702](https://github.com/u2giants/popdam3/pull/1702) [`fc5fb5d3`](https://github.com/u2giants/popdam3/commit/fc5fb5d3)) in interactive desktop session 2 (`127.0.0.1:47380`).
  - Signed in as `ai-admin@designflow.app` at **Dec 4, 2026 1:48:43 PM EST** (`helper_devices` row `0acec10a-2e55-420e-bd95-0089c4ebbe75`, 30s heartbeats healthy with zero `401` errors).
  - With `EXPIRY_MARGIN_MS = 2 min` in [`apps/popdam-helper/src/main/session.ts`](https://github.com/u2giants/popdam3/blob/main/apps/popdam-helper/src/main/session.ts), the first automatic refresh (`"Session refreshed."`) is expected at **~2:46 PM – 2:49 PM EST on Dec 4, 2026**. Progress comment posted: [`#issuecomment-7421065178`](https://github.com/u2giants/popdam3/issues/1412#issuecomment-7421065178).
- **`#1221` (NAS Bridge `1.17.9` + Helper `1.4.28` `quickHashV1` check-in):**
  - Triggered `AGENT_UPDATE_REQUEST` (`a362de93-5bd5-4f08-aa0f-20a1ef249181`); `synology-bridge-1` updated from `1.17.6` to **`1.17.9`** (`build_sha`: [`ae477a38`](https://github.com/u2giants/popdam3/commit/ae477a3841e5e74573c29f1c02d60d3b508300a7), Dec 4, 2026 1:27:07 PM EST).
  - Helper `1.4.28` ran a live checkout + check-in (`8efb8ff6-39fd-4aee-b35f-33855412b159`) on safe test asset `cd201914-c3eb-4bf5-8883-150f3cf816a6` (`Decor/Generic Decor/ZZ-TEST-1198/zz1198-delete-probe-mockup.png`) via `popdam://checkout` at 1:49:55–1:50:05 PM EST: Helper `quickHashV1` preserved `assets.quick_hash` (`f849a0f299d5d147c1508be17fffff3feb16b63d99bb6b71cfb993dcabc8ad77`, `quick_hash_version: 1`).
  - Remaining gap ([`#issuecomment-7421009647`](https://github.com/u2giants/popdam3/issues/1221#issuecomment-7421009647)): `edge-dev` uses `preferredProvider: synology` (`upload_method: smb_local`), so [`supabase/functions/_shared/helper-handlers/complete-checkin.ts`](https://github.com/u2giants/popdam3/blob/main/supabase/functions/_shared/helper-handlers/complete-checkin.ts) marks check-ins `complete` directly without populating `expected_quick_hash` or entering `verifying`. Bridge `1.17.9`'s [`apps/bridge-agent/src/checkin-verifier.ts`](https://github.com/u2giants/popdam3/blob/main/apps/bridge-agent/src/checkin-verifier.ts) `quickHashV1` verification path still needs one live `seafile` check-in (e.g. from a SeaDrive-configured WFH Helper `1.4.27+`).
- **`#1285` (Railway worker Node 24+ & Meta model discovery):**
  - Active Railway deployment `c66f0a82-b3ad-4d8f-87e6-a62e250fc40a` (`5325f447`, Dec 4, 2026 1:22:44 PM EST) runs Node `26.13.1` and includes [`264e5ac2`](https://github.com/u2giants/popdam3/commit/264e5ac2) ([PR #1700](https://github.com/u2giants/popdam3/pull/1700)).
  - `core.ai_provider_catalog_cache` (`provider_id = "meta"`) holds 10 models fetched Nov 30, 2026 12:50:35 AM EST (pre-deploy); `admin_config.AI_TASK_MODELS` routes no tasks to `meta-direct/*`, so 0 post-deploy `meta-direct/*` worker requests (`undici` `fetch` + `metaDispatcher`) have occurred organically ([`#issuecomment-7420463742`](https://github.com/u2giants/popdam3/issues/1285#issuecomment-7420463742)).
- **`#1416` (Railway worker Tier 1 small-batch kill-switch & `failure_samples` telemetry):**
  - Active deployment `c66f0a82` includes [`029d8d3f`](https://github.com/u2giants/popdam3/commit/029d8d3f) ([PR #1703](https://github.com/u2giants/popdam3/pull/1703)). All post-deploy tagging runs completed with `failed: 0`, `failure_samples: []`, and 0 kill-switch events ([`#issuecomment-7420464147`](https://github.com/u2giants/popdam3/issues/1416#issuecomment-7420464147)).
- **`#1487` (Railway PopSG tagging `ai-tag-popsg: hosts served`):**
  - Active deployment `c66f0a82` includes [`cc9c877e`](https://github.com/u2giants/popdam3/commit/cc9c877e) ([PR #1704](https://github.com/u2giants/popdam3/pull/1704)) and [`f740e6e7`](https://github.com/u2giants/popdam3/commit/f740e6e7) ([PR #1735](https://github.com/u2giants/popdam3/pull/1735)). Pre-`f740e6e7` deployment `d3227245` emitted 12 `ai-tag-popsg: hosts served` lines (`zai-coding`), while 0 untagged PopSG vision files remain (`221,251` completed `vision-v2`, `0` non-completed) to trigger a post-`f740e6e7` run organically ([`#issuecomment-7420464608`](https://github.com/u2giants/popdam3/issues/1487#issuecomment-7420464608)).

---

## 4. Everything We Tried That Did NOT Work (Avoid Repeating)

1. **`ai-nas` CLI on Windows (`edge-dev`):** Failed with `flock: command not found` inside Git Bash when launching the remote NAS helper. Workaround: `ssh edgesynology1` works directly (note: Synology DSM restricts `docker` on non-root PATH, and `edgesynology2` lacked an SSH host-key entry until added/accepted or detached script run).
2. **`ai-pr-wait` waiting on advisory `review / review`:** `ai-pr-wait` stayed pending waiting on `review / review` even after all required checks (`lint-test-build`, `agents-on-shipped-node`, `forbid-shared-db-bypass`, `guard`, `verify`) passed. Per owner ruling 2026-10-29, reviews are advisory only — verify required checks with `gh pr checks` and merge with `gh pr merge <pr> --merge --delete-branch` once required checks pass.
3. **`edge-dev` local SMB check-in for `#1221` Bridge verification:** `edge-dev` uses `synology` (`upload_method: smb_local`), which skips `status: verifying` and `expected_quick_hash`, so it tests Helper `quickHashV1` (`assets.quick_hash`) but not Bridge `checkin-verifier.ts`.
4. **Vitest under Node v26.13.1 on Windows:** Local `npm run test` requires `NODE_OPTIONS=--no-experimental-webstorage` on Node 26 so Vitest's `localStorage` mocks do not clash with Node 26's experimental `webstorage` global.
5. **Proving `#1285`, `#1416`, `#1487` by forcing traffic/errors:** Never force artificial outages or mutate production customer/PopSG rows just to emit telemetry logs.

---

## 5. Root Causes and Key Findings

- **Helper `#1412` window:** `edge-dev` Helper `1.4.28` had `credentials.enc.json` empty (`{}`) since a Nov 30 `400` refresh rejection. It is now freshly signed in (1:48:43 PM EST Dec 4, 2026) and heartbeating cleanly every 30s, so no re-login is needed unless the app exits.
- **Folder-rename `#963` follow-up for future production batch sessions:** Track 6 noted on [`#963`](https://github.com/u2giants/popdam3/issues/963#issuecomment-7421082143) that `dam.customer_folder_alias` in `popcre/shared-db` still holds the 21 original rows and needs `Ollies` → `Ollie's` and `Popshelf` → `POP Shelf` added in `popcre/shared-db` before running those two `_FINISHED` customer batches, and that `#1310` expects the next production batch run log to show the new checks.
- **PopDAM `main` merge policy:** `u2giants/popdam3` has no merge queue; use `gh pr merge <pr> --merge --delete-branch` (never `--admin` or `--squash`).

---

## 6. Exact Next Steps

1. **Verify `#1412` (>1h Helper JWT refresh) on `edge-dev` after 2:50 PM EST Dec 4, 2026:**
   - Inspect the Helper log (`POP DAM Helper/Logs/helper-2026-12-04.log` in Windows roaming app-data) and `helper_devices` (`0acec10a-2e55-420e-bd95-0089c4ebbe75`) for `"Session refreshed."` around ~2:46–2:49 PM EST and continued 200 heartbeats past 2:50 PM EST with zero `401` errors.
   - Sign out `edge-dev` Helper only if desired after proof (not required).
   - Post signed proof comment (EST timestamps + sanitized log excerpt) on [`#1412`](https://github.com/u2giants/popdam3/issues/1412), close `#1412`, and update [`docs/plans/issue-1412-helper-jwt-refresh.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1412-helper-jwt-refresh.md) if a plan file exists (check `docs/INDEX.md` first).
   - **You'll know it worked when** `"Session refreshed."` and post-1h healthy heartbeats appear in the Helper log and `#1412` is `CLOSED`.

2. **Verify `#1221` Bridge `1.17.9` `checkin-verifier.ts` on a Seafile/SeaDrive WFH check-in:**
   - Have a SeaDrive-configured PopDAM Helper (`1.4.27+`, `preferredProvider: seafile`) check out and check in one isolated test asset (`Decor/Generic Decor/ZZ-TEST-1198/...`) so `asset_checkouts` enters `status: verifying` with `expected_quick_hash` populated and Bridge `1.17.9` (`synology-bridge-1`) transitions it to `verified` (`verified_at` populated).
   - Post signed proof on [`#1221`](https://github.com/u2giants/popdam3/issues/1221), update [`docs/plans/issue-1221-check-in-fingerprint-hardening.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1221-check-in-fingerprint-hardening.md) `status: done` + Step 6 `✅ done`, and close `#1221`.
   - **You'll know it worked when** a `seafile` check-in reaches `verified` under Bridge `1.17.9` + Helper `1.4.27+` and `#1221` is `CLOSED`.

3. **Close `#1285`, `#1416`, `#1487` once natural production/non-mutating telemetry occurs:**
   - Query Railway `popdam / production` (`c66f0a82` or newer) logs and `BULK_OPERATIONS` / `core.ai_provider_catalog_cache`:
     - `#1285`: Observe a post-deploy `meta-direct/*` worker request on Node 26.13.1+ or a post-deploy `meta` catalog refresh (`fetched_at` > Dec 2, 2026) with zero errors; update [`docs/plans/issue-1285-worker-node-runtime.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1285-worker-node-runtime.md) Step 4 and close `#1285`.
     - `#1416`: Observe an organic `failure_samples` entry with `seen` + `batch_size` (or Tier 1 small-batch kill-switch firing) in Railway / `BULK_OPERATIONS` and close `#1416`.
     - `#1487`: Once new PopSG files are ingested and tagged (or an authorized non-mutating PopSG tagging batch runs), observe `ai-tag-popsg: hosts served` in Railway on [`f740e6e7`](https://github.com/u2giants/popdam3/commit/f740e6e7)+ (including upstream provider attribution when OpenRouter or failures run) and close `#1487`.
   - **You'll know it worked when** each issue has live post-deploy telemetry in a signed comment and is `CLOSED`.

4. **Retire this handoff file** via PR once all 5 remaining issues (`#1412`, `#1221`, `#1285`, `#1416`, `#1487`) are `CLOSED`.

---

## 7. Constraints and Gotchas in Force

- Never push directly to `main`; use feature branch + PR and `gh pr merge <pr> --merge --delete-branch` (never `--admin` or `--squash`).
- Never force artificial live outages or mutate production customer/PopSG rows to prove telemetry.
- Never print 1Password secret values; sign GitHub comments with `Posted by Antigravity chat ... on <machine>` and quote times in EST/EDT.
- Keep `node_modules` NTFS junctions in Windows worktrees uppercase (`D:`) and `cmd /c rmdir` junctions before `git worktree remove`.

---

## 8. Access and Environment

- **GitHub CLI (`gh`):** Authenticated as `u2giants`.
- **1Password (`vibe_coding` vault — IDs only):**
  - `246sf23gymd64yudpmhswcnyle` — Production Supabase Postgres password
  - `7s5uzpbjenka4fpvrqogh44bre` — `DAM AI tester login - PopDAM (administrator, dam.designflow.app, production)`
  - `ousrmts4sg6p3k62th2qmbpfvu` — `Railway API` (`RAILWAY_TOKEN_popdam_production`)
- **Live endpoints:** `https://dam.designflow.app`, `https://sg.designflow.app`.

---

## 9. Open Questions and Risks

- **`#1416` organic rarity:** Healthy production tagging rarely produces 20+ identical failures, so `#1416` may remain open for some time until a natural upstream/image failure window occurs.
- **`#1221` SeaDrive machine availability:** Completing Bridge `checkin-verifier.ts` live proof requires a machine configured with SeaDrive (`preferredProvider: seafile`).

---

## Part (b) — Subagent Track Summary (`3a0720de`, Dec 4, 2026 EST)

1. **Track 1 (`931577e8` — `#1231` Windows Launcher):** Merged [PR #1751](https://github.com/u2giants/popdam3/pull/1751) (`28311523`) and [PR #1755](https://github.com/u2giants/popdam3/pull/1755) (`6590f823`), verified live `.bat` CRLF (`CRLF=43, bareLF=0`) and `wscript.exe //E:JScript` on `edge-dev` with `.js = jsfile_node`, restored `popdam` registry key verbatim to PopDAM Helper, removed `wt-1231`, and **CLOSED** `#1231` ([`#issuecomment-7420775951`](https://github.com/u2giants/popdam3/issues/1231#issuecomment-7420775951)).
2. **Track 2 (`8643815b` — `#1285`, `#1416`, `#1487` Railway Worker):** Verified active deployment `c66f0a82` (`5325f447`, Node `26.13.1`) includes all merged fixes (`264e5ac2`, `029d8d3f`, `cc9c877e`, `f740e6e7`), audited Railway logs and Supabase telemetry read-only, posted signed gap comments on all three, and kept all three **OPEN** with `- [ ] live proof` (no organic Meta direct worker traffic, failure bursts, or untagged PopSG vision files post-deploy).
3. **Track 3 (`808e7bb2` — `#1188`, `#1329` Windows Render Box `edge-alien`):** Verified `edge-alien` running `0.17.2.237` (`ae477a38`), proved `#1329` Indra OCR 1.2.0 startup ready + zero stale lock files ([`#issuecomment-7420419152`](https://github.com/u2giants/popdam3/issues/1329#issuecomment-7420419152)), proved `#1188` live via admin re-render of `4745d91c` in `12"` → `1736GU~Y` ([`#issuecomment-7420475393`](https://github.com/u2giants/popdam3/issues/1188#issuecomment-7420475393)), and **CLOSED** both `#1188` and `#1329`.
4. **Track 4 (`5a6f6a0b` — `#1221`, `#1412` Bridge + Helper):** Triggered `AGENT_UPDATE_REQUEST` updating `synology-bridge-1` to `1.17.9`, waited for Track 1 registry restore, signed Helper `1.4.28` in on `edge-dev` at 1:48:43 PM EST (`#1412` refresh due ~2:46–2:49 PM EST), ran live `quickHashV1` checkout/check-in (`8efb8ff6`) on safe test asset `cd201914`, posted [`#1221` comment](https://github.com/u2giants/popdam3/issues/1221#issuecomment-7421009647) (kept **OPEN** for Seafile `checkin-verifier.ts` proof), and coordinator posted [`#1412` readiness comment](https://github.com/u2giants/popdam3/issues/1412#issuecomment-7421065178) (kept **OPEN** for >1h refresh log).
5. **Track 5 (`907762aa` — `#1304` Production POs):** Completed Step 4 read-only credential audit (0 `PROD_ORDER_*` secrets/configs, 0 active 1Password items, 0 GCP SAs), verified `dam.designflow.app` `c2b6587` live Playwright PO lookup + error/Retry on `AA062VMAT03`, **CLOSED** `#1304` ([`#issuecomment-7420379717`](https://github.com/u2giants/popdam3/issues/1304#issuecomment-7420379717)), merged plan PR [`#1752`](https://github.com/u2giants/popdam3/pull/1752) (`bf53094a`), and removed `wt-1304`.
6. **Track 6 (`ebeff06f` — `#1310`, `#985`, `#1007`, `#1012`, `#1328` Folder Rename):** Merged N1–N5 rules, CI wiring, and regenerated `old-to-new.csv` + diff in [PR #1754](https://github.com/u2giants/popdam3/pull/1754) (`b9fa5f33`), ran two-stage preview rehearsal + reverts on `_folder_rename_rehearsal` and merged logs/plan updates in [PR #1757](https://github.com/u2giants/popdam3/pull/1757) (`43d283b5`), posted signed comments on `#963`/`#985`/`#1007`/`#1012`/`#1310`/`#1328`, **CLOSED** `#985`/`#1007`/`#1012`/`#1310`, and removed `wt-1310`.
