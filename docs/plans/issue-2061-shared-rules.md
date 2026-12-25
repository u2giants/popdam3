---
summary: "Issue 2061 plan, maintainability review rank 9 of 10. Keep one copy of each shared rule. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2061, or changing the code its section 5 names
---

# Plan: Keep one copy of each shared rule (issue 2061)

Issue: https://github.com/u2giants/popdam3/issues/2061

Handoff: [HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md](../../HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md) · Review report: [audit-2026-12-24-maintainability.md](../audit-2026-12-24-maintainability.md)

Impact rank: **9 of 10** in the maintainability review. Severity: **Medium**. The rules for which files and folders to ignore are kept by hand in several places and have already drifted apart.

Written December 24, 2026 by Claude from the December 24, 2026 maintainability review. Plan only; nothing has been changed. Code references are to `main` at `d09e8137`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Record today's results | ✅ done | helper-ok | [PR 2272](https://github.com/u2giants/popdam3/pull/2272): the contract test passed on the unchanged code first |
| 2 | Move the lists into one data file | ✅ done | lead-only | [PR 2272](https://github.com/u2giants/popdam3/pull/2272) server; [PR 2331](https://github.com/u2giants/popdam3/pull/2331) agents and Settings |
| 3 | Generate the copies | ✅ done | helper-ok | [PR 2331](https://github.com/u2giants/popdam3/pull/2331) agents; [PR 2328](https://github.com/u2giants/popdam3/pull/2328) worker |
| 4 | Replace the skipping tests | ✅ done | helper-ok | [PR 2328](https://github.com/u2giants/popdam3/pull/2328) |
| 5 | Prove it live | 🔄 server and worker live | lead-only | ["Before" scan](https://github.com/u2giants/popdam3/issues/2061#issuecomment-8055767732); the "after" scan follows the next bridge install, December 26, 2026 after 9:00 AM EST |

- [ ] live proof

**Changes to the plan, December 24, 2026:**

- The data file is `supabase/functions/_shared/path-rules.json`, so every original sits in one folder. Each program gets a generated `.ts` copy, which avoids JSON imports and packaging.
- The contract test is in `supabase/functions/_shared/`. From `src/test/` it would pull server files into the website's type check.
- `ingestion-rules.ts` holds one more copy of the agents' folder list, shown in Settings. It is included.
- Since issue 2184, a change to `packages/path-filters` makes a Windows release need the installer. The agents' part is timed with that issue's installer run.
- Order: server, agents, then worker, because the worker's turn came last.
- `central-pool.ts` had one more hand-made worker copy. It is generated too, with its import ending changed for Node.
- No `ci.yml` step: `scripts/sync-shared-copies.test.mjs` compares every committed copy, and the advisory `node-tests` job already runs it.

## 1. The goal

A rule such as "ignore this folder" is changed in one place and every program follows it. No program scans files that another then refuses.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a principal-engineer review of this repository's long-term maintainability, with a plan filed for each finding. The review compared every file marked "keep in sync" with its copy.

## 4. Scope

**In:**

- Folder and junk-file rules.
- The copies in `apps/worker/vendor/`.
- The copies of `model-pool-core.ts` and `ingestion-rules.ts`.

**NOT in this plan:**

- Changing which files are scanned or accepted today.
- The administrator's own ingestion rules, which are settings and not code.
- PDF code that differs between the two agents on purpose (issue 708).
- The two `canonical-erp-items.ts` files, which read items differently on purpose.
- A full monorepo tool.

## 5. Current state of the code

- **Agents' folder rules:** `packages/path-filters/index.ts`. It skips names starting with `.`, `$`, `@` or `#`, and a list that includes `_old`, `sample` and `recovered`.
- **Server's folder rules:** `supabase/functions/_shared/path-filters.ts` `isExcludedDirectory`. It skips `__MACOSX`, `__OLD`, `___OLD`, `TEMP`, `.TEMP`, `.GIT`, `.SVN`, `.HG`, `NODE_MODULES`, `.TRASH` and `.RECYCLE.BIN`.
- So agents scan folders named `TEMP` or `__OLD` and the server then refuses the files. Folders named `_old` or `sample` are skipped by agents but would be accepted by the server.
- The server file says it is a copy of the agents' file and should be kept in sync.
- **Junk file names** are listed in three places with small differences: `_shared/path-filters.ts:15`; `apps/bridge-agent/src/scanner.ts:216` and `_shared/admin-handlers/agent-handlers.ts:536` (both add `.localized`). A fourth list for style guides is data: `apps/bridge-agent/src/sg-eligibility-contract.json`.
- In the server's `path-filters.ts`, `shouldSkipFile`, `isJunkFilename`, `isMacResourceFork`, `isPdfStyleGuide` and `PDF_KEYWORD_EXCLUSIONS` are used only by tests.
- **Worker copies:** `apps/worker/vendor/` holds 12 files copied from `supabase/functions/_shared/`. Ten are identical. `tag-asset-contract.js` differs only in line breaks. `tag-style-group-contract.d.ts` differs in one loose type. No difference in behavior was found.
- The tests that compare them (`src/test/worker-tag-contract-sync.test.ts`, `worker-group-contract-sync.test.ts`) skip themselves when the original has uncommitted changes. No such test was found for `changed-fields`.
- `model-pool-core.ts` is in `apps/worker/src/`, `packages/agent-common/src/` and `_shared/`. `ingestion-rules.ts` is in `packages/agent-common/src/` and `_shared/`; the web app re-exports the `_shared/` one, so it needs no copy. All these copies are identical today.
- A working pattern exists: `packages/agent-common/sync.mjs` copies shared files into each agent before a build.
- `docs/KNOWN_QUIRKS.md` sections 9 and 10 describe this as known debt. Section 10 names an old location.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

The programs are built separately: Deno for the server, Node for the agents and worker, and a container that can see only its own folder. Importing one file everywhere was awkward, so files were copied and people were asked to remember. For folder rules that failed. For the worker's copies it has held, through partial tests.

Which folders *should* be ignored is a business choice. This plan does not make that choice. It makes the difference visible and gives it one place.

## 7. Approaches considered and rejected

- Merging the two folder lists now: it would hide or add files without anyone deciding to.
- A published private package: it needs a registry, versions and a release for each rule change.
- Links between folders: they break on Windows and in container builds.
- Removing the worker's copies: its container is built from its own folder only.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Today's result for every folder and file name stays the same.
- Rules that are lists live in one JSON data file, with a separate section wherever programs differ today.
- Copies are made by a script and marked "generated". A check compares them exactly and never skips.
- `seafile-ignore.txt` stays ignored everywhere. It belongs to another application.

**Open, for the implementer to decide:**

- Where the data file lives. Suggested: `packages/path-filters/rules.json`, following `sg-eligibility-contract.json`.

## 9. The plan

### Step 1. Record today's results

- **Where:** new `src/test/path-rules-contract.test.ts`
- **Change:** For every name in either folder list and all junk lists, in upper and lower case, plus ordinary names, record what the agents' rules, the server's rules, the scanner and the clean-up action each answer. Mark each difference with a comment.
- **Behavior when done:** The differences are written down, and any change to them fails a test.
- **Depends on:** nothing
- **You'll know it worked when:** the test passes on unchanged code and lists the `TEMP`, `__OLD`, `_old`, `sample`, `recovered` and `.localized` differences
- **Who:** `helper-ok` — it records behavior and changes no code
- **Stop and ask the lead if:** a result contradicts section 5

### Step 2. Move the lists into one data file

- **Where:** new `packages/path-filters/rules.json`; `packages/path-filters/index.ts`; `_shared/path-filters.ts`; `scanner.ts:216`; `agent-handlers.ts:536`
- **Change:** Sections: shared folders, agents only, server only, name prefixes, junk names, scanner extras. Each program builds its set from the sections it uses today. The server reads a generated copy in `_shared/`. Remove the functions used only by tests, with those tests.
- **Behavior when done:** One file shows every rule and every difference.
- **Depends on:** step 1
- **You'll know it worked when:** the step 1 test passes without being edited, and both agents build
- **Who:** `lead-only` — a mistake would add or hide files in production

### Step 3. Generate the copies

- **Where:** new `scripts/sync-shared-copies.mjs` with a list of originals and copies; `apps/worker/vendor/*`; `model-pool-core.ts`; `ingestion-rules.ts`; the rules file
- **Change:** The script writes each copy with a "generated from" first line and has a `--check` mode that fails on any difference. Choose `_shared/` as the original, except for the rules file. Run it once and commit the result. Add `--check` as an advisory CI step.
- **Behavior when done:** Editing an original and running one command updates every copy.
- **Depends on:** step 2
- **You'll know it worked when:** `node scripts/sync-shared-copies.mjs --check` passes, and fails after a one-character change to any copy
- **Who:** `helper-ok` — the file list, rule and test are exact
- **Stop and ask the lead if:** a copy has a difference that is not only line breaks or the one type in section 5

### Step 4. Replace the skipping tests

- **Where:** `src/test/worker-tag-contract-sync.test.ts`, `src/test/worker-group-contract-sync.test.ts`
- **Change:** Keep the behavior checks and remove the "skip when changed" condition. Correct `docs/KNOWN_QUIRKS.md` sections 9 and 10, and the canary-file list in the same document, to point at the single source.
- **Behavior when done:** The comparison always runs.
- **Depends on:** step 3
- **You'll know it worked when:** both tests run with an uncommitted change present
- **Who:** `helper-ok` — it is a small edit with a clear test
- **Stop and ask the lead if:** a test then fails on unchanged code

### Step 5. Prove it live

- **Where:** Settings, scan status and diagnostics
- **Change:** Before release, record the counters of a recent full scan. After the server and both agents are updated, compare the next full scan.
- **Behavior when done:** The number of files accepted and refused does not change, apart from new files.
- **Depends on:** steps 2 and 3 deployed, with a bridge agent version bump
- **You'll know it worked when:** both sets of counters are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| External input | Hostile or awkward case | Required result | Test |
|---|---|---|---|
| Folder name from the file server | mixed case, such as `Temp` | same answer as today in each program | `path rules ignore letter case as today` |
| Folder name from the file server | a file, not a folder, named `TEMP` | accepted | `a file named TEMP is not an excluded folder` |
| Path from an agent | excluded folder deep in the path | refused by the server | `an excluded folder is found at any depth` |
| Path from a Windows agent | backslashes | same answer as with forward slashes | `agent path rules accept both separators` |
| File name from the file server | `~$budget.xlsx` | refused as junk | `office temporary files stay junk` |
| File name from the file server | `seafile-ignore.txt` | never recorded | `the canary file is ignored by every program` |
| Rules data file | section missing or empty | build or test fails | `path rules refuse an empty section` |

## 10. Tests required

- The tests in the table, in `src/test/path-rules-contract.test.ts` and the present `path-filters.test.ts`.
- `sync-shared-copies --check` tests: match, changed copy, missing copy, missing original.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- The agents load `@popdam/path-filters` as a built package. The JSON file must be included in the build, in the `.tgz` file and in the bridge container; `apps/bridge-agent/Dockerfile` checks that the package loads.
- A change in `packages/path-filters/**` starts both agent publish workflows. The office agent updates only with a version bump.
- Agents update at different times from the server. Because results do not change, a mix of versions is safe.
- Edge functions import JSON with `with { type: "json" }`. Check that the deploy tool accepts it, or generate a `.ts` file.
- `apps/worker/Dockerfile` copies each vendor file by name.
- Do not edit the bridge agent's self-update code (decision of June 9, 2026).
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

- [x] Each rule has one original, and every copy is generated and compared.
- [x] The differences between programs are listed in the data file.
- [ ] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** A name moved to the wrong section would hide or add files. Step 1 records every name first.

**Rollback:** Revert the pull request, and release the previous agent version if one went out.

**Open questions:** Should folders named `TEMP`, `__OLD`, `_old`, `sample` and `recovered` be ignored by every program? This is a business choice and can be made later. The work does not wait for it, and today's behavior stays until then.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2061 (Keep one copy of each shared rule).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2, 5. Hand these to your helper, in this order, once their dependencies are met: 1, 3, 4.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Every copy is listed with its original and its difference.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. Copies that differ on purpose are kept out of scope by name.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
