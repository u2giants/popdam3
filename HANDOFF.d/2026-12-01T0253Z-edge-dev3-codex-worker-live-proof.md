---
issue: 1516
owner: codex/popdam-worker-proof-handoff
summary: Three delivered PopDAM worker fixes await production behavior proof.
kind: handoff
status: OPEN
read-when: Verifying the PopDAM worker fixes in issues 1498, 1503, or 1516.
---

# PopDAM worker live proof handoff

## 0. Business decisions only the owner can make

None outstanding. Albert asked for an approved live test route and to close the three issues after proof. A bulk production backfill was outside the scoped verification route.

## 1. Application

PopDAM is a digital asset manager. Its Railway worker runs tech-pack extraction and emits AI provider reports. See the [deployment guide](https://github.com/u2giants/popdam3/blob/main/docs/deployment.md).

## 2. Goal

Six issue-specific Codex subagents delivered fixes. The coordinator tested, merged, and verified release status. This handoff covers the three remaining worker behavior checks.

## 3. Current state

- [#1570](https://github.com/u2giants/popdam3/issues/1570), [#1528](https://github.com/u2giants/popdam3/issues/1528), and [#1524](https://github.com/u2giants/popdam3/issues/1524) closed after signed-in live verification.
- [#1498](https://github.com/u2giants/popdam3/issues/1498) via [PR #1603](https://github.com/u2giants/popdam3/pull/1603), [#1503](https://github.com/u2giants/popdam3/issues/1503) via [PR #1604](https://github.com/u2giants/popdam3/pull/1604), and [#1516](https://github.com/u2giants/popdam3/issues/1516) via [PR #1599](https://github.com/u2giants/popdam3/pull/1599) were merged and deployed. Each retains its own live-proof checkbox.
- Railway reported worker revision a908a17f66bdce55fc00e68a015f211d6e5ac120 successful. All 77 focused checks passed together on that revision. Check the currently successful revision again before collecting evidence. All six subagents finished. No shared-db writes, migrations, or object claims were made by this session.

## 4. Attempts that did not yield proof

The active deployment showed no relevant report and the read-only job check showed zero active jobs and no pending tech-pack batch. The public sandbox loaded, but the target's worker control endpoint returned 404. The production action was refused for the protected UI workflow class. The separate application-workflow route requires a committed target and supports only listed DesignFlow repositories. The frontend's extraction control would run a bulk backfill.

## 5. Findings

[Provider reports](https://github.com/u2giants/popdam3/blob/main/docs/MODEL_RULES.md) flush nonempty windows and track transport, retry, and schema outcomes separately. [Tech-pack extraction](https://github.com/u2giants/popdam3/blob/main/docs/RICH_PDF_EXTRACTION.md) polls about every 20 seconds, applies current item information, and yields between groups of up to six direct reads during recovery.

## 6. Exact next steps

1. Resolve the successful Railway worker revision and inspect deployment-specific logs. Review the three existing issue comments for their expected receipts. If no relevant traffic has occurred, look for a supported, genuinely isolated worker environment with synthetic PDFs and controlled provider failures. The frontend-only sandbox is insufficient.
2. For #1498, capture a measured window with named direct-provider failure attribution and distinct retry and schema counts. For #1516, observe a waiting batch, its approximate 20-second polling cadence, and the waiting count clearing. For #1503, verify current item metadata, missing/deleted handling, and that overdue recovery saves progress and yields between bounded groups.
3. Record each check on its existing issue and close it only when its live evidence is sufficient. Retire this handoff once all three are proven.

## 7. Constraints

Keep production read-only unless a governed scoped route permits the action. Do not change provider settings, force provider failure, age production records, or start a bulk backfill to manufacture proof. No separate ticket is necessary for a missing proof. Local tests support verification alongside live evidence.

## 8. Access

Use Railway's production deployment inventory and deployment-scoped logs. The existing PopDAM administrator account in the approved vault can read the operation status through the app. Keep private identifiers and credentials out of public comments. Use the [PopDAM operating rules](https://github.com/u2giants/popdam3/blob/main/AGENTS.md) before changes.

## 9. Open risks

Naturally occurring batch recovery and direct-provider failures may be rare. An isolated hosted worker lane would need an approved target, independent credentials and data, synthetic provider responses, bounded execution, and cleanup before any testing. No such lane was verified in this session.
