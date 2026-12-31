---
summary: "Issue 2191 plan, best-practices review rank 9 of 11. Return clear errors and searchable logs from the server functions. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2191, or changing the code its section 5 names
---

# Plan: Return clear errors and searchable logs from the server functions (issue 2191)

Issue: https://github.com/u2giants/popdam3/issues/2191

Handoff: [HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md](../../HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md) · Review report: [audit-2026-12-24-best-practices.md](../audit-2026-12-24-best-practices.md)

Impact rank: **9 of 11** in the best-practices review. Severity: **Medium**. Some server faults reach the browser as a vague network failure, a bad request is reported as a server fault and sent three times, and the logs are loose text that cannot be followed from one request to the next.

Written December 24, 2026 by Claude from the December 24, 2026 best-practices review. Plan only; nothing has been changed. Code references are to `main` at `4af2d58d9`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Catch everything at the front door | ✅ live December 25, 2026, 4:47 PM EST | lead-only | [#2572](https://github.com/u2giants/popdam3/pull/2572) |
| 2 | Use the built-in server | ✅ live December 25, 2026, 5:51 PM EST | lead-only | [#2592](https://github.com/u2giants/popdam3/pull/2592) |
| 3 | Tell bad requests from faults | 🟡 refreshed against `main` on December 27, 2026; release follows #2594 | lead-only | [#2595](https://github.com/u2giants/popdam3/pull/2595) |
| 4 | Name a missing setting | 🟡 refreshed against `main` on December 27, 2026; release pending | helper-ok | [#2594](https://github.com/u2giants/popdam3/pull/2594) |
| 5 | Write logs that can be searched | 🟡 small-function changes refreshed; `admin-api` and `agent-api` logging after #2057 | helper-ok | [#2594](https://github.com/u2giants/popdam3/pull/2594) |
| 6 | Prove it live | 🟡 references are in the live log; the screen side and the 400 answers are open | lead-only | comment of December 27, 2026 on #2191 |

- [ ] live proof

## 1. The goal

When a server function fails, the person gets a clear message, the website does not repeat a request that can never succeed, and anyone looking into it can find every log line for that request.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); a Windows render agent (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a review of this repository against current best practices, with a plan filed for each finding. The review read the shared entry code of the 12 functions and one day of production logs.

## 4. Scope

**In:**

- `supabase/functions/_shared/http.ts`, `http-server.ts`, and new shared `logger.ts` and `env.ts`.
- Error answers and log lines in the functions.

**NOT in this plan:**

- Database errors that are dropped: [issue 2054](https://github.com/u2giants/popdam3/issues/2054).
- Splitting the two large services: [issue 2057](https://github.com/u2giants/popdam3/issues/2057). Checking types: [issue 2055](https://github.com/u2giants/popdam3/issues/2055).
- An outside logging service.

## 5. Current state of the code

- `_shared/http-server.ts` re-exports `serve` from `https://deno.land/std@0.168.0/http/server.ts`, an old library version. `Deno.serve` is built in.
- `_shared/http.ts` `corsServe` calls `await handler(req)` with no `try`. `admin-api`, `agent-api` and `helper-api` catch their own errors. `image-similarity`, `dam-search-ai` and `authenticate-with-authentik` have no outer catch where they start.
- `requireString` throws a plain `Error` when a field is missing. `admin-api/index.ts:1900-1903` turns every caught error into a 500 that includes its message.
- `src/hooks/useAdminApi.ts` repeats a call up to twice more after a 500.
- 18 settings are read as `Deno.env.get("...")!`, which hides a missing one until something else fails.
- 145 lines use `console` directly, as free text. The worker and agents already log one JSON object per line (`apps/worker/src/logger.ts`, `packages/agent-common/src/logger.ts`).
- `_shared/log-redact.ts` masks email addresses and message contents. Some functions use it.
- Nothing for this plan is started.

## 6. Findings and root cause

- **Seen live in one day:** 4 of `admin-api`'s logged errors were "Missing required string field". Those are mistakes in the request, reported as server faults. A call from the website is then sent up to three times for nothing.
- **Seen live in one day:** 33,476 information lines and 50 error lines across all functions. Nothing connects the lines of one request.
- **From reading:** if a function throws where nothing catches it, the answer lacks the headers a browser needs to read it. The website then sees only "failed to fetch", whatever the real fault.
- `admin-api` returns database error text to the browser. Only administrators and signed-in staff reach it, so this is untidy more than dangerous.
- Counts of settings and log lines come from a text search and are a guide.

## 7. Approaches considered and rejected

- Rewriting all 145 log lines at once: touches files that three other issues are editing.
- Adding a web framework: the entry code is small and works.
- Changing `useAdminApi` to stop repeating after a 500: a real 500 is worth one more try. The fix is to stop calling a bad request a 500.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- A mistake in the request answers 400. A fault on our side answers 500 with a plain message and a request number.
- The full error goes to the log. The browser gets only the message.
- Each request has one id. It is in every log line and in an `X-Request-Id` header.
- Logs never contain tokens, keys, email addresses, or the contents of files or searches. Use `log-redact.ts`.
- `serve` stays the name exported by `http-server.ts`, because many test files replace it.

**Open, for the implementer to decide:**

- Whether administrators may see the database's own message. Suggested: yes, for administrators only, because they use it to report faults.

## 9. The plan

### Step 1. Catch everything at the front door

- **Where:** `_shared/http.ts` `corsServe`, with a test
- **Change:** Give each request an id. Wrap the handler in `try/catch`. On a throw, log the error with the id and answer 500 with "Something went wrong. Reference: ..." and the normal browser headers. Add `X-Request-Id` to every answer, and to the list of headers a browser may read.
- **Behavior when done:** No fault can reach the browser as a bare network failure.
- **Depends on:** nothing
- **You'll know it worked when:** tests cover a throwing handler, a rejected promise, a normal answer with the header, a refused origin, and a streamed answer that is passed through unchanged
- **Who:** `lead-only` — the functions pass through here

### Step 2. Use the built-in server

- **Where:** `_shared/http-server.ts`
- **Change:** `export const serve = (handler) => Deno.serve(handler);` with proper types. Update `deno.lock`. Check any function that imports `serve` from elsewhere.
- **Behavior when done:** No old library is loaded at start.
- **Depends on:** nothing; merge apart from step 1 so a problem has one cause
- **You'll know it worked when:** all function tests pass, and each function answers a simple request on the sandbox
- **Who:** `lead-only` — one line that every function depends on

### Step 3. Tell bad requests from faults

- **Where:** new `_shared/request-error.ts`; `requireString` and similar helpers; the catch in `admin-api`, `agent-api` and `helper-api`
- **Change:** Throw `RequestError` with status 400 for missing or wrong input. Each catch answers with its status, and 500 for anything else.
- **Behavior when done:** A bad request is refused once, with a message that names the field.
- **Depends on:** step 1. Take turns on `admin-api/index.ts` and `agent-api/index.ts`
- **You'll know it worked when:** tests cover a missing field (400), a database fault (500) and a website call that is not repeated after 400
- **Who:** `lead-only` — the agents treat 400 as final and 500 as "try again"

### Step 4. Name a missing setting

- **Where:** new `_shared/env.ts` `requiredEnv(name)`; the 18 places with `!`
- **Change:** Replace each with `requiredEnv`, which throws "Missing setting NAME". It never prints a value.
- **Behavior when done:** A missing setting is named in the first log line.
- **Depends on:** step 1
- **You'll know it worked when:** a test covers present, missing and blank; a search finds no `Deno.env.get(...)!`
- **Who:** `helper-ok` — a mechanical swap
- **Stop and ask the lead if:** a function reads the setting before a request arrives and would now fail at start

### Step 5. Write logs that can be searched

- **Where:** new `_shared/logger.ts`; then one function per pull request, smallest first
- **Change:** Copy the worker logger's form: one JSON object with time, level, message, function, request id and action. Run text through `log-redact.ts`. Replace `console` calls. Leave `admin-api` and `agent-api` until issue 2057 has split them.
- **Behavior when done:** Searching for one id shows the whole story of a request.
- **Depends on:** step 1
- **You'll know it worked when:** logger tests cover levels, an `Error` object, an email address and a circular object; each converted function has no `console` calls
- **Who:** `helper-ok` — one function at a time with a fixed pattern
- **Stop and ask the lead if:** a line prints request contents, or another tool reads the current text

### Step 6. Prove it live

- **Where:** https://dam.designflow.app and the function logs
- **Change:** After release, take the reference from one harmless failed request (an unknown action) and find its lines. Confirm that search, sign-in, check-out and agent check-ins work.
- **Behavior when done:** As described in section 1.
- **Depends on:** steps 1 to 4 deployed
- **You'll know it worked when:** the log search, without private details, is on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| Outside input | Hostile case | Test |
|---|---|---|
| Request body | not JSON, or a list in place of an object | `http.test.ts`: 400, not 500 |
| Required field | missing, blank or the wrong type | `request-error.test.ts`: 400 naming the field |
| Origin header | not allowed | `http.test.ts`: no browser headers, on errors too |
| Request id sent by the caller | long, or with line breaks | `http.test.ts`: ignored; the server makes its own |
| Text placed in a log | line breaks, email address, token | `logger.test.ts`: one line, masked |

## 10. Tests required

- `http.test.ts`, `request-error.test.ts`, `env.test.ts`, `logger.test.ts`. The whole `edge-functions` test project stays green.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- The agents decide what to do from the status. `agent-api-transport.ts` never repeats a 4xx and may repeat a 5xx. Check each changed status against that.
- `corsServe` copies the answer's body and headers. Downloads and exports may be streamed. Do not read them into memory.
- Merges under `supabase/functions/` release at once. Merge one at a time.
- The production alert and `docs/` may quote current log text. Search before changing a line.
- Use a fresh worktree, a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Declare the task class with `ai-task-gates` before editing. Load the `shared-db-change` skill before any database structure work; structure changes go through `popcre/shared-db`, never a migration in this repository and never an edit under `shared-db/`.
- Merging deploys: `supabase/functions/**` deploys the edge functions, `apps/worker/**` the worker, `apps/windows-agent/**` and `apps/popdam-helper/**` publish new versions, and web changes publish the web app. The bridge agent ships only with a version bump. Merge one step at a time so a problem has one cause.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- Only checks that stop production-data damage or secret leaks may block a merge (owner ruling, October 30, 2026). Any other new check is advisory.
- No step may add a hold, delay or timeout longer than 30 minutes.
- Check visible changes in a browser, on desktop and mobile widths.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or file-server paths.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run lint`, `npm run typecheck`, `npm test`. The root suite also needs `npm ci --prefix apps/windows-agent`, the `packages/path-filters` build, and `npm ci` plus `npm run pretest` in `apps/bridge-agent`; copy the exact order from `.github/workflows/ci.yml`. Run the web app with `npm run dev` (port 8080).
- Supabase and Railway connections are available to AI sessions. Use them to read logs and settings only.
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value.

## 13. Definition of done, risks and open questions

**Done when:**

- [ ] Every function answers a readable error with a reference.
- [ ] A bad request gets a 400 and is not repeated.
- [ ] A missing setting is named.
- [ ] Logs of the converted functions are one JSON object per line with a request id.
- [ ] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** A changed status could stop an agent from repeating something it should. Step 3 is `lead-only` for that reason.

**Rollback:** Revert that pull request; the functions release again by themselves.

**Open questions:** Whether any outside tool reads the current log text. Step 5 checks it per function.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2191 (Return clear errors and searchable logs from the server functions).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 3, 6. Hand these to your helper, in this order, once their dependencies are met: 4, 5.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. "Depends on" lines and section 4 name the other issues involved.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. Section 6 marks the counts that came from a text search.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
