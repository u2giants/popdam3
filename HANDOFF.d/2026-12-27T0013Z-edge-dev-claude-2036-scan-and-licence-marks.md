---
issue: 2513
status: OPEN
owner: unassigned (written by claude/issue-2036-handoff)
---

# Handoff: two small checks left after the package update (issue 2036)

Written December 26, 2026 (EST) by Claude chat "Security 2036: update packages with known holes". The package update itself is finished: [issue 2036](https://github.com/u2giants/popdam3/issues/2036) is closed and its [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2036-patched-dependencies.md) is done. Two checks remain. Neither blocks anyone.

## 0. Business decisions only the owner can make

None now. Issue 2513 already says that changing which Licensor staff see needs the owner's OK. Ask only after the six files are checked and only if a visible Licensor would change. Recommendation: correct the mark wherever ColdLion and the business rules agree.

## 1. What this application is

PopDAM is POP Creations' internal library of product artwork, at https://dam.designflow.app. Staff search, tag and download design files. The "bridge" is a small program in a container on the company file server. It scans the design folders and reports new and changed files. The Windows agent makes the library's thumbnails. Code: [popdam3](https://github.com/u2giants/popdam3), branch `main`.

## 2. What we set out to do, and why

A security audit found packages with published security holes. All four programs (website, worker, Windows agent, bridge) were moved to fixed versions. The last step was the bridge's picture library, `sharp` 0.33.4 to 0.35.6, released alone as bridge 1.17.24 in [PR 2303](https://github.com/u2giants/popdam3/pull/2303).

## 3. Current state

- **Bridge 1.17.24** (build `6f7edc41`) is merged and has been installed since December 26, 2026, 6:22 PM EST. At 7:09 PM EST it was healthy, idle and without an error. It rode out a database upgrade from 6:22 to 6:31 PM EST without a restart.
- **Not seen:** a full scan on 1.17.24. The last full scan ended at 5:29 PM EST on 1.17.23. The bridge waited two hours after its previous restart, so the next one is expected about 8:22 PM EST.
- **Not seen:** the return to the right page after a real sign-in. It is covered by a test with made-up sign-in answers, and the coordinator accepted that.
- **Licence marks:** six files marked "not licensed" may be marked wrongly. One belongs to a Style Group that shows a Licensor. Five have item descriptions that point to real athletes. They are added to [issue 2513](https://github.com/u2giants/popdam3/issues/2513#issuecomment-8107193237). Nothing was changed.
- Everything is committed, pushed and deployed. No branch holds unfinished work.

## 4. What did not work

- Proving the bridge's picture library with library thumbnails: the Windows agent makes all of them, so they say nothing about the bridge. "Find Sibling Files" does. It is recorded in the [deployment guide](https://github.com/u2giants/popdam3/blob/main/docs/deployment.md#bridge-agent-deployment).
- TIFF files could not be compared, because PopDAM makes no thumbnails of them.
- Trying the library on real files under Linux on the office computer: no container tool is available there. Made-up pictures were compared on Linux instead, and the live bridge itself is Linux.

## 5. Root causes and key findings

- The new library rounds a shrunken PNG less than one brightness step darker (at most 2 of 255 before JPEG compression). It is not visible. CMYK JPEG and PDF pictures are byte for byte the same.
- A full scan does not use the picture library. The scan check is about the release being healthy, not about colours.
- The product database was upgraded from PostgreSQL 17.11 to 17.12 on December 26, 2026, from 6:19 PM EST. Failed check-ins in the bridge's log until 6:31 PM EST come from that.

## 6. Exact next steps

1. **Check the first full scan on 1.17.24.** In PopDAM open Settings, Agents, Bridge Agent (NAS), and read "Live Scan Monitor". Compare with the last scan on 1.17.23: 443,017 files found, 168,436 candidates, 53,551 folders skipped by name, 30 refused, 0 errors. If bridge 1.17.25 ([PR 2552](https://github.com/u2giants/popdam3/pull/2552)) was installed first, its first full scan answers the same question, because it holds the same library. You will know it worked when a scan that started after December 26, 2026, 6:22 PM EST ends with 0 errors and similar counts. "Completed with warnings" is normal. If it fails, post on [issue 2053](https://github.com/u2giants/popdam3/issues/2053); the version to go back to is 1.17.23, image `sha-b4c30dd`.
2. **Check the six licence marks,** as part of [issue 2513](https://github.com/u2giants/popdam3/issues/2513). First read the business rule about athletes' likenesses (`pop-business-rules`), then look the items up in ColdLion. The file list is in the private notes of the chat "1. Security audit findings FIX POPDAM", because this repository is public. Without it: one file is marked unlicensed in a group that shows a Licensor; the other five are JPEG files marked unlicensed whose item description names or points to an athlete. You will know it worked when each of the six has a correct mark with its source noted on issue 2513, by count and without names.

## 7. Constraints and gotchas

- This repository is public. Post no item names, licensed names, staff names, file server paths or secret values.
- Any merge that touches the bridge or the shared agent code rebuilds the bridge image. Agree the turn on [issue 2053](https://github.com/u2giants/popdam3/issues/2053) first.
- Never install a bridge update while a scan runs.
- `gh pr merge --auto` merges immediately in this repository. Do not use it to wait for checks.
- Changing which Licensor staff see needs the owner's OK.

## 8. Access and environment

- GitHub through `gh`, signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- PopDAM's Settings page needs an administrator's sign-in. The office computer's Chrome was signed in on December 26, 2026.
- Secrets are in the 1Password vault `vibe_coding`. Reading the database is read-only.

## 9. Open questions and risks

- Is an athlete's likeness "licensed" when no Licensor is recorded? Not looked up. The present marks may be right.
- Who started the database upgrade is not known here. It ended by itself and nothing is left to do for it in this workstream.
- **December 26, 2026:** the coordinator moved the search services' packages to [issue 2629](https://github.com/u2giants/popdam3/issues/2629), which has its own chat. The desktop helper's packages were [issue 2330](https://github.com/u2giants/popdam3/issues/2330), now closed. Neither belongs to this handoff.

Delete this file when step 1 is seen and the six files are settled on issue 2513.

Posted by Claude chat "Security 2036: update packages with known holes" (6980c92f) on edge-dev
