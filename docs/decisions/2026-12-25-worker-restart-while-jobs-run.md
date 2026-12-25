---
summary: "Owner ruling 2026-12-25: restart the background worker any time, if every running job continues from its saved position right after."
kind: decision
status: current
read-when: merging a worker change, restarting the worker, or deciding whether to wait for a running job
---

# Restarting the worker while jobs run

**Status:** Settled (Albert Hazan, chat, 2026-12-25)

> "you can restart PopDAM's background worker whenever you want as long as the task it's doing can be picked up where it left off and will be resumed as soon as the restart is finished."

He was asked whether PopDAM fixes may restart the background worker while automatic tagging of new files is running.

- Read which jobs are running or queued before a worker merge.
- Restart only if each of them continues by itself from its saved position. A job without a resume rule does not: wait for it to end. Which jobs those are is listed on [#2105](https://github.com/u2giants/popdam3/issues/2105).
- For a paid job, a finished answer must be collected after the restart and not paid twice.
- Afterwards, confirm that each job continued. If one did not, stop and tell Albert.
- This does not allow starting or stopping a job.

How a restart works: [Worker deployment](../deployment.md#worker-deployment).

The background worker may be restarted at any time when every job it is doing continues from where it left off as soon as the restart is finished.

Evidence: docs/decisions/2026-12-25-worker-restart-while-jobs-run.md

<!-- kb-decision {"id":"popdam3.worker-restart-during-jobs-when-the-worker-may-be-restarted","kind":"rule","scope":"worker-restart-during-jobs","authority":"owner","date":"2026-12-25","status":"settled","source":"docs/decisions/2026-12-25-worker-restart-while-jobs-run.md#restarting-the-worker-while-jobs-run","terms":["worker restart","worker deployment","running job","resume"],"bindings":[],"includes":["The background worker may be restarted at any time when every job it is doing continues from where it left off as soon as the restart is finished."],"excludes":[],"exception_to":[],"supersedes":[]} -->
