---
issue: 2104
status: BLOCKED
owner: claude/issue-2104-handoff-b25a7e
summary: "Issue 2104: only the night test at 4 jobs is left. It waits for issue 2206 to finish and issue 2209 to answer."
kind: ops
read-when: Continuing issue 2104, or changing how many background jobs run at once
---

# HANDOFF: the night test for issue 2104 (December 28, 2026, 8:50 PM EST, edge-dev4/claude)

## 0. Business decisions only the owner can make

None. Already settled, do not re-ask: jobs may run together, up to 4 by day and 20 from 10 PM to 5 AM EST ([ruling](https://github.com/u2giants/popdam3/blob/main/docs/decisions/2026-12-25-how-many-jobs-run-together.md)).

## 1. What this application is

[PopDAM](https://dam.designflow.app) is POP Creations' artwork library. Staff search, tag and group design files in it. Long background jobs (tagging, rebuilding Style Groups, matching items) run in one worker process on Railway, from `apps/worker` in [popdam3](https://github.com/u2giants/popdam3). The database is Supabase.

## 2. What we set out to do, and why

One long job used to block every other job for hours. [Issue 2104](https://github.com/u2giants/popdam3/issues/2104) lets jobs that do not conflict run side by side. This session had to confirm the night limit was still 1, look for a real daytime overlap, and record both. Read the STATUS table of [the plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2104-parallel-jobs.md) first.

## 3. Current state

- **Done:** the code is live. The limit is 4 by day and 1 at night. The newest worker start line, December 27, 5:36 PM EST, shows both.
- **Done:** the night limit was confirmed [on issue 2053](https://github.com/u2giants/popdam3/issues/2053#issuecomment-8169415446), with a question to 2209.
- **Done:** one real overlap was found and [posted](https://github.com/u2giants/popdam3/issues/2104#issuecomment-8169434271): December 28, 6:38:51 to 6:39:00 PM EST, new-file tagging moved on one step while ERP Classify had its turn.
- **Done:** plan and [jobs guide](https://github.com/u2giants/popdam3/blob/main/docs/BULK_JOBS.md) updated in [pull request 2727](https://github.com/u2giants/popdam3/pull/2727), merged as [bef30a022](https://github.com/u2giants/popdam3/commit/bef30a022c9b76833715951a14a8c581f8cac32d). Documents only.
- **Not started:** the night at 4. The "live proof" box in the plan is not ticked, and issue 2104 is open.
- This session changed no setting, job or database row. It holds no turn, claim or timer.

## 4. What did not work

- **The daytime overlap as full proof.** It is genuine but lasted 9 seconds, and ERP Classify had one item. It does not show steady progress beside a long job. The save of the tagging step was inferred from the worker log, not found in the database log.
- **Railway log searches by plain field name** fail with "unknown label". Event fields need an at sign in front, for example `@max_concurrent_runs`.
- **One Supabase log query for the whole evening** was cut off at 200 rows. Filter and use short time ranges.
- **An earlier plan to check the night of December 28 at 4** was cancelled, because 2206 needs the nights alone.

## 5. Key findings

- The full worker log from December 26, 7:22 PM to December 28, 7:39 PM EST held exactly one overlap, so waiting for a better daytime one is unlikely to be enough.
- The worker starts one job per pass, and a pass is 5 seconds in production ([operation-loop.ts](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/operation-loop.ts)). Tagging waited 19 seconds while ERP Classify started. Measure this wait on the first night at 4.
- At most about 12 jobs can run together, one per lane, so a limit of 20 is a ceiling that will not be reached.
- Unrelated, not acted on: at 6:32:43 PM EST, December 28, Meta refused the main tagging account with a billing error (HTTP 402). The worker switched to its backup Meta account and tagging finished.

## 6. Exact next steps

1. Read the newest comments on [issue 2053](https://github.com/u2giants/popdam3/issues/2053). Go on only when 2206 says its run is finished, folder step included. On December 28 it had done 91,760 of 225,774 files and had not run the folder step. *Ready when that comment exists.*
2. Read the answer of 2209 about its weekly full rebuild night (December 29 or 30, 1:00 AM EST). If there is none, ask again on 2053. *Ready when 2209 has answered.*
3. That evening, check that no job runs or is queued, nobody holds the worker turn, and it is not between 12:00 and 2:30 AM EST. Post the turn on 2053, with "limit back to 1" as the way back. *Ready when the turn is posted.*
4. Set `WORKER_MAX_CONCURRENT_RUNS_OFF_HOURS` to 4 on the Railway worker. It restarts by itself in about 25 seconds. *It worked when the start line says `max_concurrent_runs_off_hours: 4` and the heartbeat is fresh.* Release the turn.
5. The next morning, about 9 AM EST, compare with the [December 27 table](https://github.com/u2giants/popdam3/issues/2104#issuecomment-8122273856): response times, statement timeouts, server errors, deadlocks, failed late-tagging checks (issue 2529), worker memory, failed or stale jobs. *Done when the result is posted on 2104.*
6. Decide. Good and jobs ran together: set 20 the same way and measure again. Nothing ran together: keep 4 and measure another night. Worse: back to 1 and record the measured reason. *Done when the final limit is recorded on 2104.*
7. Meet section 13 of the plan, put the final limits in the jobs guide, update STATUS, tick live proof, and delete this file in the same pull request. *Done when the coordinator can close issue 2104.*

The full original instructions are in [this comment](https://github.com/u2giants/popdam3/issues/2104#issuecomment-8130514857).

## 7. Constraints

- Start or stop no production job to get the proof. Spend nothing on paid AI. The job limit is the only production setting this work may change.
- One worker process only: receipts for paid work are held in its memory.
- No worker restart between 12:00 and 2:30 AM EST. Take turns on issue 2053.
- Branch and pull request only. Never use `gh pr merge --auto` here: it merges at once without waiting for checks.
- The repository is public: no secret values, staff names, licensed names, item numbers, private addresses or server paths.

## 8. Access

GitHub command line under the owner's login. Railway connector: project `8645c5fe-ae60-413e-8464-508456c65365`, service `f777713f-d0f8-4f9b-9685-37c9090c98ef`. Supabase logs: project `qsllyeztdwjgirsysgai`. Credentials are in the 1Password vault `vibe_coding`; none were needed or seen here.

## 9. Open questions and risks

- Two overlapping jobs could reveal a missing conflict rule or raise database load. The way back is the limit at 1.
- 2206 may need more nights, so there is no date for step 3.
