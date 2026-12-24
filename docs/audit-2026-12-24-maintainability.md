---
summary: PopDAM maintainability review, December 24, 2026. Score 6 of 10, with ten ranked improvements, each linked to its plan
kind: proof
status: current
read-when: Prioritizing code clean-up, or checking whether a maintainability problem is already known
---

# PopDAM maintainability review, December 24, 2026

**Score: 6 out of 10.** The code is documented, consistent and well tested in most places. The score is held down by a few very large files, server code that is never type-checked, and database errors that are dropped without a report.

Each finding has its own GitHub issue holding a complete fix plan, with a copy in `docs/plans/`. Nothing has been fixed yet.

The review covers `main` at `d09e8137`. The security review of the same day is separate: [audit-2026-12-24-security.md](audit-2026-12-24-security.md).

## Assessment by area

| Area | Score | Why |
|---|---|---|
| Organization | 5 | Apps and shared folders are clear, but two server files and one worker file hold far too much. |
| Naming and readability | 8 | Names are plain, and comments explain why, often with the incident that led to the rule. |
| Repetition | 7 | 1.8% of lines are repeated, which is low. The problem is shared rules copied by hand. |
| Complexity | 4 | 74 of 7,794 functions are over 200 lines. The largest are the ones production depends on most. |
| Error handling | 4 | Good at the edges, but 151 database reads drop their error. |
| Unused code | 7 | Little of it: 63 small items and a few files. Nothing reports it. |
| Consistency | 6 | Agents and worker use strict checks. The web app and server functions do not. |
| Tests | 6 | 387 test files, but about 38 never run, and the largest screens are barely covered. |

## Improvements, highest impact first

### 1. Stop agent status updates from erasing settings and commands

**High.** [Issue 2053](https://github.com/u2giants/popdam3/issues/2053), [plan](plans/issue-2053-agent-status-record.md)

**Where:** `supabase/functions/agent-api/index.ts:302-388`, `:598-606`, `:991-1006`; `_shared/admin-handlers/agent-handlers.ts:878-895`; `admin-api/index.ts:761-812`

**Problem:** Every writer reads the agent's whole status record, changes a few fields and writes it all back. A failed read is ignored, so the next write can erase stored settings. Two writers close together can lose a command.

**Suggested change:** One database function that changes named fields under a lock, used by every writer. First, stop on a failed read.

### 2. Report database failures instead of treating them as "nothing found"

**High.** [Issue 2054](https://github.com/u2giants/popdam3/issues/2054), [plan](plans/issue-2054-db-errors.md)

**Where:** `helper-api/index.ts:41`, `:209`, `:294`; `agent-api/index.ts:2317`, `:3391`, `:4180`, `:4484`, `:4555`; `admin-api/index.ts:2039`, `:2077`

**Problem:** 151 database reads drop the error (counted by text pattern). In the places listed, a failed lookup is then treated as "job not found", "finished" or "switched off".

**Suggested change:** A small `rowOrThrow` helper. Fix the places that choose an outcome first, then sweep file by file.

### 3. Type-check the server functions before they deploy

**Medium.** [Issue 2055](https://github.com/u2giants/popdam3/issues/2055), [plan](plans/issue-2055-edge-typecheck.md)

**Where:** `supabase/functions/**`; `.github/workflows/deploy-supabase.yml`; `apps/popdam-helper/package.json`

**Problem:** The server functions deploy without the compiler checking them. A first check gave 37 errors. None was shown to be a live fault.

**Suggested change:** Fix the 37, then add an advisory check to pull requests.

### 4. Run the tests that exist but never run

**Medium.** [Issue 2056](https://github.com/u2giants/popdam3/issues/2056), [plan](plans/issue-2056-orphan-tests.md)

**Where:** `tests/`, `scripts/test-*.py`, `scripts/*.test.mjs`, `apps/image-embed-worker/tests/`, `apps/text-embed/test_main.py`; `.github/workflows/ci.yml`

**Problem:** About 38 test files are run by no workflow. Most of those tried pass, so the value is there but unused.

**Suggested change:** Run them by pattern, and add a check that fails when a test file has no runner.

### 5. Split the agent and admin services by feature

**Medium.** [Issue 2057](https://github.com/u2giants/popdam3/issues/2057), [plan](plans/issue-2057-agent-api-split.md)

**Where:** `agent-api/index.ts` (5,359 lines): `handleHeartbeat:302`, `handleIngest:1125`, `handleCompleteStyleGuideCrawl:3510`; `admin-api/index.ts:950-1705`

**Problem:** One file answers about 70 kinds of request. Its check-in function is 714 lines long.

**Suggested change:** Move one feature per pull request into `_shared/agent-handlers/`, as was done for TIFF work.

### 6. Divide the background worker's main loop into testable parts

**Medium.** [Issue 2058](https://github.com/u2giants/popdam3/issues/2058), [plan](plans/issue-2058-worker-loop.md)

**Where:** `apps/worker/src/operation-loop.ts:900` `tick`; `apps/worker/src/operation-progress.ts:37` `mergeProgress`

**Problem:** The function that runs every background job is 766 lines. The progress function repeats one expression dozens of times and hides small but real differences.

**Suggested change:** Record today's behavior in tests, turn the counters into a table, then divide the loop into named stages.

### 7. Turn on the web app's safety checks and remove unused code

**Medium.** [Issue 2059](https://github.com/u2giants/popdam3/issues/2059), [plan](plans/issue-2059-web-safety.md)

**Where:** `tsconfig.app.json`; `eslint.config.js:23`; `src/App.css`; `src/components/settings/ai-settings/AiFeaturesTab.tsx`

**Problem:** The compiler ignores missing values in the web app only. Turning the check on gives 24 errors. There are also 63 unused items and several unused files.

**Suggested change:** Fix the 24, remove the unused items, then leave the settings on.

### 8. Break up the three largest screens

**Medium.** [Issue 2060](https://github.com/u2giants/popdam3/issues/2060), [plan](plans/issue-2060-big-screens.md)

**Where:** `src/pages/StylesPage.tsx:38`; `src/components/library/StyleGroupDetailPanel.tsx:68`; `src/components/library/LibraryTopBar.tsx:172`

**Problem:** Three components are 848 to 1,352 lines each. Two have no test that renders them.

**Suggested change:** Move one feature at a time into a hook and component, with tests first.

### 9. Keep one copy of each shared rule

**Medium.** [Issue 2061](https://github.com/u2giants/popdam3/issues/2061), [plan](plans/issue-2061-shared-rules.md)

**Where:** `packages/path-filters/index.ts`; `supabase/functions/_shared/path-filters.ts`; `apps/bridge-agent/src/scanner.ts:216`; `apps/worker/vendor/`

**Problem:** Agents and server keep separate lists of folders to ignore, and the lists disagree. Other copies match today but are kept by hand.

**Suggested change:** One data file for the rules, and generated copies with an exact comparison. No change to what is scanned.

### 10. Share the repeated logic behind the Settings job screens

**Low.** [Issue 2062](https://github.com/u2giants/popdam3/issues/2062), [plan](plans/issue-2062-settings-hooks.md)

**Where:** `src/components/settings/AiTaggingTab.tsx:21-93`; `OperationsTab.tsx:13-85`; `FileHygieneTab.tsx:108`; `TiffHygieneTab.tsx:144`

**Problem:** Two screens hold the same 70 lines. Both start a job when the check for a conflicting job fails.

**Suggested change:** Two shared hooks. If the check fails, start nothing and say so.

## What is working well

- Decisions, incidents and known oddities are written down and easy to find.
- An administrator action that nobody listed is refused to ordinary users by default.
- Paid work sent to AI providers is protected against being sent twice, and that protection is tested.
- Earlier clean-ups held: the TIFF handlers and shared agent code are good patterns to copy.

## How it was measured

- Web type check: 0 errors as configured; 24 with strict checks; 63 unused items. Lint: 0 errors, 380 warnings.
- Server functions: `deno check --no-lock */index.ts` gave 37 errors.
- Repetition was measured with `jscpd`. Function length and branch counts came from a small script written for this review, so use them to compare, not as exact figures.
- The tests that never run were tried on Windows, and the Python ones also on Linux.

## What was not checked

- No production data or logs were read. The faults in findings 1, 2 and 10 were found by reading and were not triggered.
- The full existing test suites were not run again.
- The two tests that need a database, two script tests, and the embedding-service and vision-proxy tests were not run.
- The desktop helper's type check was not measured, because its packages would not install on the review computer.
- `shared-db/` was left out: it is a copy owned by another repository.
