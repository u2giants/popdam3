---
summary: "Issue 2110 plan, architecture review rank 7 of 8. Correct the guides and one screen that describe parts that no longer exist. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2110, or changing the code its section 5 names
---

# Plan: Correct the guides and one screen that describe parts that no longer exist (issue 2110)

Issue: https://github.com/u2giants/popdam3/issues/2110

Handoff: [HANDOFF.d/2026-12-24T2002Z-916-alien-claude-architecture-plans.md](../../HANDOFF.d/2026-12-24T2002Z-916-alien-claude-architecture-plans.md) · Review report: [audit-2026-12-24-architecture.md](../audit-2026-12-24-architecture.md)

Impact rank: **7 of 8** in the architecture review. Severity: **Low**. New work here is built from these guides, and several describe an older system. One still says Style Groups are deleted and recreated every night.

Written December 24, 2026 by Claude from the December 24, 2026 architecture review. Plan only; nothing has been changed. Code references are to `main` at `39dda186c`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Correct the Style Group guides | ✅ done | lead-only | December 24, 2026: [#2281](https://github.com/u2giants/popdam3/pull/2281) (`c1a4f65d8`) |
| 2 | Correct the list of server functions | ✅ done | helper-ok | December 24, 2026: [#2281](https://github.com/u2giants/popdam3/pull/2281) (`c1a4f65d8`). `ai-tag` is not deployed; `bulk-job-runner` and `erp-sync` still are, and removing them is a separate decision |
| 3 | Sweep the other guides | ✅ done | helper-ok | December 24, 2026: [#2281](https://github.com/u2giants/popdam3/pull/2281) (`c1a4f65d8`); its text lists each mention that stays and why. Two review notes corrected in the pull request that carries this row |
| 4 | Correct the screen | ✅ done | helper-ok | December 24, 2026: [#2282](https://github.com/u2giants/popdam3/pull/2282) (`d76325639`), live at 11:33 PM EST |
| 5 | Add one small check | ✅ done | helper-ok | December 24, 2026: `src/test/edge-function-guide.test.ts` in [#2281](https://github.com/u2giants/popdam3/pull/2281) (`c1a4f65d8`); it fails when the guide names a function that has no folder |
| 6 | Prove it live | ✅ done | lead-only | December 25, 2026, 1:00 to 1:53 AM EST, live version `4501c78f2`: the nightly rebuild moved through all four steps in order, matching the worker's log. Screenshots in [docs/verification/issue-2110-rebuild-steps](../verification/issue-2110-rebuild-steps/), times on the issue |

- [x] live proof

## 1. The goal

Anyone who reads the guides learns how PopDAM works today, and an administrator watching a Style Group rebuild sees the steps that are really running.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for an architecture review of this repository, with a plan filed for each finding. The review used the guides to learn the design and then compared them with the code. Each statement in section 5 was checked against the code on December 24, 2026.

## 4. Scope

**In:**

- The guides and lines named in section 5.
- The progress steps in `src/components/settings/diagnostics/StyleGroupsSection.tsx`.

**NOT in this plan:**

- `docs/API_CONTRACTS.md` ([issue 2108](https://github.com/u2giants/popdam3/issues/2108)) and the scheduling and "add a job" parts of `docs/BULK_JOBS.md` ([issue 2104](https://github.com/u2giants/popdam3/issues/2104), [issue 2105](https://github.com/u2giants/popdam3/issues/2105)).
- `docs/MULTI_TENANT_AGENTS.md` ([issue 2111](https://github.com/u2giants/popdam3/issues/2111)).
- Dated decisions, incident records and finished plans. They are history and stay as written.
- How the rebuild works.

## 5. Current state of the code

| Guide | What it says | What the code does |
|---|---|---|
| `docs/STYLE_GROUPS.md:27-60` | The rebuild first unassigns every file, then deletes every Style Group, and is run by `bulk-job-runner` | It starts at "assign to groups", keeps each group and its id, and removes only empty groups at the end (`apps/worker/src/handlers/style-groups.ts:243-252`, `:482-499`). The Railway worker runs it |
| `docs/idiosyncrasies.md:271` | "Style Group IDs are not stable across nights" | Ids are kept since `67685c550` (October 2, 2026) |
| `docs/architecture.md`, "Key Edge Functions" | Lists `erp-sync`, `ai-tag` and `bulk-job-runner`; gives `admin-api` as ~1,300 lines and `agent-api` as ~4,100 | None of the three has a folder in `supabase/functions/`. It leaves out `dam-search-ai`, `image-similarity` and `bulk-operation-alert`. The files are 2,059 and 5,267 lines |
| `docs/architecture.md:114` and nearby | Search text uses the older `gte-small` model | One model, SigLIP2, is the settled design (`docs/decisions/2026-10-23-one-embedding-mechanism-siglip2.md`) |
| `docs/KNOWN_QUIRKS.md:239`, `docs/idiosyncrasies.md:120` | `bulk-job-runner/index.ts` exists and is deployed | The file is gone from the repository. Whether a copy is still deployed was not checked |
| `docs/ONBOARDING.md:84`, `:153-154`, `:474` | Lists `ai-tag` and `bulk-job-runner` as present folders | They are not there |

- A search for these three names finds them in 14 guides besides the index, including `ADMIN_OPERATIONS.md`, `INFRASTRUCTURE.md`, `ERP_ENRICHMENT_PLAN.md`, `UI_OVERVIEW.md`, `AUTHENTICATION.md` and `MODEL_RULES.md`. Some of those mentions may be correct history.
- `StyleGroupsSection.tsx:46-55` shows "Clear assignments", "Delete old groups", "Assign to groups", then "Compute counts", and starts at the first when no step is known.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

The code changed for good reasons and the guides were not changed with it. The rebuild is the clearest case. Its code comment explains that deleting groups each night "destroyed every column that lives only on the group". A session that trusted the guide could think stored group details are temporary, or avoid keeping a group id that is now safe to keep.

On screen, the order is wrong: removing empty groups now comes last, so progress appears to jump back to step 2.

## 7. Approaches considered and rejected

- Deleting the outdated guides: most of their content is right and in use.
- Rewriting `architecture.md` from nothing: it would lose correct detail and take far longer to check.
- An automatic check of every guide against code: too many false alarms. One small check of folder names is enough.
- Leaving a note that the guide is old: readers would still have to find out what is true.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Each corrected statement is checked in the code on the day it is written and names the function or file.
- No line counts in guides. They are wrong within weeks.
- Removed parts are described once, as history, in `docs/idiosyncrasies.md`.
- New checks are advisory (owner ruling, October 30, 2026).

**Open, for the implementer to decide:**

- Whether "ids are not stable" is still true in rare cases, such as when a SKU changes or a group becomes empty and returns. Read the code and say exactly when an id changes.

## 9. The plan

One pull request for the guides and one for the screen. Re-read the later steps before starting each one.

### Step 1. Correct the Style Group guides

- **Where:** `docs/STYLE_GROUPS.md:22-60`, `:99`, `:198-200`; `docs/idiosyncrasies.md:271`
- **Change:** Rewrite the stages from `style-groups.ts`: assign, compute counts, select covers, remove empty groups. State what is kept. In `idiosyncrasies.md`, state when an id can still change, and keep the advice to pin lists by SKU if it is still right.
- **Behavior when done:** The guide matches the code.
- **Depends on:** nothing
- **You'll know it worked when:** each stage named in the guide is a stage in the code, in the same order
- **Who:** `lead-only` — it states when an id may change, which other work relies on

### Step 2. Correct the list of server functions

- **Where:** `docs/architecture.md`, `docs/ONBOARDING.md`, `docs/KNOWN_QUIRKS.md:239`, `docs/idiosyncrasies.md:120`
- **Change:** List the 12 folders that exist, with one line each taken from the top of each `index.ts`. Remove line counts. Correct the search-model statement from the decision named in section 5. Check whether `bulk-job-runner`, `ai-tag` and `erp-sync` are still deployed, by reading the project's function list, and record the answer.
- **Behavior when done:** The list equals the folders.
- **Depends on:** nothing
- **You'll know it worked when:** `ls supabase/functions` and the list agree
- **Who:** `helper-ok` — the sources and the wrong statements are named
- **Stop and ask the lead if:** a removed function is still deployed

### Step 3. Sweep the other guides

- **Where:** the 14 guides found by searching for `bulk-job-runner`, `supabase/functions/ai-tag` and `erp-sync`
- **Change:** Correct a mention that describes the present. Leave one that is clearly dated history.
- **Behavior when done:** No guide sends a reader to a missing part.
- **Depends on:** step 2
- **You'll know it worked when:** the list of remaining mentions, each with "history" beside it, is in the pull request
- **Who:** `helper-ok` — the search and the rule are given
- **Stop and ask the lead if:** a mention could be read either way

### Step 4. Correct the screen

- **Where:** `src/components/settings/diagnostics/StyleGroupsSection.tsx:41-60`
- **Change:** Show the real steps in order: "Assign to groups", "Compute counts", "Select covers", "Remove empty groups". Start at the first of these when no step is known. A saved old step ("clear_assets") shows as the first.
- **Behavior when done:** Progress only moves forward.
- **Depends on:** step 1
- **You'll know it worked when:** a test draws each stage and checks the order; a screenshot of a finished run is on this issue
- **Who:** `helper-ok` — the labels, order and file are given
- **Stop and ask the lead if:** the worker reports a stage not in this list

### Step 5. Add one small check

- **Where:** an existing test file under `src/test/`
- **Change:** Compare the function names in the `docs/architecture.md` table with the folders in `supabase/functions/`.
- **Behavior when done:** A new or removed function without a guide change is reported.
- **Depends on:** step 2
- **You'll know it worked when:** the test passes, and adding a false name makes it fail
- **Who:** `helper-ok` — the two lists are named
- **Stop and ask the lead if:** the table cannot be read reliably

### Step 6. Prove it live

- **Where:** Settings, Style Groups, during the nightly or a started rebuild
- **Change:** Watch the steps move in order to the end.
- **Behavior when done:** The steps on screen match the worker's log.
- **Depends on:** step 4
- **You'll know it worked when:** two screenshots with times are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A: guides and labels only.

## 10. Tests required

- The tests in steps 4 and 5.
- `npm run lint`, `npm run typecheck` and `npm test` for the screen.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Every guide starts with a four-line header that feeds `docs/INDEX.md`. Keep it right and rebuild the index with `ai-doc-health --repo . --fix-index`.
- Starting a rebuild in production touches every Style Group. Use the nightly run for the live proof.
- Do not name real Licensors, Properties or SKUs in examples.
- Some tests read guide text. Run the full test set after a guide change.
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

- [x] Every statement listed in section 5 is corrected or shown to be right.
- [x] The rebuild's steps appear in their real order.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** Low. A wrong correction would mislead as the old text did, so each one names its source.

**Rollback:** Revert the pull request.

**Open questions:** Whether the three removed functions are still deployed. Step 2 checks. If one is, removing it is a separate decision on this issue.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2110 (Correct the guides and one screen that describe parts that no longer exist).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 6. Hand these to your helper, in this order, once their dependencies are met: 2, 3, 4, 5.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Section 9 also says which other issues must land first.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
