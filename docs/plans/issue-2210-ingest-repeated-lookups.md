---
summary: "Issue 2210 plan, performance review rank 14 of 17. Stop repeating lookups for every file the bridge sends. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2210, or changing what the server reads while taking in a file
---

# Plan: Stop repeating lookups for every file the bridge sends (issue 2210)

Issue: https://github.com/u2giants/popdam3/issues/2210

Handoff: [HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md](../../HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md) · Review report: [audit-2026-12-24-performance.md](../audit-2026-12-24-performance.md)

Impact rank: **14 of 17** in the performance review. Severity: **Low**. Each file sent by the bridge causes several lookups whose answers the server already has. Most of this cost goes when the scan loop is fixed.

Written December 24, 2026 by Claude from the December 24, 2026 performance review. Plan only; nothing has been changed. Code references are to `main` at `7be17764f`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Measure again | Measured | lead-only | [Production figures and decision](https://github.com/u2giants/popdam3/issues/2210#issuecomment-8313199398) |
| 2 | Read two flags, and use the picture already loaded | Implemented locally | lead-only | Agent API router tests cover a fresh stop, text flags, a failed read, and a picture saved during intake. |
| 3 | Remember licensing answers for a minute | Implemented locally | helper-ok | Licensing tests cover repeat reads, divisions, failures, expiry, eviction, independent copies, and batch maps. |

- [ ] live proof

The database snapshot covers 6.774958 days after the December 26, 2026, 6:22:57 PM EST reset. The ingest-specific existing-file lookup averaged 10,235.19 calls per day. The six complete scan days averaged 10,424 successful ingest outcomes per day. Both exceed the 5,000 cutoff. The request logs combine ingest with other agent actions, so the ingest-only average duration is unavailable.

The ingest router now calls `_shared/agent-handlers/ingest.ts`. Its stop check still rejects only a JSON boolean true, and a failed read stops intake. Existing and moved files use the picture already loaded, and store a picture error only while the picture column is null.

The licensing resolver has two application callers. Single-file intake accepts the plan's 60-second freshness window. Admin metadata rederivation uses batch maps, which bypass the ingest cache. The cache keeps up to 2,000 completed answers, discards the oldest when full, and applies the current file's folder rule to a missing item on every call. [Division governs the Licensor and Property codes](https://github.com/popcre/shared-db/blob/main/docs/business-rules/merchandise-and-product-taxonomy.md#division-changes-the-meaning). The tests include a licensed result within its division and an unlicensed result for the same style in another division.

## 1. The goal

Taking in a file asks the database only what it does not already know, so large batches of new artwork go in faster.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`), which scans the files; Windows render agents (`apps/windows-agent/`), which make pictures of them; a desktop helper (`apps/popdam-helper/`); and two Python embedding services. Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a performance review of this repository, with a plan filed for each finding. The review read the code and compared it with ten days of production database statistics and one day of server logs, read-only. Following one ingest request through the server code showed repeated reads. The database statistics showed how often they run.

## 4. Scope

**In:**

- `handleIngest` in `supabase/functions/_shared/agent-handlers/ingest.ts`, reached through the Agent API router.
- `resolveAuthoritativeLicensing` in `supabase/functions/_shared/licensing-resolution.ts`.

**NOT in this plan:**

- The number of files sent ([issue 2197](https://github.com/u2giants/popdam3/issues/2197)) and the write they cause ([issue 2207](https://github.com/u2giants/popdam3/issues/2207)).
- The speed of the item lookup itself, fixed under [issue 804](https://github.com/u2giants/popdam3/issues/804).
- The licensing rules.

## 5. Current state of the code

- For each file `handleIngest` reads the agent's whole `metadata` (about line 1138) to check two stop flags. For the bridge that is about 52 KB.
- It loads the existing record with every column (about line 1255), and later reads `thumbnail_url` for the same record again (about line 1417) when the bridge reports a picture problem, which in `primary` mode is always.
- `resolveAuthoritativeLicensing` (`licensing-resolution.ts:134`) makes up to six lookups one after another. Many files share one style number.
- The function already accepts ready-made `maps`, used by batch callers. `getCachedConfig` (`_shared/metadata-derivation.ts:49`) is the pattern for a 60-second cache.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

- About 33,000 ingests a day, about 1.8 GB a day of agent details read for two flags (estimate).
- 227,653 item lookups in ten days used 8,648 seconds. Most of that per-call cost was removed on December 24 under issue 804, so the remaining gain is mainly in round trips.
- After [issue 2197](https://github.com/u2giants/popdam3/issues/2197), daily ingests should fall by more than two thirds. This plan then matters for days with many new files.

## 7. Approaches considered and rejected

- Caching the stop flags: a stop must work at once.
- A longer cache for licensing: corrected item records should show up on the next scan.
- Handling many files in one request: a larger change to both agent and server ([issue 2108](https://github.com/u2giants/popdam3/issues/2108) writes down the messages first).

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Stop flags are read fresh for each file, but only those two values.
- Licensing answers are cached for 60 seconds by style number and division, inside one running copy of the function.
- Failures are never cached. "Not found" may be cached for the same 60 seconds.

**Open, for the implementer to decide:**

- Whether to do this at all if step 1 shows little is left after [issue 2197](https://github.com/u2giants/popdam3/issues/2197). If ingests are below 5,000 a day and new files go in without delay, close the issue with those figures.

## 9. The plan

Do this after [issue 2197](https://github.com/u2giants/popdam3/issues/2197) and [issue 2207](https://github.com/u2giants/popdam3/issues/2207). Agree the turn on `agent-api/index.ts`. Re-read the later steps before starting each one.

### Step 1. Measure again

- **Where:** server logs and database statistics
- **Change:** One week after [issue 2197](https://github.com/u2giants/popdam3/issues/2197) is live, record ingests a day, average time, and the three reads above.
- **Behavior when done:** The remaining value is known.
- **Depends on:** [issue 2197](https://github.com/u2giants/popdam3/issues/2197), [issue 2207](https://github.com/u2giants/popdam3/issues/2207)
- **You'll know it worked when:** the figures and a decision to go on or close are on this issue
- **Who:** `lead-only` — it decides whether the rest is worth doing

### Step 2. Read two flags, and use the picture already loaded

- **Where:** `handleIngest`, about lines 1138 and 1417
- **Change:** Select only `metadata->force_stop` and `metadata->scan_abort`. Keep the rule that only a true value stops, and that a failed read stops the request with an error. For the picture check use the loaded record. If the picture is empty there, write the error only where the picture is still empty, so a picture saved a moment ago is not marked as failed.
- **Behavior when done:** Two small reads fewer for each file.
- **Depends on:** step 1
- **You'll know it worked when:** router tests: stop flag true refuses; a false flag and a missing flag allow; a failed read is reported; a picture saved between read and write gets no error
- **Who:** `lead-only` — the stop rule is a safety control

### Step 3. Remember licensing answers for a minute

- **Where:** `licensing-resolution.ts`
- **Change:** Wrap the lookup used by single ingests in a 60-second cache by style number and division, with a limit of a few thousand entries. Calls that pass `maps` skip it. Return a copy, so a caller cannot change the stored answer.
- **Behavior when done:** Ten files of one style number cause one set of lookups.
- **Depends on:** step 1
- **You'll know it worked when:** tests: second call sends no request; another division does; a failure is retried; an answer older than 60 seconds is asked again
- **Who:** `helper-ok` — the rule, key, time and cases are given
- **Stop and ask the lead if:** a caller relies on seeing an item change within a minute

### Adversarial cases

| Input | Hostile or odd case | Test |
|---|---|---|
| Style number from a file name | very many different ones in one scan | step 3: the entry limit holds |
| Stop flag | stored as text | step 2: only a true value stops, as today |
| Database | the licensing lookup fails | step 3: error reported, nothing cached |

## 10. Tests required

- The cases in steps 2 and 3.
- These must stay green: `licensing-resolution.test.ts`, `agent-api-db-failures.test.ts`, `metadata-derivation.test.ts`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- `->` returns JSON and `->>` returns text. The text "false" counts as true in JavaScript.
- The licensing answer sets `licensor_id` and `property_id` on the file. A wrongly shared answer would mislabel artwork. The key must include the division.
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

- [ ] Either the figures show it is no longer worth doing, or requests per ingest fell and are recorded.
- [ ] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** A corrected item is seen up to a minute later.

**Rollback:** Revert the pull request.

**Open questions:** How much is left after [issue 2197](https://github.com/u2giants/popdam3/issues/2197).

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2210 (Stop repeating lookups for every file the bridge sends).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2. Hand these to your helper, in this order, once their dependencies are met: 3.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names the place, the change and a gate for every step and says what must land first, and section 12 covers access.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and marks what was estimated or not checked, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
