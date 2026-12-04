---
summary: Resume Monitor and ai-devops provider-list deployment after the shared production sign-in update and the interrupted desktop chats.
kind: handoff
status: BLOCKED
read-when: Coordinating the Monitor and ai-devops provider-list rollout or verifying the two released applications.
issue: none
owner: codex/popdam-provider-coordinator-handoff-20261203
---

# PopDAM coordinator handoff for the provider-list rollout

The existing work issues are in other repositories. Use [Monitor #47](https://github.com/u2giants/synology-monitor/issues/47), [ai-devops #2925](https://github.com/popcre/ai-devops/issues/2925), and [shared-db #7464](https://github.com/popcre/shared-db/issues/7464). PopDAM has no local implementation issue for this workstream.

## 0. Business decisions

None. Albert asked the coordinator to finish the existing work and to resume after the crash. Live acceptance remains required on each existing issue.

## 1. Applications

[Monitor](https://mon.designflow.app) helps the team diagnose storage issues and runs its production web app through Coolify. [ai-devops](https://github.com/popcre/ai-devops) supplies AI tooling on Ubuntu, Windows, and the reviewer runners. [Shared-db](https://github.com/popcre/shared-db) owns the common provider list and app-scoped observation records. PopDAM is the coordination home.

## 2. Goal

Complete the [original coordinator handoff](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-03T1935Z-edge-dev3-claude-close-nested-coordinator.md). Finish the provider-list rollout so both normal app routes apply preference and exclusion rules and record an observation. Validate both live before closing their issues. The other original task, WWE guide evidence, is complete.

## 3. Verified state

- WWE is live and [closed with production proof](https://github.com/popcre/shared-db/issues/7474#issuecomment-7396071362). The 275 inferred links cover 13 guides and are supported by 1,115 photo observations. The release made zero direct assertions. [Merged fix](https://github.com/popcre/shared-db/pull/7479).
- The initial shared grants and normalization are [live](https://github.com/popcre/shared-db/issues/7464#issuecomment-7392373144). At the 08:43 PM EST wrap-up check, shared-db main was [2339863804](https://github.com/popcre/shared-db/commit/2339863804cddd4d2d27e8aa0c9719284fd67696). [PR #7475](https://github.com/popcre/shared-db/pull/7475) merged; the reissued migration 20261225162112 passed [preview](https://github.com/popcre/shared-db/actions/runs/47237377436). The [production apply job](https://github.com/popcre/shared-db/actions/runs/47238569196/job/144725279295) passed and captured the migration ledger row. The overall run was cancelled after its queue-nudge job was cancelled. The successor still needs login readback and a signed receipt on #7464. No parked or held promotion labeled for this PR was returned in the wrap-up checks.
- [Monitor PR #48](https://github.com/u2giants/synology-monitor/pull/48) and [ai-devops PR #3108](https://github.com/popcre/ai-devops/pull/3108) were both open and ready for review. Both issues remained open. The Monitor key and production-only settings were [staged](https://github.com/u2giants/synology-monitor/issues/47#issuecomment-7393017539). The last signed [Monitor receipt](https://github.com/u2giants/synology-monitor/issues/47#issuecomment-7396804189) says that its temporary post-deployment proof was installed and release had not occurred. Check live before changing either state.

## 4. Failed attempts

The first Monitor Coolify request received a Cloudflare 403. The exact-resource request with an identified client established access and the staged settings were verified. Direct first-create can copy production values to preview; the rollout used verified inert preview placeholders and production-only updates. The original Monitor OpenRouter key was confirmed disabled; the approved replacement kept the daily spending cap. The first database migration number was overtaken by production, so the same PR was reissued with a new version. Desktop session control lost connectivity, and the original rollout chat later showed an interrupted turn. The coordinator did not retry the successful production apply based on the cancelled overall badge.

## 5. Findings that matter

Monitor holds both shared reporting credentials on its trusted service. Toolkit clients keep the read-only policy login and use the authenticated Monitor receiver, never the reporting database credential. There were no matching production text blocks in the signed checks, so rollout acceptance requires the approved matching fixture and a real request from each released app. The [readiness note](https://github.com/popcre/ai-devops/issues/2925#issuecomment-7393136925) names the continuation guide and preserves the two existing application issues.

## 6. Exact continuation

1. Reconcile ownership on the three existing issues and confirm no release chat resumed after the crash. Read the successful production job and its existing apply artifact, then verify both exact protected sign-ins through the supported read-only preflight. Record results on #7464. Success means the ledger number and both scoped sign-ins are independently verified. Retry a database mutation only if fresh evidence proves it did not apply and the owning automatic process authorizes retry.
2. With the sign-ins proven, use the existing Monitor PR and normal gated release. Verify the live version is the exact merged revision, the proof exercises a successful reply and failure with sanitized observations, and the authenticated reporter works. Remove the temporary Coolify proof after saving the result. Success means [Monitor #47](https://github.com/u2giants/synology-monitor/issues/47) has a signed live receipt and can close.
3. Release the existing ai-devops PR after Monitor's reporter works. Install the release via existing operations on Ubuntu, Windows, and the reviewer runners. Use the normal reviewer entry point and an approved scope-matched fixture to verify preference and exclusion forwarding and a sanitized observation. Success means [ai-devops #2925](https://github.com/popcre/ai-devops/issues/2925) has a signed live receipt and can close.
4. Verify both issue closures, temporary configuration cleanup, and zero owned reservations before coordinator closeout. The WWE task is already closed.

## 7. Constraints

Reuse the existing PRs and issues. Follow the real deployment gates. Keep licensed names and source content private. Leave production provider policy intact for testing and use synthetic prompts. Never expose credential values or put them in preview. Preserve existing worktrees until ownership and landing are proven. This coordination chat made no application or database writes.

## 8. Access and evidence

Service credentials belong in the protected production vault and approved runtime bindings. The [Monitor settings receipt](https://github.com/u2giants/synology-monitor/issues/47#issuecomment-7392763989), [deployed-proof setup](https://github.com/u2giants/synology-monitor/issues/47#issuecomment-7396804189), and [toolkit continuation note](https://github.com/popcre/ai-devops/blob/codex/2925-provider-release-handoff/HANDOFF.d/2026-12-03T2138Z-edge-dev3-codex-provider-release.md) state the routes. No credential values appeared in the coordinator chat.

## 9. Risks and ownership

The overall production run cancellation is weaker evidence than the successful job and ledger capture. Verify credential connectivity before either release. The Monitor diagnostic is temporary and must be removed after a matching proof. The authoritative locations for open claims and any exclusive stages are the native dispatcher and the existing issue. Foreign reservations must stay with their exact owners.

### WWE evidence chat

Asked to find a source, then to deliver only qualifying associations. It shipped [shared-db #7479](https://github.com/popcre/shared-db/pull/7479) and verified 275 live inferred links. It deliberately kept these out of direct guide-appearance assertions. The child reported wrap-up with zero owned reservations. Preserve its workspace history until cleanup is separately verified.

### Provider preparation chat

The coordinator's nested provider chat delivered the shared grant and normalization changes and validated local Ubuntu and Windows checks. It preserved the existing app PRs and credentials staging evidence. It deliberately held deployment pending verified activation. Its earlier signed closeout is on [shared-db #7464](https://github.com/popcre/shared-db/issues/7464#issuecomment-7392373144).

### Existing rollout chats

The owning rollout chats staged Monitor and toolkit settings, merged the database sign-in update, and prepared the normal app releases. Their current records are on [Monitor #47](https://github.com/u2giants/synology-monitor/issues/47) and [ai-devops #2925](https://github.com/popcre/ai-devops/issues/2925). After the host interruption, the active rollout chat's last turn was interrupted. No GitHub receipt established app deployment. Do not remove their worktrees or transfer their reservations without exact ownership proof.

### Crash recovery agent

Asked to reconcile current evidence and resume only if the existing rollout owner had stopped. The app restart interrupted the parent while waiting, and the agent is absent from the current collaboration inventory. No result, new PR, or claim from that agent was verified. The handoff leaves recovery with the existing issues, not an assumed active agent.
