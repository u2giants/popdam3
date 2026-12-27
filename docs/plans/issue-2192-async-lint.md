---
summary: "Issue 2192 plan, best-practices review rank 10 of 11. Have lint catch forgotten async failures, and fix the ones people see. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2192, or changing the code its section 5 names
---

# Plan: Have lint catch forgotten async failures, and fix the ones people see (issue 2192)

Issue: https://github.com/u2giants/popdam3/issues/2192

Handoff: [HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md](../../HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md) · Review report: [audit-2026-12-24-best-practices.md](../audit-2026-12-24-best-practices.md)

Impact rank: **10 of 11** in the best-practices review. Severity: **Low**. No tool notices when code forgets to handle a failed background step. A few such slips can already tell people "copied" or save a bad download when the real thing did not happen.

Written December 24, 2026 from the best-practices review of `main` at `4af2d58d9`. The STATUS table records progress. The December 27 recheck at `294fa5b1b` found that the old PopSG agent tab was gone. The current Settings copy control also reported success after falling back to a manual prompt, so step 1 covers that control and keeps its prompt.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Fix the slips people can see | ✅ live | helper-ok | [#2684](https://github.com/u2giants/popdam3/pull/2684), [live proof](https://github.com/u2giants/popdam3/issues/2192#issuecomment-8126235297). |
| 2 | Turn on the rules | ✅ active in CI | lead-only | [#2695](https://github.com/u2giants/popdam3/pull/2695) passed [CI](https://github.com/u2giants/popdam3/actions/runs/52146047677) with 121 warnings and zero errors. Basic lint took 15.1 s locally. The separate pass took 26.6 s including the fixture. |
| 3 | Clear the findings that matter | Blocked on bridge release | lead-only | [Worker](https://github.com/u2giants/popdam3/issues/2192#issuecomment-8126864081) and [Windows](https://github.com/u2giants/popdam3/issues/2192#issuecomment-8127376972) are live with zero findings. [Both websites](https://github.com/u2giants/popdam3/issues/2192#issuecomment-8127408046) are live with 69 advisory findings. [Bridge draft #2701](https://github.com/u2giants/popdam3/pull/2701) passed CI at zero findings and awaits the coordinated version. |
| 4 | Prove it live | Browser behavior verified. Screenshot attachment blocked. | lead-only | [Desktop and mobile tests](https://github.com/u2giants/popdam3/issues/2192#issuecomment-8126235297) proved clipboard failure and success, a refused installer error page, and a normal installer download. The screenshots are preserved privately. |

- [ ] live proof

## 1. The goal

When a copy, download or sign-in check fails, the person is told. New code that forgets to handle such a failure is pointed out while it is being written.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); a Windows render agent (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a review of this repository against current best practices, with a plan filed for each finding. The review ran the lint rules that understand types, in a private copy of the settings, for the website, the worker and both agents.

## 4. Scope

**In:**

- Lint rules for forgotten or misused promises and for outdated features.
- The user-visible slips listed in section 5.

**NOT in this plan:**

- The 349 existing "any type" warnings. [Issue 2109](https://github.com/u2giants/popdam3/issues/2109) removes some of them.
- Background commands in the agents: [issue 2188](https://github.com/u2giants/popdam3/issues/2188).
- Making lint block merges on these rules, which an owner ruling of October 30, 2026 rules out.

## 5. Current state of the code

- `eslint.config.js` uses the basic recommended rules, which do not use types. It gives 0 errors and 378 warnings today.
- **Copy buttons that say "copied" even on failure:** `src/pages/DownloadsPage.tsx:40`, `src/pages/SetupPage.tsx:15`, `src/components/settings/PopSGAgentTab.tsx:134`, `src/components/settings/windows-agent/shared.tsx:10`. `src/pages/settings/AgentStatusSection.tsx:16` handles failure and is the pattern to copy.
- **Download that can save an error page as an installer:** `src/pages/DownloadsPage.tsx:18-36` `useBlobDownload` never checks `res.ok`, and only writes failures to the console.
- **Sign-in check with no failure handler:** `src/hooks/useAuth.tsx:38` and `src/pages/ResetPasswordPage.tsx:31` call `auth.getSession()`.
- **Windows agent:** `applyCloudConfig(response)` is called without waiting (`src/index.ts:474`, `:930`). **Worker:** `shared-ai-config.ts:252`.
- Outdated features in use: two `Buffer.slice` calls, and one in `PopAdminEmbed.tsx:82`.
- The trial lint settings were not kept. See STATUS for the current implementation.

## 6. Findings and root cause

| Program | Not waited for | Misused | Throws something odd | Outdated |
|---|---|---|---|---|
| Website | about 200 | 184 | 7 | 1 |
| Worker | 1 | 0 | 2 | 0 |
| Bridge agent | 5 | 0 | 0 | 1 |
| Windows agent | 7 | 28 | 0 | 1 |

- About 160 of the website's "not waited for" are calls that refresh data on screen. They are harmless.
- Most of the 184 "misused" are ordinary button handlers. The setting in section 8 leaves them out.
- `useAuth.tsx`: if that first call failed, the loading spinner could stay. This is from reading and was not reproduced.
- The trial covered non-test files. The website's first count may include a few copied files, so count again in step 2.
- The December 27, 2026 baseline from the five advisory rules was 84 website, 4 worker, 3 bridge agent and 30 Windows agent warnings. The fixture confirmed a forgotten promise is reported and a regular query invalidation is allowed.
- The website follow-up reduced the count from 84 to 69 warnings, with zero errors. It preserves query failure details, handles subscription cleanup errors, and replaces the deprecated agent-status query method. The remaining website warnings are advisory.

## 7. Approaches considered and rejected

- Turning on the whole type-aware rule set: hundreds of style findings would bury the useful ones.
- Writing `void` in front of everything to quiet the rule: it hides the finding without handling the failure.
- Fixing all 200 by hand: about 160 are harmless.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Rules: `no-floating-promises`, `no-misused-promises` with `checksVoidReturn: { attributes: false }`, `await-thenable`, `only-throw-error`, `no-deprecated`.
- New rules are warnings and never block a merge.
- `void` is allowed only where failing is truly harmless, with a short reason unless it is a data refresh.

**Open, for the implementer to decide:**

- Whether to exempt data-refresh calls in the rule's own settings (`allowForKnownSafeCalls`) or with `void`. Prefer the setting if it works with the installed version.

## 9. The plan

### Step 1. Fix the slips people can see

- **Where:** the copy, download and sign-in items in section 5
- **Change:** Add `src/lib/copy-text.ts`, which waits for the copy and says "Copied" or "Could not copy. Select the text and copy it yourself." Use it in the four places. In `useBlobDownload`, check `res.ok` and show a message on failure. For `getSession`, end the loading state and treat the person as signed out if it fails.
- **Behavior when done:** The screen never claims something that did not happen, and never saves an error page as an installer.
- **Depends on:** nothing
- **You'll know it worked when:** tests cover a refused copy, a 404 download (no file saved, message shown) and a failing session check (sign-in page, no endless spinner)
- **Who:** `helper-ok` — named places and fixed wording
- **Stop and ask the lead if:** a failing session check could sign out a person whose connection only dropped for a moment

### Step 2. Turn on the rules

- **Where:** `eslint.config.js`, `package.json`
- **Change:** Add the rules in section 8 for non-test files of the website, worker and both agents, using each program's own TypeScript settings through `projectService`. Set them to warn. Measure the time before and after; if it more than doubles, put them in a separate `lint:types` command that runs beside the current one and may fail.
- **Behavior when done:** `npm run lint` points out a forgotten failure.
- **Depends on:** nothing. Only one session at a time edits `ci.yml`
- **You'll know it worked when:** a sample with one forgotten promise is reported, a data refresh is not, and today's checks still pass
- **Who:** `lead-only` — settings here affect every later change

### Step 3. Clear the findings that matter

- **Where:** worker (3), bridge agent (6), Windows agent (36), then the rest of the website
- **Change:** Handle the failure or wait for the step. For `applyCloudConfig`, wait for it only after checking that this does not delay check-ins; otherwise add a logged `.catch()`. Replace the outdated features. One program per pull request.
- **Behavior when done:** Each remaining warning is a real question, not noise.
- **Depends on:** step 2; coordinate the agents with issue 2188
- **You'll know it worked when:** the worker and both agents report none, the website count is recorded, and all tests pass
- **Who:** `lead-only` — waiting where code did not wait before changes the order of events

### Step 4. Prove it live

- **Where:** https://dam.designflow.app, Downloads and Setup pages
- **Change:** After release, refuse clipboard access in the browser and press Copy. Block one download address and press Download. Then try both normally.
- **Behavior when done:** As described in section 1.
- **Depends on:** step 1 deployed
- **You'll know it worked when:** screenshots and the deployed commit are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| Outside input | Hostile case | Test |
|---|---|---|
| Download answer | 404 or 500 with an HTML page | `DownloadsPage` test: nothing saved, message shown |
| Browser clipboard | refused or missing | `copy-text.test.ts`: honest message |
| Session check | throws | `useAuth` test: loading ends |

## 10. Tests required

- `copy-text.test.ts`, the `DownloadsPage` and `useAuth` cases, and a small test that runs the lint settings on a sample file.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Type-aware lint needs each program's packages installed and `packages/path-filters` built.
- `packages/agent-common/sync.mjs` must run inside an agent's folder. Run from the root, it writes a stray `src/common/`.
- The server functions run on Deno and are not covered. Issue 2055 gives them type checks first.
- `useAuth.tsx` decides who is signed in. Keep its order of events.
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

- [x] Copy and download tell the truth.
- [x] The five rules run on the website, worker and both agents.
- [ ] The worker and agents have no findings, and the website's count is recorded.
- [ ] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** Low for steps 1 and 2. Step 3 can change timing, so each program ships apart.

**Rollback:** Revert the pull request for that program.

**Open proof:** The bridge still needs its coordinated, versioned deployment. The browser screenshot upload is blocked. Website lint ended at 69 advisory warnings. Its separate lint step and fixture took 26.6 seconds locally.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2192 (Have lint catch forgotten async failures, and fix the ones people see).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2, 3, 4. Hand these to your helper, in this order, once their dependencies are met: 1.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. "Depends on" lines and section 4 name the other issues involved.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. Section 6 says which counts are harmless and which matter.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
