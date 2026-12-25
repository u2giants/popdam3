---
summary: Issue 2035 plan, medium severity security finding. Check PopDAM access, not just sign-in, on file and tag services. Read its STATUS first.
kind: plan
status: done
read-when: Implementing issue 2035, or changing the code its section 5 names
---

# Plan: Check PopDAM access, not just sign-in, on file and tag services (u2giants/popdam3#2035)

Issue: https://github.com/u2giants/popdam3/issues/2035

Handoff: [HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md](../../HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md)

Audit report: [docs/audit-2026-12-24-security.md](../audit-2026-12-24-security.md)

Severity: **Medium**. Any signed-in account can use these services, including one that was given style-guide access only.

Written December 24, 2026 by Claude from the December 24 security audit. Plan only; nothing has been changed. Code references are to `origin/main` at `1196c7b2`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Confirm access rows and map the callers | ✅ done | lead-only | December 24, 2026: all 36 active company accounts pass, none is locked out. PopSG screens use none of the services in scope, so every action requires PopDAM access. The oldest helper in use (1.4.11) shows a refusal and does not retry it. |
| 2 | Add one shared gate | ✅ done | lead-only | `_shared/dam-gate.ts` and `dam-gate.test.ts` |
| 3 | Use the gate in helper-api | ✅ done | helper-ok | Live December 24, 2026, 7:05 PM EST ([#2229](https://github.com/u2giants/popdam3/pull/2229)): ten routes gated, `GET /config` left open; `helper-api/dam-access.test.ts` |
| 4 | Use the gate in image-similarity and check job ownership | ✅ done | lead-only | Live December 24, 2026, 7:31 PM EST ([#2232](https://github.com/u2giants/popdam3/pull/2232)): database change popcre/shared-db#8253 (the job records its creator); `image-similarity/dam-access.test.ts` |
| 5 | Use the gate for ordinary-user admin-api actions | ✅ done | lead-only | Live December 24, 2026, 6:51 PM EST ([#2173](https://github.com/u2giants/popdam3/pull/2173)): the eleven actions in `admin-action-access.ts` answer 403 without PopDAM access; employee, viewer and administrator reads and tagging still work |
| 6 | Prove it live | ✅ done | lead-only | [Live proof](https://github.com/u2giants/popdam3/issues/2035#issuecomment-8050958960), December 24, 2026, 7:33 PM EST |

## 1. The goal

Only people who have been given PopDAM access can download, check out, change or search PopDAM files, whichever screen or tool they use. Every employee who has access today keeps working without noticing a change.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app), Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy), a Railway worker (`apps/worker/`), an on-site bridge agent in a container on the NAS (`apps/bridge-agent/`), Windows render agents (`apps/windows-agent/`), a desktop helper (`apps/popdam-helper/`) and an embedding service (`apps/text-embed/`). Repository: `u2giants/popdam3`, default branch `main`, which deploys through GitHub Actions.

## 3. What triggered this work

On December 24, 2026 the owner asked for a full security audit of this repository, with a plan filed for each finding. The audit compared how each edge function checks its caller. Ranked search checks PopDAM access; the services below check only that the person is signed in, then use a database key that skips row security. This extends the policy question left open in https://github.com/u2giants/popdam3/issues/468.

## 4. Scope

**In:**

- `helper-api` user routes.
- `image-similarity`.
- The admin-api actions open to ordinary users.
- Ownership of image-similarity query jobs.

**NOT in this plan:**

- Row-security policies on the tables themselves.
- Search spelling help in `dam-search-ai`, which is open to style-guide users on purpose.
- Limiting which employees have PopDAM access.
- `GET /config` in `helper-api`, which is public by design.

## 5. Current state of the code

- Right pattern: `requireDamAccess(caller)` in `supabase/functions/_shared/search-access.ts` calls the database function `require_dam_access` with a client that carries the user's own token. Administrators pass. `searchAccessStatus(error)` turns a refusal into 401 or 403.
- `supabase/functions/helper-api/index.ts:63` `getUserId` checks sign-in only. It is used at `:85,183,244,360,428,480,512,538,581`; the routes are at `:636-647` (device registration, tokens, all check-out and check-in steps). Assets are then read with the service key, around `:203-240`.
- `supabase/functions/image-similarity/index.ts:118` checks sign-in only, and `query-status` near `:135` returns a job without checking who created it.
- `supabase/functions/_shared/admin-action-access.ts:8-22` lists the actions any signed-in user may call: scoped tags, tag and metadata refresh, filter options, thumbnail fetch and sibling images.
- Callers: `AssetDetailPanel.tsx:337`, `AssetGrid.tsx:106`, `StyleGroupDetailPanel.tsx:309,324,365`, `FindAlternativeImages.tsx:111,159`, `src/hooks/useAssetCheckout.ts:59,79,100`, `useAssets.ts:618`, `useScopedTagMutation.ts:26`, and the desktop helper `apps/popdam-helper/src/main/damClient.ts:26`.
- Access is recorded twice: the older `public.app_access` controls sign-in and browsing, and `app.app_access` with `dam` controls search (`docs/KNOWN_QUIRKS.md`, "Search needs the newer \"dam\" access row"). On October 7, 2026 every employee was granted the newer row (`docs/access-records/2026-10-07-popdam-dam-access-all-employees.md`).
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

The gate was added to search but not to the services beside it. Because these services use the service key, the database cannot stop a person whom the function lets through. Accounts holding only style-guide access can be created by invitation, so the gap is reachable today by design, though no misuse was seen or looked for.

The risk in fixing it is a person missing the newer access row. They would lose check-out and tagging, not only search. The rows must be confirmed before the gate is switched on.

## 7. Approaches considered and rejected

- Checking the older access table instead: the two would drift, and search already uses the newer one as the authority.
- Relying on the web app to hide screens: these services can be called directly.
- Making find-sibling-files administrator only: the owner ruled on November 10, 2026 that it is available to all users.

## 8. Design decisions

**Locked (December 24, 2026, by this audit unless a source is named):**

- `require_dam_access` is the one test, called with the user's token.
- A refusal is 403 with a clear message; a failure to check is 503 and never lets the person through.
- Search spelling stays open.
- A picture-search job with no recorded creator (queued before creators were recorded) is hidden from everyone with the same 404, because nobody may see another person's job. Such jobs are purged daily, and the person only has to search again.
- The refusal message tells the person to sign in with their company account or ask an administrator.

**Open, for the implementer to decide:**

- Whether any listed action is used by PopSG screens. **Answered December 24, 2026: none is.** All eleven actions require PopDAM access, so no "signed in only" level remains.

## 9. The plan

### Step 1. Confirm access rows and map the callers

- **Where:** production (read-only counts) and `src/`
- **Change:** Count active employees who lack the `dam` row and are not administrators. List every caller of the services in scope and whether PopSG shows it (`IS_POPSG` in `src/lib/app-mode.ts`).
- **Behavior when done:** It is certain that nobody loses access, and the rule for each action is written down.
- **Depends on:** nothing
- **You'll know it worked when:** the count is zero, or the missing rows are added through the recorded access process, and the list is on this issue
- **Who:** `lead-only` — it reads private data and sets the rule

### Step 2. Add one shared gate

- **Where:** a helper beside `supabase/functions/_shared/search-access.ts`
- **Change:** Write `requireDamCaller(req)`: verify the user, build a client with the user's token, call `requireDamAccess`, and return the user id or a ready 401, 403 or 503 response.
- **Behavior when done:** Every service uses the same check and the same answers.
- **Depends on:** step 1
- **You'll know it worked when:** its unit tests pass for all four outcomes
- **Who:** `lead-only` — it is the authorization boundary

### Step 3. Use the gate in helper-api

- **Where:** `supabase/functions/helper-api/index.ts`
- **Change:** Replace `getUserId` with the shared gate at the nine uses listed in section 5. Leave `GET /config` and all check-out logic alone.
- **Behavior when done:** Employees check out and in as before; an account without access gets 403.
- **Depends on:** step 2
- **You'll know it worked when:** new route tests and `complete-checkin.test.ts` pass
- **Who:** `helper-ok` — one mechanical replacement at listed places
- **Stop and ask the lead if:** a route is called without a user token, or needs different handling

### Step 4. Use the gate in image-similarity and check job ownership

- **Where:** `supabase/functions/image-similarity/index.ts:118,135`
- **Change:** Apply the gate. In `query-status`, return the job only when its creator is the caller; otherwise answer 404. If jobs do not record a creator, add the column through `popcre/shared-db` first.
- **Behavior when done:** People see only their own uploaded-picture searches.
- **Depends on:** step 2
- **You'll know it worked when:** `query-status hides another user's job` passes
- **Who:** `lead-only` — it may need a shared database change

### Step 5. Use the gate for ordinary-user admin-api actions

- **Where:** `supabase/functions/_shared/admin-action-access.ts` and the router in `supabase/functions/admin-api/index.ts`
- **Change:** Add a third access level, `dam`, beside `user` and `admin`, and assign each action using the list from step 1.
- **Behavior when done:** Tagging, filters and sibling images work for employees and refuse accounts without access.
- **Depends on:** steps 1 and 2
- **You'll know it worked when:** every action has a test, and `src/test/filter-options-user-access.test.ts` is updated to match
- **Who:** `lead-only` — it reshapes the central access rule

### Step 6. Prove it live

- **Where:** https://dam.designflow.app and the desktop helper
- **Change:** As an ordinary employee test account: check a file out and back in, add and remove a tag, run find-similar and find-sibling-files. As a style-guide-only test account: confirm a 403 from each service.
- **Behavior when done:** Nothing changed for employees, and the gap is closed.
- **Depends on:** steps 3 to 5 deployed
- **You'll know it worked when:** the results are recorded on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| External input | Hostile or awkward case | Required result | Test |
|---|---|---|---|
| Bearer token | missing or expired | 401 | `dam gate rejects a missing token` |
| Bearer token | valid user with style-guide access only | 403, no asset read | `dam gate refuses a style-guide-only user` |
| Bearer token | administrator without the row | allowed | `dam gate allows an administrator` |
| Access lookup | database error or timeout | 503, not allowed | `dam gate fails closed` |
| Asset id in a check-out | valid id, caller without access | 403 before the lookup | `checkout checks access first` |
| Similarity job id | belongs to another user | 404 | `query-status hides another user's job` |
| admin-api action | action missing from the access list | treated as administrator only | `unlisted actions require admin` |

## 10. Tests required

- The tests in the table, in a new `_shared/dam-gate.test.ts`, a helper-api route test and an image-similarity test.
- A test for each action in `USER_ACCESSIBLE_ACTIONS`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Use a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Database structure changes go through `popcre/shared-db` (load the `shared-db-change` skill, claim the exact objects on its issue first), never a migration in this repository and never an edit under `shared-db/`.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or NAS paths, and no working attack input beyond what a named test needs.
- The gate must use the user's token. With the service key, `require_dam_access` always says yes.
- The installed desktop helper is older than the server. It must show the 403 message rather than retry; check before deploying.
- Add one lookup per request, not one per file, when a batch is processed.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run dev` for the web app. Edge-function tests run under Vitest with the root suite (`npm test`).
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value. Edge-function secrets are Supabase project secrets.

## 13. Definition of done, risks and open questions

**Done when:**

- [x] No service in scope answers a signed-in account that lacks access.
- [x] The open point about ordinary-user actions in issue 468 is answered with a link here.
- [x] Tests in section 10 are added and CI is green on the pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** An employee without the newer row would lose check-out. Step 1 prevents this and step 6 proves it.

**Rollback:** Revert the pull request. The gates hold no data.

**Open questions:** Which actions PopSG uses (step 1).

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2035 (Check PopDAM access, not just sign-in, on file and tag services).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 4, 5, 6. Hand these to your helper, in this order, once their dependencies are met: 3.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. The access rule, the helper to reuse and each call site are named.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
