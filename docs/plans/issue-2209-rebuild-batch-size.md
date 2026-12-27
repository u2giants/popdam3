---
summary: "Issue 2209 plan, performance review rank 13 of 17. Use larger batches in the nightly Style Group rebuild. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2209, or changing the Style Group rebuild batch settings
---

# Plan: Use larger batches in the nightly Style Group rebuild (issue 2209)

Issue: https://github.com/u2giants/popdam3/issues/2209

Handoff: [HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md](../../HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md) · Review report: [audit-2026-12-24-performance.md](../audit-2026-12-24-performance.md)

Impact rank: **13 of 17** in the performance review. Severity: **Low**. The nightly rebuild pays the same fixed cost several hundred times a night to check files that did not change.

Written December 24, 2026 by Claude from the December 24, 2026 performance review. Plan only; nothing has been changed. Code references are to `main` at `7be17764f`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Find out why it is 200 | ✅ done: no reason recorded | helper-ok | [finding](https://github.com/u2giants/popdam3/issues/2209#issuecomment-8051366235) |
| 2 | Set 500 and watch one night | ✅ done: two nights, 500 rejected | lead-only | [night 1](https://github.com/u2giants/popdam3/issues/2209#issuecomment-8059526144), [night 2](https://github.com/u2giants/popdam3/issues/2209#issuecomment-8087274266) |
| 3 | Try 1,000, then record the value | ✅ done: 1,000 ruled out, back at 200, noted in [configuration.md](../configuration.md) | lead-only | [decision](https://github.com/u2giants/popdam3/issues/2209#issuecomment-8087329088) |

- [ ] live proof: the December 27, 2026, 1:00 AM EST rebuild at 200, compared with December 23 and 24 ([measured](https://github.com/u2giants/popdam3/issues/2209#issuecomment-8114533800): 594 s against 1,692 s and 1,924 s), and one weekly full rebuild, due December 29 or 30 ([instructions](https://github.com/u2giants/popdam3/issues/2209#issuecomment-8126151795))

## 1. The goal

The nightly Style Group rebuild gives the same result with less database work and finishes a few minutes sooner.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`), which scans the files; Windows render agents (`apps/windows-agent/`), which make pictures of them; a desktop helper (`apps/popdam-helper/`); and two Python embedding services. Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a performance review of this repository, with a plan filed for each finding. The review read the code and compared it with ten days of production database statistics and one day of server logs, read-only. The rebuild's database function was among the largest users of database time in ten days of statistics.

## 4. Scope

**In:**

- The live setting `REBUILD_ASSET_BATCH_SIZE`.
- A note in the guide saying why the value was chosen.

**NOT in this plan:**

- The rebuild rules, its saved place, and the weekly full run.
- The function `rebuild_style_groups_batch`, owned by `popcre/shared-db`.

## 5. Current state of the code

- `apps/worker/src/handlers/style-groups.ts:318-338` reads the setting. The live value is 200, set on September 11. The code's own default is 100 and the function's is 500.
- The function sets its own time limit of 120 seconds. In PostgreSQL that setting may not extend the limit of the call already running, so the limit of the role that calls it can still apply. Treat it as unproven.
- Nothing for this plan is started.

## 6. Findings and root cause

- 2,822 calls in ten days, 1,384 ms each on average.
- The run at 1:00 AM EST on December 24 checked 98,128 files, changed none, and took 1,924 seconds.
- The database's plan shows why size matters: choosing a batch of 200 touches 36,323 pages of memory and a batch of 1,000 touches 35,883. The cost of choosing is fixed, so five times fewer batches cost about five times less choosing.
- Expected gain: an estimated 1 to 5 minutes and about 14 million page reads a night. The rest of the time is real work on each file and does not shrink.
- Why 200 was chosen is not recorded. It may have been a time-limit problem.

## 7. Approaches considered and rejected

- Rewriting the selection in the function: possible under [issue 804](https://github.com/u2giants/popdam3/issues/804), but a setting gets most of the gain.
- Going straight to 1,000: if 200 was chosen because of time limits, a careful step shows it without a failed night.
- Running less often than nightly: new files would wait longer for their group.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- 500 first, one night watched, then 1,000 only if the slowest batch stays under a quarter of the time limit in force.
- Change the setting, not the code default.

**Open, for the implementer to decide:**

- Whether to stop at 500. Decide from step 2's figures.

## 9. The plan

No code release is needed. Re-read the later steps before starting each one.

### Step 1. Find out why it is 200

- **Where:** `git log -S REBUILD_ASSET_BATCH_SIZE`, issues from around September 11, and the settings history
- **Change:** Look for the reason. Also find the time limit that really applies to this call: compare the caller's role setting with any past failures of the function in the logs.
- **Behavior when done:** The risk of a larger batch is known.
- **Depends on:** nothing
- **You'll know it worked when:** the reason, or a statement of where was searched, and the time limit are on this issue
- **Who:** `helper-ok` — the searches are named
- **Stop and ask the lead if:** the reason is a failure that a larger batch would bring back

### Step 2. Set 500 and watch one night

- **Where:** the setting, through the normal administrator settings route
- **Change:** Record last night's duration, calls, average and slowest batch. Change the value to 500 in the daytime. Compare the next nightly run.
- **Behavior when done:** Same groups, fewer calls.
- **Depends on:** step 1
- **You'll know it worked when:** both nights' figures are on this issue, the run completed, and its counts of created, assigned and ungrouped are normal
- **Who:** `lead-only` — it changes a live setting for a nightly job

### Step 3. Try 1,000, then record the value

- **Where:** the same setting; the batch-settings note in `docs/WORKER_LOGIC.md` or the guide that lists worker settings
- **Change:** If the slowest batch at 500 allows it, repeat at 1,000. Keep the better value. Write down the value, the date and the reason.
- **Behavior when done:** The next person knows why.
- **Depends on:** step 2
- **You'll know it worked when:** a third set of figures, or the reason for stopping at 500, is on this issue, and the note is merged
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A: no outside input. The setting is read as a positive number, and a bad value falls back to the default.

## 10. Tests required

- N/A for new code. If step 1 shows the setting is unprotected against 0 or text, the existing check at `style-groups.ts:331-335` covers it; add a test only if that check is changed.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- The nightly run and the weekly full run use the same setting. Watch the first weekly run too.
- A batch that hits the time limit loses its work and is tried again. Repeated failure is worse than a small batch.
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

- [ ] The value, its reason and three nights' figures are recorded, and one weekly full run has completed with it.
- [ ] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** A batch could hit a time limit on a day with many changes. The worker then reports a failed run.

**Rollback:** Set the value back to 200.

**Open questions:** Why 200 was chosen.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2209 (Use larger batches in the nightly Style Group rebuild).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2, 3. Hand these to your helper, in this order, once their dependencies are met: 1.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names the place, the change and a gate for every step and says what must land first, and section 12 covers access.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and marks what was estimated or not checked, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
