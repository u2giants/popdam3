---
summary: PopDAM security audit, December 24, 2026. Eleven findings with severity, location, risk and fix, each linked to its plan
kind: proof
status: current
read-when: Prioritizing security work, or checking whether a security weakness is already known
---

# PopDAM security audit, December 24, 2026

The audit found no critical issue, two high, six medium and three low. Fix the two high ones first: the administrator query tool that can write, and the invitation action that can delete a working account.

Each finding has its own GitHub issue holding a complete fix plan, with a copy in `docs/plans/`. Nothing has been fixed yet.

## Scope and evidence

The audit covers `origin/main` at `1196c7b2`: the website, edge functions, worker, on-site agents, desktop helper, embedding service, containers, workflows and repository settings. Findings come from reading the code. Three had an extra check: the query function was tested on a local copy, the embedding service received one request without a key, and repository settings were read from GitHub. No production data was read or changed.

## Findings, most dangerous first

### 1. Make the admin "read-only" database query actually read-only

**High.** [Issue 2032](https://github.com/u2giants/popdam3/issues/2032), [plan](plans/issue-2032-readonly-query.md)

**Where:** `supabase/functions/admin-api/index.ts:556`; `shared-db/supabase/ci-bootstrap/010_pre_adoption_baseline.sql:2924`

**Risk:** The administrator query tool promises to be read-only. The database function behind it runs the supplied text with its owner's rights and allows writes, and its word filter never matches because `\b` is not a word boundary in Postgres. A stolen administrator session could change or delete data across the shared database. Confirmed on a throwaway local database; production was not touched.

**Fix:** Have the database refuse writes, and run typed queries as a low-privilege role. Send fixed screen queries as named actions with no SQL.

```sql
-- first statement in the function, before the supplied text runs
perform set_config('transaction_read_only', 'on', true);
-- and make a role that can only SELECT the agreed tables its owner
```

### 2. Stop "revoke invitation" from deleting a working account

**High.** [Issue 2033](https://github.com/u2giants/popdam3/issues/2033), [plan](plans/issue-2033-revoke-invite.md)

**Where:** `supabase/functions/admin-api/index.ts:442`, deletion at `:476`

**Risk:** Revoking a pending invitation deletes any account with the same email. People who joined through Microsoft sign-in still show as pending, so tidying old invitations can permanently delete a working employee account. If the deletion fails, the screen still reports success.

**Fix:** Delete the account only when this invitation created it and it was never used.

```ts
const unused = !user.last_sign_in_at
  && Date.parse(user.created_at) >= Date.parse(invite.created_at) - CLOCK_MARGIN_MS
  && user.identities?.every((i) => i.provider === "email")
  && !isAdmin;
if (unused) await deleteUserOrThrow(user.id);
```

### 3. Verify identity properly in the Authentik sign-in endpoint

**Medium.** [Issue 2034](https://github.com/u2giants/popdam3/issues/2034), [plan](plans/issue-2034-authentik-email-trust.md)

**Where:** `supabase/functions/authenticate-with-authentik/index.ts:50,62-95`

**Risk:** The endpoint opens whichever PopDAM account has the email named in an Authentik token. It does not check that the email was verified or that the account was ever linked to that Authentik user. The button is hidden but the endpoint is deployed. How serious this is depends on Authentik's own settings, which were not read.

**Fix:** Require a verified email, and match on the permanent Authentik id.

```ts
if (claims.email_verified !== true || !claims.sub) return refuse(403);
if (existing && existing.app_metadata?.authentik_sub !== claims.sub) return refuse(403);
```

### 4. Check PopDAM access, not just sign-in, on file and tag services

**Medium.** [Issue 2035](https://github.com/u2giants/popdam3/issues/2035), [plan](plans/issue-2035-dam-access-gates.md)

**Where:** `supabase/functions/helper-api/index.ts:63`; `supabase/functions/image-similarity/index.ts:118,135`; `supabase/functions/_shared/admin-action-access.ts:8-22`

**Risk:** These services check that a person is signed in, not that they have PopDAM access, and then use a key that skips row security. A style-guide-only account could download, check out or tag PopDAM files. `query-status` also returns another user's similarity job.

**Fix:** Use the check that ranked search already uses, after confirming that every employee has the access row.

```ts
const caller = clientWithUserToken(req); // carries the person's own token
await requireDamAccess(caller);          // refusal is 403; a failed check never passes
```

### 5. Upgrade packages with published security flaws

**Medium.** [Issue 2036](https://github.com/u2giants/popdam3/issues/2036), [plan](plans/issue-2036-patched-dependencies.md)

**Where:** `apps/bridge-agent/package.json`, `apps/windows-agent/package.json`, `apps/worker/package.json`, root `package.json`

**Risk:** Shipped packages have published flaws. The most important is `sharp`, which opens every design file placed on the share. `undici` (outgoing calls) and `react-router-dom` (website navigation) are also affected. Whether each flaw can be triggered here was not tested.

**Fix:** Move to the first fixed versions, one group for each pull request. The plan has the full table.

```json
{ "sharp": "0.35.5", "undici": "6.29.1", "ws": "^8.23.0", "react-router-dom": "^7.18.3" }
```

### 6. Lock the package versions used to build the desktop helper and embedding service

**Medium.** [Issue 2037](https://github.com/u2giants/popdam3/issues/2037), [plan](plans/issue-2037-reproducible-helper-build.md)

**Where:** `.github/workflows/publish-popdam-helper.yml:52,117`; `apps/text-embed/requirements.txt`

**Risk:** The desktop helper installed on staff computers is built without a lockfile, so each build takes the newest matching packages. One harmful release could be shipped without any change in this repository. The embedding service has the same weakness.

**Fix:** Commit a lockfile and install only from it.

```yaml
- run: npm ci   # was: npm install
```

### 7. Turn on GitHub protections for this public repository

**Medium.** [Issue 2038](https://github.com/u2giants/popdam3/issues/2038), [plan](plans/issue-2038-repository-security-settings.md)

**Where:** GitHub repository settings; `.github/workflows/doc-health.yml:49,55,110,116`; `.github/dependabot.yml`

**Risk:** This repository is public, but secret scanning, push protection, Dependabot security updates and private vulnerability reporting are off. Workflow tokens can write by default, any action may run, and four action uses are not pinned.

**Fix:** Turn the protections on, then tighten workflow rights after listing what is in use.

```json
{ "security_and_analysis": {
    "secret_scanning": { "status": "enabled" },
    "secret_scanning_push_protection": { "status": "enabled" } } }
```

### 8. Separate the design-file reader from control of the file server

**Medium.** [Issue 2039](https://github.com/u2giants/popdam3/issues/2039), [plan](plans/issue-2039-container-privileges.md)

**Where:** `apps/bridge-agent/Dockerfile`; `deploy/synology/docker-compose.yml:37`; `apps/bridge-agent/src/index.ts:1439-1720`; `apps/text-embed/Dockerfile`

**Risk:** The container that opens design files runs as root and holds the Docker socket, which is equal to control of the whole file server. A flaw in a file-reading library would therefore reach everything on it. This is a recorded trade-off that makes remote updates work, not an oversight.

**Fix:** Move the socket to a small separate updater that reads no design files. Keep remote update working.

```yaml
bridge:   # reads design files; no docker.sock mount
  security_opt: ["no-new-privileges:true"]
updater:  # holds docker.sock; no design-file mount; updates one fixed image
```

### 9. Stop admin services accepting rejected sign-ins

**Low.** [Issue 2040](https://github.com/u2giants/popdam3/issues/2040), [plan](plans/issue-2040-claims-fallback.md)

**Where:** `supabase/functions/_shared/admin-auth.ts:112-119`; `supabase/functions/admin-api/index.ts:142`

**Risk:** If the sign-in service rejects a token, the code falls back to checking only its signature and expiry. A removed or signed-out person is accepted until the token expires. Administrator actions still need the role, which limits the harm.

**Fix:** Fall back only when the sign-in service could not answer.

```ts
if (error && !isAuthServiceUnavailable(error)) return unauthorized(); // network, 429 or 5xx only
```

### 10. Limit what the thumbnail download service will fetch

**Low.** [Issue 2041](https://github.com/u2giants/popdam3/issues/2041), [plan](plans/issue-2041-thumbnail-fetch.md)

**Where:** `supabase/functions/admin-api/index.ts:174-197`; `supabase/functions/_shared/validators.ts:80`

**Risk:** The first address is checked against three allowed hosts, but redirects are followed without a check, there is no time or size limit, and SVG is passed through.

**Fix:** Refuse redirects, and limit time, size and type.

```ts
await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15_000) });
```

### 11. Make the embedding service refuse to run without its key

**Low.** [Issue 2042](https://github.com/u2giants/popdam3/issues/2042), [plan](plans/issue-2042-embed-service-key.md)

**Where:** `apps/text-embed/main.py:31` and `_check_key`

**Risk:** If the key setting is missing, the service starts and accepts everyone. Production has the key set today: a request without it was refused.

**Fix:** Refuse to start without a key, and compare keys in constant time.

```python
if not API_KEY.strip() and os.environ.get("EMBED_ALLOW_NO_KEY") != "true":
    raise RuntimeError("EMBED_API_KEY is required")
```

## Smaller observations, not filed

- `supabase/functions/export-table/index.ts:116-141` does not neutralize cells that a spreadsheet would treat as a formula. It is administrator-only and no screen calls it.
- The website sends no Content-Security-Policy header. No script injection was found that it would have stopped.
- Most `agent-api` actions accept any valid agent key without checking the agent type.

## Checked, with no issue found

File path containment, Ghostscript safe mode, the helper's sign-in and link handling, self-promotion through row security, invitation email content, command quoting in the bridge updater, and secrets in the current files.

## Not covered

- Some long `agent-api` handlers, parts of `admin-api`, most files in `_shared/admin-handlers/`, `apps/image-embed-worker`, `deploy/` and `migration/` were not read line by line. The `agent-api` and `_shared/admin-handlers/` files were also searched for risky patterns.
- Git history was not scanned for old secrets; the repository settings plan includes this.
- Python packages were not audited, and no upgrade was tried.
- Live database grants, Authentik settings and the file server were not inspected.
- The repository's test suites were not run, because no code changed.
