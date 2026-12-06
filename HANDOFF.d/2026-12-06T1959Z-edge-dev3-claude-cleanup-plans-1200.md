---
issue: 1200
status: OPEN
repo: u2giants/popdam3
---

# PopDAM 20 cleanup plans (#1200): remaining live-proof checks

## Goal
All 20 cleanup items from #1200 verified live (implementation already merged), current behavior preserved.

## Done-when
Each of the 20 plan files (docs/plans/issue-1200-NN-*.md) has live acceptance evidence and the #1200 checklist is fully ticked.

## Current verified state (checked 2026-12-06)
- https://github.com/u2giants/popdam3/issues/1200 OPEN, last comment 2026-11-19 20:32Z. All 20 implementation PRs merged 2026-11-19 (#1201 plans, #1205-#1229 implementations). The older handoff's "every implementation starts open" is stale.
- Last recorded tally: 8 verified live, 12 open. Verified: 06, 08, 11, 14, 15, 16, 17, 18. Open items need things such as a naturally queued overlapping index pair (01), saved paid batches (02), installed Windows maintenance proof (05), ERP identity side-by-side (04), Windows/Mac launcher checks with a reserved company Mac (19), etc.
- Spin-off review findings #1208, #1213, #1214, #1221 are closed. Check #1221's relation: PopDAM live-proof-tail handoff (2026-12-04T1854Z, antigravity) separately owns live proof for #1412/#1221/#1285/#1416/#1487; do not duplicate it.
- Business direction (Albert): all 20 authorized, behavior preserved.

## Remaining steps
1. Read the newest #1200 comments (live acceptance record comment 7020489140 and later) to get the exact still-open list; reconcile each with its plan STATUS table and the main branch.
2. For each open item, run its documented live check (no mutation of production business rows); update the plan STATUS via PR and tick the #1200 checklist.
3. Close #1200 only when all 20 dispositions are recorded.

## Traps / learnings
- Items 01/11 share the worker loop, 02/13 tagging logic, 03/09/20 Helper paths, 08/17 search; rebase before landing.
- Website shipment alone does not prove an agent or worker; check heartbeat revisions.
- Windows/Mac launcher checks need a dedicated interactive desktop; the browser sandbox has none.
- No schema changes in this work.

## Windows notes
Windows maintenance/launcher checks (items 05, 19) may be easier on the new Windows 11 machine; Helper installs must not be done by hand on test machines that carry auto-update evidence.

## Source handoffs replaced
2026-11-19T1750Z-edge-dev3-codex-cleanup-plans.md

## Next-session prompt
```
Repo: u2giants/popdam3 (Windows: C:\repos\popdam3, fresh worktree). Read HANDOFF.d/2026-11-19T1750Z-edge-dev3-codex-cleanup-plans.md from main on GitHub and this consolidated handoff, then issue https://github.com/u2giants/popdam3/issues/1200 newest comments. First action: list which of the 12 open live-proof items remain, then pick the ones runnable from the Windows machine.
```
