---
issue: 2529
status: OPEN
owner: claude/2529-docs
---

# Handoff: one full day of log for the automatic tagging check

Written December 28, 2026, 10:05 PM EST by Claude chat "2529: Find why new files wait for tagging". The fix is live. Only a read-only look at one day of the worker's log is left on [issue 2529](https://github.com/u2giants/popdam3/issues/2529).

## 0. Business decisions only the owner can make

None.

## 1. What this application is

PopDAM is POP Creations' internal library of product artwork (https://dam.designflow.app); PopSG is its style-guide side. A background worker on Railway ([apps/worker](https://github.com/u2giants/popdam3/tree/main/apps/worker), TypeScript) checks every five minutes for new files that need AI tags and queues a tagging run. Data is in the shared Supabase Postgres database, whose structure is defined in [popcre/shared-db](https://github.com/popcre/shared-db).

## 2. What we set out to do, and why

The check has 10 seconds. It sometimes ran out, and then new files waited for a later check. The task was to find the slow step from evidence and fix the cause, without raising the limit, skipping the check or hiding the error.

## 3. Current state

- Worker: [PR 2734](https://github.com/u2giants/popdam3/pull/2734), live since December 28, 2026, 9:45 PM EST. The waiting PopDAM files are read once per check instead of twice, and the last tagged PopSG file is looked up only when a file has waited two hours.
- Database: [popcre/shared-db PR 8649](https://github.com/popcre/shared-db/pull/8649), live since 9:58 PM EST. `public.assets` is vacuumed about every 2,000 dead rows.
- The slow read went from 34,000 table reads to 0. Cause and numbers are on [the issue](https://github.com/u2giants/popdam3/issues/2529).

## 4. What is left

One full day of the log without a failed check: 10:00 PM EST on December 28 to 10:00 PM EST on December 29. A scheduled check on computer edge-dev4 reads it at 10:15 PM EST on December 29. It closes the issue and removes this file if the day is clean. A missed run starts when the Claude desktop app is next opened there. It may pause to ask for permission; if so, do section 5 by hand.

## 5. Exact next step, if the scheduled check did not run

1. In the Railway log of the `popdam` project, search that day for `automatic new-file tagging check failed`. Check that the log itself covers the whole day.
2. None found: post the result, close the issue and delete this file.
3. Any found: look up the slow request at that minute in the Supabase gateway log (`get_ai_tag_candidates`, `style_guide_tagging_state`), and post it on the issue.

## 6. What was tried and learned

- The slow read is fast (0.1 seconds) whenever its data is in memory, so repeating it by hand proves nothing. Look at `Heap Fetches` and the number of buffers in its plan instead.
- A check that finishes after its limit cannot queue a second run: the database refuses a write that names an old revision. A test covers it.

## 7. Constraints and gotchas

- Read-only on production. A worker release needs a turn on [issue 2053](https://github.com/u2giants/popdam3/issues/2053), and there is no worker restart between 12:00 and 2:30 AM EST.
- Never use `gh pr merge --auto` in this repository: it merges without waiting for the checks.

## 8. Access

The Railway and Supabase connectors, both read-only here. No secret is needed.

## 9. Done when

The day's result is on issue 2529, the issue is closed, and this file is deleted.
