---
summary: "Issue 2111 plan, architecture review rank 8 of 8. Retire the unused 'several databases' agent mode and the dead PopSG Connection screen. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2111, or changing the code its section 5 names
---

# Plan: Retire the unused "several databases" agent mode and the dead PopSG Connection screen (issue 2111)

Issue: https://github.com/u2giants/popdam3/issues/2111

Handoff: [HANDOFF.d/2026-12-24T2002Z-916-alien-claude-architecture-plans.md](../../HANDOFF.d/2026-12-24T2002Z-916-alien-claude-architecture-plans.md) · Review report: [audit-2026-12-24-architecture.md](../audit-2026-12-24-architecture.md)

Impact rank: **8 of 8** in the architecture review. Severity: **Low**. Both agents carry code to serve several separate databases, which PopDAM no longer has. A Settings screen for it offers a button that always fails.

Written December 24, 2026 by Claude from the December 24, 2026 architecture review. Plan only; nothing has been changed. Code references are to `main` at `39dda186c`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Check every machine | ✅ done December 25, 2026 | lead-only | No machine uses the mode: [result](https://github.com/u2giants/popdam3/issues/2111#issuecomment-8067523728) |
| 2 | Remove the dead screen | ✅ live December 25, 2026 | helper-ok | [#2448](https://github.com/u2giants/popdam3/pull/2448), version `bb3deb8c`, [screenshot](../verification/2026-12-25-issue-2111-agents-page.png) |
| 3 | Remove the agent mode | ✅ live December 26, 2026 | lead-only | Bridge [#2451](https://github.com/u2giants/popdam3/pull/2451), merged inside [#2321](https://github.com/u2giants/popdam3/pull/2321) (1.17.23); Windows [#2452](https://github.com/u2giants/popdam3/pull/2452) (0.17.7.279) |
| 4 | Correct the guides | ✅ done December 26, 2026 | helper-ok | [#2453](https://github.com/u2giants/popdam3/pull/2453) |
| 5 | Prove it live | ✅ done December 26, 2026 | lead-only | [Both agents, a scan and its pictures](https://github.com/u2giants/popdam3/issues/2111#issuecomment-8109063393) |

- [x] live proof

## 1. The goal

Settings shows only things that work, and the agents carry no start-up mode that nobody uses. Nothing that is in use today stops.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for an architecture review of this repository, with a plan filed for each finding. The review found a screen that asks the server for something the server does not handle, and followed it to the agent mode it was made for.

## 4. Scope

**In:**

- Settings, Agents, "PopSG Connection" (`src/components/settings/PopSGAgentTab.tsx`).
- The several-databases start-up mode in both agents, if step 1 shows that nobody uses it.
- The guides that describe them.

**NOT in this plan:**

- PopSG itself, its library, crawl and settings.
- Normal pairing of an agent.
- The bridge agent's self-update.
- The lock that stops two programs preparing the reading service at once (`indra.provision.lock`). It stays.

## 5. Current state of the code

- PopSG has shared PopDAM's database since `950cfc95f` (April 27, 2026). That change removed the server's `create-popsg-pairing` action on purpose: "cross-project pairing is gone".
- The screen stayed. `PopSGAgentTab.tsx` still calls `create-popsg-pairing` and tells the reader to set a secret in "both Supabase projects". It is opened from `src/pages/SettingsPage.tsx:22`, `:170` and `:186`. The server answers "Unknown action".
- The mode: `apps/bridge-agent/src/tenant-supervisor.ts` (214 lines) and `apps/windows-agent/src/tenant-supervisor.ts` (208 lines), started from `apps/bridge-agent/src/index.ts:1829-1852` and `apps/windows-agent/src/index.ts:1533-1557` when the setting `TENANTS` is present. Without it, the agent starts normally.
- `docs/MULTI_TENANT_AGENTS.md` says the normal install does not use it.
- On the main file server only one bridge agent process was running on December 24, 2026, so the mode is not in use there. The Windows machine and the second file server were not checked.
- `docs/POPSG.md:121-129` still tells the reader to set up the agent with these settings.
- `apps/windows-agent/src/indra-provision.ts:337` mentions the mode in a comment about its lock.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

The mode was built when PopSG had its own database. When the two were joined, the server part was removed and the screen, the agent code and the guides were left.

The cost today is small: about 420 lines in the two programs that are hardest to update and test, a second way for each to start, and a screen that can only fail.

## 7. Approaches considered and rejected

- Repairing the screen: there is no second database to connect to.
- Removing the agent mode without looking at the machines: a setting on one of them could be using it.
- Keeping the mode in case it is needed: it can be brought back from history, and nobody tests it now.
- Sharing one copy of the mode between the agents: work on code nobody uses.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Look first, remove second. If any machine uses the mode, the agent code stays, and only the screen and wrong guides change.
- The screen goes first. It needs no agent release.
- The agent change ships with the next normal agent release and not in one of its own.
- After removal, an agent that finds `TENANTS` set stops with a clear message. It does not quietly start as something else.

**Open, for the implementer to decide:**

None.

## 9. The plan

Steps 2 and 3 do not wait for each other. Step 3 waits for step 1. Re-read the later steps before starting each one.

### Step 1. Check every machine

- **Where:** Each file server's agent container and the Windows machine
- **Change:** Read, without changing anything, whether `TENANTS` or `POPDAM_TENANT_CHILD` is set, whether files named `agent-config-<name>.json` exist, and how many agent processes run. Report yes or no only. Do not print the settings, which can hold keys.
- **Behavior when done:** It is known whether anyone uses the mode.
- **Depends on:** nothing
- **You'll know it worked when:** one yes-or-no line per machine is on this issue, without machine names or addresses
- **Who:** `lead-only` — the removal depends on it, and the settings can hold secrets

### Step 2. Remove the dead screen

- **Where:** `src/components/settings/PopSGAgentTab.tsx`; `src/pages/SettingsPage.tsx:22`, `:170`, `:186`
- **Change:** Delete the file, its import, its menu entry and its line. A saved link to that part of Settings opens the first Agents page.
- **Behavior when done:** Settings, Agents has no "PopSG Connection". Normal pairing is unchanged.
- **Depends on:** nothing; take turns with issues 2059 and 2062 on Settings screens
- **You'll know it worked when:** a search for `create-popsg-pairing` and `PopSGAgentTab` finds nothing in `src/`; a test opens Agents with the old link; a screenshot is on this issue
- **Who:** `helper-ok` — each line is named
- **Stop and ask the lead if:** another screen uses the component

### Step 3. Remove the agent mode

- **Where:** both `tenant-supervisor.ts` files; `apps/bridge-agent/src/index.ts:1829-1852`; `apps/windows-agent/src/index.ts:1533-1557`
- **Change:** If step 1 found no use, delete the files and the branch that starts them. If `TENANTS` is set, log "This agent no longer supports TENANTS" and exit. Keep the normal start, including the Windows agent's repeated tries. Keep `POPDAM_DATA_FILE` and `POPDAM_DATA_DIR`, which a normal install may use.
- **Behavior when done:** A normal agent starts exactly as before.
- **Depends on:** step 1
- **You'll know it worked when:** both agents build; a test covers a normal start and a start with `TENANTS` set; the existing suites pass
- **Who:** `lead-only` — a start-up mistake would stop the agents, which are hard to reach

### Step 4. Correct the guides

- **Where:** `docs/MULTI_TENANT_AGENTS.md`, `docs/POPSG.md:121-129`, `docs/agents-reference.md:359`, `docs/architecture.md:45`, `docs/WINDOWS_AGENT_RUNBOOK.md:339`, the comment in `indra-provision.ts:337`
- **Change:** Delete the first and its index row. Replace the PopSG steps with the normal pairing steps. Remove the setting from the others.
- **Behavior when done:** No guide tells anyone to set `TENANTS`.
- **Depends on:** step 3
- **You'll know it worked when:** a search for `TENANTS` finds only the refusal, its test and dated history
- **Who:** `helper-ok` — each place is named
- **Stop and ask the lead if:** a guide describes a use that step 1 did not cover

### Step 5. Prove it live

- **Where:** Agent status page, after the next agent release
- **Change:** Check that each agent reports the new version, checks in, makes a thumbnail and takes in a file.
- **Behavior when done:** Agents work as before.
- **Depends on:** step 3
- **You'll know it worked when:** versions, times and results are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A: this removes a start-up mode and a screen. The one input, the `TENANTS` setting, is tested in step 3.

## 10. Tests required

- The tests in steps 2 and 3.
- `apps/bridge-agent` and `apps/windows-agent` build and test suites.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Never remove something in use. If step 1 cannot reach a machine, report the step blocked and leave the agent code alone.
- The bridge agent ships only with a version bump, and its self-update must not be redesigned (`docs/decisions/2026-06-09-bridge-self-updater-do-not-modify.md`).
- Only one machine runs the Windows agent at a time. See `docs/WINDOWS_AGENT_RUNBOOK.md` section 9.
- A long read on a file server can be cut off after 25 seconds. Keep checks small.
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

- [x] The "PopSG Connection" screen is gone.
- [x] The agent mode is removed, or the machine that uses it is recorded and the code kept.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** An agent that uses the mode would stop. Step 1 and the clear refusal message guard against that.

**Rollback:** Screen: revert the pull request. Agent: publish the previous version again.

**Open questions:** Whether the Windows machine or the second file server uses the mode. Step 1 answers it.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2111 (Retire the unused "several databases" agent mode and the dead PopSG Connection screen).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 3, 5. Hand these to your helper, in this order, once their dependencies are met: 2, 4.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Section 9 also says which other issues must land first.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
