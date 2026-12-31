---
summary: "Issue 2199 plan, performance review rank 3 of 17. Tag new PopSG files without walking the whole library twice. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2199, or changing how automatic PopSG tagging finds its files
---

# Plan: Tag new PopSG files without walking the whole library twice (issue 2199)

Issue: https://github.com/u2giants/popdam3/issues/2199

Handoff: [HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md](../../HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md) · Review report: [audit-2026-12-24-performance.md](../audit-2026-12-24-performance.md)

Impact rank: **3 of 17** in the performance review. Severity: **High**. One new style-guide file can cost an hour of the only background worker.

Written December 24, 2026 by Claude from the December 24, 2026 performance review. Plan only; nothing has been changed. Code references are to `main` at `7be17764f`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Record the waste in tests | ✅ done | helper-ok | On the old code a run for 3 new files among 1,000 finished ones looked at 2,006 files. Tests marked `#2199` in `popsg-ai-tag.test.ts` and `auto-tag-new.test.ts` |
| 2 | Limit automatic runs to new files | ✅ done | lead-only | Same tests: 3 files looked at; a damaged date is refused; a resumed run keeps its window. Live query plan: 15 ms a page on the date index |
| 3 | Start another pass only for a reason | ✅ done | lead-only | Same tests: a clean pass and a final refusal end after one pass; a retry makes a second |
| 4 | Prove it live | 🔄 half done | lead-only | Live December 25, 2026, 12:40 AM EST. Full pass ended 3:22 AM EST: one walk, 434 tagged, 0 failed. The December 30 short run tagged 159, skipped 994 and failed on none. Open: the first weekly full pass, due January 1, 2027 at 3:22 AM EST, and the short run that follows it. Scheduled checks run on weekdays in January and February 2027 |

- [ ] live proof

As built: the last full pass is kept in the job's `progress.full_pass` with its rule version. None is recorded before the release, so the first automatic run after it is a full one, and the short runs follow. When a full pass is due, the automatic check can queue it without a new file. Short runs require pending files. Both require an idle operation and a valid run ID. A run started by an administrator is not recorded as a full pass.

## 1. The goal

When new style-guide files arrive, only the new files are looked at, and they are tagged within minutes. Older files that were missed are still picked up, once a week.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`), which scans the files; Windows render agents (`apps/windows-agent/`), which make pictures of them; a desktop helper (`apps/popdam-helper/`); and two Python embedding services. Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a performance review of this repository, with a plan filed for each finding. The review read the code and compared it with ten days of production database statistics and one day of server logs, read-only. The worker's record of the last automatic PopSG run showed 1 file tagged, 445,903 skipped, and 61 minutes used.

## 4. Scope

**In:**

- How an automatic run of `ai-tag-popsg` chooses its files, in `apps/worker/src/handlers/popsg-ai-tag.ts`.
- What `apps/worker/src/auto-tag-new.ts` puts in the job it queues.

**NOT in this plan:**

- The tagging itself: models, prompts, batches, saved tags and provider payment rules.
- Fairness between jobs ([issue 2104](https://github.com/u2giants/popdam3/issues/2104)).
- Automatic tagging of PopDAM files ([issue 2091](https://github.com/u2giants/popdam3/issues/2091)).
- A run started by an administrator, which still covers the whole library.

## 5. Current state of the code

- `maybeQueueAutoTagging` (`apps/worker/src/auto-tag-new.ts`) checks every 5 minutes. `popsgPending` looks at files added in the last 14 days (`POPSG_LOOKBACK_MS`). If one lacks a finished record it queues `ai-tag-popsg` with `params = { automatic: true }` and no starting point. Its comment says the whole-library walk is deliberate, "so older stragglers are picked up too".
- `handlePopSGAiTag` in `apps/worker/src/handlers/popsg-ai-tag.ts` reads pages in id order through `fetchPageDefault` (about line 307). The page query has no date condition and does not leave out finished files. A second query then asks which files on the page are done.
- At the end of a pass (about line 341), if anything was tagged in the last hour, a whole new pass starts, so that failed files are tried again.
- The job runs at most 5 pages a turn, and the worker runs one job at a time.
- The index `idx_sgf_live_preview_created` on file creation date is live.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

Measured: the last run, 9:15 to 10:16 PM EST on December 23, tagged 1 file, skipped 445,903 and took 61 minutes. The library has 222,977 files that could be tagged, so the run walked it twice. Only 1,444 were added in the last 14 days, which is about 8 pages.

Over ten days the page query ran 19,710 times (556 seconds of database time) and the status query as often (113 seconds). Those runs held the worker for an estimated 8.6 hours, while other jobs waited.

There are two causes. An automatic run does not know which files caused it, and one tagged file is taken as a reason to walk everything again.

A date window alone has a gap: a file added long ago whose picture appears only now is outside it. [Issue 2164](https://github.com/u2giants/popdam3/issues/2164) will create up to 1,984 of these. The weekly full pass covers them.

## 7. Approaches considered and rejected

- Removing the second pass entirely: files that failed for a passing reason would wait for the next run.
- Only a longer pause between runs: each run would still walk everything.
- Adding "not finished" to the page query as a join: the finished rule depends on rule version, attempts and error code, which live in the worker's code. Two copies would drift apart.
- Storing the list of new ids in the job record: that record is already too large ([issue 2201](https://github.com/u2giants/popdam3/issues/2201)).

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- An automatic run looks only at files added within the same 14-day window that `popsgPending` uses. One constant, used by both.
- At most once every 7 days, an automatic run covers the whole library.
- A run started by an administrator covers the whole library.
- Another pass starts only when the last one had a failure that may be tried again.
- Paid-work safety is untouched: the same `run_id` rule, the same three-attempt limit, the same final refusal codes.

**Open, for the implementer to decide:**

- Where to keep the date of the last full pass. Suggested: in this job's own `progress`, carried forward by `freshQueuedState`. Do not add a settings row.

## 9. The plan

Agree turns with the session on [issue 2091](https://github.com/u2giants/popdam3/issues/2091), which edits `auto-tag-new.ts`. Steps 1 to 3 are one pull request. Re-read the later steps before starting each one.

### Step 1. Record the waste in tests

- **Where:** `apps/worker/src/handlers/popsg-ai-tag.test.ts`, `apps/worker/src/auto-tag-new.test.ts`
- **Change:** Use the existing injected functions (`fetchPage`, `doneStates`, `tagFile`). Build a library of 1,000 finished files and 3 new ones. Count files looked at in an automatic run. Add cases: one new file tagged and no failures; one failure that may be retried; one final refusal; an administrator's run.
- **Behavior when done:** Today's code looks at more than 2,000 files for the automatic case.
- **Depends on:** nothing
- **You'll know it worked when:** the new counting test fails on unchanged code with that number
- **Who:** `helper-ok` — inputs and expected counts are given
- **Stop and ask the lead if:** the injected functions cannot express a date window

### Step 2. Limit automatic runs to new files

- **Where:** `auto-tag-new.ts` (`maybeQueueAutoTagging`, `popsgPending`); `popsg-ai-tag.ts` (`fetchPageDefault`)
- **Change:** Put the window's start date in the queued job as `params.created_since`, computed once when the job is queued. Leave it out when no full pass has finished in 7 days. `fetchPageDefault` adds `created_at >= created_since` when present and keeps id order and the id cursor. Refuse a value that is not a date.
- **Behavior when done:** A normal automatic run reads about 8 pages. A weekly one reads everything.
- **Depends on:** step 1
- **You'll know it worked when:** the counting test passes, a damaged date is refused, and a run resumed half-way keeps the same start date
- **Who:** `lead-only` — it decides which files are tagged by paid calls

### Step 3. Start another pass only for a reason

- **Where:** the end-of-pass branch in `popsg-ai-tag.ts` (about line 341)
- **Change:** Keep a count of failures in this pass that may be tried again. Start another pass only when it is above zero, and reset it at the start of each pass. Final refusals do not count. Keep the existing one-hour limit as an upper bound.
- **Behavior when done:** A clean pass ends the run.
- **Depends on:** step 2
- **You'll know it worked when:** the clean case ends after one pass; the retry case makes a second; the refusal case does not
- **Who:** `lead-only` — a wrong rule either loops on paid calls or drops files

### Step 4. Prove it live

- **Where:** Settings, Operations page, and the database statistics
- **Change:** After deployment wait for the next automatic run. Record start and end time, files tagged and skipped, and compare with section 6. Confirm the first weekly full pass happens and is recorded.
- **Behavior when done:** Minutes instead of an hour.
- **Depends on:** step 3
- **You'll know it worked when:** both runs' figures are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A for outside input: the job reads PopDAM's own records. The cases that matter are a damaged `created_since`, a run resumed after a restart, and the window moving during a run. Each is a test in step 2.

## 10. Tests required

- The cases in steps 1 to 3.
- These must pass without being edited: `operation-progress.test.ts`, `provider-submission-recovery.test.ts` and the existing PopSG refusal tests.
- All worker tests: `npm run build --prefix apps/worker && npm test --prefix apps/worker`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- A file counts as done only when it was tagged by the current rule version (issue 1505). When the rule version changes, the next automatic run must be a full one, or older files are never redone.
- The handler runs only when its `run_id` equals the one in `AI_TAG_POPSG_RUN`. Keep that check.
- Each worker deployment interrupts running jobs. Check the Operations page before merging.
- The worker's test script sets variables in Unix style. On Windows, run it from Git Bash.
- Use a fresh worktree, a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Declare the task class with `ai-task-gates` before editing. Load the `shared-db-change` skill before any database structure work; structure changes go through `popcre/shared-db`, never a migration in this repository and never an edit under `shared-db/`.
- Merging deploys: `supabase/functions/**` deploys the edge functions, `apps/worker/**` the worker, `apps/windows-agent/**` a new Windows agent, and web changes publish the web app. The bridge agent ships only with a version bump and an update on the file server. Merge one step at a time so a problem has one cause.
- Production is read-only except through the normal deployment and the live steps named above. No silent failures, no hard-coded values, no workaround that removes a working feature.
- Only checks that stop production-data damage or secret leaks may block a merge (owner ruling, October 30, 2026). Any other new check is advisory.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or file-server paths.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run lint`, `npm run typecheck`, `npm test`. The root suite also needs `npm ci --prefix apps/windows-agent`, the `packages/path-filters` build, and `npm ci` plus `npm run pretest` in `apps/bridge-agent`; copy the exact order from `.github/workflows/ci.yml`.
- Production figures: read-only questions through the Supabase connection, project `qsllyeztdwjgirsysgai`. The statistics view `pg_stat_statements` was last reset on December 14, 2026 at 5:42 PM EST; compare per day, not totals.
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value.

## 13. Definition of done, risks and open questions

**Done when:**

- [ ] An automatic run looks at new files only, and the weekly full pass is recorded.
- [ ] No file is tagged or paid for twice.
- [ ] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** A file outside the window can wait up to a week. An administrator can start a full run at any time.

**Rollback:** Revert the pull request. The older code ignores the extra field and does a full pass, which is today's behaviour.

**Open questions:** None that block the work.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2199 (Tag new PopSG files without walking the whole library twice).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2, 3, 4. Hand these to your helper, in this order, once their dependencies are met: 1.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names the place, the change and a gate for every step and says what must land first, and section 12 covers access.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and marks what was estimated or not checked, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
