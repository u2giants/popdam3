---
issue: 2104
status: OPEN
owner: claude/issue-2104-handoff-b25a7e
summary: "Issue 2104: the limit is 4 day and night since December 31, 2026. Left: compare the first night, and see two jobs progress together."
kind: ops
read-when: Continuing issue 2104, or changing how many background jobs run at once
---

# HANDOFF: the last proof for issue 2104 (written December 28, updated December 31, 2026, edge-dev4/claude)

## 0. Business decisions only the owner can make

None. Already settled, do not re-ask: jobs may run together, up to 4 day and night ([ruling of December 31, 2026](https://github.com/u2giants/popdam3/blob/main/docs/decisions/2026-12-31-four-jobs-day-and-night.md)).

## 1. What this application is

[PopDAM](https://dam.designflow.app) is POP Creations' artwork library. Staff search, tag and group design files in it. Long background jobs (tagging, rebuilding Style Groups, matching items) run in one worker process on Railway, from `apps/worker` in [popdam3](https://github.com/u2giants/popdam3). The database is Supabase.

## 2. What we set out to do, and why

One long job used to block every other job for hours. [Issue 2104](https://github.com/u2giants/popdam3/issues/2104) lets jobs that do not conflict run side by side. This session had to confirm the night limit was still 1, look for a real daytime overlap, and record both. Read the STATUS table of [the plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2104-parallel-jobs.md) first.

## 3. Current state

- **Done:** the code is live. The limit is 4 by day and 4 at night. The worker start line of December 31, 2026, 10:11 AM EST, shows both. The night jobs were checked for conflicts first; none was missing.
- **Done:** the worker turn was taken and given back [on issue 2053](https://github.com/u2giants/popdam3/issues/2053#issuecomment-8257788783). Issue 2209 is closed, and 2206 no longer holds the nights.
- **Done:** one real overlap was found and [posted](https://github.com/u2giants/popdam3/issues/2104#issuecomment-8169434271): December 28, 6:38:51 to 6:39:00 PM EST, new-file tagging moved on one step while ERP Classify had its turn.
- **Done:** plan and [jobs guide](https://github.com/u2giants/popdam3/blob/main/docs/BULK_JOBS.md) updated in [pull request 2727](https://github.com/u2giants/popdam3/pull/2727), merged as [bef30a022](https://github.com/u2giants/popdam3/commit/bef30a022c9b76833715951a14a8c581f8cac32d). Documents only.
- **Not done:** no night has run at 4 yet, and no second overlap was logged up to December 31, 10:11 AM EST. The "live proof" box in the plan is not ticked, and issue 2104 is open.
- The only production change is that setting. This session started or stopped no job and holds no turn, claim or timer.

## 4. What did not work

- **The daytime overlap as full proof.** It is genuine but lasted 9 seconds, and ERP Classify had one item. It does not show steady progress beside a long job. The save of the tagging step was inferred from the worker log, not found in the database log.
- **Railway log searches by plain field name** fail with "unknown label". Event fields need an at sign in front, for example `@max_concurrent_runs`.
- **One Supabase log query for the whole evening** was cut off at 200 rows. Filter and use short time ranges.
- **An earlier plan to check the night of December 28 at 4** was cancelled, because 2206 needed the nights alone. The owner's ruling of December 31 ended that wait.

## 5. Key findings

- The full worker log from December 26, 7:22 PM to December 28, 7:39 PM EST held exactly one overlap, so waiting for a better daytime one is unlikely to be enough.
- The worker starts one job per pass, and a pass is 5 seconds in production ([operation-loop.ts](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/operation-loop.ts)). Tagging waited 19 seconds while ERP Classify started. Measure this wait on the first night at 4.
- The nightly Style Group rebuild is kept apart from file tagging, PDF reading, ERP enrichment and metadata work. PopSG tagging, ERP Classify, Shorten Item Descriptions and the search jobs may run beside it: they write other tables or columns.
- Unrelated, not acted on: at 6:32:43 PM EST, December 28, Meta refused the main tagging account with a billing error (HTTP 402). The worker switched to its backup Meta account and tagging finished.

## 6. Exact next steps

1. On January 1, 2027, about 9 AM EST, compare the night (10 PM to 5 AM EST) with the [December 27 table](https://github.com/u2giants/popdam3/issues/2104#issuecomment-8122273856): response times, statement timeouts, server errors, deadlocks, failed late-tagging checks (issue 2529), worker memory, failed or stale jobs. *Done when the result is posted on 2104.*
2. In the worker log since December 31, 10:11 AM EST, look for two unrelated jobs whose turns overlap while both save progress. *Done when job names, times and saved steps are posted on 2104.* If there is none, say so and look again when new work has arrived. Start no job for it.
3. If something got worse: take the worker turn on 2053, set `WORKER_MAX_CONCURRENT_RUNS_OFF_HOURS` to 1, and record the measured reason. *It worked when the start line shows 1.*
4. Meet section 13 of the plan, update STATUS, tick live proof, and delete this file in the same pull request. *Done when issue 2104 is closed.*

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
- 2206 may ask for a limit of 1 for its own run, by a post on 2053. Set it back to 4 afterwards.
