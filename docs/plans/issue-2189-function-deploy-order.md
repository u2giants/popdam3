---
summary: "Issue 2189 plan, best-practices review rank 7 of 11. Stop server-function deploys from overlapping or skipping changes. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2189, or changing the code its section 5 names
---

# Plan: Stop server-function deploys from overlapping or skipping changes (issue 2189)

Issue: https://github.com/u2giants/popdam3/issues/2189

Handoff: [HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md](../../HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md) · Review report: [audit-2026-12-24-best-practices.md](../audit-2026-12-24-best-practices.md)

Impact rank: **7 of 11** in the best-practices review. Severity: **Medium**. Two releases of the server functions can run at the same time, a push of several commits can be skipped, and the deploy tool changes version by itself.

Written December 24, 2026 by Claude from the December 24, 2026 best-practices review. Built and live since December 25, 2026. Code references are to `main` at `4af2d58d9`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Release one at a time | ✅ done | helper-ok | [#2481](https://github.com/u2giants/popdam3/pull/2481); every waiting run is kept (`queue: max`). Runs [51805028350](https://github.com/u2giants/popdam3/actions/runs/51805028350), [51805097383](https://github.com/u2giants/popdam3/actions/runs/51805097383) and [51805099999](https://github.com/u2giants/popdam3/actions/runs/51805099999) ran one after another |
| 2 | Remove the faulty check | ✅ done | lead-only | [#2481](https://github.com/u2giants/popdam3/pull/2481); `tests/deploy-supabase-workflow.test.mjs` |
| 3 | Never release older code over newer | ✅ done | lead-only | [#2481](https://github.com/u2giants/popdam3/pull/2481) and [#2490](https://github.com/u2giants/popdam3/pull/2490) (formatting commits have no release of their own); `scripts/check-newer-function-release.sh` |
| 4 | Fix the tool version | ✅ done | helper-ok | [#2481](https://github.com/u2giants/popdam3/pull/2481); 3.8.0 printed by both workflows, sandbox run [51805028409](https://github.com/u2giants/popdam3/actions/runs/51805028409) |
| 5 | Prove it live | ✅ done | lead-only | [51807091307](https://github.com/u2giants/popdam3/actions/runs/51807091307) (#2480) and [51811425739](https://github.com/u2giants/popdam3/actions/runs/51811425739) (#2494), December 25, 2026; proof on the issue |

- [x] live proof

## 1. The goal

The live server functions always match the newest code on `main`, whatever order releases finish in.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); a Windows render agent (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a review of this repository against current best practices, with a plan filed for each finding. The review compared the release workflows and found that this one lacks protection that others have.

## 4. Scope

**In:**

- `.github/workflows/deploy-supabase.yml`, and the tool version in `publish-sandbox.yml`.

**NOT in this plan:**

- Checking types before release: [issue 2055](https://github.com/u2giants/popdam3/issues/2055).
- Describing more schemas in the generated types: [issue 2109](https://github.com/u2giants/popdam3/issues/2109).
- Changing the step that commits generated types straight to `main`.

## 5. Current state of the code

- The workflow runs on a push to `main` that changes `supabase/functions/**` or the workflow itself. It releases every function one by one, then commits generated types.
- It has no `concurrency` group and no `timeout-minutes`. `publish-text-embed.yml` and `production-canary.yml` show the group pattern used here.
- The step "Check for function changes" compares only `HEAD~1` with `HEAD`, with `fetch-depth: 2`.
- `supabase/setup-cli` uses `version: latest`, here and at `publish-sandbox.yml:78`. The newest version on December 24, 2026 is v3.8.0, two days old.
- Nothing for this plan is started.

## 6. Findings and root cause

- **Overlaps are real:** 4 of the last 60 runs since December 5 began before the previous one ended, by 4 to 24 seconds (for example runs 51678522484 and 51678634295 on December 24). In all four the newer run still finished last. No harm was seen.
- **How harm would happen:** functions are released one at a time. If the older run is slower on one function, that function ends on older code while the rest are new. Nothing would report it.
- **Skipped changes:** if one push contains two commits and only the first touches functions, `HEAD~1` to `HEAD` shows no function change, and the release is skipped while the run is green. This is from reading; no skipped release was looked for.
- **The check is not needed.** The `paths` filter already looks at the whole push.
- `latest` means a new tool version can change or break a release with no change in this repository. The file already has a workaround for looking it up.
- Run times: middle value 61 seconds, longest 671 seconds.

## 7. Approaches considered and rejected

- `cancel-in-progress: true`: could stop a release halfway and leave a mix of versions.
- Releasing only the changed functions: shared code under `_shared/` affects many, and working out which adds moving parts to save one minute.
- Fixing the check with a full history compare: more code for something the `paths` filter already does.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- One release at a time. A newer waiting run may replace an older waiting one, because every run releases all functions.
  - Changed December 25, 2026 while building it: every waiting run is kept (`queue: max`). A manual types-only run or a re-run does not release all functions, so letting it replace a waiting release could lose a change (section 1 wins).
- The tool version is fixed in the file and raised on purpose.
- The step that commits generated types stays as it is.

**Open, for the implementer to decide:**

- Decided December 25, 2026: Dependabot cannot raise the tool version, so raise it by hand in both files a few times a year.

## 9. The plan

### Step 1. Release one at a time

- **Where:** `.github/workflows/deploy-supabase.yml`
- **Change:** Add `concurrency: { group: deploy-supabase, cancel-in-progress: false }`, and `timeout-minutes: 20` on the job. Merge this in the same pull request as step 2, or a replaced waiting run could lose a change.
- **Behavior when done:** A second release waits for the first. If a third arrives, it takes the second's place and carries both changes.
- **Depends on:** nothing
- **You'll know it worked when:** two manual runs started together show the second waiting
- **Who:** `helper-ok` — fixed lines
- **Stop and ask the lead if:** another workflow must share the group

### Step 2. Remove the faulty check

- **Where:** the same file: "Check for function changes" and the three `if:` conditions that use it
- **Change:** Delete the step. Run the release and type steps on every push the workflow accepts, and keep the manual switches. Set `fetch-depth` to what the type commit needs.
- **Behavior when done:** A push that changes any function always releases.
- **Depends on:** step 1
- **You'll know it worked when:** a new `tests/deploy-supabase-workflow.test.mjs` reads the file and confirms the group, the time limit, the fixed version, and that no condition depends on `function_changes`
- **Who:** `lead-only` — it changes when production is released

### Step 3. Never release older code over newer

- **Where:** the same file, a step before the release
- **Change:** On a push run, fetch `main` and check whether a newer commit has changed `supabase/functions/`. If so, end green with a notice, because that commit's own run will release it. Skip this check for manual runs, so a rollback stays possible.
- **Behavior when done:** Re-running an old release by mistake cannot bring back old code.
- **Depends on:** step 2
- **You'll know it worked when:** the logic lives in a small script with tests for: newest commit, newer function change, newer unrelated change, manual run
- **Who:** `lead-only` — a mistake would skip a needed release

### Step 4. Fix the tool version

- **Where:** `deploy-supabase.yml` and `publish-sandbox.yml:78`
- **Change:** Read the version the last green release used from its log, and write that number in both places. Remove the lookup workaround and its comment if no longer needed.
- **Behavior when done:** The same commit releases the same way next month.
- **Depends on:** nothing
- **You'll know it worked when:** one green run of each workflow prints that version
- **Who:** `helper-ok` — one value in two places
- **Stop and ask the lead if:** the two workflows used different versions

### Step 5. Prove it live

- **Where:** the next two real function changes
- **Change:** After each merge, compare the update time of every function in Supabase with the run, and check that sign-in, search and agent check-ins work.
- **Behavior when done:** As described in section 1.
- **Depends on:** steps 1 to 4
- **You'll know it worked when:** both run numbers and the function list are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A: no outside data is read. The timing cases have checks: two runs together (step 1), a third arriving while one waits (step 1), an old run repeated (step 3).

## 10. Tests required

- `tests/deploy-supabase-workflow.test.mjs` and the script test in step 3.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Editing this file triggers a full release of every function. Merge at a quiet time and check the agents afterward.
- Issue 2109 edits this file, and issue 2055 may. One session at a time.
- The generated-types commit uses `[skip ci]`, so it does not start another release.
- `scripts/verify-supabase-deploy-target.sh` protects against releasing to the wrong project. Keep every call.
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

- [x] Two releases cannot run together.
- [x] No push that changes a function is skipped.
- [x] The tool version is written in the file.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A stuck release would hold later ones for up to 20 minutes. The time limit ends it.

**Rollback:** Revert the pull request.

**Open questions:** None that block the work.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2189 (Stop server-function deploys from overlapping or skipping changes).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2, 3, 5. Hand these to your helper, in this order, once their dependencies are met: 1, 4.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. "Depends on" lines and section 4 name the other issues involved.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. Section 6 states that overlap was seen but harm was not.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
