---
summary: Resume the Windows Helper checkout proof directly in the AL8960OFC desktop session.
kind: handoff
status: OPEN
read-when: Continuing the live Windows checkout proof for issue 2213.
issue: 2213
owner: codex/2213-checkout-live-proof
---

# Resume the Windows Helper checkout proof

## 0. Owner decisions

Albert will continue this same chat directly on 4837 (AL8960OFC). The coordinating session retains the release and issue closure. Report the verified test results to the coordinator before closing anything. Keep SeaDrive installed.

## 1. Application

PopDAM is the internal artwork library. Its Windows Helper transfers the original file into a workspace and opens it for editing. Check-in returns the file and clears the checkout.

## 2. Goal

Measure whether a fully downloaded file opens without the old six-second wait and verify that an initially undownloaded file opens complete.

## 3. Verified starting state

The SSH alias 4837 reached AL8960OFC. The signed-in PopDAM Library was visible in Windows session 1. The running Helper matched the published 1.4.33. SeaDrive and the checkout test setting were present. Both test files reported 42,000,040 bytes. The local file occupied 42,000,384 bytes and the remote file occupied zero. See the [issue evidence](https://github.com/u2giants/popdam3/issues/2213#issuecomment-8127354605).

## 4. Attempts and blocker

Read-only inspection showed the browser window and the Helper tray icon. The Helper window did not open through accessibility activation. The SSH-launched interactive task could see application windows but Windows denied reading or moving the pointer. The Helper window sign-in check remained open. The task and scratch artifacts were removed. Neither checkout ran.

Windows also [denied remote session sharing](https://github.com/u2giants/popdam3/issues/2213#issuecomment-8127480149). The coordinator received that update. A second remote access service reached its sign-in screen without establishing control. Albert chose to resume locally, so the direct run requires no remote access sign-in.

## 5. Findings

The starting disk allocations agreed with the test plan. Both files remain available for a fresh run. Recheck allocation immediately before the next attempt because the desktop remains in use.

## 6. Next steps

1. Open this same Codex chat on 4837. Confirm the machine is AL8960OFC and that Codex can control its local signed-in Windows desktop. Open the Helper from its tray icon and verify it is signed in. If it is closed, start it from the Start menu. Match the installed version to the [published Windows version](https://github.com/u2giants/popdam3/releases/download/popdam-helper-latest/latest.yml) and recheck both starting disk allocations using metadata only.
2. Follow [section 6 of the original proof handoff](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1721Z-al8960ofc-claude-2213-checkout-proof.md#6-exact-next-steps). It specifies both test files, their hashes, the timing points, SeaDrive source checks, and the check-in checks. Preserve the remote placeholder until the measured checkout.
3. Verify both server hashes and that neither checkout remains open. Only then clean up the two test files and the test-specific setting. Keep SeaDrive installed.
4. Add the measurements to [issue 2213](https://github.com/u2giants/popdam3/issues/2213) and update [plan row 3](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2213-checkout-wait.md#status). Return the evidence to the coordinator for closure.

## 7. Constraints

Use only the synthetic files. Before the measured checkout, inspect the remote file by metadata only. Keep Windows security settings in place. Stop if checkout uses the fallback, or if check-in uses the backup upload. Keep file-server paths and credentials out of GitHub.

## 8. Access and work record

The test is limited to AL8960OFC. The [coordinator handoff](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1741Z-al8960ofc-claude-close-nested-performance.md#task-3-prove-the-faster-check-out-issue-2213) links the original instructions. The [first documentation PR](https://github.com/u2giants/popdam3/pull/2707) merged. Issue 2213 remains open.

## 9. Remaining proof

Both checkout and check-in timings, both sets of file comparisons, SeaDrive route confirmation, cleanup, and coordinator acceptance remain open. [PR 2575](https://github.com/u2giants/popdam3/pull/2575) was open during this run. If the Helper updates, confirm that the installed version still contains the checkout fix before measuring.
