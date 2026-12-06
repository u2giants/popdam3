---
issue: 963
status: OPEN
owner: coordinator (folder shortening)
---

# Handoff: folder shortening (#963), coordinator after the Dollar General second pilot

Written 2026-12-06 2:40 PM EST by Claude on edge-dev3, the coordinator session, when Albert ran "/wrap-up".
This replaces https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-11-25T1545Z-hetz-claude-close-nested-folder-shortening-batches.md, which another coordinator wrote. That file is not edited here. A successor may retire it once this file is on main.

Issue: https://github.com/u2giants/popdam3/issues/963
Plan (read its STATUS table first): https://github.com/u2giants/popdam3/blob/main/plan_folder_shortening_snapshot_restore.md
Batch method: https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-11-25T1511Z-hetz-claude-folder-shortening-phase5-batches.md §6

## 1. Goal
Rename the over-long NAS folders (Phase 5.4–5.7) so every asset keeps its database identity. The check after each batch: the next scan shows 0 new and 0 retired assets, with the customer unchanged.

## 2. Owner decisions
- Albert's original authority: "do all the steps in https://github.com/u2giants/popdam3/issues/963 up to the point where we start renaming things".
- Pilot 1, 2026-11-24: "can we do a small pilot?", "do those renames right now".
- Pilot 2, 2026-11-25 2:51 PM EST: "lets do another test with anything related to Dollar General".
- **Not yet given:** a yes for the remaining batches (Burlington, then Concept Approved Designs). Ask him once, in plain words. On 2026-11-25 he dismissed the question dialog twice and then chose a second pilot instead, so do not treat that as a yes.
- The evening for the two top-folder renames (5.6) is asked only after 5.4 and 5.5 are done.

## 3. Done and verified (on GitHub, 2026-12-06)
- Dollar General second pilot: 123 folders renamed 2026-11-25, 4:32–5:05 PM EST, batches `53ee58ef` and `fd579f2b`. The scan from 5:06 to 6:28 PM EST showed 0 new and 0 retired, with the customer unchanged. The edge2 copy matches, apart from system and temp files. Both Hyper Backup runs succeeded (Backblaze 8:20–10:49 PM EST; edgesynology1→bac 10:49 PM–1:02 AM EST). Proof is in the #963 comments of 2026-11-25 23:30Z, 2026-11-26 03:15Z and 2026-11-26 06:11Z.
- The executor statement-timeout fix (`set local statement_timeout = '20min'`) is in https://github.com/u2giants/popdam3/pull/1393, merged 2026-11-25 5:33 PM EST.
- Another session (Antigravity, #1310) landed the engine and list fixes on 2026-12-04:
  - https://github.com/u2giants/popdam3/pull/1754 fixed rules N1–N5, added 53 tests, and regenerated the rename list (4,087 rows).
  - https://github.com/u2giants/popdam3/pull/1757 added a two-stage preview rehearsal on `_FINISHED/Dollar Tree_finished`, which reverted cleanly.
  - Its #963 comment of 2026-12-04 18:54Z says the tool is ready and the batches wait only on the owner's batch scope.
- Child session fs-pilot-dg (Claude session 97124b43) is finished and idle, with no claims held.

## 4. Open task
### Task 1: Phase 5.4–5.7 remaining renames
Ask Albert first whether to rename the rest after two clean pilots (§2). If he says yes:
1. Read the 2026-12-04 #963 comment notes. Before the Ollie's or POP Shelf batches, `dam.customer_folder_alias` in popcre/shared-db must map `Ollies`→`Ollie's` and `Popshelf`→`POP Shelf`. That mapping is a shared-db change, so load `shared-db-change`.
2. Run the Burlington batch (Customer Adopted/Burlington and _FINISHED/Burlington_finished) with `tools/folder-rename/execute.mjs`, dry run first. Confirm the run log shows the new ShareSync, scan-state and customer/program checks.
3. Run the Concept Approved Designs batches.
4. Rename the top folders on the evening Albert picks.
5. Do the 5.7 close-out.

Task class: production.
Done-when: each batch's run log is OK, and the next scan shows 0 new and 0 retired with the customer unchanged. The plan's 5.7 close-out proof is posted on #963.
Blockers: Albert's yes for the batches, and his choice of evening for the top folders.

## 5. Lessons from the second pilot
- A main folder with about 13,500 rows exceeded the old 2-minute statement timeout. The tool reverted it safely, and #1393 fixes this.
- About 550 stale database rows existed under Dollar_General for folders already gone before the rename. The scan did not retire them. They are pre-existing and were not caused by the rename. Keep them separate from the 0-retired check.
- Child sessions tended to end their turn while waiting on long work. In each brief, ask for background waiters of 25 minutes or less, re-armed each time they wake.

## 6. Constraints
Plan §11 applies:
- Use a feature branch and a PR; the AI merges.
- Structure changes go only through popcre/shared-db.
- Write on edge1, read on edge2.
- Batches of about 20,000 rows.
- Never weaken the `#snapshot` scan exclusion.
- Sign GitHub posts with `$AI_GH_SIGNATURE`.
- Quote times in EST.
- Ask Albert business questions only.

## 7. Tried and failed
None on this task beyond the timeout in §5. The question dialog for Albert's yes failed twice (once interrupted by an app crash, once rejected), so ask in plain chat text.

## 8. Session tree
- Coordinator (this session): closed, nothing uncommitted.
- fs-pilot-dg: done, PR #1393 merged, idle.

## Self-audit
A stranger can resume from this file and the linked URLs alone: yes. The owner decision is isolated in §2. The one task has its next action, done-when and blockers.
