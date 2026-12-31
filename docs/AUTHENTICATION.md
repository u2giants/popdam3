---
summary: Supabase Auth login paths (Microsoft/Azure, Google, email/password, and the mothballed Authentik path). Microsoft 365 is the company single sign-on.
kind: living
status: current
read-when: changing login, SSO or session handling
---

# Authentication

**Microsoft 365 is the company single sign-on. Authentik is mothballed until further notice.** Owner ruling, Albert Hazan, December 24, 2026: "authentik has been mothballed until further notice. right now everything uses M365 SSO and we're going to keep it that way for the foreseeable future." Nobody turns Authentik back on without a new ruling from Albert. The ruling is about company single sign-on; it does not change Google or email/password sign-in.

PopDAM uses Supabase Auth for session management. Login is available through Microsoft/Azure, Google, and email/password. The Authentik code is kept but switched off (Path 2). All paths produce the same kind of Supabase JWT that the rest of the app uses without modification.

---

## Path 1 — Microsoft OAuth / Azure AD

**This is the company single sign-on for internal users, since 2026-06-08 and by the owner ruling above.**

Users sign in with their Microsoft / Azure AD account via Supabase's built-in Azure provider. New Azure users bypass invitation rows in `handle_new_user()` and are auto-provisioned with the `user` role and `popdam` app access. If they had a pending invitation it is marked accepted, but its role and apps are not applied (the same holds for Authentik). Google and email/password still require invitations.

The Supabase Auth project is shared with CRM, PM, SG, and master-data apps. Its `site_url` is `https://crm.designflow.app`, so PopDAM and PopSG login flows must always pass an explicit app-origin redirect URL. The Supabase project's redirect allowlist must include `https://dam.designflow.app`, `https://dam.designflow.app/`, `https://dam.designflow.app/**`, `https://sg.designflow.app`, `https://sg.designflow.app/`, and `https://sg.designflow.app/**`. If a Microsoft or Google login lands on CRM, check that allowlist before changing frontend routing.

### Relevant files

| File | Purpose |
|------|---------|
| `src/pages/LoginPage.tsx` | Renders the "Continue with Microsoft" button |
| `apps/popdam-helper/src/main/oauth.ts` | Desktop Helper Microsoft OAuth via browser + localhost PKCE callback |
| `supabase/migrations/20260608100936_allow_azure_company_sso_signup.sql` | Trigger change — bypasses invitation check for Azure users |
| `supabase/migrations/20260630173500_restore_popdam_auth_trigger.sql` | Restores the PopDAM-specific `auth.users` trigger after shared CRM auth provisioning replaced the generic trigger name |
| `supabase/migrations/20260701114000_repair_auth_refresh_token_sequence.sql` | Repairs `auth.refresh_tokens_id_seq` after the shared database import left it behind existing rows |

For the desktop Helper, Supabase Auth must allow `http://127.0.0.1:47380/auth/callback` as a redirect URL. The Helper opens the system browser, receives the `code` on its local HTTP server, exchanges it for a Supabase session, and then uses the same helper-api JWT flow as email/password sign-in.

### Production auth provisioning notes

PopDAM now has a PopDAM-specific trigger on `auth.users`:

- `on_auth_user_created_popdam` → `public.handle_new_user()`

The shared backend also has its own trigger:

- `on_auth_user_created` → `app.handle_new_auth_user()`

This shared trigger creates the `app.profile` and grants `crm` at first signup.
Company-domain accounts also receive `dam`; Microsoft/Azure accounts on that domain
receive `pm` (PopPIM), delivered by `popcre/shared-db#5587` for #545. Each grant uses
`on conflict do nothing`, preserving an existing revocation. These are first-login
bootstrap defaults; the unified POP Admin Portal (`u2giants/central_admin`,
`https://admin.designflow.app/users`) is the sole administrative writer of later
`app.user_role` and `app.app_access` changes across PopDAM, PopCRM, PopPIM,
DesignFlow, and The Oracle. Linking Microsoft to an already-created password account does not rerun the signup trigger or grant
PopPIM automatically. User-specific role selection remains separate.

Do not reuse the generic `on_auth_user_created` trigger name for PopDAM. A shared CRM migration (`20260621162220_crm_auth_provision` in `/worksp/shared-db`) dropped/recreated that generic trigger and replaced PopDAM's profile/app-access provisioning. The PopDAM fix is migration `20260630173500_restore_popdam_auth_trigger.sql`, which adds the separate trigger name and backfills missing `public.profiles`, `public.user_roles`, and `public.app_access('popdam')` rows for managed SSO users.

If Microsoft login shows `500: Database error granting user`, check Supabase Auth logs and Postgres logs for the exact wrapped error. On 2026-07-01 the actual cause was not the provisioning trigger; Postgres logged `duplicate key value violates unique constraint "refresh_tokens_pkey"`. The `auth.refresh_tokens_id_seq` sequence was behind `auth.refresh_tokens.max(id)` after the shared database import. The live repair and committed migration `20260701114000_repair_auth_refresh_token_sequence.sql` reset it with:

```sql
SELECT setval(
  'auth.refresh_tokens_id_seq',
  (SELECT COALESCE(MAX(id), 0) + 1 FROM auth.refresh_tokens),
  false
);
```

Verification query:

```sql
SELECT max(id) FROM auth.refresh_tokens;
SELECT last_value, is_called FROM auth.refresh_tokens_id_seq;
```

---

## Path 2 — Authentik SSO (mothballed, not in use)

**Mothballed until further notice by owner ruling, December 24, 2026.** Added 2026-05-09 and hidden from the login page on 2026-06-08. The code is kept but off. This section records how it was built, not a way to sign in.

Two settings keep it off, and both stay as they are while the ruling stands:

- `SHOW_AUTHENTIK_SSO = false` in `src/pages/LoginPage.tsx`, so the login page offers no Authentik button.
- The edge-function secret `AUTHENTIK_LOGIN_ENABLED`, which is not set. Anything but exactly `true`, including unset, makes `authenticate-with-authentik` answer 403 "Authentik sign-in is turned off." before it reads the request. It has been off since December 24, 2026, when [issue 2034](https://github.com/u2giants/popdam3/issues/2034) found that nobody was using this route.

As built, users with a company Active Directory account signed in with a "Sign in with company account" button on the login page. They were redirected to `auth.designflow.app`, authenticated with their AD credentials there, and were redirected back.

### How it works when on

1. **PKCE redirect** — the frontend generates a code verifier + challenge, stores the verifier and a random nonce in `sessionStorage`, and redirects the browser to Authentik's authorization endpoint. Authentik receives only the nonce's SHA-256 hash.
2. **Authentik login** — user authenticates at `auth.designflow.app` with AD credentials.
3. **Code callback** — Authentik redirects to `https://dam.designflow.app/auth/callback` with an authorization code.
4. **Token exchange** — the `AuthCallbackPage` component exchanges the code at Authentik's token endpoint directly from the browser (public OIDC client, no secret needed).
5. **Session creation** — the `id_token` and the original nonce are sent to the `authenticate-with-authentik` Supabase edge function, which:
   - validates the token against Authentik's JWKS (`https://auth.designflow.app/application/o/popdam/jwks/`)
   - refuses the token unless its nonce is the hash of the one sent, so a copied token is useless on its own
   - requires `email_verified` to be the boolean `true` and a subject (`sub`); `upn` is never used as an email
   - opens an existing account only if it is linked to that subject (see the linking rule)
   - creates a linked account for a new person who has a pending invitation
   - returns a `token_hash`
6. **Supabase session** — the frontend calls `supabase.auth.verifyOtp({ token_hash, type: 'email' })` to exchange the hash for a live session.

### Relevant files

| File | Purpose |
|------|---------|
| `src/lib/authentik.ts` | PKCE helpers — redirect, code exchange |
| `src/pages/AuthCallbackPage.tsx` | Handles `/auth/callback`, runs steps 4–6 |
| `src/pages/LoginPage.tsx` | Contains the switched-off "Sign in with company account" button |
| `supabase/functions/authenticate-with-authentik/` | Edge function — JWKS validation, user provisioning, token_hash |
| `supabase/migrations/20260509000000_authentik_invitation_bypass.sql` | Trigger change — bypasses invitation check for Authentik users |

### The linking rule

An account is linked when its `app_metadata.authentik_sub` equals the token's `sub`. An email address alone never opens or links an account, whoever it belongs to, administrators included. If the address and the subject do not point at the same account, the answer is 403, with the same text for every refusal.

To link an existing account, an administrator confirms who the person is, then sets `authentik_sub` in that user's `app_metadata` through the Supabase Auth admin API. The value is the `sub` that Authentik shows for that person in the provider's Preview tab. No account was linked when this rule was added, because none used this route.

### New user provisioning

A new person needs a pending invitation, as with Google and email/password. The edge function creates the user with `authentik_sub` and without `app_metadata.provider = 'authentik'`, because the `handle_new_user` trigger skips the invitation check when it sees that provider. Do not add the provider back: the invitation list, not Authentik, decides who may join.

### Before turning it on

1. Get a new ruling from Albert that Authentik is back in use. Without it, stop here.
2. Confirm that the PopDAM application there is limited to the staff group.
3. Settle its `email` scope mapping, which sent `email_verified` as `false` for everyone on December 24, 2026, so every sign-in would be refused. Send the boolean `true` only for accounts whose address the company controls, such as those synced from the company directory. Never send it for everyone.
4. Link the existing accounts that will use this route.

Only then set `AUTHENTIK_LOGIN_ENABLED` to `true` in the Supabase edge-function secrets and set `SHOW_AUTHENTIK_SSO` to `true`. To close the route again, remove the secret.

### Authentik provider details

| Setting | Value |
|---------|-------|
| Authentik app slug | `popdam` |
| Client ID | `q779goioDDC4P9QzTZM9GiO7SGUraIwPlMvFPb6j` |
| Client type | public (PKCE, no client secret) |
| Redirect URI | `https://dam.designflow.app/auth/callback` |
| OIDC discovery | `https://auth.designflow.app/application/o/popdam/.well-known/openid-configuration` |

---

## Path 3 — Google OAuth

Users can sign in with a Google account via Supabase's built-in Google OAuth provider. Requires a pending invitation matching the Google account's email.

---

## Path 4 — Email / password

Users can sign up or sign in with email + password. Sign-up requires a pending invitation for that email address. Password reset is handled by Supabase's magic-link flow.

---

## Invitations

An invitation is a row in `public.invitations`; sending one creates no login account. The account is created when the person signs up, and the invitation is used only at that moment.

- **Inviting** an address that already has an account is refused with 409, because that invitation could never be used.
- **Cancelling** (`revoke-invite`) removes the invitation and never deletes a login account. Before December 24, 2026 it could; [PR 2326](https://github.com/u2giants/popdam3/pull/2326) removed that, because an invitation records no account and a matching address does not prove a link. The answer carries `account_removed` (always false) and `reason`, which says whether an account exists.
- If the account cannot be checked, cancelling returns an error and the invitation stays listed. If the person accepts while it is being cancelled, the answer is 409 and nothing changes.

The rule is in `supabase/functions/_shared/invite-revocation.ts`. Deleting a login account also removes its profile, roles and app access in the database, so do not add deletion back.

---

## Returning to a requested page

When a signed-out visitor opens a protected PopDAM or PopSG page, the app remembers the path, query string, and fragment and restores them after sign-in. Direct sign-in opens the library. Microsoft and Google still return to the app root. The destination stays in the initiating browser tab. It is cleared after use, and also when the sign-in page opens signed out, so a cancelled sign-in never decides where a later one lands. An email confirmation link carries the destination in its own address (`/login?returnTo=…`) because it opens in a new tab. Addresses outside the app are ignored.

The redirect tests cover password sign-in, a Microsoft callback in a new document, direct sign-in, a confirmation link in a new tab, an abandoned sign-in and an outside address. A fresh browser session also verified the complete Downloads URL after password sign-in on live PopDAM. [Verification record](https://github.com/u2giants/popdam3/issues/1996)

## Session storage

All paths produce a Supabase JWT. Sessions are stored in `localStorage` under the key `sb-popdam-auth-token` and auto-refreshed by the Supabase client. The `AuthProvider` in `src/hooks/useAuth.tsx` listens to `onAuthStateChange` and provides the session to the rest of the app.

A failed initial session check ends loading and preserves a session already reported by the authentication listener. A newer sign-in or sign-out from the listener takes precedence over the startup check.

Evidence: src/hooks/useAuth.test.tsx

<!-- kb-decision {"id":"popdam3.auth-initial-session-check-initial-session-check","kind":"incident","scope":"auth-initial-session-check","authority":"application","date":"2026-12-27","status":"settled","source":"docs/AUTHENTICATION.md#session-storage","terms":["initial session check","network error during sign-in"],"bindings":[],"includes":["A failed initial session check ends loading and preserves a session already reported by the authentication listener. A newer sign-in or sign-out from the listener takes precedence over the startup check."],"excludes":[],"exception_to":[],"supersedes":[]} -->

## Authorization: three axes across two schemas

Being signed in is not one permission question but three. The first two live in
`public` and are what this app's own code checks; the third lives in the shared
`app` schema and is invisible in this repo's TypeScript, which makes it the one
that surprises people.

| # | Where | Values | Gates |
|---|---|---|---|
| 1 | `public.user_roles.role` (enum `public.app_role`) | `admin`, `user` | Privilege inside PopDAM — admin UI, `requireAdmin()` routes, most `public.*` RLS via `has_role()` |
| 2 | `public.app_access.app` (enum `public.app_name`) | `popdam`, `styleguides` | Which app you may enter; checked for sister apps by `supabase/functions/verify-app-access/index.ts` |
| 3 | `app.profile` → `app.user_role` → `app.role` (enum `app.app_role`) | `administrator`, `sales`, `licensing`, `designer`, `viewer`, `vendor` | **Every `core.*`, `api.*` and `dam.*` object.** All 40 policies there are app-schema gated, e.g. `core.customer.shared_read` = `app.has_any_role(ARRAY[...all six...])` |

**Axis 3 matters to the frontend directly.** `src/pages/styles/`,
`src/components/settings/PackagingTypesTab.tsx` and `ApisTab.tsx` read
`.schema("core")` / `.schema("api")` from the browser with the *user's* JWT. A
user provisioned only in `public` therefore signs in fine, sees the app, and
gets an **empty Styles page** — not an error. Measured 2026-07-26: 18 of 35
`popdam` users had no active `app.user_role`.

Provisioning one axis does not provision another, and the role vocabularies do
not overlap — `designer` and `viewer` exist **only** in the `app` schema, while
`public.app_role` has just `admin | user`. A PopDAM `admin` with no `app` role
still sees nothing in `core.*`.

The `app` schema is not exposed through PostgREST (only `public` and `api`), so
inspect it via the Management API
(`POST https://api.supabase.com/v1/projects/<ref>/database/query`) with the
"Supabase CLI Personal Access Token" from 1Password vault `vibe_coding`. Any
change there is a shared-DB change → canonical `u2giants/shared-db`, never this
repo.

---

## Backend enforcement

**One shared admin check.** Every edge-function admin decision goes through `supabase/functions/_shared/admin-auth.ts` (`requireAdmin()`), which is the only place `user_roles` is queried for authorization. Its pure, unit-tested policy half is `_shared/auth-policy.ts` (`src/test/auth-policy.test.ts`). Any new admin-gated route must call `requireAdmin()` instead of hand-rolling a role lookup.

- **PopDAM access is checked too, not just sign-in.** Functions that ordinary users call and that use the service key go through `_shared/dam-gate.ts` (#2035), which runs `require_dam_access` with the user's own token.
- `requireAdmin()` returns a plain result object, never a `Response` — the six callers do not share a failure wire contract (some `{ok:false,error}` at 403, some a bare `{error}` at 401), so each one formats its own reply.
- The **service-role bypass is opt-in per call site** (`allowServiceRole`). `admin-api`, `dam-search-ai` and the three exporters pass `true` for server-to-server callers; `helper-api`'s force-discard route passes nothing and must keep rejecting the service role key.
- The `getClaims()` fallback is likewise opt-in (`allowClaimsFallback`) and enabled for `admin-api` only. It runs only when the sign-in service could not answer (no reply, 429 or 5xx, including the web-page 521 and 522 answers that the library reports without a status). Any answer that refuses the user is final, so an ended or blocked sign-in gets 401 at once (#2040).
- A user may legitimately hold both `user` and `admin` rows (`UNIQUE(user_id, role)`), so the shared query fetches **all** rows and never uses `.single()`.

- **admin-api**: validates the Supabase JWT and checks the `user_roles` table for `admin` role, via the shared `requireAdmin()`
- **agent-api**: uses a separate `x-agent-key` — not tied to user auth
- **authenticate-with-authentik**: `verify_jwt = false` — it handles its own token validation via JWKS before creating the Supabase session
