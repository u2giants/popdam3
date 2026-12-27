---
summary: PopDAM issue 2191 refresh and remaining release and live checks.
kind: handoff
status: blocked
read-when: Resuming PopDAM issue 2191 after the December 27 pull-request refresh.
issue: 2191
owner: codex/2191
---

# PopDAM #2191 pull-request refresh and release handoff

## 0. Business decisions only the owner can make

None. The coordinator already raised its question B about the live release and one test request. Albert asked for GLM's view. The coordinator owns that follow-up. The earlier platform refusals remain in force until the required authorization exists.

## 1. What this application is

[PopDAM](https://dam.designflow.app) is POP Creations' library of product artwork and documents. The website and two installed agents (bridge and Windows) call 13 Supabase functions from [PopDAM's GitHub repository](https://github.com/u2giants/popdam3). A merge that changes the functions releases them together.

## 2. Goal

[Issue 2191](https://github.com/u2giants/popdam3/issues/2191) calls for readable errors, an end to retries of wrong requests, named missing settings and searchable logs. This session resumed [task 2 in the coordinator handoff](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1550Z-al8960ofc-claude-close-nested-best-practices.md) and completed its two independent refreshes.

## 3. Current state

The shared error handler and built-in request server were already live through [#2572](https://github.com/u2giants/popdam3/pull/2572) and [#2592](https://github.com/u2giants/popdam3/pull/2592). The other two changes are pushed and GitHub reported both mergeable. All applicable checks passed, including the [#2594 CI run](https://github.com/u2giants/popdam3/actions/runs/52142038187) and [#2595 CI run](https://github.com/u2giants/popdam3/actions/runs/52142036633):

- [#2594](https://github.com/u2giants/popdam3/pull/2594), at [fda62d047](https://github.com/u2giants/popdam3/commit/fda62d0476744f406d5faa69e4dc6cfeb74d16fe), is the settings and logging change. It includes the sign-in service's handling of upstream outages, the current ColdLion failure handling and the current shared app access read. No required setting remains expressed as `Deno.env.get(...)!`.
- [#2595](https://github.com/u2giants/popdam3/pull/2595), at [d1bceae34](https://github.com/u2giants/popdam3/commit/d1bceae34e7aa468256e4ee2da2d1cec40771b0f), follows #2594. Current agent routes and their arguments match `main`. Invalid `after_id` values are typed as request errors. Authentication still runs before any administrator-only error details are returned.

Local Deno checks passed for all 13 function entry points at both heads. Function formatting passed in CI on both heads. Both export tests passed on both heads. All 204 targeted Vitest tests passed on #2595, including both unmodified agent contract suites. The [2053 edit turn was released](https://github.com/u2giants/popdam3/issues/2053#issuecomment-8125726330). Neither change was merged, deployed or tested against production in this session.

## 4. What did not work

The first local attempt to run the Vitest suite while the dependency installation was in progress could not load the Windows SWC native binding. After installation, the narrow run passed. The full local function run was missing the bridge-agent package and build setup. The normal CI workflows include that setup. See the two PRs for CI results. The historical production refusals are documented in [the previous handoff](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1539Z-al8960ofc-claude-2191-function-errors-and-logs.md#4-what-did-not-work). They were never retried. The required plain GitHub merge command for the documentation pull request reported that a merge strategy was required for noninteractive use. The documentation pull request remains open.

## 5. Findings

The older validation branch and `main` both changed indentation around the agent route switch. A text merge appeared to preserve all route names but dropped two new arguments. The published refresh preserves those arguments: the caller's agent type in the TIFF job claim and the `inside_pages` flag in the Style Guide PDF text claim. The shared app access lookup and the sign-in outage fallback also remain the current `main` versions.

## 6. Exact next steps

1. Check the exact heads and latest `main` on both existing PRs. Refresh only if `main` moved again. The two agent contract tests and the normal checks must pass without changing the contract tests.
2. With the coordinator's confirmation of the platform-required authorization from Albert, take the release turn on [#2053](https://github.com/u2giants/popdam3/issues/2053), record the rollback version and release #2594 first. Verify the release workflow and that both agents checked in after release. Post proof and return the turn.
3. Take a new release turn for #2595. Repeat the agent and workflow checks. Verify the export regression from [#2598](https://github.com/u2giants/popdam3/issues/2598) and send the closure evidence to the coordinator.
4. Under the same authorization, send one request with a malformed JSON shape, verify a 400 response and find its request reference in the log. Unknown agent actions return 404 under the existing contract. Follow the [prior handoff's proof steps](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1539Z-al8960ofc-claude-2191-function-errors-and-logs.md#6-exact-next-steps) for search, sign-in, check-out and agents. Record only sanitized evidence on #2191.
5. Coordinate the outstanding large-function log changes after [#2057](https://github.com/u2giants/popdam3/issues/2057) completes. Verify the remaining applicable logs are structured, then update the [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2191-function-errors-and-logs.md#13-definition-of-done-risks-and-open-questions) and hand the evidence to the coordinator to close.

## 7. Constraints

Use each existing PR in order and only one server-function release at a time. Coordinate edits and releases on #2053. The repository is public, so publish only sanitized evidence. Keep application access decisions and existing agent request contracts intact. Do not retry a refused action via a different route. Follow [the coordinator handoff's constraints](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1550Z-al8960ofc-claude-close-nested-best-practices.md#7-constraints-and-gotchas).

## 8. Access and environment

GitHub CLI was authenticated for branch pushes and issue posts. The normal [deployment workflow](https://github.com/u2giants/popdam3/blob/main/.github/workflows/deploy-supabase.yml) releases functions. Use the Supabase connector for read-only logs and check-in timestamps. Credentials live in the 1Password `vibe_coding` vault. This session encountered no credential values and made no database changes.

## 9. Open questions and risks

The release and wrong-request proof remain blocked on the platform authorization already raised by the coordinator. The large-function log work waits for #2057. The merge order matters because #2595 includes the refreshed #2594. No new permanent policy was decided.
