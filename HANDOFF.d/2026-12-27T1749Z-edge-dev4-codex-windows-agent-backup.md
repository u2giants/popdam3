---
issue: 2475
status: BLOCKED
owner: codex/01a2b89b
---

# Windows Render Agent backup removal

## 0. Business decisions

None. The live production action is blocked by the platform authorization requirement in section 4. The already specified issue scope does not include reinstalling the agent or changing the runtime.

## 1. Application

[PopDAM](https://dam.designflow.app) is POP Creations’ internal artwork library. Its Windows Render Agent runs as a Windows service on EDGE-ALIEN and produces image previews. The repository is [u2giants/popdam3](https://github.com/u2giants/popdam3), with `main` as the release branch.

## 2. Goal

[Issue #2475](https://github.com/u2giants/popdam3/issues/2475) calls for correcting Windows PowerShell 5.1 script loading, preserving the service restart delay and upgrade launcher, making Settings → Agents → Windows Render Agent → Send Test Job render a real image, and removing the dated previous installation after the live agent has run quietly for a few days.

## 3. Verified state on December 27, 2026

- The code already arrived in [#2480](https://github.com/u2giants/popdam3/pull/2480) and [#2494](https://github.com/u2giants/popdam3/pull/2494) under duplicate issue [#2477](https://github.com/u2giants/popdam3/issues/2477). Both merges are ancestors of `main`. The [Windows release](https://github.com/u2giants/popdam3/actions/runs/51807091463) and the [updated test handler deployment](https://github.com/u2giants/popdam3/actions/runs/51811425739) succeeded. This handoff adds no application changes and needs no release turn.
- All 13 Windows script tests passed locally, including PowerShell 5.1 parsing for all five scripts, use of the service-safe wait, and the preservation of the installed launcher on upgrade. The test handler selection checks passed in the existing CI.
- The [December 25 live render](https://github.com/u2giants/popdam3/issues/2477#issuecomment-8071093711) completed on the Windows agent with a 686×800 JPEG, HTTP 200. It was submitted through the authenticated endpoint behind Settings. A browser click was not independently verified.
- [Read-only inspection and gate result](https://github.com/u2giants/popdam3/issues/2475#issuecomment-8126615177) are recorded on #2475. The service was running 0.17.7.281 with the unchanged runtime fingerprint. The dated backup still existed, was an ordinary directory, and contained 0.17.7.264 and environment files. No environment values were opened. No Windows or Supabase release turn or maintenance lease is held.

## 4. What was tried

`ai-kb brief` returned an incomplete lookup because its input was too large. The governing issue, [knowledge map](https://github.com/u2giants/popdam3/blob/main/docs/knowledge-map.md), [Windows agent runbook](https://github.com/u2giants/popdam3/blob/main/docs/WINDOWS_AGENT_RUNBOOK.md), and existing PR and workflow receipts were read directly. The production gate refused an exact action without current-chat owner authorization. No test job was sent and no deletion was attempted after the refusal. Do not substitute another execution route for the blocked action.

## 5. Findings

The affected scripts had non-ASCII characters that Windows PowerShell 5.1 misread without the UTF-8 byte-order mark. The generated launcher used a wait that required a console. The test-job handler selected excluded artwork. The [final selection fix](https://github.com/u2giants/popdam3/pull/2494) uses recent files already proven renderable and applies path restrictions before queueing. The live install does not reference the dated backup. The [upgrade proof](https://github.com/u2giants/popdam3/issues/2184#issuecomment-8057566098) records when and why the previous install was kept.

## 6. Next steps

1. Read [#2475](https://github.com/u2giants/popdam3/issues/2475) for context in a fresh `main` worktree. Verify the running service health and the applicable production gate. A current-chat owner instruction must explicitly identify the machine, dated backup, and removal action before a delete. If a fresh browser click is needed, that live action requires its own authorization. Success is a passing gate for each action independently.
2. Before deletion, check the exact target identifier in #2475 on EDGE-ALIEN, resolve its absolute path and check that it is a normal directory beside the live install. Check the active service and running process reference only the live folder. Inventory the target without opening configuration and verify the installed agent has had the quiet period specified on the issue. Make the removal recoverable under the repository’s destructive-action rule. No installer or uninstaller may run on the live machine. Success is independent read-only evidence that the dated backup is absent, the live folder remains, and the service is running on its current version.
3. If a fresh browser proof is required, check [#2053](https://github.com/u2giants/popdam3/issues/2053) for an overlapping release first. Submit exactly one Settings test job, verify it completes and the new image loads, and record the proof without revealing artwork or filenames. The prior proof is retained in #2477. Success is a completed job and an actual image response, rather than an early success notice.
4. Post proof on #2475 for coordinator review. Close the issue only after the coordinator accepts the live evidence and backup removal. Retire this handoff after that proof is durable.

## 7. Constraints

The public repository must contain no artwork paths, credentials, or configuration values. Do not change Node, the runtime lockfile, or shared folder filters for this issue. Changes that would publish a Windows release or deploy server functions require a turn at [#2053](https://github.com/u2giants/popdam3/issues/2053). Follow the [coordinator’s release order](https://github.com/u2giants/popdam3/issues/2053#issuecomment-8126564011).

## 8. Access

`gh` was authenticated as `u2giants`. SSH alias `edge-alien` accepted the existing administrator key for read-only inspection. The browser Settings flow needs a signed-in PopDAM admin. Credentials are in the `vibe_coding` vault. No database or production configuration writes occurred.

## 9. Open risks

The backup contains saved environment files. Their values were neither displayed nor copied. On a later date, verify the latest live version and release turns anew. The prior render used the authenticated endpoint, so there is no claim the browser itself was rechecked.
