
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

- [Worker #2680](https://github.com/u2giants/popdam3/pull/2680) is ready with the startup validation and its guide row comparison. All 1,373 final local tests passed. The built entry point reported malformed settings by name and omitted their fixture values.
- [Bridge #2681](https://github.com/u2giants/popdam3/pull/2681) and [Windows #2696](https://github.com/u2giants/popdam3/pull/2696) are ready in draft form. Both builds and 23 focused settings and guide tests per agent passed. Each built entry point named malformed fixture settings and omitted their values. The Windows draft is based on the bridge draft and its pull request diff changes only Windows and its own guide section.
- The helper finished all integration and guide work. The [agent read inventory](https://github.com/u2giants/popdam3/issues/2193#issuecomment-8125842913) explains moves and intentional exceptions. The [future release request](https://github.com/u2giants/popdam3/issues/2053#issuecomment-8125937698) asks for a combined bridge and Windows turn after #2039. No release turn is held.

## 4. Attempts that did not work

- Native Codex rejected the required lower-tier helper with `agent thread limit reached`. After issue 2192 released its helper slot, the prescribed Luna helper launched and finished the integrations and guide tests.
- The Supabase plugin denied project lookup. PopDAM’s authenticated UI gave an authorized read of its own job statuses. In Settings, Diagnostics, the `BULK_OPERATIONS` display contained 26 recognized job statuses, with zero running or queued in the baseline. Recheck at release time.
- The broad knowledge lookup exceeded its limit. A scoped direct lookup of the worker and bridge configuration matched primary sources. Raw Node did not map a production-style `.js` import to the TypeScript file. The repository’s `tsx` runner passed. The bridge full suite on Windows passed 334 of 352. The failures occur in existing POSIX path and Linux signal cases while the new reader is unused. Use Linux CI for the full bridge test gate.

## 5. Findings and compatibility decisions

- [Agent-container release](https://github.com/u2giants/popdam3/blob/main/.github/workflows/publish-bridge-agent.yml) and [Windows release](https://github.com/u2giants/popdam3/blob/main/.github/workflows/publish-windows-agent.yml) both watch the shared agent package. The bridge draft needs both release turns even though the startup change is in one agent.
- [Closed issue 2111](https://github.com/u2giants/popdam3/issues/2111) removed several-database mode. Keep the explicit `TENANTS` refusal and [the established shutdown, recovery and retry order](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2188-clean-stop-and-crash.md).
- [Worker provider settings](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/zai-coding.ts) use the database setting ahead of the environment fallback. Keep a saved blank value at the default of six and zero as disabled. A regression test sets the retired `ZAI_CODING_ONLY` flag after import, so preserve its read timing with a configuration getter and retain the single warning. [Rich PDF cooldown](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/rich-pdf.ts) already falls back to 24 hours and accepts fractional durations. Preserve that behavior.
- Implemented worker bounds: polling 1–300000 ms, day jobs 1–4, night jobs 1–20 with day as fallback, AI concurrency 1–200, AI batch size 1–1000, Rich PDF Meta batch size 1–1000 and regular batch 1–10000, Meta contributor concurrency 1–32, and environment Z.ai concurrency 0–32. Only the day and night job ceilings come from the owner ruling. Report a live discrepancy before changing any value.

## 6. Exact next steps

1. Verify the final [worker #2680](https://github.com/u2giants/popdam3/pull/2680) CI and rerun the release task gate. Take the worker turn on [2053](https://github.com/u2giants/popdam3/issues/2053) with the rollback revision. Refresh [PopDAM Diagnostics](https://dam.designflow.app/settings?tab=diagnostics) and check the job queue immediately before merge. The last verified worker revision before this release was [75f985ef3](https://github.com/u2giants/popdam3/commit/75f985ef324c188f22bcb87c7714c78036a89c37). Pass when Railway runs the exact merge and reports settings valid and polling started. Record the redacted startup message and give the turn back.
2. Ask the active bridge release owner on [2053](https://github.com/u2giants/popdam3/issues/2053) for the version and turn after #2039. Add the agreed bridge version to [#2681](https://github.com/u2giants/popdam3/pull/2681). The shared package triggers both agent releases, so coordinate both turns together. Pass when the bridge runs the exact merge and both agents have checked in on the expected new versions. Record bridge startup evidence and release both turns.
3. After the bridge lands, retarget [Windows #2696](https://github.com/u2giants/popdam3/pull/2696) to main. Integrate current main and verify its file list contains only Windows and its guide section. Take a separate Windows turn. Pass when the Windows agent has installed the exact merge, its settings-valid line is visible, and its heartbeat is healthy.
4. Post all three startup receipts on [2193](https://github.com/u2giants/popdam3/issues/2193) with setting values removed. Update [the plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2193-validated-settings.md) and issue STATUS together. Pass when every section 13 requirement has evidence. Report to the coordinator for issue closure.

## 7. Constraints

Keep production settings values outside the scope. Preserve bridge self-update under [the standing decision](https://github.com/u2giants/popdam3/blob/main/docs/decisions/2026-06-09-bridge-self-updater-do-not-modify.md). Keep Windows tool lookup order and the runtime Indra environment writes. Use the [repository routing and gates](https://github.com/u2giants/popdam3/blob/main/AGENTS.md). A refusal stays in force. Use one program’s behavior change per pull request, and prefer redacted evidence that reports the status and revision.

## 8. Access and environment

GitHub worked under `u2giants`. The read-only Railway status call selected the PopDAM production worker and reported Online. Use the existing Railway project token named `RAILWAY_TOKEN_popdam_production` in the `Railway API` item of the `vibe_coding` vault through protected injection, keeping the token out of arguments and output. PopDAM’s signed-in Settings page worked for job statuses and agent heartbeats. Windows has a Recent Agent Logs view. The NAS read-only tool successfully opened the main bridge container log. Retrieve only the startup diagnostic and build status, with configuration values removed.

## 9. Risks and resume check

All three application branches are preserved and use the current upstream checked December 27, 2026. Review branch and release state afresh before editing or merging. Wide ranges still reject some formerly accepted values, so standby for the first startup report and keep the prior version available. Release to production only through each program’s normal route. The coordinator closes #2193 when all evidence is confirmed.
