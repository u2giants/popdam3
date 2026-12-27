---
summary: Issue 2040 plan, low severity security finding, done. Admin services refuse a sign-in the sign-in service refuses, and tolerate only an outage of it.
kind: plan
status: done
read-when: Implementing issue 2040, or changing the code its section 5 names
---

# Plan: Stop admin services accepting rejected sign-ins (u2giants/popdam3#2040)

Issue: https://github.com/u2giants/popdam3/issues/2040

Handoff: [HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md](../../HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md)

Audit report: [docs/audit-2026-12-24-security.md](../audit-2026-12-24-security.md)

Severity: **Low**. The gap lasts only until the old sign-in token expires, and administrator actions still need the administrator role in the database.

Written December 24, 2026 by Claude from the December 24 security audit. Code references are to `origin/main` at `1196c7b2`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Add tests for the present behaviour | ✅ done | helper-ok, done by the lead | `_shared/admin-auth.test.ts`, 19 tests with the real library and signed tokens. On the unchanged code only the six rejection cases failed |
| 2 | Fall back only when the service could not answer | ✅ done | lead-only | #2633, merge `10decbdf`. All 19 tests pass. See the note below on 521 and 522 |
| 3 | Prove it live | ✅ done | lead-only | [Live proof](https://github.com/u2giants/popdam3/issues/2040#issuecomment-8108947804): the ended sign-in got 200 before and 401 after |

**Note on step 2 (December 26, 2026).** The error's own `status` is not enough. During the database upgrade that evening the sign-in service answered 500, 521 and 522. The library turns the web-page 521 and 522 answers into an unknown error without a status, and section 8 rejects those, so real people would have been refused during a real outage. The code therefore reads the status actually received. The rule in section 8 is unchanged.

## 1. The goal

When someone's account is removed, blocked or signed out, the administration service stops accepting them at once, while a brief sign-in service outage still does not lock out real users.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app), Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy), a Railway worker (`apps/worker/`), an on-site bridge agent in a container on the NAS (`apps/bridge-agent/`), Windows render agents (`apps/windows-agent/`), a desktop helper (`apps/popdam-helper/`) and an embedding service (`apps/text-embed/`). Repository: `u2giants/popdam3`, default branch `main`, which deploys through GitHub Actions.

## 3. What triggered this work

On December 24, 2026 the owner asked for a full security audit of this repository, with a plan filed for each finding. The audit read the shared sign-in check. It was confirmed by reading the code, not by testing a removed account.

## 4. Scope

**In:**

- The `allowClaimsFallback` branch in `supabase/functions/_shared/admin-auth.ts`.

**NOT in this plan:**

- Changing how long tokens last.
- Other sign-in options in the same file.
- PopDAM access checks, covered by their own audit issue.

## 5. Current state of the code

- `supabase/functions/_shared/admin-auth.ts:112-119`: if `getUser()` gives any error, the code calls `getClaims(token)`, which checks only the token's signature and expiry. If that passes, the person is accepted.
- Only `supabase/functions/admin-api/index.ts:142` turns this on. The option's own comment says enabling it elsewhere would widen authentication.
- Administrator actions then look up `user_roles`, which is removed with the account. Actions open to ordinary users have no second check.
- There is no test file for `admin-auth.ts`.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

`getUser()` fails for two very different reasons: the sign-in service cannot be reached, or it answered that this person is not valid. The code treats both the same. The fallback is useful for the first and wrong for the second.

## 7. Approaches considered and rejected

- Removing the fallback: a short outage would then sign everyone out of administration, which it appears to have been added to avoid.
- Checking a blocked-user list ourselves: the sign-in service already knows.

## 8. Design decisions

**Locked (December 24, 2026, by this audit unless a source is named):**

- Fall back only when the sign-in service could not answer: a network failure, a 5xx or a 429. Any other answer is a rejection.
- An error of unknown kind is a rejection.

**Open, for the implementer to decide:**

- None.

## 9. The plan

### Step 1. Add tests for the present behaviour

- **Where:** new `supabase/functions/_shared/admin-auth.test.ts`
- **Change:** Cover missing, empty, valid and rejected tokens, the service key, and the fallback, with a fake client.
- **Behavior when done:** The change is made with a safety net.
- **Depends on:** nothing
- **You'll know it worked when:** the tests pass on unchanged code, with the rejected-token case marked as the fault
- **Who:** `helper-ok` — behaviour is described in section 5
- **Stop and ask the lead if:** the client cannot be replaced in a test without changing the code

### Step 2. Fall back only when the service could not answer

- **Where:** `supabase/functions/_shared/admin-auth.ts:112-119`
- **Change:** Add `isAuthServiceUnavailable(error)`, using the library's `isAuthRetryableFetchError` and the error's `status` (0, missing with a network error name, 429, or 500 and above). Call `getClaims` only when it is true, and log which case happened without the token. Update the option's comment.
- **Behavior when done:** A rejected person gets 401 at once; an outage is tolerated.
- **Depends on:** step 1
- **You'll know it worked when:** every row of the table passes
- **Who:** `lead-only` — it is the central sign-in check

### Step 3. Prove it live

- **Where:** the deployed admin-api
- **Change:** Create a test user, sign in, call one ordinary-user action, sign the user out everywhere, and call it again with the old token. The second call must return 401. Then confirm the Settings screens work for an administrator.
- **Behavior when done:** Production refuses ended sessions.
- **Depends on:** step 2 deployed
- **You'll know it worked when:** both responses are on this issue without the token
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| External input | Hostile or awkward case | Required result | Test |
|---|---|---|---|
| Sign-in service answer | 401 or 403 | 401, no fallback | `does not fall back when the user is rejected` |
| Sign-in service answer | session or user not found | 401, no fallback | `does not fall back for a missing session` |
| Sign-in service answer | 500, 503 or 429 | fallback used | `falls back when the auth service is unavailable` |
| Sign-in service answer | no network | fallback used | `falls back on a network error` |
| Sign-in service answer | unknown error with no status | 401 | `rejects an unknown auth error` |
| Token | expired during an outage | 401 | `an expired token fails even in fallback` |

## 10. Tests required

- The tests in the table, in `_shared/admin-auth.test.ts`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Use a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Database structure changes go through `popcre/shared-db` (load the `shared-db-change` skill, claim the exact objects on its issue first), never a migration in this repository and never an edit under `shared-db/`.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or NAS paths, and no working attack input beyond what a named test needs.
- Check the error helper exists in the exact library version the edge functions import.
- The Railway worker signs in with a service key on a separate branch of this function; do not change it.
- All functions that import `_shared/admin-auth.ts` are redeployed.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run dev` for the web app. Edge-function tests run under Vitest with the root suite (`npm test`).
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value. Edge-function secrets are Supabase project secrets.

## 13. Definition of done, risks and open questions

**Done when:**

- [x] A signed-out or removed user's token is refused by admin-api.
- [x] Tests in section 10 are added and CI is green on the pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** An outage reported as a 4xx would sign people out for its duration. The log line shows it.

**Rollback:** Revert the pull request.

**Open questions:** None.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2040 (Stop admin services accepting rejected sign-ins).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2, 3. Hand these to your helper, in this order, once their dependencies are met: 1.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. The rule for each kind of error is in the table.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
