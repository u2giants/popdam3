---
summary: "Issue 2204 plan, performance review rank 8 of 17. Let idle agents ask for work less often. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2204, or changing how often an agent asks the server for work
---

# Plan: Let idle agents ask for work less often (issue 2204)

Issue: https://github.com/u2giants/popdam3/issues/2204

Handoff: [HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md](../../HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md) · Review report: [audit-2026-12-24-performance.md](../audit-2026-12-24-performance.md)

Impact rank: **8 of 17** in the performance review. Severity: **Medium**. Nearly half of all agent requests to the server, about 92,000 a day, are agents asking for work that is not there.

Written December 24, 2026 by Claude from the December 24, 2026 performance review. Originally based on `7be17764f`; section 5 was rechecked against `274df63c8`.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Add the waiting rule with its tests | ⬜ open | helper-ok | Implemented in Windows draft; awaiting release |
| 2 | Use it in the two Windows loops | ⬜ open | lead-only | Implemented in Windows draft; awaiting release |
| 3 | Ask once for sibling folders | ⬜ open | helper-ok | Separate bridge draft; version bump reserved for #2053 |
| 4 | Measure after release | ⬜ open | lead-only | none yet |

- [ ] live proof

## 1. The goal

An agent with nothing to do asks rarely. As soon as work appears it speeds up again, so staff wait no more than about 15 seconds longer than today for a first picture.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`), which scans the files; Windows render agents (`apps/windows-agent/`), which make pictures of them; a desktop helper (`apps/popdam-helper/`); and two Python embedding services. Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a performance review of this repository, with a plan filed for each finding. The review read the code and compared it with ten days of production database statistics and one day of server logs, read-only. Counting one day of server requests by type showed that most agent traffic is empty questions, day and night.

## 4. Scope

**In:**

- The render and TIFF date-check loops in `apps/windows-agent/src/index.ts`.
- The sibling-folder request in `apps/bridge-agent/src/handlers/sibling-scan.ts`.

**NOT in this plan:**

- How requests are stored and handed out ([issue 2107](https://github.com/u2giants/popdam3/issues/2107)).
- Heartbeats, which carry stop commands and settings.
- Retiring TIFF or hygiene features, which are unused today but still offered.
- The bridge's TIFF compression and Delete Originals queue, which took over the former Windows TIFF job loop in #2543.

## 5. Current state of the code

- On `274df63c8`, `startPolling` still asks PopDAM first, then PopSG, every `pollIntervalMs` (3 seconds by default) and fills free places immediately. It checks each queue's file share before claiming.
- Preserve the request limits from #2187, shutdown behavior from #2188, and named asynchronous timer error handling from #2192. #2193's worker validation is live; its agent changes are still in separate PRs #2681 and #2696. Check for overlap in the Windows interval setting when those changes land.
- #2543 removed Windows `startTiffPolling`. The bridge handles TIFF compression and Delete Originals in `apps/bridge-agent/src/tiff-jobs.ts`, at a 10-second interval. Windows still runs `startTiffReinspectPolling` every 7 seconds and the TIFF and hygiene scan checks every 30 seconds.
- `processSiblingScanRequests` still sends 4 simultaneous claims on an idle heartbeat. The #2197 edited-file rendering and #2200 missing-file scan changes are already present and outside these polling loops.
- The drafts target this baseline. Release waits for the #2197 December 29 final check and the bridge's #2053 release turn. Live proof stays open.

## 6. Findings and root cause

Measured over 24 hours to about 6:10 PM EST on December 24, out of 193,041 agent requests:

| Question | Requests |
|---|---|
| PopDAM render | 23,650 |
| PopSG render | 23,199 |
| TIFF job | 16,342 |
| TIFF date check | 11,851 |
| Sibling folders | 11,106 |
| TIFF and hygiene scans | 5,695 |

Together they led to 448 finished renders. The TIFF queue and the hygiene findings are both empty. The average agent request takes about 500 ms on the server, and each includes a sign-in lookup. No guide or comment defends these intervals.

## 7. Approaches considered and rejected

- A push channel from server to agent: a new always-open connection to look after, for a delay of a few seconds.
- One fixed slower interval for renders: it would slow a busy queue as well as an idle one.
- Stopping TIFF questions completely: the feature could be used tomorrow and would silently do nothing.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Renders: 3 seconds while busy. After 5 empty answers in a row, wait 6, then 12, then 15 seconds, and never longer. Any job returns it to 3.
- Windows TIFF date check: 30 seconds when empty; at once after a job was found. The original Windows TIFF job rule was superseded by the move in #2543.
- Sibling folders: one claim first; three more only if it returns work.
- The file-share check keeps running at least every 15 seconds.

**Open, for the implementer to decide:**

- Failed requests count as empty, so a server problem does not cause faster retries.

## 9. The plan

Two pull requests, one for each agent, because they are released separately. Let [issue 2197](https://github.com/u2giants/popdam3/issues/2197) ship first if both are ready, so its render backlog is measured without this change. Re-read the later steps before starting each one.

### Step 1. Add the waiting rule with its tests

- **Where:** a new `apps/windows-agent/src/poll-delay.ts` and `poll-delay.test.ts`
- **Change:** A small function that takes the number of empty answers in a row and the busy, step and longest times, and returns the next wait. Add up to 10% random spread so two machines do not ask together.
- **Behavior when done:** The rule can be tested without running the agent.
- **Depends on:** nothing
- **You'll know it worked when:** tests pass for: first empty answers, growth, the longest wait, return to busy, and an error counted as empty
- **Who:** `helper-ok` — the numbers and cases are given
- **Stop and ask the lead if:** nothing expected

### Step 2. Use it in the two Windows loops

- **Where:** `startPolling` and `startTiffReinspectPolling` in `apps/windows-agent/src/index.ts`
- **Change:** Count empty answers in each loop. A pass that was skipped because of a stop flag, maintenance or missing settings keeps the busy interval and does not count. Any job, from either render queue, resets the count. `POLL_INTERVAL_MS` stays the busy interval.
- **Behavior when done:** An idle night sends about a fifth of today's requests.
- **Depends on:** step 1
- **You'll know it worked when:** a test with a stand-in server counts requests over ten idle minutes and then shows a new job claimed within 15 seconds
- **Who:** `lead-only` — the loop also guards maintenance and the file-share connection

### Step 3. Ask once for sibling folders

- **Where:** `apps/bridge-agent/src/handlers/sibling-scan.ts` and its test. The #2053 coordinator bumps the version in `apps/bridge-agent/package.json` during the release turn.
- **Change:** Claim one. If it returns work, claim up to three more and process them together, then repeat until a claim comes back empty.
- **Behavior when done:** One request on an idle heartbeat instead of four; the same speed when work exists.
- **Depends on:** nothing
- **You'll know it worked when:** tests: idle sends 1; one waiting sends no more than 5 in total; ten waiting are processed four at a time
- **Who:** `helper-ok` — one function and three cases
- **Stop and ask the lead if:** the existing test relies on four claims at once for a stated reason

### Step 4. Measure after release

- **Where:** server logs for 24 hours after each agent has updated
- **Change:** Repeat the table in section 6. Record the time from a new file's render request to its claim, before and after.
- **Behavior when done:** About 70,000 fewer requests a day.
- **Depends on:** steps 2 and 3
- **You'll know it worked when:** both tables and the claim times are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A for outside input. The odd cases are tested in steps 1 and 2: a server that returns errors, a job with no path, a stop flag set during a long wait.

## 10. Tests required

- The tests in steps 1 to 3.
- These must stay green: `claim-gate.test.ts` and all Windows agent tests; `sibling-scan.vitest.ts` in the bridge and `src/test/sibling-scan-claim.test.ts`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Merging a Windows agent change publishes a new version and the installed agent updates itself.
- A bridge change needs a version bump and an update on the file server.
- Interactive features may wait on these queues. "Send test render" in Settings should still answer within its own time limit.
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

- [ ] Idle requests fall by at least two thirds and a new job is claimed within 15 seconds.
- [ ] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** The first job after a quiet time starts up to 12 seconds later than today.

**Rollback:** Set the longest wait equal to the busy interval and release.

**Open questions:** None that block the work.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2204 (Let idle agents ask for work less often).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2, 4. Hand these to your helper, in this order, once their dependencies are met: 1, 3.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names the place, the change and a gate for every step and says what must land first, and section 12 covers access.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and marks what was estimated or not checked, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
