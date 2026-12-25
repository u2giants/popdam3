---
summary: "Issue 2054 plan, maintainability review rank 2 of 10. Report database failures instead of treating them as 'nothing found'. Read its STATUS first."
kind: plan
status: done
read-when: Asking why a failed database call must be reported, or how issue 2054 was proved
---

# Plan: Report database failures instead of treating them as "nothing found" (issue 2054)

Issue: https://github.com/u2giants/popdam3/issues/2054

Handoff: [HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md](../../HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md) · Review report: [audit-2026-12-24-maintainability.md](../audit-2026-12-24-maintainability.md)

Impact rank: **2 of 10** in the maintainability review. Severity: **High**. A brief database problem can be reported as "job not found", "finished" or "switched off", so work is lost quietly.

Written December 24, 2026 by Claude from the December 24, 2026 maintainability review. The plan is finished; see STATUS. Code references are to `main` at `d09e8137`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Add the helper | ✅ done | lead-only | [#2177](https://github.com/u2giants/popdam3/pull/2177), live December 24, 2026, 6:04 PM EST |
| 2 | Fix the places that choose an outcome | ✅ done | lead-only | [#2177](https://github.com/u2giants/popdam3/pull/2177), [#2178](https://github.com/u2giants/popdam3/pull/2178), [#2239](https://github.com/u2giants/popdam3/pull/2239), live December 24, 2026, 7:26 PM EST |
| 3 | Sweep the rest, one area per pull request | ✅ done | helper-ok | [#2180](https://github.com/u2giants/popdam3/pull/2180), web [#2181](https://github.com/u2giants/popdam3/pull/2181), worker [#2182](https://github.com/u2giants/popdam3/pull/2182) and the rest of `agent-api` [#2262](https://github.com/u2giants/popdam3/pull/2262), live December 24, 2026, 9:13 PM EST |
| 4 | Keep new cases out | ✅ done | helper-ok | [#2247](https://github.com/u2giants/popdam3/pull/2247): `scripts/check-dropped-db-errors.mjs`, an advisory step in CI |
| 5 | Prove it live | ✅ done | lead-only | [Live proof](https://github.com/u2giants/popdam3/issues/2054#issuecomment-8057009970), December 24, 2026 |

- [x] live proof

## 1. The goal

When the database fails, PopDAM says so and the work is tried again. It never reports a job as missing, finished or switched off because a lookup failed.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a principal-engineer review of this repository's long-term maintainability, with a plan filed for each finding. A search found 151 database reads outside tests that keep the data and drop the error. The search is a text pattern, so treat the count as a guide. No production loss was looked for.

## 4. Scope

**In:**

- Database reads and writes in `supabase/functions/`, `apps/worker/src/` and `src/` that drop the `error` result.
- One small shared helper, and an advisory count that keeps new cases out.

**NOT in this plan:**

- The agent status record (see [Stop agent status updates from erasing settings and commands](https://github.com/u2giants/popdam3/issues/2053)).
- Moving code between files (see [Split the agent and admin services by feature](https://github.com/u2giants/popdam3/issues/2057)).
- Cleanup calls that ignore errors on purpose, such as deleting a temporary file.
- Changing how agents retry.

## 5. Current state of the code

- The Supabase client does not throw. It returns `{ data, error }`, and `const { data } = await ...` drops the error.
- Counts by file: `agent-api/index.ts` 42; `_shared/admin-handlers/agent-handlers.ts` 21; `admin-api/index.ts` 19; `helper-api/index.ts` 13; worker `ai-tagging-shared.ts` 10; `ai-sentinel-handlers.ts` 5; `AssetDetailPanel.tsx` 5; `ai-tag-bakeoff` 4; `saved-by` 3; one or two in others.
- `helper-api/index.ts:41` `isCheckinVerificationEnabled`: a failed read means check-in verification is treated as off.
- `helper-api/index.ts:209` and `:294`: a failed conflict lookup means "nobody has this file". A unique index in the database still refuses a second active check-out, so this gives a confusing error, not two owners.
- `agent-api/index.ts:2317` `handleCompleteRender`: a failed read answers "Job not found" 404, which agents treat as permanent, so a finished render can be lost.
- `agent-api/index.ts:2163` and `:2190` `handleQueueRender`: a failed read skips the path check or the duplicate check.
- `agent-api/index.ts:3391` `handleReportHygieneFindings`: a failed read starts from an empty state, so a cancelled scan can look active.
- `agent-api/index.ts:4180` `handleClaimPdfBackfillBatch`: a failed read answers "idle".
- `agent-api/index.ts:4484` `handleCompleteAiSentinelScan` and `:4555` `handleCompleteBlankThumbCleanup`: a failed next-batch read marks the whole job completed early.
- `admin-api/index.ts:2039-2064` (`snooze-ai-sentinel`, its delete and its save) and `:2077` (`reset-pdf-text-sample`): failed writes still answer `ok: true`. The neighboring `dismiss-ai-sentinel` checks its error and is the pattern to follow.
- Both services already turn a thrown error into a logged 500 at the end of their routers, so throwing is enough.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

The client library makes dropping an error the shortest thing to type, and nothing in the repository objects. Code after the read then sees "no row" and takes the branch meant for a real absence.

Most of the 151 are low risk, such as optional display details. The ones listed in section 5 choose an outcome from the missing row, so they come first.

## 7. Approaches considered and rejected

- Changing all 151 in one pull request: too large to check, and it would mix risky outcomes with harmless ones.
- Making the shared client throw everywhere: code that already checks `error` would change behavior.
- Adding retries at each place: agents and the worker already retry; they need an honest failure to act on.
- A blocking check: owner ruling of October 30, 2026 keeps checks like this advisory.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- A failed lookup is never treated as an absent row. In a request it becomes a 500. In the worker it becomes the existing retryable failure.
- A new helper `supabase/functions/_shared/db-result.ts` has two functions: `rowOrThrow(result, what)` returns the row or null and throws on `error`; `okOrThrow(result, what)` does the same for writes.
- `.single()` reports "no row" as an error. Use `.maybeSingle()` with the helper where absence is normal.
- A place where an error is truly harmless keeps ignoring it, with a one-line comment that says why.
- If the check-in verification setting cannot be read, the check-in fails with a retryable error. It does not skip verification.

**Open, for the implementer to decide:**

- Whether the worker imports a copy of the helper or uses its own existing error path. Prefer its own.

## 9. The plan

Steps 1 and 2 are the first phase and deliver most of the value. Step 3 can be a later session.

### Step 1. Add the helper

- **Where:** new `supabase/functions/_shared/db-result.ts` and its test
- **Change:** Write the two functions from section 8. The message names what was being read and the database error code, never row contents.
- **Behavior when done:** One obvious, short way to read a row safely.
- **Depends on:** nothing
- **You'll know it worked when:** `db-result` tests cover a row, no row, an error and a write error
- **Who:** `lead-only` — it sets the rule everything else follows

### Step 2. Fix the places that choose an outcome

- **Where:** every file and line in section 5 except the counts
- **Change:** Use the helper so a failed read or write stops with a 500. For the two batch jobs, a failed next-batch read must leave the stored state as it was. For render completion, an error answers 500 and only a missing job answers 404.
- **Behavior when done:** A failure is reported and repeated. Nothing is marked finished, missing or off by mistake.
- **Depends on:** step 1
- **You'll know it worked when:** one failing-read test for each listed place passes
- **Who:** `lead-only` — each one decides a production outcome

### Step 3. Sweep the rest, one area per pull request

- **Where:** the other files in the count list, largest first
- **Change:** Find reads that drop `error`. Use the helper, or in web code throw so the existing query error shows. If ignoring it is right, add the comment. Do not change what happens on success.
- **Behavior when done:** Every remaining read either reports its failure or says why it need not.
- **Depends on:** step 2
- **You'll know it worked when:** the count from step 4 falls for that file and its tests stay green
- **Who:** `helper-ok` — the edit is mechanical, one file at a time
- **Stop and ask the lead if:** the code after the read would now stop something that used to continue, or it is unclear whether an error is harmless

### Step 4. Keep new cases out

- **Where:** new `scripts/check-dropped-db-errors.mjs` with a test, run from `.github/workflows/ci.yml`
- **Change:** Use the TypeScript parser to find database calls whose `error` is dropped with no explaining comment. Compare the count per file with a stored list, and report any increase. Mark the CI step `continue-on-error: true`.
- **Behavior when done:** A new case shows up in the pull request without blocking it.
- **Depends on:** step 1; can run beside step 3
- **You'll know it worked when:** `check-dropped-db-errors` tests pass, and a sample added case is reported
- **Who:** `helper-ok` — the rule and output are fully described
- **Stop and ask the lead if:** it reports a pattern that is not a database call

### Step 5. Prove it live

- **Where:** production logs and https://dam.designflow.app
- **Change:** After deployment, complete one render, one check-out and check-in, and one hygiene scan. Read the function logs for new 500 answers for one working hour.
- **Behavior when done:** Normal work is unchanged, and any new 500 names a real database failure.
- **Depends on:** step 2 deployed
- **You'll know it worked when:** the results and log summary are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| External input | Hostile or awkward case | Required result | Test |
|---|---|---|---|
| Render completion from an agent | job lookup fails | 500, job untouched | `complete-render answers 500 when the job read fails` |
| Render completion from an agent | job does not exist | 404 | `complete-render answers 404 for an unknown job` |
| Check-in from the desktop helper | verification setting unreadable | retryable error, not completed | `check-in stops when the verification setting cannot be read` |
| Check-out from the desktop helper | conflict lookup fails | 500, no check-out made | `check-out stops when the conflict read fails` |
| Batch report from an agent | next-batch read fails | state stays running | `sentinel scan is not completed by a failed read` |
| Batch report from an agent | next-batch read fails | state stays running | `thumbnail cleanup is not completed by a failed read` |
| Hygiene report from an agent | state read fails after a cancel | 500, cancel kept | `hygiene report does not revive a cancelled scan` |
| Admin action | delete or save fails | 500, not success | `admin sentinel actions report failed writes` |

## 10. Tests required

- The tests in the table, beside the code they cover, plus the helper's own tests.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- The Windows agent does not retry a 5xx answer. Check what it does with a finished render after a 500, and confirm the stale-job reset picks the job up again.
- The bridge agent retries 5xx up to five times. A lasting failure therefore appears five times in the log.
- Installed desktop helpers are older than the server. Check that they show a 500 message rather than hang.
- Do not log row contents: this repository and its CI logs are public.
- Many empty `catch` blocks are correct cleanup of temporary files. Leave them.
- Use a fresh worktree, a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Declare the task class with `ai-task-gates` before editing. Load the `shared-db-change` skill before any database structure work; structure changes go through `popcre/shared-db`, never a migration in this repository and never an edit under `shared-db/`.
- Merging deploys: `supabase/functions/**` deploys the edge functions, `apps/worker/**` deploys the worker, and web changes publish the web app. The bridge agent ships only with a version bump. Merge one step at a time so a problem has one cause.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- Only checks that stop production-data damage or secret leaks may block a merge (owner ruling, October 30, 2026). Any other new check is advisory.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or file-server paths.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run lint`, `npm run typecheck`, `npm test`. The root suite also needs `npm ci --prefix apps/windows-agent`, the `packages/path-filters` build, and `npm ci` plus `npm run pretest` in `apps/bridge-agent`; copy the exact order from `.github/workflows/ci.yml`.
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value.

## 13. Definition of done, risks and open questions

**Done when:**

- [x] Every place in section 5 reports its failure.
- [x] The remaining count is zero, or each remaining case has a reason beside it.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A read that fails often today without anyone knowing would become visible errors. That is the goal, but watch the logs after step 2.

**Rollback:** Revert the pull request for the affected file. No stored data changes shape.

**Open questions:** How often these reads fail today. The logs do not say, because the errors are dropped.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2054 (Report database failures instead of treating them as "nothing found").
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 5. Hand these to your helper, in this order, once their dependencies are met: 3, 4.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. The dangerous places are listed with the wrong outcome each one causes today.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. It states that double check-out is already prevented by the database.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
