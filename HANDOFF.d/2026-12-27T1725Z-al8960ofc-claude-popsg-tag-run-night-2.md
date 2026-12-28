---
issue: 2206
status: OPEN
owner: unassigned (written by the closed session "Performance 2206: PopSG character names"; a new session resumes the run)
---

# PopSG tag run: 66,761 of 225,774 files done, the rest and the folder step are left

Issue: https://github.com/u2giants/popdam3/issues/2206 · Plan: [issue-2206-popsg-character-names.md](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2206-popsg-character-names.md)

**Do not press start or rebuild for file tagging on the PopSG settings page.** It begins again at the first file and has none of the disk limits below.

"The private folder" means `popdam3/2026-12-25-popsg-character-names` in the owner's private Dropbox bake-off folder (`ai/bake-offs`). It holds licensed names, so nothing from it goes to GitHub. Its `run-2026-12-27/PLACE.txt` has the names this file leaves out. Read it first.

## 0. Business decisions only the owner can make

None. Nothing in this workstream needs the owner now. Only an undo would (section 6, "How to undo").

Already settled, do not ask again:

- Question 154 (December 26, 2026): run all files, and add the official Property beside the folder's Property.
- Questions 139 and 140 (December 25, 2026): ordinary-word names, and the official Property from the licensor's own file record. Rules: [shared-db 8426](https://github.com/popcre/shared-db/pull/8426), [shared-db 8578](https://github.com/popcre/shared-db/pull/8578).

The run limits in section 7 were agreed with the coordinator session on December 26 and 27, 2026. They are working rules, not owner rulings.

## 1. What this application is

PopDAM is POP Creations' internal library of artwork and documents. PopSG is its style-guide side: about 225,774 active files from licensors, which staff find by name, folder and tag. A long job on the Railway worker (`apps/worker/`), called `tag-popsg-files`, reads each file's folder and file names and saves tags such as Licensor, Property and character. The website is https://dam.designflow.app. All data is in one Supabase Postgres database (project `qsllyeztdwjgirsysgai`) that other POP applications also use, so a full disk or a slow database there hurts all of them.

## 2. What we set out to do, and why

The tagger knew only the first 1,000 of about 17,000 character names. The goal: a file in a folder named after a character gets that character's tag, whichever it is, and a full run is faster than July's 3 hours 5 minutes. The new code is live. What is left is running it over all files, checking the result and reporting it.

## 3. Current state

Checked read-only on December 27, 2026, 12:20 PM EST:

- **Position:** the job `tag-popsg-files` in the `BULK_OPERATIONS` setting is `interrupted` with reason `user_stop`, so nothing resumes it by itself. Its cursor (last file done) is `4b784a8f-05a1-4b2b-b3a3-9dfc5798dba9`.
- **Done:** 66,761 active files up to that id, all complete with the new code. None below it was missed. The job's own record says 66,760, because it does not count the one failed file that was redone later.
- **Left:** 159,013 files, plus the folder step. 200 of them were already saved by the last batch, which the job did not count. Saving them again does no harm.
- **Folder step:** not started and never timed. It runs after all files and shares tags inside a folder. Its cursor starts with `consensus:` ([code](https://github.com/u2giants/popdam3/blob/75f985ef3/apps/worker/src/handlers/popsg-tags.ts#L794)). The last file batch also does the first 100 folders by itself.
- **Setting:** `POPSG_OFFICIAL_PROPERTY` in `admin_config` is `mode: add`, `files: all`. Its exact value is `setting-q154-A.json` in the private folder. Leave it on.
- **Code:** merged and live: pull requests [2469](https://github.com/u2giants/popdam3/pull/2469), [2538](https://github.com/u2giants/popdam3/pull/2538), [2604](https://github.com/u2giants/popdam3/pull/2604), [2646](https://github.com/u2giants/popdam3/pull/2646). The two tagging files on `main` are the same today as during the first night. The worker was reported at `75f985ef3` on December 27, 2026.
- **Both failed files** of the first night were redone and checked.
- **New and changed files** arriving during the pause get their tags from the worker's automatic tagger, with the new code.
- **No wake-up, watcher or lock of the closed session is left.** Its worker turn was [given back](https://github.com/u2giants/popdam3/issues/2053#issuecomment-8117389139).

Figures of the first night (December 27, 2026, 2:31 to 4:47 AM EST):

| Parts | Files each | Time per file |
|---|---|---|
| 1 | 19,599 | 23.5 ms |
| 2 | 10,199 | 29.8 ms |
| 3 | 10,000 | 19.5 ms |
| 4 to 8 | 5,000 | 19.7 to 27.2 ms |
| 9 | 2,000 | 31.7 ms |

No deadlock, and no failed save reported by the database. The tag table grew from 2.26 to 2.42 GB. The last disk reading was 48.40 GB. The 90% line is 49.426 GB.

## 4. What did not work

- **Large parts (10,000 and more).** The disk filled with change log, and one part then needed a 22-minute pause. Parts of 5,000 needed about 3 minutes.
- **Waiting for the disk to fall.** The database frees its spare change-log files only while new log is written. An idle wait hardly helps; a small part lowered it from 48.50 to 48.40 GB.
- **Cleaning the tag table (`VACUUM`) right before a part.** With the hourly search copy it pushed the disk to 48.5 GB. An ordinary one is allowed between parts, never directly before one, and never `FULL`.
- **Running over the hour.** The hourly search copy starts at 7 minutes past and writes a lot. `loop.sh` waits from 5 minutes before to 10 minutes after the hour.
- **A broad log check.** Any message with "timeout" stopped the run because of an unrelated daily check. It now looks only at tag saves. The old log address `logs.all` no longer exists; the scripts use `logs`.
- **Finding why two single files failed.** The saves never reached the database, and the job recorded only "[object Object]". The likely cause is a request lost between worker and database, which cannot be proved. Step 9 makes the next one readable.

## 5. Root causes and key findings

- The first night ended because one Style Group update in PopDAM timed out at 4:46 AM EST, while a part and PopDAM's own file scan were both running (about 2,000 requests a minute). It was retried and succeeded within 10 seconds. The rule "disk rose three parts in a row" fired too.
- The hidden error text comes from [popsg-tags.ts](https://github.com/u2giants/popdam3/blob/75f985ef3/apps/worker/src/handlers/popsg-tags.ts), near line 771: `error instanceof Error ? error.message : String(error)`. The database client throws a plain object there, not an `Error`.
- **New since the first night:** the worker may now run 4 jobs at once at night ([issue 2053](https://github.com/u2giants/popdam3/issues/2053), post of December 27, 2026, about 9:08 AM EST). Up to 3 other jobs can start beside this run. `runpart.py` refuses to start a part while any job runs or is queued, but it does not notice one that starts during a part. The session for [issue 2104](https://github.com/u2giants/popdam3/issues/2104) offered to set the night limit back to 1 if asked before 10 PM EST.
- Files that become active again without a change keep their old tags. Step 5 finds them.

## 6. Exact next steps

1. **Before 10 PM EST on the evening before the run,** read the latest comments on [issue 2053](https://github.com/u2giants/popdam3/issues/2053) and ask there for the night alone (limit 1, see section 5). Done when the limit is confirmed as 1. If nobody answers, check for other jobs between parts and stop if one starts.
2. **Check that it is safe to start.** All must be true:
   - The 1:00 AM EST Style Group rebuild has ended and no job runs or is queued. `waitrebuild-28.py` in the private folder waits for this after 2:25 AM EST on December 28, 2026. For another night, change the dates in it.
   - The Style Group session's check at 2:13 AM EST is done.
   - Nobody holds a worker turn on issue 2053.
   - The cursor is still `4b784a8f-05a1-4b2b-b3a3-9dfc5798dba9`.
   - The live worker contains [eb6cda0f](https://github.com/u2giants/popdam3/commit/eb6cda0f), and `popsg-tags.ts` and `popsg-official-property.ts` are unchanged since `75f985ef3`.
   - `bash part.sh 10 auto dry` ends with "dry run ends here". It checks the setting, the disk figure and the logs, and changes nothing.
3. **Run the files.** Post the start on issue 2053. From the private folder, in the background: `bash loop.sh 10 90`. It continues from the saved cursor. **Never pass `first`: that word starts from the first file.** If the cursor has moved, first set `EARLIER=2` in `runpart.py`, because `from=` sets the failed count back to 0. Then run the first part by hand with `bash part.sh 10 auto from=4b784a8f-05a1-4b2b-b3a3-9dfc5798dba9`, and go on with `bash loop.sh 11 90`. Expect about 32 parts and about 3 hours. Done when it says "ALL FILES DONE, the folder step waits". If the night ends first, write the new cursor and counts in `PLACE.txt`, post the counts on issue 2053 and give the turn back.
4. **Run the folder step** only with at least one hour left before 8:00 AM EST, otherwise the next night: `bash part.sh <next number> end folder`, repeated. Each part stops after 4 minutes. The disk must be at or below 48.1 GB; above that the script ends with an error before it starts anything. `part.sh` does not keep away from the hour by itself, so do that by hand. Time the first part and post it. Done when the job's status is `completed`.
5. **Redo what was left out.** Find every active file whose `style_guide_tagging_state` row (pipeline `deterministic`) is missing, is not `completed`, or has `completed_at` before December 27, 2026, 2:32 AM EST (07:32 UTC). That covers failed files and files tagged only before the run. With the server key set `status` to `pending` and `attempt_count` to 0 on those rows. The worker's automatic tagger then does them while the job is not running. Try one first; if there are many, do them in small groups. Done when the count is 0 and the failed files' tags have been looked at.
6. **Check the result** against the forecast in section 9, and check the first 5,200 files: the three names in `PLACE.txt` must still be there. Then open ten files in PopSG, some in folders named after a character that the old tagger did not know. Done when all three results are written down.
7. **Report** on issue 2206, without licensed names: totals against the forecast, time per file, time of the folder step, failed files redone, and when search will show everything. Search takes in 5,000 changed files an hour, so the whole library needs about 35 hours (estimate). Give the turn back on issue 2053. Done when both posts are up.
8. **Error text.** After the run, make the job record the real message when a save fails, instead of "[object Object]": a small change near line 771 with a test, released in a normal worker turn. Show the coordinator the pull request before merging. Done when it is live.
9. **Update the plan's STATUS** by pull request, tick "live proof", and delete this file in the same pull request. The coordinator closes the issue. Done when it is merged.

Not part of this work: characters from the same licensor records, [issue 2537](https://github.com/u2giants/popdam3/issues/2537), not started. Its next action is to write a plan on that issue once this run is finished.

### How to undo

The tags as they were before the run are in the private folder, in `save-2026-12-26-before-run` (1,213,565 rows, saved December 26, 2026, 7:20 PM EST). Keep it, also after the run.

1. Stop the job.
2. Set `POPSG_OFFICIAL_PROPERTY` to `{ "mode": "off", "files": "all" }`.
3. Take the highest file id completed by the run from `style_guide_tagging_state`, not from the cursor: 200 files past the cursor are already saved. Leave out files the automatic tagger did during the pause, which can lie anywhere.
4. Run `python restore.py check <save folder> <that id>`, which changes nothing, then `apply`. The connection goes in the environment variable `RESTORE_DSN`. `check` works with the read-only login; `apply` needs one that may write.

It keeps tags a person set, confirmed or rejected, and files added after the save. It can be run twice. It was rehearsed on a local database with 875 files, never on production. An undo changes live data beyond the plan, so it needs the owner's word first.

## 7. Constraints and gotchas

**When a part may start:**

| Last disk reading | What to do |
|---|---|
| up to 48.1 GB | a part of 5,000 files |
| 48.1 to 48.6 GB | one part of 2,000 files |
| above 48.6 GB | wait; after 29 minutes stop and report |

- No part starts from 5 minutes before to 10 minutes after the hour, or when the disk figure cannot be read.
- No table cleaning directly before a part. No script checks this.
- Nothing of this work runs, and nothing restarts the worker, between 12:00 and 2:30 AM EST. No script checks this.

**The run stops at once when:**

- the careful disk count reaches 49.2 GB. It adds everything written since the last reading, so that used space never passes 90%.
- a batch fails, a deadlock appears, or the database becomes slow.
- the database itself reports a failed save.
- two files fail in one batch, a 4th fails in one part, or more than 10 fail in the whole run. 2 have failed so far.
- it is 8:00 AM EST. No part starts after 7:45 AM EST. Do not start one that cannot finish in time.

**The night ends when:**

- another app shows errors or slowness. `runpart.py` checks the logs only after each part.
- the disk rises three parts in a row by more than 0.5 GB together.
- two small parts in a row do not lower the disk.

Other rules:

- Stopping for staff hours is better than pushing on. Keep the place and report.
- No paid AI. If any part of this would start paid work, stop.
- The scripts read the computer's local clock for the 8:00 AM rule. Run them on a computer set to New York time, and keep it awake with the app open.
- Only one session may drive the run.
- The repository is public: no licensed names, item numbers, staff names, secrets or file-server paths.
- Use your own worktree, a feature branch and a pull request.

## 8. Access and environment

- GitHub through `gh`, as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- `part.sh` reads its keys from the 1Password vault `vibe_coding` by itself: the server key, the read-only database login (item `tfjjww3u5vmaawzl5uf4d7vsfm`) and the Supabase management token for disk and logs. Never print them. `waitrebuild-28.py` needs the read-only login's password in `PGPASSWORD`.
- Needed on the computer: Git Bash, Python with `psycopg`, the signed-in 1Password command line, and the synced private folder.
- An ordinary `VACUUM` runs through the Supabase connector: `vacuum (truncate false) public.style_guide_file_tags`. Everything else there stays read-only.

## 9. Open questions and risks

Forecast for all 225,774 files (December 26, 2026, made with the live code):

| | Files |
|---|---|
| get an official Property | 138,997 |
| get their first Property | 98,002 |
| get an official one and had none before | 70,296 |
| lose a Property name they have today | 44,313 |
| of those, no longer found by that name in search | 1,079 |
| end without any Property, though they have one today | 1,925 |

- How long the folder step takes is unknown. It may need a third night.
- Tagging takes about 24 ms a file so far, which gives about 1.5 hours for all files. With the pauses it is longer. Report both against July's 3 hours 5 minutes.
- PopDAM's own file scan may run at night and compete with the run, as at 4:41 AM EST on December 27, 2026.
- The settings-page button cannot be blocked without changing the app. A warning is on issue 2053.
