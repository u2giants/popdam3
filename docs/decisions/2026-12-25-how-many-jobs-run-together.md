---
summary: "Owner ruling 2026-12-25: up to 4 background jobs at once, up to 20 from 10 PM to 5 AM EST, if they do not collide and nothing breaks."
kind: decision
status: stale
read-when: changing how many background jobs run at the same time, or letting two jobs run together
---

# How many background jobs may run together

> **Replaced on December 31, 2026** by [up to four background jobs, day and night](2026-12-31-four-jobs-day-and-night.md).

**Status:** Settled (Albert Hazan, chat, 2026-12-25)

> "it can run 4 it it wants and they won't collide with each other. in off-hours (!0pm-5am EST) it can run 20 if it wants and if it won't mess anything up"

He was asked whether PopDAM may run two background jobs at the same time instead of one ("!0pm" is 10 PM).

- **By day:** up to 4 jobs at once.
- **From 10 PM to 5 AM New York time:** up to 20.
- **Condition for both:** jobs that would disturb each other stay apart, and nothing else suffers. If jobs lose data, or the applications that share the database get slower or time out, lower the limit.
- This is a maximum, not a target, and does not allow starting or stopping a job.

How it works: [Jobs guide, Lane System](../BULK_JOBS.md#lane-system).

PopDAM may run up to 4 background jobs at the same time, and up to 20 from 10 PM to 5 AM New York time, if they do not collide and nothing else suffers.

Evidence: docs/decisions/2026-12-25-how-many-jobs-run-together.md

<!-- kb-decision {"id":"popdam3.concurrent-background-jobs-how-many-background-jobs-may-run-together","kind":"rule","scope":"concurrent-background-jobs","authority":"owner","date":"2026-12-25","status":"superseded","source":"docs/decisions/2026-12-25-how-many-jobs-run-together.md#how-many-background-jobs-may-run-together","terms":["concurrent jobs","off-hours","WORKER_MAX_CONCURRENT_RUNS","side by side"],"bindings":[],"includes":["PopDAM may run up to 4 background jobs at the same time, and up to 20 from 10 PM to 5 AM New York time, if they do not collide and nothing else suffers."],"excludes":[],"exception_to":[],"supersedes":[]} -->
