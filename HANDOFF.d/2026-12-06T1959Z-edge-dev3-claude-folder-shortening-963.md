---
issue: 963
status: OPEN
repo: u2giants/popdam3
---

# Folder shortening (#963): remaining Phase 5.4-5.7 NAS renames

## Goal
Rename the over-long NAS folders so every asset keeps its database identity. After each batch the next scan must show 0 new and 0 retired assets with customer unchanged.

## Done-when
Each batch run log is OK; next scan shows 0 new / 0 retired, customer unchanged; plan 5.7 close-out proof posted on #963.

## Current verified state (checked 2026-12-06)
- Issue https://github.com/u2giants/popdam3/issues/963 is OPEN. Plan: https://github.com/u2giants/popdam3/blob/main/plan_folder_shortening_snapshot_restore.md (read STATUS first).
- Pilots done: Desperate Signs (PR #1326), Dollar General second pilot 2026-11-25 (123 folders, batches 53ee58ef / fd579f2b; scan 0 new / 0 retired; backups OK). Executor timeout fix merged in PR #1393.
- 2026-12-04: PR #1754 (rules N1-N5, 53 tests, regenerated 4,087-row list) and PR #1757 (two-stage preview rehearsal) merged. #963 comment of 2026-12-04 18:54Z says the tool is ready; batches wait only on the owner's batch scope.
- No batch has run since 2026-11-25 (per #963 comment 2026-12-04 18:22Z).
- Owner decisions on record: "do all the steps ... up to the point where we start renaming things"; pilot 1 "do those renames right now"; pilot 2 (2026-11-25) "lets do another test with anything related to Dollar General". NOT yet given: a yes for the remaining batches (Burlington, then Concept Approved Designs), nor the evening for top-folder renames. He dismissed the question dialog twice before; ask in plain chat text, once.

## Remaining steps
1. Ask Albert once, in plain words, whether to rename the rest after two clean pilots. If no yes, stop and report that as the only open item.
2. If yes: before the Ollie's / POP Shelf batches, `dam.customer_folder_alias` in popcre/shared-db must map `Ollies`->`Ollie's` and `Popshelf`->`POP Shelf` (shared-db change: load `shared-db-change`, claim first).
3. Burlington batch (Customer Adopted/Burlington and _FINISHED/Burlington_finished) with `tools/folder-rename/execute.mjs`, dry run first; run log must show the new ShareSync, scan-state and customer/program checks.
4. Concept Approved Designs batches.
5. Top-folder renames on the evening Albert picks (asked only after 5.4/5.5).
6. 5.7 close-out, post proof on #963. Retire predecessor handoffs.
Task class: production.

## Traps / learnings
- A ~13,500-row main folder exceeded the old 2-minute statement timeout; fixed (`set local statement_timeout='20min'`).
- ~550 stale DB rows under Dollar_General pre-date the rename; keep separate from the 0-retired check.
- Child sessions end turns while waiting: ask for background waiters of 25 min or less, re-armed on wake.
- Constraints: feature branch + PR (AI merges); structure changes only via popcre/shared-db; write on edge1, read on edge2; batches ~20,000 rows; never weaken the `#snapshot` scan exclusion; sign GitHub posts; times in EST. Batch method: https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-11-25T1511Z-hetz-claude-folder-shortening-phase5-batches.md section 6.

## Windows notes
`execute.mjs` shells out to `psql` and `ssh` (to the NAS host, using `DSM_PW` from env/1Password). On Windows run it from Git Bash or WSL with `psql` and an ssh key to the NAS installed; keep CRLF out of any shell scripts. No other Linux-only paths.

## Source handoffs replaced
2026-12-06T1940Z-edge-dev3-claude-coordinator-folder-shortening-after-dg-pilot.md (this is a re-statement; once this lands, that file and the older hetz close-nested folder-shortening handoffs may be retired).

## Next-session prompt
```
Repo: u2giants/popdam3 (on Windows: C:\repos\popdam3, use a fresh worktree). Read HANDOFF.d/2026-12-06T1940Z-edge-dev3-claude-coordinator-folder-shortening-after-dg-pilot.md from the repo's main on GitHub (and the consolidated edge-dev3 folder-shortening handoff if present), then issue https://github.com/u2giants/popdam3/issues/963 and the plan's STATUS table. First action: ask Albert in plain chat text whether to rename the remaining folders (Burlington, then Concept Approved Designs) after the two clean pilots. Do nothing destructive until he says yes. Then follow the remaining steps in order.
```
