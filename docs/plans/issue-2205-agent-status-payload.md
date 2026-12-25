---
summary: "Issue 2205 plan, performance review rank 9 of 17. Fetch only the agent details the page header shows. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2205, or changing the agent status shown across the app
---

# Plan: Fetch only the agent details the page header shows (issue 2205)

Issue: https://github.com/u2giants/popdam3/issues/2205

Handoff: [HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md](../../HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md) · Review report: [audit-2026-12-24-performance.md](../audit-2026-12-24-performance.md)

Impact rank: **9 of 17** in the performance review. Severity: **Medium**. Every open administrator tab downloads each agent's full history about four times a minute, on every page.

Written December 24, 2026 by Claude from the December 24, 2026 performance review. Plan only; nothing has been changed. Code references are to `main` at `7be17764f`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Record what the hook returns | ✅ done | helper-ok | `src/hooks/useAgentStatus.test.tsx`: 14 tests passed on the unchanged code |
| 2 | Ask for the named parts only | ✅ done | lead-only | Read-only production check, December 24, 2026: 55,950 characters became 1,719, every part equal to the old answer, stop flags still true/false values, `counter_history->-1` accepted |
| 3 | Check it in the real app | ✅ done | lead-only | December 24, 2026, live version `7875809a1` (contains `fcd88ce64`): 44 header requests of 1,715 to 1,719 bytes. Stop and Resume pictures in `docs/verification/issue-2205-agent-status/` |

- [x] live proof

## 1. The goal

The small "agents online" sign in the page header costs almost nothing. It still turns to offline within a few minutes of an agent stopping, and still explains why a scan cannot start.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`), which scans the files; Windows render agents (`apps/windows-agent/`), which make pictures of them; a desktop helper (`apps/popdam-helper/`); and two Python embedding services. Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a performance review of this repository, with a plan filed for each finding. The review read the code and compared it with ten days of production database statistics and one day of server logs, read-only. Reading the agents' status table was among the most frequent database questions, and each answer was about 62 KB for a sign with a few words.

## 4. Scope

**In:**

- `fetchAgentStatus` and `useAgentStatus` in `src/hooks/useAgentStatus.ts`.

**NOT in this plan:**

- What agents send in a heartbeat, and where history is stored.
- The agent pages in Settings, which show the full history through another request.

## 5. Current state of the code

- `fetchAgentStatus` (`src/hooks/useAgentStatus.ts:98`) reads every agent with its whole `metadata`.
- From it the hook uses only `last_error`, `last_counters`, `force_stop`, `scan_abort`, and the last item of `counter_history`.
- The answer never goes old by itself, but is fetched again on any change to the table (live updates) and every 60 seconds. The timer is there because a stopped agent makes no changes.
- It is mounted in `AppHeader.tsx` (about line 464) on every page for administrators, and in `Index.tsx`, `OlderCopiesSection.tsx` and `PopSGSettingsPage.tsx`. They share one answer.
- There is no direct test.
- Merged as pull request 2235 and live since December 24, 2026 (see STATUS). The lines above describe the code before it.

## 6. Findings and root cause

Measured: the bridge's details are 52.6 KB and the Windows agent's 9.2 KB. Most of it is `counter_history` (36.6 KB) and `log_tail`. The table changes about 3.7 times a minute because each heartbeat updates it. The question was asked about 34,800 times in ten days, up to about 2.1 GB in total, or an estimated 14 MB an hour for each open administrator tab before compression.

The cause is asking for a whole JSON value to read five small parts of it.

## 7. Approaches considered and rejected

- Turning off live updates: the sign would be up to a minute late when a scan is stopped.
- A new database view: a shared database change for something the API can already do by naming the parts.
- Moving history out of the row: useful, but it changes agents, server and screens.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Ask only for the named parts.
- Keep live updates, the 60-second refresh and the two-minute offline rule.
- The value returned by the hook does not change.

**Open, for the implementer to decide:**

- How to get the last history item. The API accepts `metadata->counter_history->-1` in current versions; confirm on the live project. If refused, use `last_counters` alone and take "last activity" from a small field already in the row.

## 9. The plan

One pull request. Re-read the later steps before starting each one.

### Step 1. Record what the hook returns

- **Where:** a new `src/hooks/useAgentStatus.test.tsx`
- **Change:** Give the hook stand-in rows and record the result for: no agents; one online; one offline by age; force stop; scan abort; counters present; counters only in history; empty details; a failed request.
- **Behavior when done:** The current behaviour is written down.
- **Depends on:** nothing
- **You'll know it worked when:** all cases pass on unchanged code
- **Who:** `helper-ok` — nine cases with inputs from the code
- **Stop and ask the lead if:** a case gives a result that looks wrong

### Step 2. Ask for the named parts only

- **Where:** `src/hooks/useAgentStatus.ts:98-140`
- **Change:** First run the proposed request read-only against production and confirm the shape. Then replace `metadata` in the select with the five named parts, each with a short alias, and read those. Keep the text-or-boolean rule for the two stop flags exact: only a true value counts.
- **Behavior when done:** The answer shrinks from about 62 KB to under 2 KB.
- **Depends on:** step 1
- **You'll know it worked when:** the step 1 cases pass with the new row shape, and the real answer's size is recorded
- **Who:** `lead-only` — a wrong reading of a stop flag would show that scanning is allowed when it is not

### Step 3. Check it in the real app

- **Where:** any page as an administrator, after deployment
- **Change:** Record the request size. Press Stop scan and Resume in Settings and watch the header and the Library's Sync button. Do not stop an agent to test the offline sign; use the step 1 case.
- **Behavior when done:** Same signs, small requests.
- **Depends on:** step 2
- **You'll know it worked when:** request size and two screenshots are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| Input | Hostile or odd case | Test |
|---|---|---|
| Agent details | empty, or a part missing | step 1: empty details |
| Stop flag | stored as the text "true" or "false" | step 2: extra case, same result as today |
| Counters | not an object | step 1: treated as none |

## 10. Tests required

- The cases in step 1.
- These must stay green: `OlderCopiesSection.test.tsx` and the header tests.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Naming parts with `->` returns JSON and `->>` returns text. `"false"` as text is a true value in JavaScript. Use `->` for the flags.
- Each mount uses its own live-update channel name on purpose. Keep it.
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

- [x] The header's request is under 5 KB and every sign behaves as recorded in step 1.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A new part of the details needed later must be added to the list by hand.

**Rollback:** Revert the pull request.

**Open questions:** Whether the API version in use accepts `->-1`. Step 2 checks first.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2205 (Fetch only the agent details the page header shows).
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
