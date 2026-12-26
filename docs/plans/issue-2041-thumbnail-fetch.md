---
summary: Issue 2041 plan, low severity security finding, done. The thumbnail download service refuses redirects, other file types, and anything over 15 seconds or 20 MB.
kind: plan
status: done
read-when: Implementing issue 2041, or changing the code its section 5 names
---

# Plan: Limit what the thumbnail download service will fetch (u2giants/popdam3#2041)

Issue: https://github.com/u2giants/popdam3/issues/2041

Handoff: [HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md](../../HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md)

Audit report: [docs/audit-2026-12-24-security.md](../audit-2026-12-24-security.md)

Severity: **Low**. Only three POP-controlled hosts are allowed, so misuse needs a harmful file or redirect on one of them.

Written December 24, 2026 by Claude from the December 24 security audit. Plan only; nothing has been changed. Code references are to `origin/main` at `1196c7b2`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Check real thumbnails | ✅ done | helper-ok | [341,636 files, all JPEG, largest 0.35 MB, no redirects](https://github.com/u2giants/popdam3/issues/2041#issuecomment-8054032628) |
| 2 | Add the limits | ✅ done | helper-ok | [popdam3#2301](https://github.com/u2giants/popdam3/pull/2301), `supabase/functions/_shared/thumbnail-fetch.ts` and its tests |
| 3 | Prove it live | ✅ done | lead-only | [12 of 12 pictures, identical to storage](https://github.com/u2giants/popdam3/issues/2041#issuecomment-8073421700) |

## 1. The goal

The export page still gets its product pictures, and the service that fetches them can only ever return a normal-sized picture from POP's own storage.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app), Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy), a Railway worker (`apps/worker/`), an on-site bridge agent in a container on the NAS (`apps/bridge-agent/`), Windows render agents (`apps/windows-agent/`), a desktop helper (`apps/popdam-helper/`) and an embedding service (`apps/text-embed/`). Repository: `u2giants/popdam3`, default branch `main`, which deploys through GitHub Actions.

## 3. What triggered this work

On December 24, 2026 the owner asked for a full security audit of this repository, with a plan filed for each finding. The audit read the handler, its address check and its one caller. No request was made to test it.

## 4. Scope

**In:**

- `handleFetchThumbnailByUrl` and one shared download helper.

**NOT in this plan:**

- The list of allowed hosts.
- The export page itself.
- Who may call the action, covered by the access-check audit issue.

## 5. Current state of the code

- `supabase/functions/admin-api/index.ts:174` `handleFetchThumbnailByUrl` checks the address, then calls `fetch(url)` at `:179` and streams the reply.
- `isAllowedThumbnailUrl` (`supabase/functions/_shared/validators.ts:80`) requires https, a `/thumbnails/` path and one of three hosts. `validators.test.ts` covers it.
- The only caller is `src/pages/SellThroughExportPage.tsx:114`.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

The first address is checked well. After that, redirects are followed without checking the new address, nothing limits time or size, and any `image/*` type is passed on, including SVG, which can carry script. The check covers the request but not the reply.

## 7. Approaches considered and rejected

- Having the browser fetch the picture directly: the service exists because browser rules prevent it.
- Blocking private addresses by name lookup: refusing redirects already keeps the request on the three hosts.

## 8. Design decisions

**Locked (December 24, 2026, by this audit unless a source is named):**

- Redirects are refused.
- Allowed types are JPEG, PNG, WebP and GIF.
- Limits: 15 seconds and 20 MB, as named constants. Raise the size only if step 1 finds a larger real thumbnail.

**Open, for the implementer to decide:**

- None.

## 9. The plan

### Step 1. Check real thumbnails

- **Where:** storage listing, read-only
- **Change:** Find the largest thumbnail and the file types in use, and confirm that the three hosts serve them without a redirect.
- **Behavior when done:** The limits fit the real files.
- **Depends on:** nothing
- **You'll know it worked when:** the size, types and redirect result are on this issue
- **Who:** `helper-ok` — it only measures
- **Stop and ask the lead if:** any host redirects, or a type outside the locked list is in use

### Step 2. Add the limits

- **Where:** `supabase/functions/admin-api/index.ts:174` and a helper in `supabase/functions/_shared/`
- **Change:** Use `fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15000) })`. Treat a redirect as refused, compare the type without its parameters against the list, check `content-length` and also count bytes while reading, and add `X-Content-Type-Options: nosniff`.
- **Behavior when done:** Normal pictures arrive as before; anything else gives a clear error.
- **Depends on:** step 1
- **You'll know it worked when:** every row of the table passes
- **Who:** `helper-ok` — the exact options, limits and tests are given
- **Stop and ask the lead if:** the runtime does not report redirects as expected

### Step 3. Prove it live

- **Where:** https://dam.designflow.app/sell-through
- **Change:** Run one export with pictures and open the file.
- **Behavior when done:** The export still contains its pictures.
- **Depends on:** step 2 deployed
- **You'll know it worked when:** the picture count matches the rows with thumbnails
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| External input | Hostile or awkward case | Required result | Test |
|---|---|---|---|
| Address | allowed host redirects elsewhere | refused, second address never requested | `thumbnail fetch refuses a redirect` |
| Address | wrong host, http, or another path | 400 | existing `validators.test.ts` |
| Reply type | `image/svg+xml` | refused | `thumbnail fetch refuses svg` |
| Reply type | JPEG with extra parameters or capitals | accepted | `thumbnail fetch normalizes the content type` |
| Reply size | larger than the limit, with no length given | stopped at the limit | `thumbnail fetch stops at the size limit` |
| Reply time | never finishes | stops after 15 seconds | `thumbnail fetch times out` |

## 10. Tests required

- The new tests in the table, in a test file beside the helper.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Use a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Database structure changes go through `popcre/shared-db` (load the `shared-db-change` skill, claim the exact objects on its issue first), never a migration in this repository and never an edit under `shared-db/`.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or NAS paths, and no working attack input beyond what a named test needs.
- If the reply is streamed, a size failure can come after a 200 status. Read up to the limit first, then answer.
- `src/pages/SellThroughExportPage.tsx` handles a failed picture already; check that one failure does not stop the export.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run dev` for the web app. Edge-function tests run under Vitest with the root suite (`npm test`).
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value. Edge-function secrets are Supabase project secrets.

## 13. Definition of done, risks and open questions

**Done when:**

- [x] The service returns only the four picture types, within the limits, from the three hosts.
- [x] Tests in section 10 are added and CI is green on the pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A legitimate picture could exceed a limit; step 1 measures first.

**Rollback:** Revert the pull request.

**Open questions:** None.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2041 (Limit what the thumbnail download service will fetch).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 3. Hand these to your helper, in this order, once their dependencies are met: 1, 2.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. The limits and options are exact.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
