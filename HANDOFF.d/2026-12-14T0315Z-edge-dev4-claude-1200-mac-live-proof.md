---
issue: 1200
status: BLOCKED
owner: claude/handoff-1200-mac (session b23d50a5 on edge-dev4)
---

# PopDAM cleanup plans (#1200): last four live proofs need a Mac

## 0. Business decisions only the owner can make

None open. Everything below is technical or waits on hardware.

Already settled — do NOT re-ask:
- 2026-12-08 (Albert): "snooze the Mac items" — he has no Mac. Items 03, 09, 19 (Finder part) and 20 wait until a Mac exists. Do not ask him to buy, borrow or set one up; do not nag about them.
- 2026-12-10 (Albert): "yes" to briefly switching company-wide settings (tagging to batch, PDF work to NAS) for tests, restored afterwards. Done; settings restored and proven.
- 2026-12-13 (Albert): "gemini was never approved as an image tagging model. route it to Muse Ember 1.1". Paid batch image tagging uses Muse Ember 1.1 (PR https://github.com/u2giants/popdam3/pull/1990). Never use or propose Gemini for image tagging.
- 2026-12-13 (Albert): the z.ai GLM subscription has NO batch service. GLM batch is not an outage to wait for. Issue https://github.com/u2giants/popdam3/issues/1952 closed with that ruling.
- 2026-12-13 (Albert): missing-AI-key alerts go to "Teams chat with me". Done (PR https://github.com/u2giants/popdam3/pull/1970); Albert confirmed the test alert arrived.
- Original (2026-11-19): all 20 cleanup items authorized, current behavior preserved.

## 1. What this application is

PopDAM manages POP Creations' licensed artwork; PopSG serves licensor style guides. Designers and admins search, review and maintain production art. Source: https://github.com/u2giants/popdam3 (branch `main`). Parts ship independently: website (Coolify on hetz), Railway worker, Supabase edge functions (production project `qsllyeztdwjgirsysgai`), Synology NAS bridge agent, Windows render agent (EDGE-ALIEN), and the Electron desktop "Helper" for Windows and macOS.

## 2. What this session set out to do, and why

Issue https://github.com/u2giants/popdam3/issues/1200 tracks 20 cleanup items whose code all merged 2026-11-19. Each needs live proof before its checkbox is ticked. edge-dev3 (Linux) was rebuilt as Windows edge-dev4, so this session re-ran the restart (row 12 of the ai-devops restart index): prove every item runnable from Windows, report the rest with owners.

## 3. Current state (verified 2026-12-14 ~10:15 PM EST Dec 13)

16 of 20 ticked on #1200: 01, 02, 04, 05, 06, 07, 08, 10, 11, 12, 13, 14, 15, 16, 17, 18. All plan STATUS tables for those are updated on `main`.

Open (all need a Mac, snoozed by owner):
- 03 Check-in file fingerprints — https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1200-03-check-in-file-fingerprints.md (STATUS row 4)
- 09 Check-in retry records — https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1200-09-check-in-retry-records.md (row 4)
- 19 Downloadable protocol installers (Windows part proven; Mac Finder part open) — https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1200-19-downloadable-protocol-installers.md (row 4)
- 20 Unused desktop hash export — https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1200-20-unused-desktop-hash-export.md (row 4)

Each plan's row 4 holds the exact Mac test. Nothing is uncommitted; no open PRs from this workstream. Follow-up defects found during proofs are all closed: #1940, #1951, #1953, #1955, #1952 (ruling). Fixes: PRs #1950, #1956, #1957, #1960, #1970, #1975, #1990, shared-db PR https://github.com/popcre/shared-db/pull/7631.

Signed proof comments on #1200 include 7539293352 (01, 13), 7559731404 (Mac snooze), 7560164626 (04, 05 blocker then 05 proof via PR #1938), plus the 02/07/10/12 proofs from sub-sessions.

## 4. What did NOT work

- Proving 02 on `z-ai/glm-5.3-flash:batch`: OpenRouter first refused (item ID too long, fixed #1950), then every batch failed at the hosting provider. Root issue: the GLM subscription has no batch service (owner ruling). Do not retry GLM batch.
- Gemini 2.5 Flash batch was used once as a stand-in proof for 02; Albert ruled Gemini was never approved. Routing now forces Muse Ember 1.1.
- Item 05 had no maintenance-lease controller on EDGE-ALIEN; a hand edit on the machine is forbidden. Solved by shipping the controller through the agent's normal self-update (PR #1938).
- Background waiting (`gh run watch` in background) is denied by this machine's permission settings; sessions cannot self-wake on CI. Check state on the next turn instead.
- The Mac items cannot be proven from a GitHub macOS runner: it has no interactive Finder session or Seafile fixture (see run links in each plan).

## 5. Key findings

- Worker job state lives in `admin_config` key `BULK_OPERATIONS`; `sg-embed-search` has its own lane (`apps/worker/src/operation-loop.ts`).
- Items 03/09/20 share Helper check-in paths; 01/11 share the worker loop; 02/13 share tagging logic; 08/17 touch search. Rebase and recheck before landing overlapping work.
- Website shipment alone does not prove an agent or worker; check the heartbeat build revision.
- Read-only production SQL works via psycopg with the pooler password from 1Password (see §8); every connection set read-only.

## 6. Exact next steps (only when a Mac with Finder and Seafile access exists)

1. Confirm #1200 still shows 03, 09, 19, 20 unticked. Gate: `gh issue view 1200 --repo u2giants/popdam3` checklist.
2. On the Mac, install the released Helper via its normal installer (never by hand on machines carrying auto-update evidence). Gate: Helper "About" shows the released version.
3. Run each plan's row-4 test with disposable artwork: 03 old-client + current check-in receipts verify on the NAS bridge; 09 one scoped retry keeps snapshot/destination/supersession; 20 both exact production check-ins succeed; 19 the published Mac launcher opens the test folder in Finder against an independent Finder control. Gate: each receipt reaches verified status.
4. Update each plan's STATUS row 4 to ✅ via PR, tick the box on #1200, post signed proof. Gate: PR merged, box ticked.
5. When all 20 are ticked, close #1200 and delete this file in the same PR. Gate: `ai-housekeeping` no longer lists it.

## 7. Constraints and gotchas

- Never push to protected `main`; branch + PR; the AI merges.
- No schema changes in this work; shared-db structure goes through `popcre/shared-db`.
- Never ask Albert to click, sign in, or approve technical steps; he is non-technical.
- Do not duplicate the separate antigravity live-proof-tail handoff (#1412/#1221/#1285/#1416/#1487).
- Production is read-only except owner-approved, restored test switches.

## 8. Access and environment

- GitHub CLI authenticated as `u2giants`.
- Secrets in 1Password vault `vibe_coding`: DB pooler password item `246sf23gymd64yudpmhswcnyle`; admin test login item `7s5uzpbjenka4fpvrqogh44bre`; publishable key item `3hhxwrljnaq2tykxi7hplq5ryi`. Use `op_run`; never print values.
- Signature for GitHub posts: `Posted by Claude chat (<session id>) on <machine>`.

## 9. Open questions and risks

- Risk: Mac Helper behaviour may drift before a Mac arrives; re-read each plan's row 4 and current Helper release first.
- The missing-key Teams alert has not yet fired from a real missing key (only a test alert). Low risk; logged in #1955 thread.
- Item 1951's fix was proven by replayed failure in pre-release checks, not by a natural refusal.

Replaces predecessor handoffs `2026-11-19T1750Z-edge-dev3-codex-cleanup-plans.md` and `2026-12-06T1959Z-edge-dev3-claude-cleanup-plans-1200.md` (deleted in this PR; all their open obligations are carried above and in the plans).
