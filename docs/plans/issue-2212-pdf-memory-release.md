---
summary: "Issue 2212 plan, performance review rank 16 of 17. Release PDF memory as soon as each file is read. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2212, or changing how the agents open PDF or Illustrator files
---

# Plan: Release PDF memory as soon as each file is read (issue 2212)

Issue: https://github.com/u2giants/popdam3/issues/2212

Handoff: [HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md](../../HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md) · Review report: [audit-2026-12-24-performance.md](../audit-2026-12-24-performance.md)

Impact rank: **16 of 17** in the performance review. Severity: **Low**. During PDF jobs an agent's memory can climb to several hundred megabytes and stay there until it restarts.

Written December 24, 2026 by Claude from the December 24, 2026 performance review. Plan only; nothing has been changed. Code references are to `main` at `7be17764f`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Record what is released, in tests | ✅ verified | helper-ok | Against `274df63c8`, 23 cases across all five sites opened 87 objects and released zero. Six cases opened nothing. |
| 2 | Release in all five places | ✅ verified locally | lead-only | All 29 cases pass. They release all 87 objects with zero uses after release. The draft leaves the bridge version bump for release after #2204. |
| 3 | Measure once | ⬜ open | lead-only | none yet |

- [ ] live proof

## 1. The goal

An agent working through thousands of PDFs uses about the same memory at the end as at the start.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`), which scans the files; Windows render agents (`apps/windows-agent/`), which make pictures of them; a desktop helper (`apps/popdam-helper/`); and two Python embedding services. Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a performance review of this repository, with a plan filed for each finding. The review read the code and compared it with ten days of production database statistics and one day of server logs, read-only. Comparing the places that open PDFs showed that some give the memory back and others leave it for the system to collect later.

## 4. Scope

**In:**

- Five places that open a document and never release it, listed in section 5.

**NOT in this plan:**

- Merging the two agents' PDF backfill files. Their headers say they are separate on purpose.
- Reading very large files in pieces.
- What text or pictures are produced.

## 5. Current state of the code

- Not released: `apps/bridge-agent/src/pdf-backfill.ts` (`processOne`, about line 77), `apps/bridge-agent/src/pdf-text-sampler.ts` (about line 179), `apps/windows-agent/src/pdf-text-sampler.ts` (about line 156), `apps/bridge-agent/src/ai-sentinel-detect.ts` (`inspectAiPage`, about line 84), `apps/windows-agent/src/renderer.ts` (`isAiWithoutPdfCompat`, about line 310).
- Done correctly: `renderPdfPagesForIndra` in `packages/agent-common/src/indra-first.ts:92` and `apps/windows-agent/src/pdf-backfill.ts`. They release page, picture and document in `finally`.
- The PDF library, mupdf 1.27.0, keeps its data in a memory area that grows and never shrinks. It releases objects by itself only when JavaScript gets round to it.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

A test made during the review with made-up PDFs measured that memory area:

| Case | Not released | Released |
|---|---|---|
| 2 MB file, 3 pages drawn, 40 files | grew from 64 to 680 MB | 64 MB throughout |
| 95 MB file, 3 pages drawn, 40 files | 175 to 331 MB | 175 MB throughout |
| 10 MB file, text only, 300 files | 22 to 67 MB | 22 MB throughout |

This is late release, not a lasting leak. Memory use of the live agents was not measured, and no crash is known to come from it. The jobs that draw pages are started by hand and usually run on Windows, where the backfill already releases. That is why this is ranked low.

## 7. Approaches considered and rejected

- Restarting the agent after a number of files: it hides the fault and interrupts other work.
- Forcing JavaScript's memory collection: it needs a special start option and is not guaranteed.
- A separate process for each PDF: slower and more to maintain.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- `try` and `finally` in each place, following `renderPdfPagesForIndra`.
- Copy text and picture data out before release.
- Release calls use `destroy?.()`, because the test stand-ins and older versions may not have it.

**Open, for the implementer to decide:**

- Whether to add one small shared helper, `withPdfDocument`, in `packages/agent-common`. Suggested only if all five places fit it without special cases.

## 9. The plan

One pull request for both agents. It can share a bridge release with [issue 2197](https://github.com/u2giants/popdam3/issues/2197) or [issue 2200](https://github.com/u2giants/popdam3/issues/2200). Re-read the later steps before starting each one.

### Step 1. Record what is released, in tests

- **Where:** `pdf-text-sampler.test.ts` in both agents; new cases beside the tests for the other three places
- **Change:** Use a stand-in for the library that counts opened and released documents, pages, text objects, pictures and devices. Cover a normal file, an error while reading page 2, an error while drawing, a file with no pages, and the early return for a file with enough text.
- **Behavior when done:** Today's code releases none.
- **Depends on:** nothing
- **You'll know it worked when:** the counts differ on unchanged code in all five places
- **Who:** `helper-ok` — places, cases and rule are given
- **Stop and ask the lead if:** a place cannot be tested without changing how it loads the library

### Step 2. Release in all five places

- **Where:** the five places in section 5; the version in `apps/bridge-agent/package.json`
- **Change:** Wrap each opened object so it is released on every way out. In the two samplers the document is used again for drawing after the text step; release it after the last use, not after the text.
- **Behavior when done:** Same text, same pictures, flat memory.
- **Depends on:** step 1
- **You'll know it worked when:** opened equals released in every case, and existing tests pass unedited
- **Who:** `lead-only` — releasing too early crashes the library and stops the agent

### Step 3. Measure once

- **Where:** a run of the text-sample command on about 100 files, on the bridge and on Windows, after release
- **Change:** Record the agent's memory before, highest, and after.
- **Behavior when done:** The end is close to the start.
- **Depends on:** step 2
- **You'll know it worked when:** the figures for both agents are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| Input | Hostile or odd case | Test |
|---|---|---|
| PDF file | damaged, so opening fails | step 1: nothing opened, nothing released, same result as today |
| PDF file | no pages | step 1 |
| PDF file | error on a later page | step 1: all earlier pages released |

## 10. Tests required

- The cases in step 1.
- Both agents' suites: `npm test --prefix apps/bridge-agent`, `npm test --prefix apps/windows-agent`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Using an object after release can stop the whole agent, not only the file. Check every early `return`.
- The library is optional on Windows and loaded while running. Keep the present behaviour when it is missing.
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

- [ ] Every opened object is released in all five places, and one live run shows flat memory.
- [ ] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** Release too early. The tests count uses after release as well.

**Rollback:** Revert, and release the agents again.

**Open questions:** How much memory the live agents use today. Step 3 measures it.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2212 (Release PDF memory as soon as each file is read).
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
