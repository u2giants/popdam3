---
summary: Issue 2042 plan, low severity security finding. Make the embedding service refuse to run without its key. Read its STATUS first.
kind: plan
status: done
read-when: Implementing issue 2042, or changing the code its section 5 names
---

# Plan: Make the embedding service refuse to run without its key (u2giants/popdam3#2042)

Issue: https://github.com/u2giants/popdam3/issues/2042

Handoff: [HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md](../../HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md)

Audit report: [docs/audit-2026-12-24-security.md](../audit-2026-12-24-security.md)

Severity: **Low**. Production is protected today; this removes a way for a future mistake to open it.

Written December 24, 2026 by Claude from the December 24 security audit. Plan only; nothing has been changed. Code references are to `origin/main` at `1196c7b2`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Require the key | ✅ done | helper-ok | December 24, 2026: 18 of 18 service tests pass; a two-worker start without a key never answered a request |
| 2 | Prove it live | ✅ done | lead-only | December 24, 2026: merged as `c89bb533`, running version matches, `/health` 200, no key 401, live search works: [proof](https://github.com/u2giants/popdam3/issues/2042#issuecomment-8047291566) |

## 1. The goal

The search embedding service can never be left open to the internet because a setting was forgotten.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app), Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy), a Railway worker (`apps/worker/`), an on-site bridge agent in a container on the NAS (`apps/bridge-agent/`), Windows render agents (`apps/windows-agent/`), a desktop helper (`apps/popdam-helper/`) and an embedding service (`apps/text-embed/`). Repository: `u2giants/popdam3`, default branch `main`, which deploys through GitHub Actions.

## 3. What triggered this work

On December 24, 2026 the owner asked for a full security audit of this repository, with a plan filed for each finding. The audit read the service, then sent one request without a key to the live address. It was refused with 401, so the key is set in production.

## 4. Scope

**In:**

- `apps/text-embed/main.py`, its tests and its README.

**NOT in this plan:**

- Changing the key.
- The embedding models or results.
- Running the container as an ordinary user, covered by the container audit issue.

## 5. Current state of the code

- `apps/text-embed/main.py:31` reads `EMBED_API_KEY` and defaults to empty.
- `_check_key`, about `:169`, returns without checking when the key is empty, and otherwise compares with `!=`.
- `apps/text-embed/README.md:35` describes the open mode. `docs/INFRASTRUCTURE.md:52` says where the setting lives.
- `test_main.py` sets a test key and has `test_key_required`.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

An empty setting means "no protection" instead of "not configured". If the setting were lost during a server move, the service would start normally, answer everyone, and nothing would report it. The plain comparison could in theory leak the key through timing; that is a small point fixed on the same line.

## 7. Approaches considered and rejected

- Only logging a warning: nobody would see it.
- Relying on the web server in front: it does not check the key.

## 8. Design decisions

**Locked (December 24, 2026, by this audit unless a source is named):**

- No key means the service does not start, unless `EMBED_ALLOW_NO_KEY=true` is set for local work.
- Keys are compared with `hmac.compare_digest`.

**Open, for the implementer to decide:**

- None.

## 9. The plan

### Step 1. Require the key

- **Where:** `apps/text-embed/main.py:31` and `_check_key`; `README.md:35`
- **Change:** At start-up, stop with a clear message if the trimmed key is empty and `EMBED_ALLOW_NO_KEY` is not `true`. Compare UTF-8 bytes with `hmac.compare_digest`, treating a missing header as wrong. Check the key before models load so the failure is quick. Update the README.
- **Behavior when done:** A forgotten key is noticed at once.
- **Depends on:** nothing
- **You'll know it worked when:** every row of the table passes in the Docker test stage
- **Who:** `helper-ok` — one small file with exact behaviour
- **Stop and ask the lead if:** the image build or a CI job starts the service without a key

### Step 2. Prove it live

- **Where:** the deployed service
- **Change:** Confirm the setting exists on the server without printing it, deploy, then check `/health` gives 200, a request without a key gives 401, and a search in PopDAM works.
- **Behavior when done:** Production is unchanged and safer.
- **Depends on:** step 1 merged
- **You'll know it worked when:** the three results are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| External input | Hostile or awkward case | Required result | Test |
|---|---|---|---|
| `EMBED_API_KEY` | missing, empty or only spaces | the service does not start | `refuses to start without a key` |
| `EMBED_ALLOW_NO_KEY` | `true` with no key | starts, for local use | `local mode starts without a key` |
| Key header | missing | 401 | existing `test_key_required` |
| Key header | wrong, or with non-English characters | 401, no crash | `rejects a wrong or non-ascii key` |

## 10. Tests required

- The new tests in the table, in `apps/text-embed/test_main.py`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Use a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Database structure changes go through `popcre/shared-db` (load the `shared-db-change` skill, claim the exact objects on its issue first), never a migration in this repository and never an edit under `shared-db/`.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or NAS paths, and no working attack input beyond what a named test needs.
- `hmac.compare_digest` raises an error on non-ASCII text; compare bytes.
- The Dockerfile loads models during the build without importing `main.py`; keep it that way.
- Two server workers start, so the check must run in each.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run dev` for the web app. Edge-function tests run under Vitest with the root suite (`npm test`).
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value. Edge-function secrets are Supabase project secrets.

## 13. Definition of done, risks and open questions

**Done when:**

- [x] The service cannot start in production without a key.
- [x] Tests in section 10 are added and CI is green on the pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** If the setting were missing on the server, the new version would not start. Step 2 checks it before deploying.

**Rollback:** Start the previous image.

**Open questions:** None.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2042 (Make the embedding service refuse to run without its key).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2. Hand these to your helper, in this order, once their dependencies are met: 1.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. The change is two functions with exact tests.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
