
---
issue: 2193
status: OPEN
owner: codex/01a2b871
summary: Preserve tested startup settings readers while worker and agent integration waits for the required helper.
kind: handoff
read-when: Resuming issue 2193 startup settings validation.
---

# PopDAM startup settings: tested readers ready for integration

## 0. Business decisions only the owner can make

None for this workstream. On December 25, 2026, Albert set a ceiling of four concurrent background jobs by day and twenty from 10 PM to 5 AM New York time, with conflicts excluded. Treat those limits as maximums. [Owner ruling and operating conditions](https://github.com/u2giants/popdam3/blob/main/docs/decisions/2026-12-25-how-many-jobs-run-together.md).

## 1. What the application is

[PopDAM](https://dam.designflow.app) is POP Creations’ artwork library. The background worker on Railway runs batch jobs. The bridge agent on the office file server takes in files, and the Windows agent renders them. [Repository and release procedures](https://github.com/u2giants/popdam3/blob/main/docs/deployment.md).

## 2. Goal and trigger

The best-practices audit identified number settings that accept a mistyped value silently. [Issue 2193](https://github.com/u2giants/popdam3/issues/2193) requires all three programs to report bad optional settings by name at startup, use existing defaults, keep settings together with documented exceptions, and record live proof. The coordinator owns issue closure.

## 3. Checked state

- Worker strict reader and tests are committed and pushed in [draft #2680](https://github.com/u2giants/popdam3/pull/2680). The worker suite passed 1,368 tests with the reader present. The new reader is currently unused by the program.
- Identical agent reader and tests are committed and pushed in [draft #2681](https://github.com/u2giants/popdam3/pull/2681). Both readers together passed 36 focused tests. The agent reader should be consumed first by the bridge and subsequently by Windows.
- [Agent read inventory](https://github.com/u2giants/popdam3/issues/2193#issuecomment-8125842913) records proposed moves and intentional exceptions checked against the same upstream revision. Integration, guide comparison, deployment and live evidence are pending. The coordinator scheduled the next available lower-tier helper for #2192, with #2193 after it. The [future release request](https://github.com/u2giants/popdam3/issues/2053#issuecomment-8125937698) asks for a combined bridge and Windows turn after #2039. No release turn is held.

## 4. Attempts that did not work

- Native Codex rejected the required lower-tier helper with `agent thread limit reached`. No child started. Use the prescribed native delegation in a session with capacity.
- The Supabase plugin denied project lookup. PopDAM’s authenticated UI gave an authorized read of its own job statuses. In Settings, Diagnostics, the `BULK_OPERATIONS` display contained 26 recognized job statuses, with zero running or queued in the baseline. Recheck at release time.
- The broad knowledge lookup exceeded its limit. A scoped direct lookup of the worker and bridge configuration matched primary sources. Raw Node did not map a production-style `.js` import to the TypeScript file. The repository’s `tsx` runner passed. The bridge full suite on Windows passed 334 of 352. The failures occur in existing POSIX path and Linux signal cases while the new reader is unused. Use Linux CI for the full bridge test gate.

## 5. Findings and compatibility decisions

- [Agent-container release](https://github.com/u2giants/popdam3/blob/main/.github/workflows/publish-bridge-agent.yml) and [Windows release](https://github.com/u2giants/popdam3/blob/main/.github/workflows/publish-windows-agent.yml) both watch the shared agent package. The bridge draft needs both release turns even though the startup change is in one agent.
- [Closed issue 2111](https://github.com/u2giants/popdam3/issues/2111) removed several-database mode. Keep the explicit `TENANTS` refusal and [the established shutdown, recovery and retry order](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2188-clean-stop-and-crash.md).
- [Worker provider settings](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/zai-coding.ts) use the database setting ahead of the environment fallback. Keep a saved blank value at the default of six and zero as disabled. A regression test sets the retired `ZAI_CODING_ONLY` flag after import, so preserve its read timing with a configuration getter and retain the single warning. [Rich PDF cooldown](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/rich-pdf.ts) already falls back to 24 hours and accepts fractional durations. Preserve that behavior.
- Proposed worker bounds for review against the current source: polling 1–300000 ms, day jobs 1–4, night jobs 1–20 with day as fallback, AI concurrency 1–200, AI batch size 1–1000, Rich PDF Meta batch size 1–1000 and regular batch 1–10000, Meta contributor concurrency 1–32, and environment Z.ai concurrency 0–32. Only the day and night job ceilings come from the owner ruling. Check any proposed guard against current documented examples and report a live discrepancy before changing any value.

## 6. Exact next steps

1. Start the prescribed Luna/high helper in a session with capacity. Work from the latest upstream and the preserved [worker draft](https://github.com/u2giants/popdam3/pull/2680). Apply step 2 of [the plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2193-validated-settings.md#step-2-use-it-in-the-worker), record compatibility cases for every supported setting, and run the worker build and complete test suite. This step passes once a bad setting produces one redacted startup report and a good setting preserves the intended behavior.
2. Apply the matching bridge changes to [the bridge draft](https://github.com/u2giants/popdam3/pull/2681) and Windows changes to a separate current-upstream branch. Use [the reviewed inventory](https://github.com/u2giants/popdam3/issues/2193#issuecomment-8125842913). Validate in each program’s own runner. Windows may be prepared on top of the shared reader locally. Reconcile against main after the bridge lands so its final pull request changes just Windows. This step passes when both agents build and the suites verify malformed values, valid values, defaults and preserved startup behavior.
3. Update [Configuration Reference](https://github.com/u2giants/popdam3/blob/main/docs/configuration.md), including the worker's daytime and night limits. Put each app inventory, defaults, bounds and exceptions in its section. Add guide-comparison tests and prove they identify a missing setting. Mark test results and remaining live proof in both the plan and issue.
4. Take a turn on [2053](https://github.com/u2giants/popdam3/issues/2053) before each merge, with the observed rollback versions. Before the worker merge, refresh [PopDAM Diagnostics](https://dam.designflow.app/settings?tab=diagnostics) and make sure no long or paid job runs and no pending job makes that restart unsafe. Allow a single merge at a time. For the bridge, coordinate the package version with the release owner on #2053 and reserve the incidental Windows release turn as well. The Windows integration then gets a separate turn. This step passes when CI is green and each authorized release serves the merged revision.
5. Collect all three startup messages with settings values removed and verify each service is healthy on the merged revision. Check both agents’ newest heartbeats after the bridge/shared release. Post the receipts on [2193](https://github.com/u2giants/popdam3/issues/2193), update the plan and report to the coordinator. This step passes with all section 13 boxes evidenced, including live proof.

## 7. Constraints

Keep production settings values outside the scope. Preserve bridge self-update under [the standing decision](https://github.com/u2giants/popdam3/blob/main/docs/decisions/2026-06-09-bridge-self-updater-do-not-modify.md). Keep Windows tool lookup order and the runtime Indra environment writes. Use the [repository routing and gates](https://github.com/u2giants/popdam3/blob/main/AGENTS.md). A refusal stays in force. Use one program’s behavior change per pull request, and prefer redacted evidence that reports the status and revision.

## 8. Access and environment

GitHub worked under `u2giants`. The read-only Railway status call selected the PopDAM production worker and reported Online. Use the existing Railway project token named `RAILWAY_TOKEN_popdam_production` in the `Railway API` item of the `vibe_coding` vault through protected injection, keeping the token out of arguments and output. PopDAM’s signed-in Settings page worked for job statuses and agent heartbeats. Windows has a Recent Agent Logs view. The bridge startup log route remains to be verified at release.

## 9. Risks and resume check

Both draft branches are preserved and use the current upstream checked December 27, 2026. Review branch and release state afresh before editing or merging. Wide ranges still reject some formerly accepted values, so standby for the first startup report and keep the prior version available. Release to production only through each program’s normal route. The coordinator closes #2193 when all evidence is confirmed.
