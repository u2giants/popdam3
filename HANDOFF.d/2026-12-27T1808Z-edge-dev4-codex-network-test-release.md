---
issue: 2187
status: OPEN
owner: codex/01a2b8a9
---

# Network time limits: tested repairs, coordinated release and remaining live proof

## 0. Business decisions only the owner can make

None. Albert deferred Mac proof until January 15, 2027. The earliest time for the full working day of check-ins is December 28, 2026, after 6:00 PM EST. The installed Helper upload proof waits for the coordinator to verify the task 3 release.

## 1. What this application is

PopDAM is the internal design library. The Windows agent renders design pictures. The bridge agent runs on the file server and also runs TIFF Compression. The desktop Helper checks files out and in. The shared source for agent transport lives in [PopDAM](https://github.com/u2giants/popdam3), and the claim function for TIFF Compression lives in [shared-db](https://github.com/popcre/shared-db).

## 2. What this work covered

This session took only steps 2 and 5 in [section 6 of the network limits handoff](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1540Z-al8960ofc-claude-network-time-limits.md#6-exact-next-steps), under [task 4 in the wider coordination handoff](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1550Z-al8960ofc-claude-close-nested-best-practices.md). The timeout feature was already live. The objective was to repair the tests and file separate work for claims that can stay in progress.

## 3. Current state

- Test-only commit [`29a21f56c`](https://github.com/u2giants/popdam3/commit/29a21f56c) is pushed in draft [#2703](https://github.com/u2giants/popdam3/pull/2703) for [#2556](https://github.com/u2giants/popdam3/issues/2556). The standalone transport suite passed 6 tests, all agent Vitest suites passed 152, and the root suite passed 2,912 with one skipped. Root typecheck and lint completed with no errors. CI and the release are pending.
- [Shared-db #8607](https://github.com/popcre/shared-db/issues/8607) is open with the `db-work` label and linked [from #2187](https://github.com/u2giants/popdam3/issues/2187#issuecomment-8126982522). No database change or production query ran. No shared database claim, release turn, or deployment is held by this session.
- The [release coordination request](https://github.com/u2giants/popdam3/issues/2053#issuecomment-8127017423) asks the next paired Windows and versioned bridge release owner to include the test-only commit. #2039 had the bridge turn through [#2665](https://github.com/u2giants/popdam3/pull/2665), and [#2701](https://github.com/u2giants/popdam3/pull/2701) is the #2192 bridge draft. Recheck those facts before acting.

## 4. What did not work

The first local scheduled check-in test could not import generated path rules from a fresh checkout. The normal Windows agent pretest generates those rules. With both agent pretests and the path-filter build run as in CI, the scheduled check-in and full suites pass. Node's actual abort timer does not keep a mocked fetch alive, which is why the standalone test requires a separate referenced timer. The two earlier automatic fixes retired before landing. See [#2556](https://github.com/u2giants/popdam3/issues/2556).

## 5. Root causes and key findings

The shared transport regression now keeps Node alive through an abort. The Windows regression exercises the real entry point and scheduler. It logs the simulated timeout at 30 seconds and sees the next scheduled request succeed. The test patch changes no installed runtime source.

The current [bridge worker](https://github.com/u2giants/popdam3/blob/main/apps/bridge-agent/src/tiff-jobs.ts) recovers a lost reply if the same agent returns. The [server lookup](https://github.com/u2giants/popdam3/blob/main/supabase/functions/_shared/agent-handlers/tiff.ts) requires the original agent ID. The [claim function](https://github.com/popcre/shared-db/blob/main/supabase/migrations/20261226165603_claim_tiff_jobs_test_mode.sql) does not expire a processing row. A permanently replaced agent leaves it behind. Keep that repair separate from #2187.

## 6. Exact next steps

1. Check the newest release notes on [#2053](https://github.com/u2giants/popdam3/issues/2053). Bundle the [test commit](https://github.com/u2giants/popdam3/commit/29a21f56c) with one planned paired Windows and versioned bridge release. Run CI on the eventual release head and follow the release owner's recorded versions and rollback. Verify both installed agents check in, post evidence to #2556 and #2187, and close #2556. If the fixes ship in another PR, link it from #2703 and close the draft after proving delivery. Carry forward this draft's documentation separately if it is not part of that release PR.
2. Starting December 28, 2026, after 6:00 PM EST, perform the three read-only checks in [step 1 of the original handoff](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1540Z-al8960ofc-claude-network-time-limits.md#6-exact-next-steps). Post hourly frequency, maximum duration, check-ins, and render outcomes to [#2187](https://github.com/u2giants/popdam3/issues/2187).
3. Take the installed Windows Helper interruption proof only after the coordinator verifies [#2528](https://github.com/u2giants/popdam3/issues/2528). On or after January 15, 2027, verify the Mac update and interrupted upload in steps 3 and 4 of the original handoff. Post both proofs to #2187.
4. When all required proof is present, update [the plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2187-network-time-limits.md) and issue status together and close #2187. Retire the original and this handoff only through successor review. The TIFF issue is outside that closure.

## 7. Constraints and gotchas

An ordinary merge of the shared tests both publishes Windows and rebuilds the bridge's existing stable image. Wait for the paired release turn and an agreed bridge version. Never interrupt a render or change the bridge self-updater. The bridge picture check used identical code on a PC, and pairing timeout was proven by a test only. Confirm with the coordinator how to record that coverage at closure.

## 8. Access and environment

Use a fresh worktree from current `main` for the final release. Follow the [deployment guide](https://github.com/u2giants/popdam3/blob/main/docs/deployment.md) and [GitHub CI sequence](https://github.com/u2giants/popdam3/blob/main/.github/workflows/ci.yml). Current tested source is already on GitHub. Production checks use authorized read-only access and the time gates above. No credentials were handled in this session.

## 9. Open questions and risks

The paired release owner and version are still unconfirmed. Installed-agent proof after release remains open. The single working day and the Windows and Mac Helper proofs remain open. Do not merge #2703 independently merely because its tests pass.
