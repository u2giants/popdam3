---
summary: "Owner ruling 2026-12-31: up to 4 background jobs at once, day and night, if they do not collide and nothing else suffers."
kind: decision
status: current
read-when: changing how many background jobs run at the same time, or letting two jobs run together
---

# Up to four background jobs, day and night

**Status:** Settled (Albert Hazan, chat, 2026-12-31)

> "change the rule so that it can always run 4-at-a-time, not just in the day. unless you think there is potential for problems/conflicts"

It replaces the [ruling of December 25, 2026](2026-12-25-how-many-jobs-run-together.md), which allowed up to 4 by day and up to 20 from 10 PM to 5 AM New York time. The step to 20 at night is dropped.

- **Day and night:** up to 4 jobs at once.
- **Condition:** jobs that would disturb each other stay apart, and nothing else suffers. The check before the night limit was raised found no conflict that the rules do not already prevent ([#2104](https://github.com/u2giants/popdam3/issues/2104)).
- **Way back:** if jobs lose data, or the applications that share the database get slower or time out, set the limit back to 1 and record why on the issue.
- **One exception:** the PopSG tagging run of [#2206](https://github.com/u2giants/popdam3/issues/2206) may ask for a limit of 1, for that run only, with a post on [#2053](https://github.com/u2giants/popdam3/issues/2053). Afterwards the limit goes back to 4.
- This is a maximum, not a target, and does not allow starting or stopping a job.

How it works: [Jobs guide, Lane System](../BULK_JOBS.md#lane-system).

PopDAM may run up to 4 background jobs at the same time, day and night, if they do not collide and nothing else suffers.

Evidence: docs/decisions/2026-12-31-four-jobs-day-and-night.md

<!-- kb-decision {"id":"popdam3.concurrent-background-jobs-four-background-jobs-day-and-night","kind":"rule","scope":"concurrent-background-jobs","authority":"owner","date":"2026-12-31","status":"settled","source":"docs/decisions/2026-12-31-four-jobs-day-and-night.md#up-to-four-background-jobs-day-and-night","terms":["concurrent jobs","off-hours","WORKER_MAX_CONCURRENT_RUNS","side by side"],"bindings":[],"includes":["PopDAM may run up to 4 background jobs at the same time, day and night, if they do not collide and nothing else suffers."],"excludes":[],"exception_to":[],"supersedes":["popdam3.concurrent-background-jobs-how-many-background-jobs-may-run-together"]} -->
