---
issue: 6493
status: OPEN
repo: popcre/shared-db
---

# shared-db small tails: promotion live-proof (#6493) and anti-bloat 30-day reading (#5758)

Written 2026-12-06 on edge-dev3 by Claude (consolidation before the machine is reinstalled as Windows 11). Two independent, small, mostly passive items; one session can do both.

## Goal
(A) Live-prove two promotion-pipeline fixes (#6599 and #6614) on a real production run. (B) Take the 30-day after-measurement for the database anti-bloat work and record it.

## Done when
(A) A real "DB production apply" run passes with main moved by an appended migration plus its own sidecar and registry entry, run id posted on #6493 and its checkbox ticked. (B) `docs/verification/db-anti-bloat-5758/<ts>/after-30d.md` is merged, plan row 8 of `plan_db-anti-bloat-safeguards.md` is done, and a note is posted on #5758.

## Current verified state (2026-12-06)
- #6493 OPEN (last comment 2026-11-19 1:30 PM EST). Done: Step 4b (re-arm on hold clear plus bounded re-check hop; proof runs 44363577253 etc.), Step 5 gate (SLO_B p95 597 s, row 5 "not needed"), #6574 closed (Fix B proven by replaying the detector on real stranding logs). Only open: live proof of #6599/#6614. A replay proof (not live) passed on 2026-11-19 against commit c2d4699a3. The three-session handoff's items 2 and 3 (PR #6631's 21-minute SLO_A; PR #6606 migration) were resolved earlier (hold #6632 plus no auto re-arm; reissued as 20261204003429). PR #6639 merged (live-proof probe tolerance). Later promotion work (freeze/wait changes #7332, #7381, #7393 and others) merged 2026-11-20 to 12-06.
- #5758 is CLOSED (completed 2026-11-08) but its plan row 8 still reads: 7-day after-measurement landed 2026-11-12 (Step 1 gate above 98%), 30-day reading due about 2026-12-05. Latest folder in `docs/verification/db-anti-bloat-5758/` is 20261120T1409Z (Step 5 snapshot 2: no safe drops). Everything else in the 2026-11-08 close-nested handoff is done: T1 (#5937 closed), T2 (assets-bloat job retired 2026-11-08), T3 (7-day measurement), T4 (index audit 2026-11-20). #5747 (assets bloat) is CLOSED 2026-11-20.

## Remaining steps, in order
1. (B) Repeat the Step 0 baseline read-only into `docs/verification/db-anti-bloat-5758/<ts>/after-30d.md`: ColdLion nightly updated-rows reduction, HOT update ratio on `public.style_guide_search_documents` (gate at least 70%), weekly check output on #5886. Update plan row 8, post on #5758, merge through the normal PR path. Never touch `public.assets` (owned by the closed #5747 plan). Done when row 8 shows the 30-day evidence.
2. (A) Search new "DB production apply" run logs, step "Verify exact main commit", for `origin/main has advanced` where the added list includes a `scripts/production-verification-sidecars/<version>.json` and `config/production-verification-sidecar-registry.json`. Post the run id on #6493 and tick the box. If such a run is instead REFUSED naming only those files, the fix is wrong: reopen. If no such run occurs within a reasonable time, say so on #6493 and leave the box open (do not fake it).
3. Retire the 2026-11-18 handoffs (successor rule) once A is done.

## Traps and learnings
- Never hand-write polling loops; use `ai-pr-wait <pr> --repo popcre/shared-db --timeout-minutes 9 --fit-tool-call`. `gh pr view --json mergeQueueEntry` is not a field; use GraphQL.
- GitHub cron for the promotion trigger is badly skipped; do not rely on it. A red "post-apply catalog verification" is not proof a migration is absent: check the production ledger.
- Do not weaken the main-moved refusal for gate code or workflows. Do not start Step 5 (bounded-parallel apply); not needed.
- A desktop scheduled task `shared-db-5758-step8-after-measurement` existed on edge-dev3 for 2026-11-13; it is machine-local and will not survive the reinstall.
- Production is read-only for AI; measure with read-only access only.

## Source handoffs replaced
- `20261108T1305Z-edge-dev3-claude-close-nested-5758-anti-bloat.md`
- `2026-11-18T0216Z-edge-dev3-claude-promotion-throughput-three-session-closeout.md`
- `2026-11-18T0322Z-edge-dev3-claude-6493-coordinator-closeout.md`
- Also stale and absorbed: `2026-11-05T1950Z-edge-dev3-claude-assets-bloat-plan.md` (every step done, #5747 closed).

## Windows notes
- No Linux-only tool is needed. `ai-pr-wait`, `shared-db-change` and `gh` should be installed on the Windows machine; check before starting. Use Git Bash for shell steps.

## Next-session prompt
```
Repo: popcre/shared-db (fresh worktree under C:\repos). Read HANDOFF.d/2026-12-06T1955Z-edge-dev3-claude-shared-db-pipeline-tails.md on the GitHub default branch (main); no chat context is assumed. Issues: https://github.com/popcre/shared-db/issues/6493 and https://github.com/popcre/shared-db/issues/5758. First action: take the 30-day anti-bloat after-measurement read-only (step 1 of the handoff), then check for a live production run that proves PRs 6599 and 6614 (step 2).
```
