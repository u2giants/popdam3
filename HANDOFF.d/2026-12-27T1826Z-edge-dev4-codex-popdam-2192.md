---
issue: 2192
status: BLOCKED
owner: codex-01a2b870
summary: PopDAM async failure handling shipped on the websites and worker with remaining bridge release and screenshot attachment proof.
kind: handoff
read-when: Resuming PopDAM issue 2192 after the initial production releases.
---

# PopDAM async failure handling

## 0. Business decisions only the owner can make

None. The bridge release and image attachment need technical coordination and supported access. The lint checks are advisory under the existing October 30, 2026 owner ruling. No authority for handoff approval items A, B, or C was granted or used.

## 1. Application

[PopDAM](https://dam.designflow.app) is POP Creations’ internal artwork library. [PopSG](https://sg.designflow.app) serves licensor style guides from the same website release. Railway runs background jobs. A bridge on the office file server reads artwork. A separate Windows agent renders it. The project is [u2giants/popdam3](https://github.com/u2giants/popdam3) and production source lands through `main`.

## 2. Goal

[Issue 2192](https://github.com/u2giants/popdam3/issues/2192) covers failures shown as successes, website sign-in failures hidden by a spinner, and async work that code forgets to handle. Use the [implementation plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2192-async-lint.md#status) and [original task brief](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1550Z-al8960ofc-claude-close-nested-best-practices.md#task-5-2192-catch-forgotten-failures-in-the-code-suggested-task).

## 3. Current state

- [Website #2684](https://github.com/u2giants/popdam3/pull/2684) is live-tested. Desktop Downloads and the mobile Setup page each showed clipboard refusal and success. An intercepted installer 404 saved no file. A normal download saved the expected installer without running it or generating a key. The [issue comment](https://github.com/u2giants/popdam3/issues/2192#issuecomment-8126235297) records the exact release and tests. Browser screenshots exist but have not been attached to the issue.
- [Advisory #2695](https://github.com/u2giants/popdam3/pull/2695) is active in [CI](https://github.com/u2giants/popdam3/actions/runs/52146047677). Its fixture detects a floating promise and accepts ordinary TanStack invalidation. Initial counts were website 84, worker 4, bridge 3, Windows 30. The test and basic lint remain separate.
- [Worker #2700](https://github.com/u2giants/popdam3/pull/2700) is running on Railway at the exact merged revision, confirmed in the [issue proof](https://github.com/u2giants/popdam3/issues/2192#issuecomment-8126864081). Worker warnings are zero. The live job queue was idle before shipment.
- [Windows #2702](https://github.com/u2giants/popdam3/pull/2702) is live at 0.17.7.282. The [live proof](https://github.com/u2giants/popdam3/issues/2192#issuecomment-8127376972) records exact installed revision, seven-second heartbeat, no error, no installer requirement, zero warnings, and green CI. The [Windows turn was released](https://github.com/u2giants/popdam3/issues/2053#issuecomment-8127377283).
- [Website #2704](https://github.com/u2giants/popdam3/pull/2704) reduced advisory warnings from 84 to 69. The [CI](https://github.com/u2giants/popdam3/actions/runs/52151010402) and [publish](https://github.com/u2giants/popdam3/actions/runs/52152082528) passed. PopDAM and PopSG were verified at the exact merged revision by version endpoint and an authenticated browser smoke test. See the [live proof](https://github.com/u2giants/popdam3/issues/2192#issuecomment-8127408046).
- [Bridge draft #2701](https://github.com/u2giants/popdam3/pull/2701) is pushed and passes [Linux CI](https://github.com/u2giants/popdam3/actions/runs/52148364873), with zero bridge warnings. Local build and 113 targeted TIFF tests passed. The bridge remains on 1.17.26. [#2039](https://github.com/u2giants/popdam3/issues/2039) owns its release through [#2665](https://github.com/u2giants/popdam3/pull/2665). The coordinator requested a later agreed version bundling the bridge changes on [#2053](https://github.com/u2giants/popdam3/issues/2053#issuecomment-8126564011).

## 4. Attempts that failed

- The browser file chooser refused screenshot upload because Chrome’s ChatGPT extension did not have Allow access to file URLs. The setting was left alone and no alternative upload was attempted. The five cropped, reviewed, byte-checked images are in POP’s private Dropbox AI area in the folder `popdam3-2192-live-proof-4f87f14c8`. They contain no key or licensed artwork. Only the GitHub attachment remains open on the browser proof.
- Railway CLI returned `Unauthorized. Please check that your RAILWAY_API_TOKEN is valid and has access to the resource you're trying to use.` The refused route stopped. Railway’s GitHub deployment integration and PopDAM’s ordinary authenticated worker heartbeat independently confirmed the released worker.
- A complete local Bridge suite on Windows produced 18 existing Linux path and process-signal fixture failures. The targeted TIFF suite passed locally and the full Linux CI passed for the actual deployment platform.
- The first Windows CI run found two stale VM test harness inputs. Fixed the callback injection and async config mock and repeated the focused suite and full CI on the final code. The first website follow-up local run hit runner contention and a mock with no Promise return. With a corrected mock and four workers the website suite passed 2,912 tests with one known skip.

## 5. Findings

In [authentication guidance](https://github.com/u2giants/popdam3/blob/main/docs/AUTHENTICATION.md#session-storage), subscription registration precedes restoring the session. A late restore cannot replace a newer sign-in event, and a failed restore clears loading and tells the person. [Development guidance](https://github.com/u2giants/popdam3/blob/main/docs/development.md#frontend-react-web-app) owns the separate async advisory check and its tested exceptions. The website follow-up preserves thrown query error details, returns a synchronous callback to the button, and catches realtime subscription cleanup failures. Bridge alert and shutdown promises have an explicit error path and buffer reads use an ordinary supported view.

## 6. Next steps

1. Recheck [release coordination #2053](https://github.com/u2giants/popdam3/issues/2053) and [#2665](https://github.com/u2giants/popdam3/pull/2665). Once #2039 reports both replacement file-server containers healthy and returns its turn, use the agreed next version and owner. The versioned bridge release can include the reviewed [#2701](https://github.com/u2giants/popdam3/pull/2701) commit as source along with coordinated [#2193](https://github.com/u2giants/popdam3/issues/2193) and [#2556](https://github.com/u2giants/popdam3/issues/2556) work. Read [deployment instructions](https://github.com/u2giants/popdam3/blob/main/docs/deployment.md) before shipment. Record rollback and actual [agent](https://dam.designflow.app) check-in at the exact installed bridge revision, error-free, before returning the release turn.
2. Use a supported authorized browser upload path when available to attach the five images to [#2192](https://github.com/u2giants/popdam3/issues/2192). Verify the issue displays the exact five evidence images. If the upload refuses, keep it blocked and preserve the files privately.
3. Record both proofs on the same issue and update the [plan STATUS](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2192-async-lint.md#status). Leave the issue open per the coordinator’s instructions. Clear its remaining live-proof checkbox only after the checks are real.

## 7. Constraints

Protected `main` ships through normal pull requests. [#2053](https://github.com/u2giants/popdam3/issues/2053) tracks release collisions and prior revisions. Keep the draft bridge changes out of `main` until the release owner has a versioned landing because bridge files trigger publishing and would replace images associated with the old version. The plan leaves updater changes and version bump to the release owner. Do not hold other release turns while waiting. Use no shared database writes, rollback commands, credentials workarounds, or screenshot upload workaround to finish this proof.

## 8. Access and environment

GitHub access is verified through the repo’s normal tooling. Production tests used dedicated PopDAM and PopSG tester credentials solely through protected 1Password tooling and a separate local browser context. Tester details live in the authorized vault `vibe_coding`. Use the normal PopDAM Diagnostics and agent status views to verify healthy and fresh check-ins. The branch, exact source, build, issue and release links above are the durable references. No credential value is in a file, issue, screenshot or commit.

## 9. Open risks

On December 27, 2026 the bridge and attachments remain the only unresolved delivery requirements unless one of the release proof comments records a later failure. The bridge release owner must confirm the file-server prerequisites and next version. The source draft and screenshots are preserved. Website lint has 69 advisory warnings remaining.

## Delegated work: website helper

The Luna high helper implemented the visible try/catch and failure handling for website copy, download and sign-in against current `main` in its isolated workspace. The lead verified the artifact, fixed session ordering and covered the additional Windows settings copy control. The reviewed source and tests landed through [#2684](https://github.com/u2giants/popdam3/pull/2684) and the lead completed the [live browser proof](https://github.com/u2giants/popdam3/issues/2192#issuecomment-8126235297). Helper execution finished and its slot returned to the coordinator. The helper made no shared database changes or claims, deployment, or release decision. Its isolated website worktree was finished. The native shared database closeout check returned zero owned open claims and zero owned stages.
