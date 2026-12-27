---
summary: "Issue 2193 plan, best-practices review rank 11 of 11. Check worker and agent settings when they start. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2193, or changing the code its section 5 names
---

# Plan: Check worker and agent settings when they start (issue 2193)

Issue: https://github.com/u2giants/popdam3/issues/2193

Handoff: [HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md](../../HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md) · Review report: [audit-2026-12-24-best-practices.md](../audit-2026-12-24-best-practices.md)

Impact rank: **11 of 11** in the best-practices review. Severity: **Low**. Settings that the worker and agents read at start are barely checked and are read in many files, so a typing mistake is accepted quietly and shows up later as odd behavior.

Written December 24, 2026 by Claude from the December 24, 2026 best-practices review. Plan only; nothing has been changed. Code references are to `main` at `4af2d58d9`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Write one strict number reader | Implemented and tested locally | lead-only | [Worker #2680](https://github.com/u2giants/popdam3/pull/2680), [shared agent reader #2681](https://github.com/u2giants/popdam3/pull/2681); 36 focused tests passed |
| 2 | Use it in the worker | Live and verified | helper-ok | [#2680](https://github.com/u2giants/popdam3/pull/2680). All 1,373 tests passed and the [live startup](https://github.com/u2giants/popdam3/issues/2193#issuecomment-8126511701) reported valid settings. |
| 3 | Use it in the agents | Implemented and tested locally | helper-ok | [Bridge #2681](https://github.com/u2giants/popdam3/pull/2681), [Windows #2696](https://github.com/u2giants/popdam3/pull/2696). Both built and reported both malformed settings without values. |
| 4 | Keep the guide true | Implemented and tested locally | helper-ok | Each program has a configuration guide comparison that detects a missing row. |
| 5 | Prove it live | Worker verified; agents pending | lead-only | [Worker startup proof](https://github.com/u2giants/popdam3/issues/2193#issuecomment-8126511701). The bridge and Windows [release turns](https://github.com/u2giants/popdam3/issues/2053#issuecomment-8125937698) follow #2039. |

- [ ] live proof

## 1. The goal

A mistyped setting is caught when the program starts, with a message naming the setting. Anyone can see all of a program's settings in one place.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); a Windows render agent (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a review of this repository against current best practices, with a plan filed for each finding. Configuration was one of the areas named. The review read each program's settings code and counted where settings are read.

## 4. Scope

**In:**

- Environment settings of the worker, bridge agent and Windows agent.

**NOT in this plan:**

- Settings of the server functions: step 4 of [issue 2191](https://github.com/u2giants/popdam3/issues/2191).
- Settings stored in the database and edited on screen: [issue 2183](https://github.com/u2giants/popdam3/issues/2183).
- Moving secrets, or changing any value in production.

## 5. Current state of the code

- `apps/worker/src/config.ts`, `apps/bridge-agent/src/config.ts:41` and `apps/windows-agent/src/config.ts:81` each have the same `optionalInt`. It uses `parseInt`, so `"10abc"` becomes 10, and 0 and negative numbers are accepted. Text that is not a number silently becomes the default.
- Settings are also read directly elsewhere. A text search found: worker 10 reads in 7 files, bridge 22 in 4, Windows agent 53 in 13.
- `required()` in the worker is good: it names the missing setting and stops.
- `docs/configuration.md` lists the settings by hand.
- The worker, bridge, and Windows startup paths use the reader in #2680, #2681, and #2696 respectively. Each pull request updates its own configuration guide section. The [agent setting inventory](https://github.com/u2giants/popdam3/issues/2193#issuecomment-8125842913) explains the read locations and exceptions.

## 6. Findings and root cause

- **What a bad value can do (from reading, not tried):** `WORKER_POLL_INTERVAL_MS=0` makes the worker ask the database without pause. `AI_BATCH_CONCURRENCY` with an extra zero multiplies parallel paid calls.
- No bad value was found in production, and production values were not read.
- **A suspicion that was wrong:** `RICH_PDF_RETRY_AFTER_HOURS` looks unchecked at `rich-pdf.ts:419`, but line 207 falls back to 24 for bad values, as `docs/configuration.md` says. It needs no fix, only a move.
- Some direct reads are right where they are. The log level is read by the logger itself, and `POPDAM_TENANT_CHILD` marks a child process.

## 7. Approaches considered and rejected

- A validation library such as Zod in each program: a short piece of plain code does the same with no new package.
- One settings file shared by all programs: they need different settings.
- Stopping on any bad number: an agent on a machine nobody watches would stay down. See section 8.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- A missing required setting stops the program, as now.
- A bad optional number is reported as an error naming the setting and its allowed range, and the default is used. It is never quietly accepted.
- Messages never print a secret. For names containing KEY, SECRET, TOKEN or PASS, print only the name.
- No default changes in this plan.

**Open, for the implementer to decide:**

- The allowed range of each number. Choose wide limits: they are for typing mistakes, not for tuning.

## 9. The plan

### Step 1. Write one strict number reader

- **Where:** new `packages/agent-common/src/env.ts` with a test, used by both agents; the same small file in `apps/worker/src/env.ts`, because the worker builds alone
- **Change:** `intSetting(name, default, { min, max })` accepts only whole numbers in range, ignores spaces around them, and collects problems in a list. The program logs the list once, after its logger is ready.
- **Behavior when done:** `"10abc"`, `"0"`, `"-5"` and `"1e9"` are each reported by name.
- **Depends on:** nothing
- **You'll know it worked when:** tests cover good, blank, spaces, letters, decimals, below, above, and that a secret's value is never printed
- **Who:** `lead-only` — it sets the rule

### Step 2. Use it in the worker

- **Where:** `apps/worker/src/config.ts`; the direct reads in `rich-pdf.ts:419,625,650`, `meta-model-api.ts:115`, `zai-coding.ts:41`
- **Change:** Replace `optionalInt` with ranges, and move the direct reads into `config.ts`. Leave `logger.ts` and `worker-heartbeat.ts`. Keep every default. `zai-coding.ts` also reads the central store; keep that order.
- **Behavior when done:** `config.ts` lists every worker setting apart from the two exceptions, and good values behave as before.
- **Depends on:** step 1
- **You'll know it worked when:** the worker suite passes, and a table test shows the same result as before for every good value
- **Who:** `helper-ok` — named places, no new defaults
- **Stop and ask the lead if:** a test sets the setting after the module has loaded, or a value is read again on purpose at each run

### Step 3. Use it in the agents

- **Where:** both agents' `config.ts`, then the direct reads elsewhere in their `src/`
- **Change:** The same, one agent per pull request. First sort the direct reads into "move" and "leave, because ..." and put the list on this issue. Windows system variables such as program folders stay where they are.
- **Behavior when done:** Each agent's own settings are in its `config.ts`.
- **Depends on:** step 1
- **You'll know it worked when:** both agents' suites pass and the list accounts for every read
- **Who:** `helper-ok` — after the lead approves the list
- **Stop and ask the lead if:** a setting is changed while the program runs. The Windows agent does this with values from the server

### Step 4. Keep the guide true

- **Where:** `docs/configuration.md`; a small test beside each `config.ts`
- **Change:** Add the ranges to the guide. The test compares the names in `config.ts` with the names in the guide and reports differences.
- **Behavior when done:** A new setting cannot be added without the test pointing to the guide.
- **Depends on:** steps 2 and 3
- **You'll know it worked when:** removing one name from the guide makes the test fail
- **Who:** `helper-ok` — a mechanical comparison
- **Stop and ask the lead if:** the guide describes a setting no code reads

### Step 5. Prove it live

- **Where:** worker logs, and each agent after its release
- **Change:** Read the first log lines after each release. There should be no settings problem. If there is one, a real mistake has been found: report it on this issue before changing any value.
- **Behavior when done:** As described in section 1.
- **Depends on:** steps 2 and 3 deployed
- **You'll know it worked when:** the start-up lines, without values, are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| Outside input | Hostile case | Test |
|---|---|---|
| Number setting | letters, decimals, `1e9`, negative, zero, very large | `env.test.ts`, one case each |
| Number setting | blank, or only spaces | `env.test.ts`: default, no report |
| Secret setting | bad or missing | `env.test.ts`: name only in the message |

## 10. Tests required

- `env.test.ts` in both places, the before-and-after table test for each program, and the guide comparison.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Worker files are built with `apps/worker` as the root, so they cannot import from `packages/`.
- `packages/agent-common/src` is copied into the agents by `sync.mjs`. Edit the source.
- The bridge ships only with a version bump. Add its part to the next release.
- [Issue 2111](https://github.com/u2giants/popdam3/issues/2111) may remove the agents' unused multi-tenant mode and its settings. Check it before moving those.
- Use a fresh worktree, a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Declare the task class with `ai-task-gates` before editing. Load the `shared-db-change` skill before any database structure work; structure changes go through `popcre/shared-db`, never a migration in this repository and never an edit under `shared-db/`.
- Merging deploys: `supabase/functions/**` deploys the edge functions, `apps/worker/**` the worker, `apps/windows-agent/**` and `apps/popdam-helper/**` publish new versions, and web changes publish the web app. The bridge agent ships only with a version bump. Merge one step at a time so a problem has one cause.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- Only checks that stop production-data damage or secret leaks may block a merge (owner ruling, October 30, 2026). Any other new check is advisory.
- No step may add a hold, delay or timeout longer than 30 minutes.
- Check visible changes in a browser, on desktop and mobile widths.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or file-server paths.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run lint`, `npm run typecheck`, `npm test`. The root suite also needs `npm ci --prefix apps/windows-agent`, the `packages/path-filters` build, and `npm ci` plus `npm run pretest` in `apps/bridge-agent`; copy the exact order from `.github/workflows/ci.yml`. Run the web app with `npm run dev` (port 8080).
- Supabase and Railway connections are available to AI sessions. Use them to read logs and settings only.
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value.

## 13. Definition of done, risks and open questions

**Done when:**

- [ ] A mistyped number is reported by name in all three programs.
- [ ] Each program's settings are in one file, with every exception listed.
- [ ] The guide matches the code, checked by a test.
- [ ] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** A live value outside the new range would fall back to the default. Wide ranges and step 5 cover this.

**Rollback:** Revert that program's pull request.

**Open questions:** None that block the work.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2193 (Check worker and agent settings when they start).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 5. Hand these to your helper, in this order, once their dependencies are met: 2, 3, 4.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. "Depends on" lines and section 4 name the other issues involved.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. Section 6 records one suspicion that proved wrong, so nobody repeats it.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
