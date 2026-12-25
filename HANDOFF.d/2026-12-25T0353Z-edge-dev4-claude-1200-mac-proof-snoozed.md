---
issue: 1200
status: BLOCKED
owner: claude/issue-1200-mac-handoff (session 0422b312 on edge-dev4)
---

# PopDAM cleanups (#1200): four Mac tests, snoozed until January 15, 2027

Replaces `2026-12-14T0315Z-edge-dev4-claude-1200-mac-live-proof.md`, deleted in the same pull request. Its open work and settled rulings are carried here.

## 0. Business decisions only the owner can make

**None before January 15, 2027.** On that date there is one question: is a Mac available for these tests, or do they stay snoozed, and until when? Recommendation: keep them snoozed if there is no Mac; the code is already released and proven on Windows. It blocks every step in section 6. A one-time scheduled chat in the Claude app on edge-dev4 ("Mac tests: snooze ends", 9:00 AM EST) asks it. If that chat never ran, ask it yourself, once.

Already settled, do NOT re-ask:

- 2026-12-24 (Albert): "snooze all Mac-related issues/tasks until Jan 15th." Recorded on [#1200](https://github.com/u2giants/popdam3/issues/1200#issuecomment-8054689020), [#1272](https://github.com/u2giants/popdam3/issues/1272#issuecomment-8054689342), [#2186](https://github.com/u2giants/popdam3/issues/2186#issuecomment-8054689643), [#2187](https://github.com/u2giants/popdam3/issues/2187#issuecomment-8054690024) and [#2213](https://github.com/u2giants/popdam3/issues/2213#issuecomment-8054690361). The last three are snoozed only for their Mac parts.
- 2026-12-13 (Albert): "gemini was never approved as an image tagging model. route it to Muse Ember 1.1". Delivered in [#1990](https://github.com/u2giants/popdam3/pull/1990).
- 2026-12-13 (Albert): the z.ai GLM subscription has no batch service. It is not an outage to wait for ([#1952](https://github.com/u2giants/popdam3/issues/1952)).
- 2026-12-13 (Albert): missing-AI-key alerts go to the Teams chat with him. Done in [#1970](https://github.com/u2giants/popdam3/pull/1970).
- 2026-12-10 (Albert): "yes" to brief company-wide test settings, restored afterwards. Done and restored.
- 2026-11-19 (Albert): all 20 cleanup items are authorized, with current behavior kept.

## 1. What this application is

PopDAM is POP Creations' library of licensed artwork; PopSG is its style-guide side. Designers check artwork out, edit it and check it back in with a desktop program, the POP DAM Helper (Windows and Mac). Files live on a Synology file server (the NAS). Some staff reach them through Seafile, whose SeaDrive program shows the library as a drive; Seafile then syncs the file to the NAS. A program on the NAS (the bridge agent) confirms that a Seafile check-in arrived intact by comparing a short fingerprint. Code: [u2giants/popdam3](https://github.com/u2giants/popdam3), branch `main`. Helper guide: [POPDAM_HELPER.md](https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md).

## 2. What this session set out to do, and why

Finish [#1200](https://github.com/u2giants/popdam3/issues/1200) (20 cleanups, all merged November 19, each needing live proof) and [#470](https://github.com/u2giants/popdam3/issues/470) (efficiency backlog). On December 24 Albert also asked for the outstanding Windows check-in tests.

## 3. Current state (verified December 24, 2026, about 10:50 PM EST)

- **#470 is closed.** Code live in [#2064](https://github.com/u2giants/popdam3/pull/2064). Signed-in users had called the new file total 32 times, 5 ms on average.
- **#1200: 16 of 20 ticked.** Items 03, 09, 19 and 20 are open. All code is merged and released; Windows is proven for all four. Only Mac proof is left.
- **Windows proof for 03 and 09:** [results](https://github.com/u2giants/popdam3/issues/1200#issuecomment-8053916741), recorded in [#2322](https://github.com/u2giants/popdam3/pull/2322).
- Nothing is uncommitted or half-applied. The test computer (edge-dev) has its Helper settings back and the test folders are gone.

| Item | Mac test still needed | Plan |
|---|---|---|
| 03 | One Seafile check-in from the old Helper and one from the current one, each reaching `verified` | [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1200-03-check-in-file-fingerprints.md) |
| 09 | A failed upload, retried, that sends the original snapshot to the original destination | [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1200-09-check-in-retry-records.md) |
| 19 | The published Mac launcher opens the test folder in Finder, after Finder has opened it on its own | [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1200-19-downloadable-protocol-installers.md) |
| 20 | One check-in from the released Helper | [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1200-20-unused-desktop-hash-export.md) |

## 4. What did NOT work

- **A GitHub Mac runner** cannot prove these: it has no interactive Finder session and no Seafile.
- **Earlier check-ins as proof of 03:** the NAS checks the short fingerprint only when the source is Seafile. No check-in before December 24 was recorded as coming from Seafile, so that step had never run.
- **Downloading the old Helper:** each release overwrote the last, and the November build files are gone. Version 1.4.17 was built from [c10fe833](https://github.com/u2giants/popdam3/commit/c10fe8335) with `npm install`, `npx electron-vite build` and `npx electron-builder --win dir`. The Mac equivalent, `--mac dir` on a Mac, has not been tried.
- **Starting the Helper over SSH:** it must start in the signed-in desktop session; a one-off scheduled task did it. Its window does not exist until a `popdam://` link opens it. Wait until it is ready before a second start, or the second start wins and drops the first one's options.
- **Changing Helper settings to mend a failed upload** restarts all failed uploads by itself. To test a person's own retry, break and mend the destination folder instead.

## 5. Key findings

- How to run a Seafile check-in without SeaDrive is in [POPDAM_HELPER.md](https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md), section "SeaDrive library auto-discovery", paragraph starting "Without SeaDrive". It proves the fingerprint and retry steps, not Seafile's syncing.
- The test file is `zz1198-delete-probe-mockup.png` in `Decor/Generic Decor/ZZ-TEST-1198` (70 bytes). Use no real artwork.
- The server asks for a re-upload 30 minutes after a Seafile check-in the NAS cannot match, and gives up after two hours. Discarding the check-out releases it at once. Rules: [complete-checkin.ts](https://github.com/u2giants/popdam3/blob/main/supabase/functions/helper-api/complete-checkin.ts) and [checkin-verifier.ts](https://github.com/u2giants/popdam3/blob/main/apps/bridge-agent/src/checkin-verifier.ts).
- edge-dev's test Helper is signed in as a test administrator and has no file-server password, so it cannot write to the real share. It holds one old check-out from October 8 that this work did not create. Leave it.

## 6. Exact next steps (on or after January 15, 2027, once a Mac exists)

1. Read the newest comments on #1200. You'll know it worked when 03, 09, 19 and 20 are still the only unticked boxes.
2. Prepare the Mac: a person signed in at the screen, SeaDrive signed in with the Generic Decor library visible, and the released Helper installed and signed in. You'll know it worked when the Helper's Settings show the library as found.
3. Items 20 and 03: check the test file out and in with the released Helper, then with 1.4.17. You'll know it worked when each check-out record is `complete` with resolution `verified`.
4. Item 09: check out, break the destination, check in, wait for the failure, change the working file, mend the destination, check in again. You'll know it worked when the landed file equals the snapshot, not the changed file.
5. Item 19: open the test folder in Finder directly, then through the published launcher from the Downloads page. You'll know it worked when both show the same folder.
6. Set row 4 of each plan to done by pull request, tick the four boxes, post signed proof, close #1200 and delete this file in the same pull request. You'll know it worked when #1200 is closed and this file is gone from `main`.

## 7. Constraints and gotchas

- Do not ask Albert about a Mac before January 15, 2027. Never ask him to run commands or approve technical steps.
- Do not use staff members' own Macs.
- Branch and pull request only; never push to `main`. Database structure changes go through `popcre/shared-db`.
- Production is read-only apart from check-ins of the test file through the Helper. Back up the Helper's settings first and restore them afterwards.
- This repository is public: no secrets, item numbers or licensed file names.

## 8. Access and environment

- GitHub command line signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- 1Password vault `vibe_coding`: database password item `246sf23gymd64yudpmhswcnyle` (set the connection read-only), test administrator login `7s5uzpbjenka4fpvrqogh44bre`, publishable key `3hhxwrljnaq2tykxi7hplq5ryi`. Never print values.
- edge-dev is reachable by SSH from edge-dev4.

## 9. Open questions and risks

- The Helper may change before a Mac exists. [#2186](https://github.com/u2giants/popdam3/issues/2186) plans a move to Electron 45, which needs macOS 13. Read the current release first.
- Seafile's own syncing has not been proven on any computer by this work.
- The missing-AI-key alert has fired only as a test as far as this work knows, never from a real missing key ([#1955](https://github.com/u2giants/popdam3/issues/1955)).
- The fix for [#1951](https://github.com/u2giants/popdam3/issues/1951) was proven by a replayed failure, not a natural one.

## Completeness check

1. Could a new developer pick this up cold? Yes: sections 1 to 3 give the background and exact state, and section 6 gives the steps with a check for each.
2. Could they continue as well as this session? Yes: sections 4 and 5 hold the failed attempts and the testing method.
3. Is every needed detail here? Yes: access is in section 8, limits in section 7, dated decisions in section 0.
