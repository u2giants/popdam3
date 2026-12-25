---
summary: PopDAM best-practices review, December 24, 2026. Eleven findings ranked by severity, the modern alternative for each, and a link to its plan
kind: proof
status: current
read-when: Raising a code standard, upgrading a runtime, or checking whether an outdated pattern is already known
---

# PopDAM best-practices review, December 24, 2026

**Verdict: the code is modern and careful in most places. The weak spots are what happens when something fails, and how upgrades reach the programs outside the website.** One finding is serious: a Settings screen that fails to load can overwrite real settings.

Each finding has its own GitHub issue holding a complete fix plan, with a copy in `docs/plans/`. Nothing has been fixed yet.

The review covers `main` at `4af2d58d9`. Three other reviews were made the same day: [security](audit-2026-12-24-security.md), [maintainability](audit-2026-12-24-maintainability.md) and [architecture](audit-2026-12-24-architecture.md). Their findings are not repeated here.

## 1. Findings, by severity

### 1. Settings can overwrite saved values when they fail to load

**High.** [Issue 2183](https://github.com/u2giants/popdam3/issues/2183), [plan](plans/issue-2183-settings-load-guard.md)

- **Today:** the screens take `data` from `useQuery` and ignore `isError`, so a failed load looks like "never set". Three real screens were tested with a failing load. Each then saved wrong values with no warning.
- **Modern alternative:** treat loading, failed and ready as separate states; allow saving only when ready; have the server refuse a save based on old values; use a shared `QueryCache` `onError` notice for the rest.

### 2. Windows agent updates leave the runtime and packages behind

**Medium.** [Issue 2184](https://github.com/u2giants/popdam3/issues/2184), [plan](plans/issue-2184-windows-agent-full-updates.md)

- **Today:** the self-updater replaces only the agent's code, yet reports the new version. It runs on Node 20, unsupported since April 30, 2026. Builds use `npm install`, so two builds can differ.
- **Modern alternative:** a fingerprint of the runtime and packages, checked before updating; `npm ci`; one version file used to test, build and ship Node 24.

### 3. The website goes blank when a screen fails

**Medium.** [Issue 2185](https://github.com/u2giants/popdam3/issues/2185), [plan](plans/issue-2185-website-error-screen.md)

- **Today:** there is no error boundary, no handling for a page file removed by a newer release, and no record of website errors.
- **Modern alternative:** error boundaries around each page and the app, one safe reload when a new release is found, and a small error report to the server logs.

### 4. The desktop helper runs on unsupported Electron 31

**Medium.** [Issue 2186](https://github.com/u2giants/popdam3/issues/2186), [plan](plans/issue-2186-supported-electron-and-node.md)

- **Today:** Electron 31 support ended January 14, 2025. The helper build and three workflows use Node 20.
- **Modern alternative:** a supported Electron version (43 to 45 today) with the sandbox on, Node 24 for builds, and a weekly check of support dates.

### 5. Network calls without a time limit

**Medium.** [Issue 2187](https://github.com/u2giants/popdam3/issues/2187), [plan](plans/issue-2187-network-time-limits.md)

- **Today:** none of the Windows agent's or helper's calls has a limit. Node was measured waiting 306 seconds for a silent server. One stuck call holds agent check-ins or every waiting upload.
- **Modern alternative:** `AbortSignal.timeout` on every ordinary call, and a "no bytes moving" limit on large transfers.

### 6. The worker and agents do not stop or crash cleanly

**Medium.** [Issue 2188](https://github.com/u2giants/popdam3/issues/2188), [plan](plans/issue-2188-clean-stop-and-crash.md)

- **Today:** a stop request is noticed only after up to 50 more batches. The worker and bridge agent continue after an uncaught exception, which Node's documentation calls unsafe.
- **Modern alternative:** an `AbortController` checked between batches, a set drain time, and log-then-restart after an uncaught exception. Logging rejected promises and continuing stays, because of the June 2026 incident.

### 7. Server-function releases can overlap or be skipped

**Medium.** [Issue 2189](https://github.com/u2giants/popdam3/issues/2189), [plan](plans/issue-2189-function-deploy-order.md)

- **Today:** no `concurrency` group, a check that looks only at the last commit, and a tool version set to `latest`. Four of the last 60 releases overlapped. None ended in the wrong order.
- **Modern alternative:** one release at a time, trust the workflow's own path filter, and a fixed tool version.

### 8. Text search can be half-broken and report healthy

**Medium.** [Issue 2190](https://github.com/u2giants/popdam3/issues/2190), [plan](plans/issue-2190-text-search-health.md)

- **Today:** the service starts even if one of its two models fails to load, and `/health` still says it is well. Five searches failed in one day for want of that model's answer; the log cannot say why.
- **Modern alternative:** refuse to start incomplete, return a reason with each failure, check the live commit after release, and alarm when typed search is down.

### 9. Server functions give unclear errors and unsearchable logs

**Medium.** [Issue 2191](https://github.com/u2giants/popdam3/issues/2191), [plan](plans/issue-2191-function-errors-and-logs.md)

- **Today:** three functions have no outer catch, bad requests answer 500 and are sent three times, 145 log lines are free text, and an old `deno.land/std` server is used.
- **Modern alternative:** one shared catch with a request id, 400 for bad requests, JSON log lines, named missing settings, and the built-in `Deno.serve`.

### 10. Nothing catches forgotten failures

**Low.** [Issue 2192](https://github.com/u2giants/popdam3/issues/2192), [plan](plans/issue-2192-async-lint.md)

- **Today:** lint does not use types. Four copy buttons say "copied" even when the copy failed, and a failed download can be saved as an installer.
- **Modern alternative:** five type-aware `typescript-eslint` rules, as warnings, and honest messages in those places.

### 11. Worker and agent settings are barely checked

**Low.** [Issue 2193](https://github.com/u2giants/popdam3/issues/2193), [plan](plans/issue-2193-validated-settings.md)

- **Today:** `"10abc"`, zero and negative numbers are accepted, and settings are read in many files.
- **Modern alternative:** one strict number reader with allowed ranges, all settings in `config.ts`, and a test that keeps the guide true.

## 2. Areas asked about

| Area | Judgment |
|---|---|
| Outdated or deprecated parts | Electron 31, Node 20 and the old Deno server. Deprecated language features are rare: three uses. |
| Error handling | Good for saves: all 99 `useMutation` calls handle errors. Weak for loads: about 95 of 142 `useQuery` calls never read the error. |
| Type safety | Already covered by issues [2055](https://github.com/u2giants/popdam3/issues/2055) and [2109](https://github.com/u2giants/popdam3/issues/2109). |
| Concurrency | Strong for paid work and thumbnail jobs. Weak when stopping (finding 6) and releasing (finding 7). |
| Configuration | Required settings are checked well. Optional ones are not (finding 11). |
| Logging | Good in the worker and agents, weak in the server functions and missing in the website. |

## 3. What is done well

- The worker and agents write structured logs, and the live check runs every 15 minutes.
- Paid requests are protected against being sent twice.
- The helper's window keeps its web page apart from the computer (`contextIsolation`, a content policy and a small typed bridge).
- The bridge agent already limits its calls to 30 seconds.
- Saving import rules already refuses an outdated copy. It is the pattern for finding 1.
- Past incidents are written down with their reasons.

## 4. How it was checked, and limits

- **Run:** the three Settings screens and the blank page, in tests with stand-in failures; the 306-second wait; the type-aware lint rules; current lint (0 errors, 378 warnings).
- **Read live, read-only:** one day of function logs, the worker's logs and settings, 60 release runs, and which agents are active.
- **From reading only:** a job cut off by a release, two workers sharing a job, and an agent failing because a package is missing. Each plan says so.
- **Not run:** the full test suites, since no product code changed.
- Counts of loads, settings and log lines come from text searches and are a guide.
- Support dates are from endoflife.date, read December 24, 2026.
