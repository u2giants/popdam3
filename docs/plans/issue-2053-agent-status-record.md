---
summary: "Issue 2053 plan, maintainability review rank 1 of 10. Stop agent status updates from erasing settings and commands. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2053, or changing the code its section 5 names
---

# Plan: Stop agent status updates from erasing settings and commands (issue 2053)

Issue: https://github.com/u2giants/popdam3/issues/2053

Handoff: [HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md](../../HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md) · Review report: [audit-2026-12-24-maintainability.md](../audit-2026-12-24-maintainability.md)

Impact rank: **1 of 10** in the maintainability review. Severity: **High**. One failed read during a routine check-in can wipe an agent's stored settings, and two updates close together can lose a command.

Written December 24, 2026 by Claude from the December 24, 2026 maintainability review. Written before any change; the STATUS table shows what has since shipped. Code references are to `main` at `d09e8137`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Stop on a failed read or write | ✅ live | lead-only | [#2096](https://github.com/u2giants/popdam3/pull/2096), deployed December 24, 2026, 3:05 PM EST |
| 2 | Add the shared-database function | ✅ live | lead-only | [shared-db #8204](https://github.com/popcre/shared-db/pull/8204), confirmed in production December 24, 2026, 3:22 PM EST ([proof](https://github.com/popcre/shared-db/issues/8203)) |
| 3 | Move the heartbeat to named keys | ✅ live | lead-only | [#2114](https://github.com/u2giants/popdam3/pull/2114), deployed December 24, 2026, 3:24 PM EST; both agents kept every stored key |
| 4 | Move the other writers | ✅ live | helper-ok | [#2116](https://github.com/u2giants/popdam3/pull/2116), deployed December 24, 2026, 3:34 PM EST; both agents kept every stored key |
| 5 | Prove it live | ✅ done | lead-only | December 24, 2026, 4:27 to 4:35 PM EST: [live proof](https://github.com/u2giants/popdam3/issues/2053#issuecomment-8047008628) |

- [x] live proof

## 1. The goal

When an administrator tells an agent to stop, restart or update, that instruction always arrives. An agent's stored settings and history survive a slow or briefly unavailable database.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a principal-engineer review of this repository's long-term maintainability, with a plan filed for each finding. The review read every place that writes the agent status record. The fault was found by reading the code. It was not reproduced, and no production loss was looked for.

## 4. Scope

**In:**

- The `metadata` column of `public.agent_registrations` and every writer of it in `supabase/functions/`.
- One new shared-database function that changes named keys instead of replacing the whole record.

**NOT in this plan:**

- Splitting the heartbeat function (see [Split the agent and admin services by feature](https://github.com/u2giants/popdam3/issues/2057)).
- Other discarded database errors (see [Report database failures instead of treating them as "nothing found"](https://github.com/u2giants/popdam3/issues/2054)).
- The scan, sample and cleanup requests kept in `admin_config`.
- Agent sign-in keys and pairing.

## 5. Current state of the code

- `public.agent_registrations` holds one row per agent with a free-form `metadata` JSON column and no revision number.
- `supabase/functions/agent-api/index.ts:302` `handleHeartbeat` reads `metadata` at `:320-326` and ignores the read's `error`. `:328-379` builds a complete replacement and `:381-388` writes it back.
- The same function writes the whole record twice more: `:598-606` (clears stop flags when a scan is claimed) and `:991-1006` (clears one-time commands after delivery).
- Other whole-record writers in the same file: `handleScanProgress` `:2080-2096`, `handleTriggerScan` `:2412-2419`, `handleSetScanRoots` `:2501-2513`.
- Admin writers in `supabase/functions/_shared/admin-handlers/agent-handlers.ts`: `:179-188`, `:220-228` (stop scan), `:290-296` (resume), `:342-351`, `:745-760` (update flag), `:878-895` (`handleSetAgentCommand`).
- Admin writer in `supabase/functions/admin-api/index.ts:761-812` `handleTriggerWindowsUpdate`.
- `handleSetAgentCommand` and `handleTriggerWindowsUpdate` also ignore the write's error and answer `ok: true`.
- Precedent to copy: `public.admin_config_apply_counters(p_key, p_increments, p_set)`, migration `20261008004417_admin_config_apply_counters.sql` in shared-db, called from `agent-api` near `:4115`. It changes keys under a row lock and is callable only by the service role.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

Every writer reads the whole record, changes a few keys and writes the whole record back. Two problems follow.

1. **Erasure.** If the heartbeat's read fails, `agent` is null, `metadata` becomes `{}`, and the write that follows replaces scan roots, history, health and pending command flags with a nearly empty record.
2. **Lost update.** If an administrator sets a command between another writer's read and write, the older copy overwrites it. The administrator still sees success.

Heartbeats run continuously from every agent, so the window recurs all day. The root cause is that the record has many owners but no way to change only the keys each one owns.

## 7. Approaches considered and rejected

- Only checking the read error: it stops erasure but not lost commands. It is step 1 because it is quick and safe, not the whole fix.
- A revision number with retries in the application: every one of about twelve writers would need its own retry loop.
- A separate column or table per setting: cleaner in the long run, but a much larger shared-database change, and every reader would move.
- Merging in the application just before writing: the gap between read and write stays.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- One database function changes named top-level keys under a row lock. Its shape: `agent_registrations_apply_metadata(p_agent_id uuid, p_set jsonb, p_unset text[], p_heartbeat_at timestamptz default null) returns jsonb`. It returns the new record, or null when the agent does not exist.
- It is executable by the service role only, with a fixed `search_path`, like the precedent.
- Each writer sends only the keys it owns.
- A read or write failure answers 500. "Agent not found" (404) is only for an agent that does not exist.

**Open, for the implementer to decide:**

- The final function name, if shared-db conventions prefer another.
- Whether the all-agent writers loop over agents or use a second function. Prefer the loop unless it is measurably slow.

## 9. The plan

### Step 1. Stop on a failed read or write

- **Where:** the reads and writes listed in section 5
- **Change:** Check `error` on every read and write of this record. Change `.single()` to `.maybeSingle()` on these reads, because `.single()` also reports an error for "no row". Return 500 with a plain message on an error and 404 only when the row is missing. Log the action and agent id.
- **Behavior when done:** A database hiccup makes one check-in fail and be repeated. It never writes an incomplete record, and an administrator sees a real error instead of a false success.
- **Depends on:** nothing
- **You'll know it worked when:** `heartbeat does not write when the agent read fails` and `set-agent-command reports a failed write` pass
- **Who:** `lead-only` — it changes how live agents are answered

### Step 2. Add the shared-database function

- **Where:** `popcre/shared-db`, following the `shared-db-change` skill
- **Change:** Claim the function on a shared-db issue linked here. Write it from the precedent, with database tests for concurrent changes, removed keys, a missing agent and refused roles. Let the normal promotion workflow take it to production.
- **Behavior when done:** Two callers changing different keys both succeed and neither change is lost.
- **Depends on:** nothing; can run beside step 1
- **You'll know it worked when:** its database tests pass, and a read-only check shows the function in production with service-role execute only
- **Who:** `lead-only` — it is a shared production database change

### Step 3. Move the heartbeat to named keys

- **Where:** `handleHeartbeat`, writes at `:381-388`, `:598-606`, `:991-1006`
- **Change:** Send only what the heartbeat owns: `last_counters`, `last_error`, `last_error_at`, `counter_history`, `version_info`, `health`, `diagnostics`, `log_tail`, `ocr_indra`, plus the heartbeat time. Leave a key out when the agent did not report it. Use the returned record to decide which commands to deliver. Afterwards clear only the command flags delivered in this response.
- **Behavior when done:** Agents get exactly the same response as today. A command that arrives during a check-in is delivered now or at the next one, never dropped.
- **Depends on:** steps 1 and 2 live
- **You'll know it worked when:** `a command set during a heartbeat survives` and `heartbeat writes only its own keys` pass, and the existing heartbeat tests stay green
- **Who:** `lead-only` — it decides whether production commands are delivered

### Step 4. Move the other writers

- **Where:** the remaining writers in section 5, through one new helper `supabase/functions/_shared/agent-metadata.ts`
- **Change:** Replace each read-change-write with the helper. Keys: scan progress, scan trigger and resume set `scan_abort` and `force_stop` to false; stop scan sets `scan_requested` false and the other two true; scan reset sets all three false; scan roots set `scan_roots`; commands set the named flag, `command_requested_by` and `command_requested_at`; updates set `trigger_update`, `update_requested_by` and `update_requested_at`.
- **Behavior when done:** Each button in Settings behaves as now, but touches only its own keys.
- **Depends on:** step 3
- **You'll know it worked when:** `rg` finds no `.update({ metadata` on `agent_registrations`, and `no writer replaces the whole agent record` passes
- **Who:** `helper-ok` — the places and keys are listed exactly
- **Stop and ask the lead if:** a writer needs a key not listed here, or must read the old value to work out the new one

### Step 5. Prove it live

- **Where:** https://dam.designflow.app, Settings, agent pages
- **Change:** Record the key names (not values) stored for each agent before and after. Stop and resume a scan, send a restart to one Windows agent, and watch several check-ins.
- **Behavior when done:** Every command arrives once and no stored key disappears.
- **Depends on:** step 4 deployed
- **You'll know it worked when:** the before-and-after key list and command results are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| External input | Hostile or awkward case | Required result | Test |
|---|---|---|---|
| Heartbeat body | database read fails | 500, nothing written | `heartbeat does not write when the agent read fails` |
| Heartbeat body | optional sections missing | stored values kept | `heartbeat keeps sections the agent did not report` |
| Heartbeat body | command set at the same moment | command delivered now or next time | `a command set during a heartbeat survives` |
| Agent id in an admin command | agent does not exist | 404 | `set-agent-command answers 404 for an unknown agent` |
| Agent id in an admin command | write fails | 500, not success | `set-agent-command reports a failed write` |
| Scan roots from an agent | not a list | 400 as today | `set-scan-roots rejects a non-list` |
| Database caller | signed-in user calls the function | permission denied | `agent metadata function refuses ordinary roles` |

## 10. Tests required

- The tests in the table: edge-function tests in `supabase/functions/_shared/agent-metadata.test.ts` and a heartbeat test beside it, and database tests in `popcre/shared-db`.
- `no writer replaces the whole agent record`: scans the edge-function source for whole-record writes.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- The bridge agent retries a 5xx answer with a growing delay. The Windows agent does not retry and waits for its next check-in. Both are acceptable, but do not answer 4xx for a database failure: agents treat that as permanent.
- `supabase/functions/_shared/heartbeat-command-deferral.test.ts` and `heartbeat-config-keys.test.ts` read the text of `agent-api/index.ts`. Moving or renaming nearby code can break them without a real fault.
- Do not clear a command when the agent said it would defer it (`commandDeferral`).
- Today a missing optional section keeps its old value. A null sent by mistake would erase it.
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

- [x] No code replaces the whole agent record.
- [x] A failed read or write is reported and changes nothing.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A wrong key list could stop a command from clearing, so an agent would restart repeatedly. The one-time delivery test and the live check cover it.

**Rollback:** Revert the application pull request. The database function is an addition and can stay unused.

**Open questions:** None that block the work.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2053 (Stop agent status updates from erasing settings and commands).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 3, 5. Hand these to your helper, in this order, once their dependencies are met: 4.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. The function's shape, each writer and each writer's keys are written out.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. Agent retry behavior and the source-reading tests are included.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
