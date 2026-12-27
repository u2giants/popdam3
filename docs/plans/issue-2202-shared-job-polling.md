---
summary: "Issue 2202 plan, performance review rank 6 of 17. Ask for job status once per screen, not once per card. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2202, or changing how screens show background job progress
---

# Plan: Ask for job status once per screen, not once per card (issue 2202)

Issue: https://github.com/u2giants/popdam3/issues/2202

Handoff: [HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md](../../HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md) · Review report: [audit-2026-12-24-performance.md](../audit-2026-12-24-performance.md)

Impact rank: **6 of 17** in the performance review. Severity: **Medium**. One open administrator tab downloads the whole job record about 26 times a minute while nothing is running.

Written December 24, 2026 by Claude from the December 24, 2026 performance review. The problem described below is the state before the change. Code references are to `main` at `7be17764f`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Record today's behaviour and the waste | ✅ done | lead-only | [#2334](https://github.com/u2giants/popdam3/pull/2334): on the old code only the count test failed (14 requests instead of 2) |
| 2 | Share one answer | ✅ done | lead-only | [#2334](https://github.com/u2giants/popdam3/pull/2334), live December 25, 2026, 2:37 AM EST |
| 3 | Move the other timers onto it | ✅ done | helper-ok | [#2348](https://github.com/u2giants/popdam3/pull/2348), live December 25, 2026, 3:40 AM EST |
| 4 | Check it in the real app | ✅ done | lead-only | Idle: one request every 30 seconds. Hidden: none in 81 seconds. Start and Stop work ([picture](../verification/issue-2202/start-then-stop.png)). Job running: 17 requests in 61 seconds during the nightly rebuild, December 26, 2026, 1:04 to 1:05 AM EST ([count](https://github.com/u2giants/popdam3/issues/2202#issuecomment-8086190823)) |

- [x] live proof

Where the work differs from the plan below:

- A save drops any read already on its way, instead of comparing `state_revision`: a fresh start resets that number, so the higher one is not always the newer one.
- `useBulkOperationWaiter` keeps its own timer. Staff who are not administrators use it, and the server refuses them the shared request.
- The two 5-second timers had already become one, in `useOperationLauncher`; that one is gone.
- The administrator check is inside the shared hooks, so it covers every card, not only `BulkActionBar`.

## 1. The goal

However many job cards are on a screen, the browser asks for job status once each time. A tab nobody is looking at asks for nothing. Progress and buttons react as quickly as today.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`), which scans the files; Windows render agents (`apps/windows-agent/`), which make pictures of them; a desktop helper (`apps/popdam-helper/`); and two Python embedding services. Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a performance review of this repository, with a plan filed for each finding. The review read the code and compared it with ten days of production database statistics and one day of server logs, read-only. Each job card in Settings was found to keep its own timer and download the same full record.

## 4. Scope

**In:**

- `src/hooks/usePersistentOperation.ts`, `src/hooks/useBulkOperationWaiter.ts`, and the two extra timers in `AiTaggingTab.tsx` and `OperationsTab.tsx`.
- `src/components/library/BulkActionBar.tsx`, which starts a timer for people who may not read the answer.

**NOT in this plan:**

- Replacing polling with live updates. Polling was chosen on purpose (`docs/KNOWN_QUIRKS.md`, item 12).
- The size of the record ([issue 2201](https://github.com/u2giants/popdam3/issues/2201)).
- Splitting the job screens ([issue 2060](https://github.com/u2giants/popdam3/issues/2060)) and job definitions ([issue 2105](https://github.com/u2giants/popdam3/issues/2105)).

## 5. Current state of the code

- `usePersistentOperation(operationKey)` (`src/hooks/usePersistentOperation.ts:78`) starts its own timer: every 3 seconds while its job runs or waits, else every 30. It calls `get-config` for the whole `BULK_OPERATIONS` record and keeps one entry.
- The AI Tagging tab uses it about seven times (`AiTaggingSection.tsx`, `SearchIndexCard.tsx`, `ImageEmbedCard.tsx`). `AiTaggingTab.tsx` and `OperationsTab.tsx` each have a separate 5-second timer for the same record.
- `waitForBulkOperation` reads the full record every 2 seconds for up to 90 seconds.
- `BulkActionBar.tsx` (about line 40) uses the hook for every signed-in person. The server allows `get-config` only to administrators (`supabase/functions/_shared/admin-action-access.ts`).
- The hook shows a warning after 3 failures in a row, reports `isHydrating` until the first answer, and saves through `update-bulk-op` with a revision check.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

Counted from the code and the measured record size of 325 KB: an idle AI Tagging tab makes about 26 requests a minute, about 8.5 MB a minute before compression. The database served about 3,820 such reads a day.

For someone who is not an administrator, the bulk action bar asks every 30 seconds and is refused every time. This was read from the code, not observed.

The cause is that the hook owns a timer instead of sharing one answer.

## 7. Approaches considered and rejected

- Only slowing the timers: progress would feel stuck, and seven copies would remain.
- Live database updates: rejected earlier for good reasons recorded in the quirks guide; the record is also large and would be pushed whole on each save.
- One timer in a page-level component: every screen using a job card would have to remember to include it.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- One shared TanStack Query entry for the record, used by every card through a selector, so a card redraws only when its own job changes.
- 3 seconds when any job on the record is running or waiting and a card on the screen follows it; otherwise 30 seconds.
- No requests while the tab is hidden; one immediately when it becomes visible.
- After Start, Queue, Resume or Stop, the card shows the new state at once, as today.
- No request at all for people the server would refuse.

**Open, for the implementer to decide:**

- Whether the one-picture waiter should share the same query or keep its own short loop. Suggested: share it.

## 9. The plan

Agree turns with the sessions on issues 2060 and 2105, which edit the same screens. Steps 1 and 2 are one pull request. Re-read the later steps before starting each one.

### Step 1. Record today's behaviour and the waste

- **Where:** the existing `persistent-operation-cursor`, `search-index-card`, `image-embed-card` and `useBulkOperationWaiter` tests; a new `src/hooks/usePersistentOperation.test.tsx`
- **Change:** With fake timers draw seven cards and count requests in one minute. Record what a card shows: before the first answer, after three failures, after Start, after Stop, after a refused save, and when its entry is absent.
- **Behavior when done:** The count is about seven times what one card needs; every other case passes and describes what must not change.
- **Depends on:** nothing
- **You'll know it worked when:** only the counting case fails on unchanged code
- **Who:** `lead-only` — it fixes the behaviour that later steps must keep

### Step 2. Share one answer

- **Where:** `src/hooks/usePersistentOperation.ts`
- **Change:** Add a query with one key for the record, `select` for the entry, `refetchInterval` computed from the jobs being followed, and no refetch in a hidden tab. Keep the hook's name, arguments and returned values. After a save, put the returned entry into the shared answer.
- **Behavior when done:** Cards work as before from one request.
- **Depends on:** step 1
- **You'll know it worked when:** all cases from step 1 pass, including the count
- **Who:** `lead-only` — job buttons start paid work, and a stale state could start it twice

### Step 3. Move the other timers onto it

- **Where:** `AiTaggingTab.tsx` (about line 90), `OperationsTab.tsx` (about line 81), `useBulkOperationWaiter.ts:33`, `BulkActionBar.tsx:40`
- **Change:** Replace the two 5-second timers with the shared query. Let the waiter watch the shared query and keep its 90-second limit, its abort rule, and "missing entry means finished". In the bulk action bar, pass a switch that is on only for administrators.
- **Behavior when done:** One request per interval for the whole tab; none for other staff.
- **Depends on:** step 2
- **You'll know it worked when:** new tests: both tabs' screens drawn together send one request per interval; a non-administrator sends none; the waiter's existing tests pass
- **Who:** `helper-ok` — four named places and their rules
- **Stop and ask the lead if:** any of the four needs a value the shared hook does not return

### Step 4. Check it in the real app

- **Where:** Settings, AI Tagging and Operations, after deployment
- **Change:** Count requests for a minute idle, a minute with an unpaid job running, and a minute hidden. Start and stop that job and watch the card.
- **Behavior when done:** About 2 a minute idle, about 20 while running, none hidden.
- **Depends on:** step 3
- **You'll know it worked when:** the three counts and a screenshot are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A for outside input. The cases that matter are timing ones and are in step 1: a save refused because the revision moved, an answer that arrives after a newer save, and a card removed while waiting.

## 10. Tests required

- The cases in steps 1 and 3.
- These must stay green: `persistent-operation-cursor.test.ts`, `operation-policy.test.ts`, `operation-registry-sync.test.ts` and the card tests.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- An answer that was already on its way when Stop was pressed must not put the old state back. Compare `state_revision` and keep the higher one.
- Resume points have different forms for different jobs (`isValidAutoResumeCursor`). Pass them through untouched.
- Entries with `external_job` belong to the worker. The browser must never write that field.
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

- [x] One request per interval per tab, none when hidden, none for people who are not administrators.
- [x] Start, Queue, Resume, Stop and warnings behave as before. Start and Stop were pressed live; Queue, Resume and warnings are proven by tests only.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A shared answer that fails affects all cards at once. The three-failure warning must still appear.

**Rollback:** Revert the pull request. Nothing is stored.

**Open questions:** None that block the work.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2202 (Ask for job status once per screen, not once per card).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 4. Hand these to your helper, in this order, once their dependencies are met: 3.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names the place, the change and a gate for every step and says what must land first, and section 12 covers access.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and marks what was estimated or not checked, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
