---
issue: 1653
status: OPEN
owner: claude/fd0fd43c-ten-review-findings
---

# Handoff: check three Synology Drive codes when they first appear

- **Written:** December 2, 2026, 11:50 AM EST (`2026-12-02T1650Z`) on `edge-dev3` by Claude (session `fd0fd43c`).
- **Repository:** https://github.com/u2giants/popdam3 (`main`)
- **Tracking issue:** https://github.com/u2giants/popdam3/issues/1653
- **Parent issue (closed):** https://github.com/u2giants/popdam3/issues/1357

## 0. Business decisions only the owner can make

None. This is a read-only check of NAS logs, plus a small code fix only if a code turns out to mean something else.

### Already settled — do NOT re-ask
- 2026-12-02: Albert asked to fix 10 open review-finding issues with helper sessions. All 10 are fixed, merged and live.
- 2026-12-02 10:50 AM EST: Albert said "Yes, update NAS". The NAS bridge was updated to 1.17.3 and then to 1.17.4 (the Drive-code fix).
- Live proof is required before an outcome counts as done. That is why this one open check is tracked on #1653.

## 1. What this application is

PopDAM is POP Creations' digital asset manager. It is a web app at https://dam.designflow.app that designers use to find, preview and manage artwork files stored on the office Synology NAS (`edgesynology1`). A small "bridge" program runs in Docker on the NAS. It scans files and answers questions about them, such as "Older copies" (earlier saved versions of a file) and who saved each one.

## 2. What we set out to do, and why

This session fixed 10 open "review finding" issues. One of them (#1357, "Older copies: who saved each version") relied on guesses about what the NAS logs contain. We checked those guesses against the real NAS logs. Synology Drive records each action as a bare number, so we worked out what each number means. Three numbers never appeared in the live log, so their meaning is still unconfirmed. This handoff covers only those three numbers.

## 3. Current state — what is true right now

- **Live and verified:** bridge 1.17.4 (commit https://github.com/u2giants/popdam3/commit/c59665e373c0b53cfdf0cc6ca708431af5c70994, PR https://github.com/u2giants/popdam3/pull/1651) has run on the NAS since 11:06 AM EST on 2026-12-02. Its startup log shows `version 1.17.4` and normal check-ins with zero errors.
- **What the fix does:** a Drive log entry can name who saved a file only if its code is a real save: 13 added, 15 changed, 17 renamed/moved, 18 copied, 19 restored a copy, 56 uploaded through a file request. Downloads (23), previews (24), deletes (14), lock/unlock (68/69) and system clean-up (5, 16) no longer count. Before this fix, a person who only downloaded or previewed a file could be shown as its saver.
- **Confirmed against live log entries:** 13, 14, 15, 16, 17, 23, 24, 68, 69, 5.
- **Not yet confirmed (no live entries on 2026-12-02):** 18, 19, 56. These are based only on Synology Drive's own log-viewer labels.
- The code table is posted on #1357.
- Everything is committed, pushed, merged and deployed. No local work is pending.

## 4. What we tried that did NOT work

- **Typing a password into the live site to view the side panel:** not allowed by Claude's safety rules on a production site. Instead we viewed the panel locally with sample data.
- **Waiting for codes 18/19/56 in a 24-hour live log:** they did not occur. Nobody copies, restores or file-request-uploads often. We cannot safely create these events ourselves, because doing so means writing files on the production NAS.
- **`docker inspect` through the NAS tool:** blocked by the NAS command allowlist. Use `docker ps` and `docker logs` instead.

## 5. Root causes and key findings

- The Drive-code mapping in the synology-monitor `nas-api` was already correct. The bug was only in PopDAM: https://github.com/u2giants/popdam3/blob/main/apps/bridge-agent/src/handlers/saved-by-nas.ts treated every Drive entry as a save.
- A separate bug fixed in PR https://github.com/u2giants/popdam3/pull/1649: the code ignored a failed read of the NAS's long-term save-history archive, which could name the wrong person. It is now treated as an incomplete log.
- One copy of a file in the live SMB log often shows up as two arrival records by the same person within 2 minutes (92 times in one day). The code merges these into one.
- Side note (not part of this workstream): on a machine running Node 26, two worker tests in `apps/worker/src/meta-connection.test.ts` fail with "invalid onError method". CI uses Node 20 and passes. This is not a code bug.

## 6. Exact next steps

1. Using the synology-monitor MCP tools (read-only), query the Synology Drive log on `edgesynology1` for entries with codes 18, 19 and 56. The `nas-api` source shows the database and column it reads; search `gh search code "file-activity"` to find it. You'll know it worked when you have at least one entry for a code, or a confirmed count of zero.
2. For each entry found, confirm the meaning matches: 18 = the file was copied in, 19 = an old version was restored, 56 = uploaded through a file request. Compare with the same file in the SMB or File Station logs and with the file on disk (look only at size and date, never the contents). You'll know it worked when each code's meaning is backed by one real example.
3. If all three match: tick the live-proof box on #1653, close the issue, and delete this file in a small PR. You'll know it worked when #1653 is closed and this file is gone from `main`.
4. If one does not match: fix the save-code set in `saved-by-nas.ts` and its tests, bump the version in `apps/bridge-agent/package.json`, open a PR, merge it after the required checks pass, then update the NAS (see §7). You'll know it worked when the bridge startup log on the NAS shows the new version and #1653 is closed.
5. If none of the codes has appeared yet, leave #1653 open and stop. Do not create test events on the production NAS.

## 7. Constraints and gotchas

- Never push to `main`. Use a branch and a PR, and merge it yourself once the required checks pass. Reviews are advisory and never block a merge.
- The NAS is production: read-only unless you are shipping a merged fix.
- **Updating the NAS bridge:** after the "Publish Bridge Agent" GitHub Action succeeds, set `admin_config.AGENT_UPDATE_REQUEST` to `{"request_id": <uuid>, "requested_at": <now, ISO>, "requested_by": null, "action": "apply"}`. This is the same thing the Settings → Agents → Update button does. The bridge picks it up on its next check-in, within about 30 seconds. The whole update takes about 1 minute. Check the `PopDAM Bridge Agent starting` line in `docker logs popdam-bridge`.
- Never post real usernames or file paths to GitHub.
- Times must be given in EST (America/New_York).

## 8. Access and environment

- GitHub CLI `gh` is signed in for `u2giants/popdam3`.
- The synology-monitor MCP gives read-only shell access on `edgesynology1` and `edgesynology2`. `docker inspect` is not allowed through it.
- The Supabase MCP has access to the shared project `qsllyeztdwjgirsysgai`. Writes to app data such as `admin_config` are fine; schema changes go only through `popcre/shared-db`.
- Secrets live in 1Password vault `vibe_coding`. None are needed for this check.

## 9. Open questions and risks

- (2026-12-02) Codes 18, 19 and 56 might mean something other than Synology's labels say. Risk is low. If one is wrong, an older copy could be missing its saver's name or show the wrong one. It would never lose a file.
- (2026-12-02) Nothing watches for these codes automatically. Someone has to run step 1 again later.
