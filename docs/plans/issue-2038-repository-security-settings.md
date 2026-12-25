---
summary: Issue 2038 plan, medium severity security finding, done. GitHub scanning and private reports are on, and workflows may use only allowed, pinned actions.
kind: plan
status: done
read-when: Implementing issue 2038, or changing the code its section 5 names
---

# Plan: Turn on GitHub protections for this public repository (u2giants/popdam3#2038)

Issue: https://github.com/u2giants/popdam3/issues/2038

Handoff: [HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md](../../HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md)

Audit report: [docs/audit-2026-12-24-security.md](../audit-2026-12-24-security.md)

Severity: **Medium**. The repository is public, and the features that catch leaked passwords and known-vulnerable packages are off.

Written December 24, 2026 by Claude from the December 24 security audit. Plan only; nothing has been changed. Code references are to `origin/main` at `1196c7b2`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Record the current settings and the actions in use | ✅ done | helper-ok | [Saved settings and action list](https://github.com/u2giants/popdam3/issues/2038#issuecomment-8045687239) |
| 2 | Turn on the scanners | ✅ done | lead-only | [Every setting reads back on](https://github.com/u2giants/popdam3/issues/2038#issuecomment-8046589655). Dependabot security updates have been on since December 24, 2026, checked through the API again on December 25 |
| 3 | Scan the full history once | ✅ done | lead-only | [No exposed credential is still valid](https://github.com/u2giants/popdam3/issues/2038#issuecomment-8045963695) |
| 4 | Pin the remaining actions | ✅ done | helper-ok | [Pull request 2121](https://github.com/u2giants/popdam3/pull/2121). Four lines pinned to v4.4.0; `actions/checkout@v` finds nothing in `.github` |
| 5 | Tighten workflow rights | ✅ done | lead-only | [Each setting tested, then the real workflows on `main`](https://github.com/u2giants/popdam3/issues/2038#issuecomment-8075565164). The bridge, Windows agent, helper and search embedding publishers were tested without publishing; their next release is the final proof |
| 6 | Cover packages and private reports | ✅ done | helper-ok | GitHub accepted `.github/dependabot.yml` and `.github/SECURITY.md`. The first run covered workflow actions, npm, pip and Docker. Its first day opened 20 grouped pull requests: 12 were closed as `main` changed the same packages, and 8 are open. A few security jobs ended without a pull request because no fixed version fits yet |

## 1. The goal

If a password or key is ever committed by mistake, GitHub blocks it before the world can see it. Known-vulnerable packages raise an alert, outsiders can report a problem privately, and automated jobs have only the rights they need.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app), Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy), a Railway worker (`apps/worker/`), an on-site bridge agent in a container on the NAS (`apps/bridge-agent/`), Windows render agents (`apps/windows-agent/`), a desktop helper (`apps/popdam-helper/`) and an embedding service (`apps/text-embed/`). Repository: `u2giants/popdam3`, default branch `main`, which deploys through GitHub Actions.

## 3. What triggered this work

On December 24, 2026 the owner asked for a full security audit of this repository, with a plan filed for each finding. The audit read the repository settings through the GitHub API and every workflow file. A pattern search of the current files found no real secret; the full history was not searched.

## 4. Scope

**In:**

- Repository security settings.
- Default rights of workflow jobs and which actions may run.
- Unpinned actions in `doc-health.yml`.
- Dependency update settings, a `SECURITY.md`, and one secret scan of the history.

**NOT in this plan:**

- Making the repository private, which is the owner's choice.
- Rewriting history.
- Changing required checks or adding approvals.
- Upgrading packages.

## 5. Current state of the code

- Off: secret scanning, push protection, Dependabot security updates and private vulnerability reporting.
- `default_workflow_permissions` is `write`, `allowed_actions` is `all`, and `sha_pinning_required` is `false`.
- Every workflow already declares its own `permissions`, so the default matters only for a future workflow that forgets.
- `.github/workflows/doc-health.yml:49,55,110,116` uses `actions/checkout@v4`; other outside actions are pinned to an exact commit.
- Six workflows call shared workflows from `popcre/ai-devops` at `@main`, which is POP's own organization.
- `.github/dependabot.yml` covers workflow actions only.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

These are GitHub's defaults, never tightened after the repository became public. None is a break-in by itself. Together they mean that a mistake (a committed key, a workflow without a permissions block, a hijacked action tag, a published package flaw) has nothing to stop or report it.

## 7. Approaches considered and rejected

- Our own secret scanner in CI: it runs after the push, when the secret is already public. GitHub's push protection stops it first.
- Making alerts a required check: owner ruling October 30, 2026 keeps required checks lean.
- Pinning the `popcre/ai-devops` workflows: they are POP's own and move together on purpose.

## 8. Design decisions

**Locked (December 24, 2026, by this audit unless a source is named):**

- Settings are changed through the GitHub API, with earlier values saved on this issue first.
- Any real secret found is replaced at its source; deleting the file is not enough.

**Open, for the implementer to decide:**

- The exact allow-list of actions, taken from step 1.

## 9. The plan

### Step 1. Record the current settings and the actions in use

- **Where:** GitHub API (read) and `.github/workflows/`
- **Change:** Save the current values. List every outside action and shared workflow, including those used inside the `popcre/ai-devops` workflows.
- **Behavior when done:** The change can be undone and nothing needed is blocked.
- **Depends on:** nothing
- **You'll know it worked when:** both lists are on this issue
- **Who:** `helper-ok` — it only reads and lists
- **Stop and ask the lead if:** a setting cannot be read

### Step 2. Turn on the scanners

- **Where:** repository settings
- **Change:** Turn on secret scanning, push protection, Dependabot alerts and security updates, and private vulnerability reporting.
- **Behavior when done:** GitHub blocks known key types at push and raises alerts.
- **Depends on:** step 1
- **You'll know it worked when:** the API reports each as enabled
- **Who:** `lead-only` — it changes repository security settings

### Step 3. Scan the full history once

- **Where:** a local clone, with the report kept outside the repository
- **Change:** Run a recognised scanner such as `gitleaks` over all history with values hidden. For each real finding, replace the credential using the `secrets-to-1password` skill.
- **Behavior when done:** It is known whether an old secret is exposed.
- **Depends on:** nothing
- **You'll know it worked when:** the count of real findings and their replacement status is on this issue, with no values
- **Who:** `lead-only` — it handles possible secrets

### Step 4. Pin the remaining actions

- **Where:** `.github/workflows/doc-health.yml:49,55,110,116`
- **Change:** Pin to the same commit and version comment as the other workflows.
- **Behavior when done:** A moved tag cannot change what runs.
- **Depends on:** nothing
- **You'll know it worked when:** the search `uses: actions/checkout@v` finds nothing and the workflow passes
- **Who:** `helper-ok` — four identical edits
- **Stop and ask the lead if:** the pinned version behaves differently

### Step 5. Tighten workflow rights

- **Where:** repository Actions settings
- **Change:** Set the default token right to `read`. Limit actions to GitHub's own, `popcre/*` and the list from step 1. Then require pinned commits, after confirming that this setting still allows shared workflows at `@main`.
- **Behavior when done:** Every current workflow still runs.
- **Depends on:** steps 1 and 4
- **You'll know it worked when:** each workflow has a passing run after the change, including publish and handoff index jobs
- **Who:** `lead-only` — a mistake would stop deployments

### Step 6. Cover packages and private reports

- **Where:** `.github/dependabot.yml`, new `SECURITY.md`
- **Change:** Add npm for the root and each app, pip and Docker, grouped and weekly with a small limit on open pull requests. `SECURITY.md` points to GitHub's private reporting and holds no personal address.
- **Behavior when done:** Updates arrive in small groups.
- **Depends on:** step 2
- **You'll know it worked when:** GitHub accepts the file and lists every ecosystem
- **Who:** `helper-ok` — two small files with fixed content
- **Stop and ask the lead if:** the number of update pull requests would exceed ten a week

### Adversarial cases

N/A: this changes repository settings and workflow references, not code that reads outside data. Step 2 is checked with the API, and push protection is not tested with a real key.

## 10. Tests required

- No unit tests. The gates are the API values in step 2, the search in step 4 and a passing run of each workflow in step 5.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Use a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Database structure changes go through `popcre/shared-db` (load the `shared-db-change` skill, claim the exact objects on its issue first), never a migration in this repository and never an edit under `shared-db/`.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or NAS paths, and no working attack input beyond what a named test needs.
- Setting names in the API are `security_and_analysis`, `actions/permissions` and `actions/permissions/workflow`.
- `edge-functions-format.yml` and `doc-health.yml` need `contents: write` for their own job and already say so; keep it.
- Do not post scanner output that contains a value, even on a private page.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run dev` for the web app. Edge-function tests run under Vitest with the root suite (`npm test`).
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value. Edge-function secrets are Supabase project secrets.

## 13. Definition of done, risks and open questions

**Done when:**

- [x] The API shows every setting in step 2 on and the default token right as `read`.
- [x] No real secret in history is still valid.
- [x] Tests in section 10 are added and CI is green on the pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** An action missing from the allow-list would stop a deployment. Step 5 runs each workflow at once.

**Rollback:** Restore the saved values through the API.

**Open questions:** Whether history holds a real secret (step 3).

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2038 (Turn on GitHub protections for this public repository).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2, 3, 5. Hand these to your helper, in this order, once their dependencies are met: 1, 4, 6.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Every setting has its API name, target value and check.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
