---
summary: Issue 2037 plan, medium severity security finding. Lock the package versions used to build the desktop helper and embedding service. Read its STATUS first.
kind: plan
status: open
read-when: Implementing issue 2037, or changing the code its section 5 names
---

# Plan: Lock the package versions used to build the desktop helper and embedding service (u2giants/popdam3#2037)

Issue: https://github.com/u2giants/popdam3/issues/2037

Handoff: [HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md](../../HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md)

Audit report: [docs/audit-2026-12-24-security.md](../audit-2026-12-24-security.md)

Severity: **Medium**. A harmful release of any one package could be built into the program installed on employees' computers.

Written December 24, 2026 by Claude from the December 24 security audit. Plan only; nothing has been changed. Code references are to `origin/main` at `1196c7b2`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Create the helper lockfile | ✅ done | helper-ok | `apps/popdam-helper/package-lock.json`, made with Node 20.20.2 and npm 10.8.2; a clean copy installs and builds, and both Mac types install their own packages |
| 2 | Audit the locked set | ✅ done | lead-only | [Results](https://github.com/u2giants/popdam3/issues/2037#issuecomment-8047607934): no minor update clears a finding; Electron 31 support ended January 14, 2025 |
| 3 | Build with npm ci | ✅ done | helper-ok | [Both installers built from the lock without publishing](https://github.com/u2giants/popdam3/issues/2037#issuecomment-8048382488); every package inside them matches it |
| 4 | Lock the Python packages | ✅ done | lead-only | `requirements.txt`, made by `pip-compile` from `requirements.in`; 48 packages equal to the running image. The image builds and `test_fixed_query_keeps_its_vector` passes |
| 5 | Prove it live | 🔄 partly done | lead-only | [Proof](https://github.com/u2giants/popdam3/issues/2037#issuecomment-8052756527): search, the Windows update to 1.4.29, and a check-out and check-in with a local test folder. **Waiting:** a staff check-in to the file server from 1.4.29. **Not provable now:** check-out and check-in on a real Mac, because no Mac is available |

## 1. The goal

The desktop helper and the embedding service are built from exact, reviewed package versions, so a bad package released today cannot slip into tomorrow's build.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app), Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy), a Railway worker (`apps/worker/`), an on-site bridge agent in a container on the NAS (`apps/bridge-agent/`), Windows render agents (`apps/windows-agent/`), a desktop helper (`apps/popdam-helper/`) and an embedding service (`apps/text-embed/`). Repository: `u2giants/popdam3`, default branch `main`, which deploys through GitHub Actions.

## 3. What triggered this work

On December 24, 2026 the owner asked for a full security audit of this repository, with a plan filed for each finding. The audit read the build workflow and found no lockfile for the helper. No harmful package was found.

## 4. Scope

**In:**

- `apps/popdam-helper/` lockfile and its publish workflow.
- `apps/text-embed/` Python requirements and Dockerfile.

**NOT in this plan:**

- Signing the installer.
- Upgrading the helper to a new Electron major version; list it as a follow-up if step 2 shows it is unsupported.
- The other apps, which already have lockfiles.

## 5. Current state of the code

- `.github/workflows/publish-popdam-helper.yml:52,117` runs `npm install`. The cache keys at `:48,113` name `apps/popdam-helper/package-lock.json`, which does not exist.
- `apps/popdam-helper/package.json` uses ranges: `electron ^31.7.7`, `electron-updater ^6.3.9`, `electron-builder ^24.13.3`, `vite ^5.4.6`.
- `apps/text-embed/requirements.txt` sets minimum versions only (fastapi, uvicorn, torch, pillow), and `transformers` within a small range. The Dockerfile installs `torch` separately without a version.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

Each build takes whatever versions are newest that day. Two builds of the same commit can differ, the vulnerable set is unknown, and nothing in a pull request shows a package changed. The helper matters most: it runs on staff computers, handles design files and updates itself. The missing lockfile also means the workflow's cache key never changes.

## 7. Approaches considered and rejected

- Exact versions in `package.json` alone: packages those packages bring in would still float.
- Copying another app's lockfile: the dependencies differ.

## 8. Design decisions

**Locked (December 24, 2026, by this audit unless a source is named):**

- The helper installs with `npm ci` from a committed lockfile.
- Python packages are installed with exact versions and hashes.

**Open, for the implementer to decide:**

- The tool that writes the Python lock: `pip-compile --generate-hashes` or `uv pip compile --generate-hashes`. Use whichever is already in use at POP.

## 9. The plan

### Step 1. Create the helper lockfile

- **Where:** `apps/popdam-helper/package-lock.json`
- **Change:** Generate it with the Node version the workflow uses, without raising major versions, and check that it holds the optional packages for both Windows and Mac.
- **Behavior when done:** The version set is recorded.
- **Depends on:** nothing
- **You'll know it worked when:** `npm ci` followed by `npm run build` works in a clean checkout
- **Who:** `helper-ok` — one generated file with a clear check
- **Stop and ask the lead if:** `npm ci` fails on either system

### Step 2. Audit the locked set

- **Where:** the new lockfile
- **Change:** Run `npm audit`. Fix what a minor update fixes, and record whether Electron 31 still gets security fixes from its makers.
- **Behavior when done:** Known flaws are visible.
- **Depends on:** step 1
- **You'll know it worked when:** the results are on this issue, and any major upgrade has its own follow-up
- **Who:** `lead-only` — it decides what must be upgraded now

### Step 3. Build with npm ci

- **Where:** `.github/workflows/publish-popdam-helper.yml:52,117`
- **Change:** Replace `npm install` with `npm ci` in both jobs.
- **Behavior when done:** A build fails if the lockfile and `package.json` disagree.
- **Depends on:** step 1
- **You'll know it worked when:** a workflow run on the branch builds both installers without publishing a release
- **Who:** `helper-ok` — two one-line edits
- **Stop and ask the lead if:** the workflow cannot run without publishing

### Step 4. Lock the Python packages

- **Where:** `apps/text-embed/requirements.txt`, a generated lock file and the `Dockerfile`
- **Change:** Keep the current file as the input, generate a lock with exact versions and hashes for Linux and the CPU build of torch, and install only from it with `--require-hashes`.
- **Behavior when done:** Each image has the same packages.
- **Depends on:** nothing
- **You'll know it worked when:** the image builds, its built-in test stage passes, and a fixed query gives the same vector as the running service within normal rounding
- **Who:** `lead-only` — a changed vector would quietly damage search

### Step 5. Prove it live

- **Where:** one Windows and one Mac test computer, and the embedding service
- **Change:** Publish through the normal workflow. Confirm the helper updates itself and completes one check-out and check-in, and that search still works.
- **Behavior when done:** Users notice nothing.
- **Depends on:** steps 2 to 4 merged
- **You'll know it worked when:** versions and results are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A: this changes which packages are built, not how outside data is read.

## 10. Tests required

- `npm ci` in the publish workflow, which fails on any mismatch.
- The embedding service's existing `test_main.py`, run in its Docker test stage.
- `fixed query keeps its vector`, added to `test_main.py` with a tolerance.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Use a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Database structure changes go through `popcre/shared-db` (load the `shared-db-change` skill, claim the exact objects on its issue first), never a migration in this repository and never an edit under `shared-db/`.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or NAS paths, and no working attack input beyond what a named test needs.
- A lockfile made on Windows can miss Mac packages. Check both.
- Torch comes from its own package index; the lock must name that index.
- The embedding model names and versions must not change; stored vectors depend on them.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run dev` for the web app. Edge-function tests run under Vitest with the root suite (`npm test`).
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value. Edge-function secrets are Supabase project secrets.

## 13. Definition of done, risks and open questions

**Done when:**

- [x] Building the same commit twice gives the same package versions for both apps.
- [x] Tests in section 10 are added and CI is green on the pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue. Step 5 lists what is still waiting.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** The first locked versions may differ from the last published build. Steps 1 and 5 catch that.

**Rollback:** Revert the pull request, and publish the previous helper version again with a higher version number.

**Open questions:** None. Electron 31 is no longer supported (step 2); the major upgrade is its own follow-up.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2037 (Lock the package versions used to build the desktop helper and embedding service).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2, 4, 5. Hand these to your helper, in this order, once their dependencies are met: 1, 3.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Both apps have named files, commands and checks.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
