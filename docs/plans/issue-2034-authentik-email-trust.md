---
summary: Issue 2034 plan, medium severity security finding. Verify identity properly in the Authentik sign-in endpoint. Read its STATUS first.
kind: plan
status: done
read-when: Implementing issue 2034, or changing the code its section 5 names
---

# Plan: Verify identity properly in the Authentik sign-in endpoint (u2giants/popdam3#2034)

Issue: https://github.com/u2giants/popdam3/issues/2034

Handoff: [HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md](../../HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md)

Audit report: [docs/audit-2026-12-24-security.md](../audit-2026-12-24-security.md)

Severity: **Medium**. It would be High if an Authentik account can carry an email address its holder has not proven. That setting was not checked.

Written December 24, 2026 by Claude from the December 24 security audit. Plan only; nothing has been changed. Code references are to `origin/main` at `1196c7b2`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Check the Authentik settings and recent use | ✅ done | lead-only | [Result on the issue](https://github.com/u2giants/popdam3/issues/2034#issuecomment-8045822360): raised to High, nobody uses the route |
| 2 | Add the server setting | ✅ done | lead-only | [u2giants/popdam3#2125](https://github.com/u2giants/popdam3/pull/2125); the setting is off |
| 3 | Require a verified email and link by id | ✅ done | lead-only | `index.test.ts` beside the endpoint; a new person also needs a pending invitation (section 11) |
| 4 | Link the existing Authentik accounts | ✅ nothing to do | lead-only | 0 of 53 accounts use the `authentik` provider, so no script was written |
| 5 | Add a nonce | ✅ done | helper-ok | `src/lib/authentik.test.ts`; Authentik gets the hash, the endpoint gets the original |
| 6 | Prove it live | ✅ done | lead-only | [Live 403](https://github.com/u2giants/popdam3/issues/2034#issuecomment-8052163837) on December 24, 2026 at 8:28 PM EST: "Authentik sign-in is turned off." A full Authentik sign-in was not tested, because the route is off |

**Owner ruling, Albert Hazan, December 24, 2026 (after steps 1 to 5 shipped):** "authentik has been mothballed until further notice. right now everything uses M365 SSO and we're going to keep it that way for the foreseeable future." The code stays and the switch stays off. Where this plan says the route is kept available for compatibility, the ruling replaces that.

## 1. The goal

Signing in through Authentik can only ever open the account of the person who really owns it. The sign-in route stays available for compatibility, but it cannot be used to enter someone else's account or to join without being allowed.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app), Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy), a Railway worker (`apps/worker/`), an on-site bridge agent in a container on the NAS (`apps/bridge-agent/`), Windows render agents (`apps/windows-agent/`), a desktop helper (`apps/popdam-helper/`) and an embedding service (`apps/text-embed/`). Repository: `u2giants/popdam3`, default branch `main`, which deploys through GitHub Actions.

## 3. What triggered this work

On December 24, 2026 the owner asked for a full security audit of this repository, with a plan filed for each finding. The audit read the endpoint, its page and its documentation. No sign-in was attempted and the Authentik server's settings were not inspected.

## 4. Scope

**In:**

- `supabase/functions/authenticate-with-authentik/index.ts` and its tests.
- A server-side on/off setting for the endpoint.
- Reading, and correcting if needed, how Authentik issues the email claim.

**NOT in this plan:**

- Removing Authentik sign-in.
- Microsoft sign-in.
- The invitation trigger, which the revoke-invitation issue covers.

## 5. Current state of the code

- The token's signature, issuer and audience are checked correctly at `:41-44`.
- Line `:50` takes the email from `claims.email`, or from `claims.upn` when that is missing. `email_verified` is never read.
- Lines `:62-68` decide whether the user exists from the first result of an admin email lookup, without comparing the returned address.
- Lines `:73-80` create a confirmed account when none exists. The invitation check is skipped on purpose for this provider.
- Lines `:87-95` issue a sign-in token for whichever account has that email, including administrators and accounts made another way.
- The button is hidden (`SHOW_AUTHENTIK_SSO = false` in `src/pages/LoginPage.tsx`), but the endpoint is deployed. `docs/AUTHENTICATION.md:75-111` says the backend is kept for compatibility. The callback page is `src/pages/AuthCallbackPage.tsx`; the client code is `src/lib/authentik.ts`.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

The endpoint proves that Authentik issued the token, then treats the email inside it as proof of who owns a PopDAM account. An email claim is only as trustworthy as the way Authentik lets people set it. The code does not ask whether it was verified, does not link accounts by the permanent Authentik id, and does not limit which accounts may be opened. Hiding the button does not close the endpoint. There is also no nonce, so a token cannot be tied to the browser that requested it.

Not verified: whether anyone can register in Authentik or change their own email there. That decides how serious this is, so step 1 checks it.

## 7. Approaches considered and rejected

- Deleting the endpoint: the documentation keeps it for compatibility, and removing a working sign-in route is not a repair.
- Relying on the hidden button: the endpoint can be called directly.
- Only checking `email_verified`: an identity server can be configured to send it as true for every user, so accounts must also be linked by id.

## 8. Design decisions

**Locked (December 24, 2026, by this audit unless a source is named):**

- `email_verified` must be the boolean `true`; `upn` is never used as an email.
- An existing account is opened only if it is already linked to the same Authentik subject. Email alone never links an account.
- Administrator accounts cannot be opened through this route until they are explicitly linked.
- A server setting controls the endpoint. When it is off, the endpoint answers 403 and does nothing else.

**Open, for the implementer to decide:**

- Where to store the link: `app_metadata` on the auth user is enough and needs no database change.
- Whether to ship the nonce with step 3 or after it.

## 9. The plan

### Step 1. Check the Authentik settings and recent use

- **Where:** Authentik admin (read-only) and Supabase auth records (counts only)
- **Change:** Record whether self-registration is on, whether users can edit their email, how `email_verified` is produced, and how many accounts use the `authentik` provider and signed in during the last 90 days.
- **Behavior when done:** The real exposure and the number of people affected are known. If self-registration or email editing is possible, raise this issue to High and do step 2 at once.
- **Depends on:** nothing
- **You'll know it worked when:** the answers are on this issue, with no names
- **Who:** `lead-only` — it sets the severity and reads private settings

### Step 2. Add the server setting

- **Where:** `supabase/functions/authenticate-with-authentik/index.ts`, before the token is read
- **Change:** Read an edge-function secret such as `AUTHENTIK_LOGIN_ENABLED`; anything but `true` returns 403 "Authentik sign-in is turned off." Set it from step 1: on if people use it, otherwise off. Document it in `docs/AUTHENTICATION.md`.
- **Behavior when done:** The route can be turned off in seconds without a code change.
- **Depends on:** step 1 for the value
- **You'll know it worked when:** `disabled endpoint returns 403 and makes no admin call` passes
- **Who:** `lead-only` — it controls who can sign in

### Step 3. Require a verified email and link by id

- **Where:** the same file, lines `:50-95`
- **Change:** Require `email_verified === true` and a `sub`; drop the `upn` fallback. Look up the account and compare normalized emails exactly. If it exists, continue only when its stored Authentik subject equals `sub`; otherwise return 403 with a message to use the normal sign-in or ask an administrator. New accounts store the subject at creation.
- **Behavior when done:** A linked person signs in as before. Everyone else gets a clear refusal, and no sign-in token is created.
- **Depends on:** step 2
- **You'll know it worked when:** all tests in the table pass
- **Who:** `lead-only` — it is authentication logic

### Step 4. Link the existing Authentik accounts

- **Where:** a one-time script under `scripts/`, run after a dry run
- **Change:** For each account whose provider is `authentik`, store the matching subject from Authentik. Match only on verified emails, list anything ambiguous, and save the earlier metadata.
- **Behavior when done:** People who use this route today are not locked out.
- **Depends on:** step 1; run before step 3 is deployed
- **You'll know it worked when:** the dry run lists every account as linked or needing review, and a repeat run changes nothing
- **Who:** `lead-only` — it changes production accounts

### Step 5. Add a nonce

- **Where:** `src/lib/authentik.ts`, `src/pages/AuthCallbackPage.tsx` and the endpoint
- **Change:** Create a random nonce for each sign-in, keep it in session storage, send it to Authentik, and have the endpoint compare it with the token's nonce.
- **Behavior when done:** A token copied from another sign-in is refused.
- **Depends on:** step 3
- **You'll know it worked when:** `rejects a missing or wrong nonce` passes, and a full sign-in works in a browser
- **Who:** `helper-ok` — three named files and a standard check
- **Stop and ask the lead if:** the flow used does not return an id token directly, or the callback cannot carry a nonce

### Step 6. Prove it live

- **Where:** the deployed endpoint
- **Change:** If the setting is on, sign in with a linked test account and confirm that an unlinked one is refused. If it is off, confirm a 403.
- **Behavior when done:** The documented behavior is what production does.
- **Depends on:** steps 2 to 5 deployed
- **You'll know it worked when:** the results are recorded on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| External input | Hostile or awkward case | Required result | Test |
|---|---|---|---|
| `email_verified` | missing, false, or the text "true" | 403, no admin call | `rejects an unverified email` |
| `email` | missing while `upn` is present | 400 | `does not use upn as an email` |
| `email` | belongs to an account not linked to this subject | 403, no token created | `refuses an unlinked existing account` |
| `email` | belongs to an administrator | 403 unless linked | `refuses an unlinked administrator` |
| `email` | same address in other letter case or with spaces | treated as the same address | `normalizes email before comparing` |
| Admin lookup | returns a different user first | treated as no match | `ignores a lookup result with another email` |
| `sub` | changed for the same email | 403 | `refuses a different subject` |
| Token | wrong issuer, audience or signature, or expired | 401 | `rejects an invalid token` |

## 10. Tests required

- A new `supabase/functions/authenticate-with-authentik/index.test.ts` holding every test in the table; move the logic into an exported function if needed so it can run without the network.
- `disabled endpoint returns 403 and makes no admin call`.
- `rejects a missing or wrong nonce`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Use a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Database structure changes go through `popcre/shared-db` (load the `shared-db-change` skill, claim the exact objects on its issue first), never a migration in this repository and never an edit under `shared-db/`.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or NAS paths, and no working attack input beyond what a named test needs.
- Some identity servers send `email_verified` as text. Accept only the boolean, and fix the Authentik mapping if it sends text.
- Account creation skips the invitation check by design. Keep that only if step 1 shows Authentik itself limits who can register; otherwise require a pending invitation.
- The error text must not reveal more about whether an email has an account than the refusal needs.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run dev` for the web app. Edge-function tests run under Vitest with the root suite (`npm test`).
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value. Edge-function secrets are Supabase project secrets.
- Authentik admin access: look up the item in `vibe_coding`. If only a sign-in is missing, ask the owner to log in rather than creating a credential.

## 13. Definition of done, risks and open questions

**Done when:**

- [x] No sign-in token can be created for an account that is not linked to the token's subject.
- [x] `docs/AUTHENTICATION.md` describes the setting and the linking rule.
- [x] Tests in section 10 are added and CI is green on the pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** Someone who still uses this route could be refused. Steps 1 and 4 find and link them first, and Microsoft sign-in stays available.

**Rollback:** Turn the setting off to close the route, or revert the pull request. Saved metadata restores step 4.

**The route stays off** until a new ruling from Albert; see "Before turning it on" in [docs/AUTHENTICATION.md](../AUTHENTICATION.md).

**Open questions:** The answers to step 1. They change urgency and the setting's value, not the design.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2034 (Verify identity properly in the Authentik sign-in endpoint).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 3, 4, 6. Hand these to your helper, in this order, once their dependencies are met: 5.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Unknown server settings are handled by step 1 with a rule for each outcome.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
