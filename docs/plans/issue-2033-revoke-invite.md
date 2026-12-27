---
summary: Issue 2033 plan, high severity security finding. Stop "revoke invitation" from deleting a working account. Read its STATUS first.
kind: plan
status: done
read-when: Implementing issue 2033, or changing the code its section 5 names
---

# Plan: Stop "revoke invitation" from deleting a working account (u2giants/popdam3#2033)

Issue: https://github.com/u2giants/popdam3/issues/2033

Handoff: [HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md](../../HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md)

Audit report: [docs/audit-2026-12-24-security.md](../audit-2026-12-24-security.md)

Severity: **High**. An administrator tidying up old invitations can permanently delete an active employee account, with its roles and access, and the screen reports success.

Written December 24, 2026 by Claude from the December 24 security audit. Plan only; nothing has been changed. Code references are to `origin/main` at `1196c7b2`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Count the affected invitations | ✅ done | lead-only | December 24, 2026, production, read-only: 29 invitations, 4 pending, and none of the 4 has an account. Nothing needs correcting today |
| 2 | Make revoke check the account first | ✅ done | lead-only | [#2124](https://github.com/u2giants/popdam3/pull/2124), live December 24, 2026; `supabase/functions/_shared/invite-revocation.ts` and its tests |
| 3 | Show the result on the Users screen | ✅ done, screenshot not taken | helper-ok | [#2124](https://github.com/u2giants/popdam3/pull/2124), `src/test/invitation-section.test.tsx`. No signed-in administrator browser was available for a screenshot |
| 4 | Refuse invitations for existing accounts | ✅ done | helper-ok | [#2124](https://github.com/u2giants/popdam3/pull/2124), test `invite refuses an existing account`; refusal also seen live |
| 5 | Mark invitations accepted for single sign-on | ✅ done | lead-only | popcre/shared-db#8227, [popcre/shared-db#8230](https://github.com/popcre/shared-db/pull/8230), in production 5:02 PM EST on December 24, 2026. No rows needed correcting |
| 6 | Prove it live | ✅ done | lead-only | December 24, 2026: refusal and cancelled test invitation, recorded on issue 2033 |

**Changed after delivery:** [PR 2326](https://github.com/u2giants/popdam3/pull/2326), live since December 24, 2026, answered review finding 2135. Cancelling an invitation now never deletes an account, so every line below about removing an unused account is history. The current rule is in [AUTHENTICATION.md](../AUTHENTICATION.md), section Invitations.

**Found while building (December 24, 2026):**

- Sending an invitation creates no account, and signing up by email or Google marks the invitation accepted at once. A pending invitation with a matching account is therefore nearly always a person who joined another way. Step 6 was corrected to match.
- No clock margin is used in the `created_at` check. The invitation is written before its account can exist, so a margin could only delete an older account.
- Accounts made through Authentik have an `email` identity. Only `app_metadata` tells them apart, so the check reads both.
- The account is deleted before the invitation, so a failed deletion leaves the invitation listed and can be tried again.
- The screen has a third message, "Invitation cancelled.", for the usual case where no account exists.

## 1. The goal

Cancelling an invitation cancels the invitation and nothing more. An employee who already signs in keeps their account, role and access, and the invitation list shows who has really joined.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app), Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy), a Railway worker (`apps/worker/`), an on-site bridge agent in a container on the NAS (`apps/bridge-agent/`), Windows render agents (`apps/windows-agent/`), a desktop helper (`apps/popdam-helper/`) and an embedding service (`apps/text-embed/`). Repository: `u2giants/popdam3`, default branch `main`, which deploys through GitHub Actions.

## 3. What triggered this work

On December 24, 2026 the owner asked for a full security audit of this repository, with a plan filed for each finding. The audit followed the revoke action from the Users screen to the account deletion. It was confirmed by reading the code and the database rules; no account was deleted to test it, and production invitations were not read.

## 4. Scope

**In:**

- `handleRevokeInvite` and `handleInviteUser` in `admin-api`.
- Marking an invitation accepted when the person joins through Microsoft or Authentik sign-in (`popcre/shared-db`).
- Correcting existing invitations that wrongly show as pending.

**NOT in this plan:**

- A separate "remove user" feature.
- Changing which roles or applications an invitation grants.
- The Authentik sign-in checks, which have their own audit issue.

## 5. Current state of the code

- `supabase/functions/admin-api/index.ts:442` `handleRevokeInvite`: refuses only when `accepted_at` is set. It deletes the invitation, finds any profile with the same email, then deletes that login account at `:476`. A failure there is only logged at `:478`, and the reply is still a success.
- `handleInviteUser` at `:355` checks for an existing invitation but not for an existing account.
- `public.handle_new_user` (`shared-db/supabase/ci-bootstrap/010_pre_adoption_baseline.sql:5001`) returns early for `authentik` and `azure` sign-ups, before the invitation is marked accepted.
- `shared-db/supabase/migrations/20260728160000_popdam_user_tables_foreign_keys.sql` removes the profile, roles and application access when the login account is deleted. Its comment names this action, so the cascade is intended.
- Screen: `src/components/settings/UsersTab.tsx:180` (call) and `:290-297` (Pending badge and button).
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

1. "Pending" does not mean "has not joined". Anyone invited who then uses Microsoft sign-in stays pending forever, and so does an existing user who is invited later.
2. Revoking a pending invitation deletes whatever account has that email.
3. The two together delete live accounts. The database then removes the roles and access as designed.
4. If the deletion fails, the administrator is told it worked, so an unwanted account can also survive unnoticed.

The original purpose is sound: an invited person's unused account should not remain usable after the invitation is cancelled. The missing part is a check that the account is unused and came from this invitation.

## 7. Approaches considered and rejected

- Never deleting any account on revoke: the unused account made by the invitation would stay usable through the emailed link.
- Only adding a confirmation message: the administrator cannot tell a stale invitation from a real one.
- Removing the database cascade: it is deliberate, and it correctly cleans up genuine deletions.

## 8. Design decisions

**Locked (December 24, 2026, by this audit unless a source is named):**

- Delete an account only when it was created by this invitation and never used. In every other case, delete only the invitation.
- When the check cannot be completed, keep the account and say so.
- A failed deletion is reported to the administrator.

**Open, for the implementer to decide:**

- Whether the refusal for an already-registered email offers a link to the existing user row.

## 9. The plan

### Step 1. Count the affected invitations

- **Where:** production, read-only
- **Change:** Count pending invitations whose email matches a profile, split by whether the account has ever signed in. Record counts only, with no names or emails.
- **Behavior when done:** The size of the correction is known.
- **Depends on:** nothing
- **You'll know it worked when:** the counts are on this issue
- **Who:** `lead-only` — it reads private production data

### Step 2. Make revoke check the account first

- **Where:** `handleRevokeInvite`, `supabase/functions/admin-api/index.ts:442`; put the decision in a small pure function under `supabase/functions/_shared/`
- **Change:** Load the auth user. Delete it only if all hold: `created_at` is not earlier than the invitation's creation, there is no `last_sign_in_at`, the only identity is email, and it holds no admin role. Look up the account before deleting anything. Return `account_removed` true or false with a reason, and return an error if a wanted deletion fails.
- **Behavior when done:** Revoking a stale invitation removes the row and leaves the employee untouched. Revoking an unused invitation still blocks its link.
- **Depends on:** nothing; ship this first
- **You'll know it worked when:** the revoke tests in section 10 pass
- **Who:** `lead-only` — a mistake deletes a real account

### Step 3. Show the result on the Users screen

- **Where:** `src/components/settings/UsersTab.tsx:180`
- **Change:** Say "Invitation cancelled. The existing account was kept." or "Invitation and unused account removed." and show errors.
- **Behavior when done:** The administrator knows what happened.
- **Depends on:** step 2
- **You'll know it worked when:** a component test covers both messages, and a screenshot is taken
- **Who:** `helper-ok` — one file with fixed wording
- **Stop and ask the lead if:** the response shape differs from step 2

### Step 4. Refuse invitations for existing accounts

- **Where:** `handleInviteUser`, `supabase/functions/admin-api/index.ts:355`
- **Change:** Before creating the invitation, compare the normalized email with existing profiles. If found, return 409: "This person already has an account. Change their access in the user list."
- **Behavior when done:** No new invitation can point at a live account.
- **Depends on:** nothing
- **You'll know it worked when:** `invite refuses an existing account` passes
- **Who:** `helper-ok` — one check with an exact response and test
- **Stop and ask the lead if:** existing code deliberately invites current users to add access

### Step 5. Mark invitations accepted for single sign-on

- **Where:** a migration in `popcre/shared-db`, function `public.handle_new_user`
- **Change:** Claim the function. For `azure` and `authentik` sign-ups, set `accepted_at` on the matching pending invitation without changing anything else in that branch. In the same change, set `accepted_at` on pending invitations whose account has already signed in, after saving the affected ids.
- **Behavior when done:** New and existing employees no longer appear as pending.
- **Depends on:** steps 1 and 2
- **You'll know it worked when:** shared-db tests pass, and the count from step 1 falls to genuine pending invitations
- **Who:** `lead-only` — it changes a sign-up trigger on the shared database

### Step 6. Prove it live

- **Where:** https://dam.designflow.app Settings, Users
- **Change (corrected December 24, 2026):** An invitation creates no account, and signing up accepts it at once, so a new invitation never has an unused account to remove. Instead: invite an address that already has an account and see it refused; then send one disposable invitation to a company test mailbox, revoke it, and see that no account total changed and no invitation is left. Removing an unused account is proven by the automated tests only. Do not test with an employee account.
- **Behavior when done:** The normal case works, with no risk to staff.
- **Depends on:** steps 2 to 5 deployed
- **You'll know it worked when:** the result is recorded on this issue without the address
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| External input | Hostile or awkward case | Required result | Test |
|---|---|---|---|
| Invitation id | account older than the invitation | invitation removed, account kept | `revoke keeps an account older than the invite` |
| Invitation id | account has signed in | account kept | `revoke keeps an account that has signed in` |
| Invitation id | account uses Microsoft or Authentik | account kept | `revoke keeps a single sign-on account` |
| Invitation id | account holds the admin role | account kept | `revoke keeps an administrator` |
| Invitation id | unused account from this invitation | account removed | `revoke removes an unused invited account` |
| Auth service | lookup fails | nothing deleted, error returned | `revoke stops when the account cannot be checked` |
| Auth service | deletion fails | error returned, not success | `revoke reports a failed account deletion` |
| Invited email | different letter case of an existing account | 409 | `invite refuses an existing account` |

## 10. Tests required

- The tests named in the table, beside the admin handler tests.
- shared-db: `single sign-on sign-up accepts its pending invite` and `sign-up without an invite is unchanged`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Use a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Database structure changes go through `popcre/shared-db` (load the `shared-db-change` skill, claim the exact objects on its issue first), never a migration in this repository and never an edit under `shared-db/`.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or NAS paths, and no working attack input beyond what a named test needs.
- `profiles.email` letter case may differ from the invitation. Normalize both sides.
- The invitation row and the account are created moments apart. Read the order in `handleInviteUser` and allow a small, explained clock margin in the `created_at` check.
- Account deletion cannot be undone. When in doubt, keep the account.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run dev` for the web app. Edge-function tests run under Vitest with the root suite (`npm test`).
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value. Edge-function secrets are Supabase project secrets.

## 13. Definition of done, risks and open questions

**Done when:**

- [x] No path from revoke can delete an account that has been used.
- [x] Invitations for people who joined no longer show as pending.
- [x] Tests in section 10 are added and CI is green on the pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** An unused account could be kept when it should go. That is the safer error, and the screen says so.

**Rollback:** Revert the app pull request. For the database, use a forward migration and the saved ids to clear `accepted_at`.

**Open questions:** How many invitations are affected today (step 1). A count of zero does not remove the need for steps 2 to 5.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2033 (Stop "revoke invitation" from deleting a working account).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 5, 6. Hand these to your helper, in this order, once their dependencies are met: 3, 4.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. The rule for deleting is spelled out in step 2 and tested case by case.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
