---
issue: 2197
status: OPEN
owner: claude/9b5ec4e0 (session closed; anyone may take it)
---

# Scan picture loop (#2197): everything is live, only the final count on December 29, 2026 remains

## 0. Business decisions only the owner can make

None. Already settled, do not re-ask: the 40 hidden files stay as they are; hide or unhide nothing.

## 1. What this application is

PopDAM is POP Creations' internal library of product artwork (https://dam.designflow.app). Repository: https://github.com/u2giants/popdam3. The parts that matter here:

- **Bridge agent** ([apps/bridge-agent](https://github.com/u2giants/popdam3/tree/main/apps/bridge-agent)): scans the office file server every few hours and reports new and changed files.
- **Server function `agent-api`** ([index.ts](https://github.com/u2giants/popdam3/blob/main/supabase/functions/agent-api/index.ts)): tells the bridge which files need work and queues pictures.
- **Windows agent**: draws the pictures ("renders") from the queue.

## 2. What we set out to do, and why

Every scan picked the same 3,350 files again without ever giving them a picture, and an edited file kept its old picture. The goal: no file is picked again for nothing, and every edited file gets a new picture. Plan with STATUS table: [issue-2197-scan-picture-loop.md](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2197-scan-picture-loop.md).

## 3. Current state

All five steps are merged and live. Nothing is half-edited; no turn, lock or claim is held.

| Change | Pull request | Live since |
|---|---|---|
| One rule for "needs a picture"; an edit marks the picture out of date | [#2236](https://github.com/u2giants/popdam3/pull/2236) | December 24, 2026, 9:30 PM EST |
| Up to 10 edited files per change-check request, was 3 | [#2433](https://github.com/u2giants/popdam3/pull/2433) | December 26, 2026, 2:13 AM EST |
| Bridge 1.17.23: no full read of unchanged files | [#2321](https://github.com/u2giants/popdam3/pull/2321) | December 26, 2026, 12:46 PM EST |

On December 25, 743 files whose picture was out of date were marked, so that scans refresh them a few at a time.

| Count | December 26, 2026, evening EST | December 27, 2026, 12:20 PM EST |
|---|---|---|
| Marked files left (of 743) | 217 | 30 |
| Edited files still waiting | 1,323 | 510 |
| Live files without a full hash | 85,343 | 81,886 |

From December 26, 6:15 PM to December 27, 12:20 PM EST, 7,547 pictures were requested for 7,547 different files: none failed, none was requested twice, none was open. The last scan (11:17 AM EST) took 13 minutes with 0 errors. [Figures of the first two scans on 1.17.23](https://github.com/u2giants/popdam3/issues/2197#issuecomment-8105060714).

**Not proven yet:** that both lists reach about 0. "Live proof" on the issue stays unticked until then.

## 4. What did not work

- **Three edited files per request was too slow.** Edited files sit close together, so the fullest request needed an estimated 62 scans. That is why the number is now 10.
- **A full run of the bridge's picture check was not done on the live bridge.** It reads 54,567 pictures, takes about 5.5 hours and overlaps scans. The same code was tested on a PC instead. This belongs to [#2187](https://github.com/u2giants/popdam3/issues/2187), whose handoff accepts it.
- **`docker exec` on the file server is refused by its allowlist.** Do not work around it; `docker stats`, `logs` and `inspect` are allowed.

## 5. Root causes and key findings

- The change check and the picture queue used different rules for "needs a picture", so a file could be picked in every scan and never queued. Both now use one rule, `needsHiresRender`.
- A picture counts as missing when `width`, `height` and `hires_url` are empty. A refreshed picture has `?v=` in its address.
- The bridge does not log each full read. The number read is worked out from how far "live files without a full hash" falls in a scan.
- One damaged PDF cannot be drawn. The server stops asking after its set number of failures, so it may stay in the counts.
- A merge that rebuilds the bridge image without a new version number replaces the image under the old number. To go back, use the `sha-` tag, never the version tag.
- In Git Bash on the PC al8960ofc, `TZ=America/New_York` prints UTC. Use `TZ=EST5EDT`.

## 6. Exact next steps

**1. Final count, December 29, 2026, 10:12 AM EST.** A stored task of the Claude desktop app on al8960ofc ("PopDAM 2197: final picture check") does this by itself and posts on [#2197](https://github.com/u2giants/popdam3/issues/2197). It runs only while the app is open, otherwise at the next start, and it may stop to ask for a permission. If no comment is there by the end of that day, run the check by hand, read-only, on the production database:

```sql
-- a. marked files left
select count(*) from assets where not is_deleted and thumbnail_url is not null
  and hires_url is null and width is null and height is null;
-- b. edited files still waiting
select count(*) from assets where not is_deleted and thumbnail_url is not null
  and thumbnail_error is null and modified_at > created_at
  and hires_url is null and thumbnail_url not like '%?v=%';
-- c. repeats and failures (rows are kept 3 days)
select count(*) requested, count(distinct asset_id) files,
  count(*) filter (where status = 'failed') failed
from render_queue where created_at > '2026-12-26 18:15-05';
```

You'll know it worked when: a and b are near 0, every file left has a stated reason (such as a file that cannot be drawn), no healthy file is requested again and again, and the figures are on #2197. If they are not near 0, post the pace and a new date instead.

**2. Close the issue.** Tick `- [ ] live proof` on the issue and in the plan, set row 4 of both STATUS tables to live, delete this file in the same pull request, then close #2197. You'll know it worked when: the issue is closed and this file is gone from `main`.

## 7. Constraints and gotchas

- Production is read-only for this work. Hide or unhide no file.
- Never pair the live bridge again: that replaces its key.
- Bridge and `agent-api` releases take turns on [#2053](https://github.com/u2giants/popdam3/issues/2053). No release is needed here.
- Database structure changes start in https://github.com/popcre/shared-db, never here.
- The repository is public: no file names, server paths, staff names, licensed names, SKUs or secrets.
- Branch and pull request only; never push to `main`.

## 8. Access and environment

- GitHub: the signed-in `gh`. Sign posts with `$AI_GH_SIGNATURE`.
- Database: the Supabase connector, PopDAM production project.
- The old values of the 743 marked files, for undoing the marking, are in Albert's private Dropbox, folder `ai/popdam-2197-picture-refresh`. They are needed only if the marking must be undone.
- No branch to resume; start fresh from `main`.

## 9. Open questions and risks

- If a scan takes over an hour, or pictures are still open when the next scan starts, lower `EDITED_PER_REQUEST` in `agent-api` from 10 to 5 (rule of December 26, 2026). If only a scan that overlaps the nightly rebuild (about 1:00 to 1:37 AM EST) goes over, look at that first.
- On December 26, scans counted one junk file more than before (27,438, was 27,437). Not traced; no effect seen.
