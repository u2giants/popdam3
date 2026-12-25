---
summary: "Issue 2184 plan, best-practices review rank 2 of 11. Make Windows agent updates deliver the runtime and packages, not only the code. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2184, or changing the code its section 5 names
---

# Plan: Make Windows agent updates deliver the runtime and packages, not only the code (issue 2184)

Issue: https://github.com/u2giants/popdam3/issues/2184

Handoff: [HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md](../../HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md) · Review report: [audit-2026-12-24-best-practices.md](../audit-2026-12-24-best-practices.md)

Impact rank: **2 of 11** in the best-practices review. Severity: **Medium**. The Windows agent updates only its own code, never the runtime or packages it runs on, yet reports the new version. A security fix can look delivered when it is not.

Written December 24, 2026 by Claude from the December 24, 2026 best-practices review. Plan only; nothing has been changed. Code references are to `main` at `4af2d58d9`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Give each release a runtime fingerprint | ✅ done | lead-only | #2237 (694c6fb4), live as 0.17.7.262 on December 24, 2026, 7:41 PM EST |
| 2 | Refuse a code update the machine cannot run | ✅ done | lead-only | #2237 and #2261 (b55a473a), live December 24, 2026, 8:27 PM EST. The code installed on the live machine accepts the current release and refuses the Node 24 build |
| 3 | Show it in Settings | 🟡 ready, not merged | helper-ok | #2246, waiting for its place in the website queue on #2053 |
| 4 | Make the build repeatable, on a supported runtime | 🟡 built and rehearsed, not merged | lead-only | #2283 (draft). Merges last of the runtime changes, just before step 5 |
| 5 | Install it once and prove it live | ⬜ open | lead-only | Upgrade in place rehearsed on a clean Windows runner; not run on the live machine. A real render on the new version is also still to be shown |

- [ ] live proof

## 1. The goal

When PopDAM says the Windows agent is up to date, everything it runs on is up to date too: its code, its Node runtime and its packages. If part of an update needs the installer, PopDAM says so plainly.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); a Windows render agent (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a review of this repository against current best practices, with a plan filed for each finding. The review looked for unsupported runtimes, found that the agent ships Node 20, and then traced how an upgrade would reach the machine. It would not.

## 4. Scope

**In:**

- What the Windows release contains, what the self-updater replaces, and what the agent reports about itself.
- Moving the shipped runtime to a supported Node version and testing on that same version.
- Reproducible installs in `publish-windows-agent.yml`.

**NOT in this plan:**

- Choosing new versions of `sharp` and other flawed packages: [issue 2036](https://github.com/u2giants/popdam3/issues/2036). Its Windows live proof depends on this plan.
- The bridge agent's self-updater, which must not be modified (`docs/decisions/2026-06-09-bridge-self-updater-do-not-modify.md`).
- Time limits on the download: [issue 2187](https://github.com/u2giants/popdam3/issues/2187).
- Signing the installer.

## 5. Current state of the code

- `.github/workflows/publish-windows-agent.yml` builds two files. The installer holds `node.exe`, `dist` and `node_modules`. `popdam-windows-agent-dist.zip` holds only `dist` plus `package.json`.
- `apps/windows-agent/src/updater.ts`, `applyUpdate` (from line 265), downloads only the zip, checks it, swaps `dist`, and copies the new `package.json` over the old one.
- The shipped runtime is fixed at Node `v20.19.0`. The workflow also builds on Node 20, while `.github/workflows/ci.yml` tests the agent on Node 24.
- The workflow uses `npm install`, not `npm ci`, and `typescript@5` without a lock for `packages/path-filters`.
- After an update, `postRestartHealthCheck` (`updater.ts:430`) can restore the old `dist`. It runs from inside the new code.
- One Windows agent is registered and active, on version `0.17.7.261` (read-only production check, December 24, 2026).
- `docs/WINDOWS_AGENT_RUNBOOK.md` section 7 describes the self-updater. It does not say that the runtime and packages stay behind.
- Nothing for this plan is started.

## 6. Findings and root cause

- **Reported version and reality differ.** The updater writes the new `package.json`, so the agent reports the new version while its packages and runtime are whatever the last installer put there.
- **The same gap can stop the agent.** If new code needs a package that is not on the machine, Node stops before any of our code runs. The rollback is in that code, so it never runs, and the launcher restarts the agent every 5 seconds without end. The endless restart follows from reading; it was not tried. The first half has happened: `docs/WINDOWS_AGENT_RUNBOOK.md` (fault table, row 5) records the agent crashing at start with "Cannot find module" after a manual install left out one package.
- **Node 20 has had no security fixes since April 30, 2026.** Node 24 is supported until April 30, 2028 and Node 26 until April 30, 2029 (endoflife.date, read December 24, 2026).
- The agent opens design files that come from outside the company, which is why old packages matter here.
- Agent packages have rarely changed, which is probably why nobody noticed. Dependabot now proposes changes regularly.
- What is installed on the machine today was not checked.

## 7. Approaches considered and rejected

- Putting `node.exe` and `node_modules` in the self-update zip and overwriting them: Windows does not let a running program or a loaded native file be replaced in place, so an update could stop halfway.
- Versioned folders with a small starter program: it works, but adds moving parts for one machine whose packages change a few times a year. Reconsider if the number of machines grows.
- Bundling everything into one JavaScript file: `sharp`, `mupdf` and `tesseract.js` carry native or data files that do not bundle.
- Reinstalling by hand without telling the updater: the next package change would be missed the same way.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- The self-updater keeps updating code. A release whose runtime or packages differ from the machine's needs the installer, and the updater must refuse it and say so.
- The version under test and the version shipped are the same, read from one file.
- The shipped runtime moves to Node 24, the version CI already tests for this agent.
- An AI session runs the installer; staff are not asked to.

**Open, for the implementer to decide:**

- How to compute the fingerprint in step 1. A hash of `package-lock.json` plus the Node version is enough.

## 9. The plan

### Step 1. Give each release a runtime fingerprint

- **Where:** `publish-windows-agent.yml`; new `apps/windows-agent/.node-version`; `apps/windows-agent/src/config.ts`
- **Change:** Compute `runtime_id` from the Node version and the agent's `package-lock.json`, leaving out the agent's own version number. Write it to a file next to `node.exe` in the installer only, never in the zip. Add the same value to the `WINDOWS_LATEST_BUILD` record. The agent reads its installed file at start and sends `runtime_id` and `process.version` with its version information. If the file is missing, it reports `unknown`.
- **Behavior when done:** PopDAM can compare what a machine runs on with what the release needs.
- **Depends on:** nothing
- **You'll know it worked when:** a test shows the value is the same for the same packages and changes when a package or the Node version changes; the published zip does not contain the file
- **Who:** `lead-only` — the rest depends on this being honest

### Step 2. Refuse a code update the machine cannot run

- **Where:** `apps/windows-agent/src/updater.ts` `performUpdateCheck` and `update-guard.ts`; `supabase/functions/agent-api/index.ts` where it answers `get-latest-build`
- **Change:** Pass `runtime_id` through. When it differs from the installed one, do not swap. Set a clear state, "This update needs the installer", and report it once per release. A release without the field behaves as today. For a machine that reports `unknown`, see the second gotcha in section 11.
- **Behavior when done:** The agent keeps working on its old version and says what it needs. It cannot fall into a restart loop because of a missing package.
- **Depends on:** step 1. `agent-api/index.ts` is edited by one session at a time
- **You'll know it worked when:** `update-guard` tests cover same id (updates), different id (refuses, reports once), missing on the machine, and missing in the release
- **Who:** `lead-only` — it decides whether a production machine updates

### Step 3. Show it in Settings

- **Where:** `src/components/settings/windows-agent/AgentStatus.tsx`
- **Change:** Show the Node version, and an "Installer needed" badge when the ids differ, in the style of the bridge panel's "Build mismatch" badge.
- **Behavior when done:** "Up to date" is shown only when code and runtime both match.
- **Depends on:** step 2
- **You'll know it worked when:** component tests cover match, mismatch and unknown
- **Who:** `helper-ok` — a small display change with a pattern to copy
- **Stop and ask the lead if:** the agent's stored information lacks a needed field

### Step 4. Make the build repeatable, on a supported runtime

- **Where:** `publish-windows-agent.yml`, `ci.yml` (Windows agent steps), `apps/windows-agent/package.json`
- **Change:** Read the Node version from `.node-version` for building, testing and the shipped `node.exe`, and set it to the current Node 24 release. Check the download against the published `SHASUMS256.txt`. Use `npm ci`. Lock the TypeScript version used for `path-filters`.
- **Behavior when done:** The runtime that is tested is the one that ships, and two builds of one commit contain the same packages.
- **Depends on:** step 2 already running on the machine, or the machine would accept code it cannot run
- **You'll know it worked when:** the agent's tests pass on that version, and the workflow prints the same version from the installer's own `node.exe`
- **Who:** `lead-only` — it changes what ships

### Step 5. Install it once and prove it live

- **Where:** the Windows agent machine; `docs/WINDOWS_AGENT_RUNBOOK.md`
- **Change:** Follow the runbook's unattended install (Option C). Copy the current install folder first so it can be put back. Confirm one thumbnail of each main file type, one PDF text reading, and the drive connection. Then write in the runbook which changes update by themselves and which need the installer.
- **Behavior when done:** The machine reports the new Node version and matching ids.
- **Depends on:** steps 1 to 4 merged; pair with the Windows step of issue 2036 so the installer runs once for both
- **You'll know it worked when:** Settings shows the new Node version with no badge, and the results are on this issue
- **Who:** `lead-only` — it is a live-proof judgment on a production machine

### Adversarial cases

| Outside input | Hostile case | Test |
|---|---|---|
| Latest-build record | `runtime_id` missing, empty or not text | `update-guard.test.ts`: treated as an old-style release |
| Latest-build record | `runtime_id` differs | `update-guard.test.ts`: no swap, state reported once |
| Installed fingerprint file | missing or damaged | config test: reports `unknown`, agent still starts |
| Node download in the build | checksum does not match | workflow step fails before packaging, tried once with a wrong sum on the branch |
| Existing address and checksum checks (#230) | must still refuse a wrong file | existing `update-guard.test.ts` stays green |

## 10. Tests required

- The `update-guard`, config and `AgentStatus` cases above. `npm test --prefix apps/windows-agent` stays green on the new Node version.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Order matters. Ship steps 1 and 2 as a normal code update while the packages are unchanged, so the running machine learns to refuse before anything needs refusing.
- The machine has no fingerprint file until the installer runs. Until step 5, treat `unknown` as "allowed only if the release's packages are the same as the release that introduced this check". Write that id into the code as the baseline.
- There are two launchers: one written inside the workflow and `scripts/windows-agent/popdam-launcher.bat`. `scripts/windows-agent/tests/launcher-restart.test.mjs` covers restarts.
- A preset file rewrites the agent's settings and pairs it again. Delete it after use and never record its contents.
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

- [ ] The live machine runs a supported Node version and reports it.
- [ ] A release that needs new packages is refused with a clear message, proved by a test.
- [ ] Build, test and shipped runtime come from one version file.
- [ ] The runbook explains when the installer is needed.
- [ ] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** There is one Windows agent, so a bad install stops Windows thumbnails until it is put back.

**Rollback:** Restore the copied install folder and restart the scheduled task or service. Revert the pull request.

**Open questions:** Whether the machine runs as a service or a scheduled task. The runbook's verify script tells you.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2184 (Make Windows agent updates deliver the runtime and packages, not only the code).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 4, 5. Hand these to your helper, in this order, once their dependencies are met: 3.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. "Depends on" lines and section 4 name the other issues involved.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. Section 5 records that there is one machine, which is why the simple route in section 8 is enough.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
