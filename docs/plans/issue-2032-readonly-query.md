---
summary: Issue 2032 plan, high severity security finding. Make the admin "read-only" database query actually read-only. Read its STATUS first.
kind: plan
status: done
read-when: Implementing issue 2032, or changing the code its section 5 names
---

# Plan: Make the admin "read-only" database query actually read-only (u2giants/popdam3#2032)

Issue: https://github.com/u2giants/popdam3/issues/2032

Handoff: [HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md](../../HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md)

Audit report: [docs/audit-2026-12-24-security.md](../audit-2026-12-24-security.md)

Severity: **High**. It needs an administrator session, but one stolen or misused admin session could change or delete data across every POP application that shares the database.

Written December 24, 2026 by Claude from the December 24 security audit. The work is done; see STATUS. Code references are to `origin/main` at `1196c7b2`. Line numbers drift, so find the named function first.

## STATUS

All steps are done and live. Do not redo them.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Claim the database objects and read the live definition | ✅ done | lead-only | [popcre/shared-db#8224](https://github.com/popcre/shared-db/issues/8224) |
| 2 | Add the restricted function and harden the existing one | ✅ live December 24, 2026, 5:16 PM EST | lead-only | [popcre/shared-db#8231](https://github.com/popcre/shared-db/pull/8231). 15 of 15 checks on preview, 10 of 10 reading checks in production |
| 3 | Replace the fixed browser queries with named actions | ✅ live December 24, 2026, 4:46 PM EST | helper-ok | [#2144](https://github.com/u2giants/popdam3/pull/2144). Old and new counts matched on production data. One count, `orphaned`, stays a constant server-side statement: the query client cannot compare two columns, and the old form ran past the time limit |
| 4 | Point typed queries at the new function | ✅ live December 24, 2026, 5:19 PM EST | lead-only | [#2156](https://github.com/u2giants/popdam3/pull/2156) |
| 5 | Prove it live | ✅ done December 24, 2026, 8:38 PM EST | lead-only | [service proof](https://github.com/u2giants/popdam3/issues/2032#issuecomment-8048078141), [screen proof](https://github.com/u2giants/popdam3/issues/2032#issuecomment-8052376870). Follow-up error message: [#2169](https://github.com/u2giants/popdam3/pull/2169) |

## 1. The goal

An administrator can still look things up from the Settings screens, but nothing typed there, and no mistake in it, can change data or read another application's private data. Today the screen says read-only and the database does not enforce it.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app), Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy), a Railway worker (`apps/worker/`), an on-site bridge agent in a container on the NAS (`apps/bridge-agent/`), Windows render agents (`apps/windows-agent/`), a desktop helper (`apps/popdam-helper/`) and an embedding service (`apps/text-embed/`). Repository: `u2giants/popdam3`, default branch `main`, which deploys through GitHub Actions.

## 3. What triggered this work

On December 24, 2026 the owner asked for a full security audit of this repository, with a plan filed for each finding. The audit read the edge function and the database function it calls, then tested a copy of the database function on a throwaway local Postgres 18 with dummy data. The write protection did not hold. Production was not touched and its live definition was not read.

## 4. Scope

**In:**

- `public.execute_readonly_query` in `popcre/shared-db`, and a new restricted function for typed queries.
- `run-query` in `admin-api`, and the four screens that call it.

**NOT in this plan:**

- Other database functions or row-security policies.
- Redesigning the Database Inspector screen.
- The ERP query logic itself; those callers must simply keep working.

## 5. Current state of the code

- `supabase/functions/admin-api/index.ts:556` `handleRunQuery`: checks that the text starts with `select` and holds none of ten keywords, then calls the database function with the service role. Admin only.
- Database function: `shared-db/supabase/ci-bootstrap/010_pre_adoption_baseline.sql:2924` (repeated at `:4773`). It is `SECURITY DEFINER`, has a 15-second limit, places the text inside a `SELECT`, and may be executed only by `postgres` and `service_role`.
- Free typed SQL: `src/components/settings/diagnostics/DatabaseInspector.tsx:54`.
- Fixed queries sent from the browser: `diagnostics/StyleGroupsSection.tsx:207-220` (five counts), `windows-agent/RenderJobsTable.tsx:71` (queue tab counts), `worker-management/ScanAndOutputSettings.tsx:62-70` (purge preview, which joins a date into the SQL).
- Internal server callers in `supabase/functions/_shared/`: `erp-browse-handlers.ts:44,127,140,360,361`, `erp-handlers.ts:71`, `canonical-erp-items.ts:28`, `coldlion.ts:47`. `erp-canonical-behavior.test.ts` covers part of this.
- `shared-db/docs/security/public-schema-execute-audit.md:288` already describes the function as arbitrary SQL running as `postgres`.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

1. The database function's keyword guard uses `\b`, which is not a word boundary in Postgres regular expressions, so it never matches. Local test: confirmed.
2. The function puts caller text straight into a statement and runs it with its owner's rights, in a transaction that allows writes. Local test: both an added statement and a call to a function that writes changed data. Tables in another schema were readable.
3. The edge function's keyword list blocks the obvious writes but not every route, and a word list cannot be made complete.

The root cause is relying on inspecting text instead of having the database refuse. The replacement was tested in the same local database: a function that first turns the transaction read-only and is owned by a low-privilege role still answered a normal count, and refused all five write or cross-schema attempts with no rows lost.

## 7. Approaches considered and rejected

- Fixing only the regular expression: it stays a word list, and functions that write contain no listed word.
- A SQL parser in the edge function: more code, and it cannot know which database functions write.
- Removing the Database Inspector: it takes away a tool administrators use.
- Setting read-only from the client: the caller could change it back. It must happen inside the function.

## 8. Design decisions

**Locked (December 24, 2026, by this audit unless a source is named):**

- The database enforces read-only and least privilege. Text checks stay only to give friendlier errors.
- Typed queries and internal queries use two different functions, so tightening one cannot break the other.
- Fixed screens call named server actions and send no SQL.

**Open, for the implementer to decide:**

- The list of tables the inspector may read. Start with the PopDAM tables the four screens use and add only PopDAM-owned tables.
- Names of the new function, role and actions, following the conventions in each repository.

## 9. The plan

### Step 1. Claim the database objects and read the live definition

- **Where:** `popcre/shared-db` issue and claim; production read-only
- **Change:** Load `shared-db-change`. Open the shared-db issue, linking this one, and claim `public.execute_readonly_query` plus the new function and role. Read the live function definition, owner, grants and every caller.
- **Behavior when done:** The work starts from what production runs, not from the copy in this repository.
- **Depends on:** nothing
- **You'll know it worked when:** the shared-db issue shows the claim, the live definition and the caller list
- **Who:** `lead-only` — it decides scope on a shared production database

### Step 2. Add the restricted function and harden the existing one

- **Where:** a new migration in `popcre/shared-db`
- **Change:** Create a no-login role with `SELECT` on the agreed tables only. Create a new inspector function owned by that role with a pinned `search_path` and a 15-second limit; its first statement is `perform set_config('transaction_read_only', 'on', true)`, before it runs the text. Grant execute to `service_role` only. Add the same first statement and a pinned `search_path` to `execute_readonly_query`, and replace `\b` with `\y`.
- **Behavior when done:** Normal reads return the same JSON as before. Any write fails with a read-only error, and tables outside the list fail with permission denied.
- **Depends on:** step 1
- **You'll know it worked when:** the SQL tests in section 10 pass in the shared-db preview, called over the API as `service_role`
- **Who:** `lead-only` — it changes the security of the shared database

### Step 3. Replace the fixed browser queries with named actions

- **Where:** `supabase/functions/admin-api/index.ts`, a handler in `_shared/admin-handlers/`, `StyleGroupsSection.tsx`, `RenderJobsTable.tsx`, `ScanAndOutputSettings.tsx`
- **Change:** Add three admin-only actions: style-group health counts, render-queue tab counts, and a purge preview that accepts a `YYYY-MM-DD` date. Build them with the query client and no SQL text. Point the three screens at them.
- **Behavior when done:** Each screen shows the same numbers as before. The purge preview counts exactly what `purge-old-assets` would remove for that date.
- **Depends on:** nothing; can run beside step 2
- **You'll know it worked when:** the new handler tests pass, and each number matches the old query on the same data
- **Who:** `helper-ok` — files, inputs and outputs are fixed, and a wrong count fails the comparison
- **Stop and ask the lead if:** a count differs from the old query, or the purge handler uses a different condition from the preview

### Step 4. Point typed queries at the new function

- **Where:** `handleRunQuery`, `supabase/functions/admin-api/index.ts:556`
- **Change:** Call the new inspector function. Keep the `select` check as a friendly message and return the database error text to the administrator.
- **Behavior when done:** The Database Inspector works for allowed tables and clearly says when a table is not available.
- **Depends on:** step 2 live in production; ship after step 3
- **You'll know it worked when:** the `run-query` tests pass and the inspector screen returns a count on the live site
- **Who:** `lead-only` — it is the security boundary

### Step 5. Prove it live

- **Where:** https://dam.designflow.app Settings, and the ERP browse screens
- **Change:** Open the four screens and one ERP browse screen as an administrator. Run one harmless count, and one read of a table outside the list that must be refused. Attempt no write against production; the preview tests cover writes.
- **Behavior when done:** Screens work, and the refusal is visible.
- **Depends on:** steps 2 to 4 deployed
- **You'll know it worked when:** screenshots or responses are recorded on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| External input | Hostile or awkward case | Required result | Test |
|---|---|---|---|
| Typed SQL | extra statement after the `SELECT` | refused, no rows changed | shared-db: `inspector refuses a second statement` |
| Typed SQL | calls a function that writes | read-only error | shared-db: `inspector refuses a writing function` |
| Typed SQL | tries to turn read-only off again | refused | shared-db: `inspector cannot re-enable writes` |
| Typed SQL | reads another application's schema | permission denied | shared-db: `inspector cannot read unlisted tables` |
| Typed SQL | slow query | stops at 15 seconds | shared-db: `inspector enforces its time limit` |
| Internal query text | a write reaches the hardened internal function | read-only error | shared-db: `execute_readonly_query refuses writes` |
| Purge preview date | not a date, or text with quotes | 400, no query runs | `purge preview rejects a non-date` |
| Caller | signed-in user who is not an administrator | 403 on all named actions | `diagnostic actions require admin` |

## 10. Tests required

- The shared-db SQL tests in the table, run in its preview rehearsal.
- Handler tests for the three named actions, including the two rejection cases.
- `run-query calls the inspector function and returns database errors`.
- `erp-canonical-behavior.test.ts` stays green unchanged, which shows the internal callers still work.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Use a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Database structure changes go through `popcre/shared-db` (load the `shared-db-change` skill, claim the exact objects on its issue first), never a migration in this repository and never an edit under `shared-db/`.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or NAS paths, and no working attack input beyond what a named test needs.
- Row security applies to the new role. Without a `SELECT` policy for it, a table returns zero rows with no error, so compare each allowed table's count with a service-role count.
- The production `postgres` role is not a superuser. It may need membership in the new role and a temporary `CREATE` grant on the schema to assign ownership. The local test ran as a superuser, so prove this in preview.
- Turning on read-only lasts for the whole transaction. Any SQL that calls the function and then writes in the same transaction will fail; look for such callers in step 1.
- Order matters: database first, then the app.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run dev` for the web app. Edge-function tests run under Vitest with the root suite (`npm test`).
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value. Edge-function secrets are Supabase project secrets.

## 13. Definition of done, risks and open questions

**Done when:**

- [x] No write is possible through either function, shown by the preview tests.
- [x] No screen sends SQL except the Database Inspector.
- [x] Tests in section 10 are added and CI is green on the pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** An internal caller may rely on a write or a missing grant. Step 1 lists callers and step 2 tests them in preview.

**Rollback:** Revert the app pull request to return to the old function, which still exists. Undo database changes with a forward migration in shared-db.

**Open questions:** Whether the live definition differs from the copy here. If it already blocks writes, record that and keep only the least-privilege and named-action work.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2032 (Make the admin "read-only" database query actually read-only).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 4, 5. Hand these to your helper, in this order, once their dependencies are met: 3.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. The database parts name the repository, function and tests.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
