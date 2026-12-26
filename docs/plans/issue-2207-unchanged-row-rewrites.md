---
summary: "Issue 2207 plan, performance review rank 11 of 17. Stop rewriting unchanged file records because a number is compared with text. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2207, or changing how file identity numbers are saved
---

# Plan: Stop rewriting unchanged file records because a number is compared with text (issue 2207)

Issue: https://github.com/u2giants/popdam3/issues/2207

Handoff: [HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md](../../HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md) · Review report: [audit-2026-12-24-performance.md](../audit-2026-12-24-performance.md)

Impact rank: **11 of 17** in the performance review. Severity: **Medium**. About 26,000 file records a day are rewritten although nothing about the file changed.

Written December 24, 2026 by Claude from the December 24, 2026 performance review. Plan only; nothing has been changed. Code references are to `main` at `7be17764f`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Compare the identity number as text | ✅ done | helper-ok | [#2339](https://github.com/u2giants/popdam3/pull/2339), live December 24, 2026, 11:42 PM EST |
| 2 | Measure | ✅ done | lead-only | [0 such updates in one day and ten scans](https://github.com/u2giants/popdam3/issues/2207#issuecomment-8084965844), December 25, 2026, 11:52 PM EST |

- [x] live proof

## 1. The goal

A file that has not changed causes no write to the file table, as the code already intends.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`), which scans the files; Windows render agents (`apps/windows-agent/`), which make pictures of them; a desktop helper (`apps/popdam-helper/`); and two Python embedding services. Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a performance review of this repository, with a plan filed for each finding. The review read the code and compared it with ten days of production database statistics and one day of server logs, read-only. The database's statistics showed that about 94% of updates to the file table changed only the "last seen" time and the file's identity number, and the number was the same.

## 4. Scope

**In:**

- How `handleIngest` compares `nas_ino` in its two update paths, in `supabase/functions/agent-api/index.ts`.
- A test for it.

**NOT in this plan:**

- Why the same files are sent on every scan ([issue 2197](https://github.com/u2giants/popdam3/issues/2197)). That removes most of the traffic; this removes the write whenever a file is sent for any reason.
- The general comparison in `_shared/changed-fields.js`.

## 5. Current state of the code

- `handleIngest` turns the identity number into text (`agent-api/index.ts:1216`), because a file server's number can be larger than JavaScript can hold exactly.
- The column is a whole number in the database, and the API returns it as a number.
- Both the move path (`:1377`) and the same-path update (`:1472`) call `changedFields`, which compares with `===` after a small clean-up (`_shared/changed-fields.js`). Text and number are never equal.
- The comment above line 1472 says an unchanged file must write nothing, because rewriting swells the table (popcre/shared-db issue 5747).
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

- Run on the real function: `changedFields({ nas_ino: 123456 }, { nas_ino: "123456" })` reports a change.
- In ten days, 259,025 of about 277,000 updates set only `last_seen_at` and `nas_ino`. They average 3 ms, 765 seconds in total. Each leaves a dead copy of a wide row and runs the table's triggers.

## 7. Approaches considered and rejected

- Making `changedFields` treat text and numbers as equal for every column: a real change such as a code from 7 to "07" could be missed.
- Turning the text into a number: numbers above about 9,007,199,254,740,991 would be stored wrongly.
- Removing the number from ingest: it is used to recognise moved files.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Compare as text, for this column only.
- An absent number never clears a stored one.
- `last_seen_at` moves only when something else changed, as today's comment says.

**Open, for the implementer to decide:**

- Whether to put the rule in a small named helper beside `changedFields`. Suggested: yes, because two paths need it.

## 9. The plan

One small pull request. Agree the turn on `agent-api/index.ts` with [issue 2197](https://github.com/u2giants/popdam3/issues/2197) and [issue 2210](https://github.com/u2giants/popdam3/issues/2210). Re-read the later steps before starting each one.

### Step 1. Compare the identity number as text

- **Where:** `agent-api/index.ts:1369` and `:1459` (the two places that add `nas_ino`); `_shared/changed-fields.test.ts`; a case in a router test built like `agent-api-db-failures.test.ts`
- **Change:** Add `nas_ino` to the update only when the bridge sent one and `String(existing.nas_ino ?? "")` differs from it. Tests: same number as text and number gives no update; a different number is saved; a stored empty value is filled; an absent number changes nothing; a number above 2^53 arrives at the database as the same digits.
- **Behavior when done:** Re-sending an unchanged file writes nothing.
- **Depends on:** nothing
- **You'll know it worked when:** the first case fails on unchanged code; all pass after
- **Who:** `helper-ok` — two named places and five named cases
- **Stop and ask the lead if:** the API returns the column as text for large values, or in any form other than a number

### Step 2. Measure

- **Where:** database statistics, one day after deployment
- **Change:** Record updates to the file table per day and the share that set only these two fields. Compare with section 6.
- **Behavior when done:** That share is near zero.
- **Depends on:** step 1 deployed
- **You'll know it worked when:** the before and after figures are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| Input | Hostile or odd case | Test |
|---|---|---|
| Identity number from the bridge | larger than 2^53 | step 1, digits kept |
| Identity number | letters, negative, or over 20 digits | already refused by the pattern at line 1216; add a case |
| Stored number above 2^53 | the API rounds it when reading | it compares as different and is written again: harmless, note it in the test |

## 10. Tests required

- The cases in step 1.
- These must stay green: `changed-fields.test.ts`, `file-identity.test.ts`, `move-candidates.test.ts`, `agent-api-db-failures.test.ts`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Some code may read `last_seen_at` as "seen in the last scan". With the write gone it stops moving for unchanged files that are re-sent. Search for readers first; the present comment says this is intended.
- Merging deploys the server function at once.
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

- [x] Unchanged files cause no update, shown by the statistics.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** Very low. A wrong comparison would leave an old identity number, which the tests cover.

**Rollback:** Revert the pull request.

**Open questions:** None.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2207 (Stop rewriting unchanged file records because a number is compared with text).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2. Hand these to your helper, in this order, once their dependencies are met: 1.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names the place, the change and a gate for every step and says what must land first, and section 12 covers access.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and marks what was estimated or not checked, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
