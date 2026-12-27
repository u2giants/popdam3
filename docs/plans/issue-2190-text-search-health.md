---
summary: "Issue 2190 plan, best-practices review rank 8 of 11. Make the text search service report when half of it has failed. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2190, or changing the code its section 5 names
---

# Plan: Make the text search service report when half of it has failed (issue 2190)

Issue: https://github.com/u2giants/popdam3/issues/2190

Handoff: [HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md](../../HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md) · Review report: [audit-2026-12-24-best-practices.md](../audit-2026-12-24-best-practices.md)

Impact rank: **8 of 11** in the best-practices review. Severity: **Medium**. The service that turns search words into numbers can lose one of its two models and still report healthy, while searches that need it fail.

Written December 24, 2026 by Claude from the December 24, 2026 best-practices review. Plan only; nothing has been changed. Code references are to `main` at `4af2d58d9`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row and reads the [handoff of December 27, 2026](../../HANDOFF.d/2026-12-27T1535Z-al8960ofc-claude-text-search-health.md).

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Refuse to start half-working | ✅ done | lead-only | 2230 (182f8708), live December 24, 2026 |
| 2 | Say why the meaning numbers are missing | ✅ done | helper-ok | 2234 (c7256ada) and 2233 (366969a4), live December 24, 2026 |
| 3 | Check a release before calling it done | ✅ done | lead-only | 2230; release runs 51697901888 and 51702685797 checked the live commit |
| 4 | Raise an alarm when search is down | ✅ done | helper-ok | 2231 (ffab6307) and 2245 (1aa0325e); scheduled run 51704259493 and release-started run 51711425918 passed. The failing case is proven by tests |
| 5 | Find out why some searches fail | ⬜ open: count the logged reasons on December 31, 2026, by 7:50 PM EST | lead-only | early finding: timeouts, inferred from timing. Logs are kept 7 days; the query is on the issue |
| 6 | Prove it live | ✅ done | lead-only | live proof comment on the issue, December 24, 2026 |
| 7 | Notice searches that are too slow (2670) | ⬜ open: the outage email change waits for Albert's go-ahead; the overnight proof is not done | lead-only | 2672 (75f985ef), the service checks itself every minute, live December 27, 2026. Email change: u2giants/ansible pull request 53, not merged |

- [ ] live proof

## 1. The goal

If typed search cannot work properly, PopDAM knows within minutes and a bad release never replaces a good one. When a search does fail, the log says why.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); a Windows render agent (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a review of this repository against current best practices, with a plan filed for each finding. The review read the health check of `apps/text-embed` and followed what happens to a search when one model is missing.

## 4. Scope

**In:**

- Start-up, health and error detail in `apps/text-embed/main.py`.
- The release check in `publish-text-embed.yml`.
- The search part of `scripts/production-canary.mjs`, and one log line in `dam-search-ai`.

**NOT in this plan:**

- Package versions: [issue 2037](https://github.com/u2giants/popdam3/issues/2037), locked by pull request [2166](https://github.com/u2giants/popdam3/pull/2166), merged December 24, 2026.
- Search quality, ranking or the time allowed for a search.
- The picture-indexing worker, which already has a live check.

## 5. Current state of the code

- The service loads two models: SigLIP2 for pictures, Qwen3 for meaning. If Qwen3 fails to load, `main.py` logs it, sets `_text_model = None` and starts anyway.
- `/health` always answers `ok: true`. It leaves out `text_model` when Qwen3 is missing. The container check in the `Dockerfile` looks only at the HTTP status.
- The container runs two copies of the program (`--workers 2`). Each loads its own models.
- `/embed-text-batch` leaves out the meaning numbers if Qwen3 fails or takes more than about 3 seconds. The answer gives no reason.
- `supabase/functions/dam-search-ai/index.ts` (near 838) answers 503 "Search unavailable" when meaning is switched on and those numbers are missing. The code comment records this as decision D4: an error and Retry, never fewer results.
- `publish-text-embed.yml` asks Coolify to deploy and ends. It does not check the result.
- `scripts/production-canary.mjs` runs every 15 minutes. It sends three warm-up searches, records their status and never fails on it.
- Nothing for this plan is started.

## 6. Findings and root cause

- **Live, in one day of logs:** `dam-search-ai` answered 503 five times, and the line "text-meaning vector missing for a required variant" appears five times. So a few searches do fail this way.
- **The cause of those five is unknown.** The service answers other searches, so slowness is more likely than a missing model. Today's log cannot tell the two apart.
- If one of the two copies failed to load Qwen3, about half of the searches would fail at random and the health check would still pass. This is from reading; it was not seen.
- The model files are built into the image, and tests run both models during the build. A failure at start would therefore most likely be a memory or disk problem, which a restart may fix.
- The same service already refuses to start without its key (issue 2042). That is the pattern to follow.

## 7. Approaches considered and rejected

- Only adding a `degraded` field to `/health`: nothing reads it.
- Answering 503 from `/health` and staying up: Docker does not restart an unhealthy container by itself, and with two copies the answer would change from one check to the next.
- Returning keyword results when meaning is missing: decision D4 is against partial results.
- Raising the 3-second limit: hides slowness. Measure first.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- If either model fails to load, that copy does not start. The restart rule tries again.
- A search failure names its cause in the log: too slow, or failed.
- The live check fails only when searches fail, never because they are slow.

**Open, for the implementer to decide:**

- How many failed warm-up searches count as an outage. Start with all three failing with a 5xx.

## 9. The plan

### Step 1. Refuse to start half-working

- **Where:** `apps/text-embed/main.py`, the `try` around Qwen3; `README.md`; `test_main.py`
- **Change:** Log and re-raise in place of setting `None`. Remove the branches that handle a missing model, and always include both models in `/health`. For local work, allow `EMBED_ALLOW_PARTIAL=true`, in the same way as the existing `EMBED_ALLOW_NO_KEY`; keep the missing-model branches only for that case.
- **Behavior when done:** A running service always has both models.
- **Depends on:** nothing
- **You'll know it worked when:** a test makes the second model fail to load and sees the program stop with a clear message
- **Who:** `lead-only` — it decides when a production service starts

### Step 2. Say why the meaning numbers are missing

- **Where:** `/embed-text-batch` in `main.py`; the caller in `supabase/functions/dam-search-ai/index.ts`
- **Change:** Add `text_error` with `timeout` or `failed` when the numbers are left out. Print it and the time taken in the existing error line. Never include the search text. An older answer without the field is logged as `unknown`.
- **Behavior when done:** The next failure explains itself.
- **Depends on:** step 1
- **You'll know it worked when:** Python tests cover a slow and a failing model; a function test finds the reason in the log line and still gets 503
- **Who:** `helper-ok` — one field and one log line
- **Stop and ask the lead if:** the change would alter what the person sees

### Step 3. Check a release before calling it done

- **Where:** `publish-text-embed.yml`, `Dockerfile`, `/health`
- **Change:** Build the commit into the image and return it from `/health`. After asking Coolify to deploy, ask the live `/health` every 15 seconds for up to 10 minutes until it shows that commit and both models. Fail the workflow otherwise. Keep the address in a repository variable.
- **Behavior when done:** A green run means the new version is live and complete.
- **Depends on:** step 1
- **You'll know it worked when:** a normal release passes, and the check script's test fails on an old commit, a missing model and no answer
- **Who:** `lead-only` — it judges a production release

### Step 4. Raise an alarm when search is down

- **Where:** `scripts/production-canary.mjs` and a test for it
- **Change:** Add one check, "typed search", which fails when all three warm-up searches answer 5xx or do not answer. Slow answers stay reports only. Update the comment that says these searches are not health checks.
- **Behavior when done:** An outage opens the existing alert issue within about 15 minutes.
- **Depends on:** nothing
- **You'll know it worked when:** tests cover three good, one bad, three bad, and three slow but good
- **Who:** `helper-ok` — the rule is fully described
- **Stop and ask the lead if:** the warm-up searches do not use the meaning model

### Step 5. Find out why some searches fail

- **Where:** function logs, one week after step 2 is live
- **Change:** Count the reasons. If they are timeouts, compare them with server load at that moment and write what you find on this issue. A fix that changes time limits or machine size is a separate decision.
- **Behavior when done:** The cause is known, not guessed.
- **Depends on:** step 2 live for 7 days. This is a later look at logs; it holds nothing else up
- **You'll know it worked when:** the counts by reason are on this issue
- **Who:** `lead-only` — it needs judgment

### Step 6. Prove it live

- **Where:** https://dam.designflow.app and the workflow
- **Change:** Release, confirm the run checked the live commit, search for three common words, and confirm the live check stays green.
- **Behavior when done:** As described in section 1.
- **Depends on:** steps 1 to 4 deployed
- **You'll know it worked when:** the run, the commit and the search results are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| Outside input | Hostile case | Test |
|---|---|---|
| Model files | missing or damaged | step 1 start test |
| Model answer | wrong size, or slower than 3 s | `test_main.py`: `text_error` set, picture numbers still returned |
| Service answer to search | no `text_error` field, or an unknown value | function test: logged as `unknown`, 503 |
| Live `/health` | old commit, or an error page | release check test: fails after its limit |

## 10. Tests required

- The cases above. `test_main.py` runs inside the image build and must stay green.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Loading both models takes time. The container check allows 120 seconds at start; confirm two copies fit in it.
- If memory is the cause of a failed load, a restart loop could follow. Look at the machine's memory before step 1 goes live.
- The machine is shared with other services. Do not raise the number of copies or threads.
- Deploy only through the Coolify API, never by connecting to the server (`docs/decisions/2026-05-15-deploys-go-through-coolify-api-never-ssh.md`).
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

- [x] The service cannot run with one model in production.
- [x] A release is checked against the live commit.
- [x] The live check notices when typed search is down.
- [ ] The reason for today's failed searches is recorded.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** If Qwen3 cannot load, picture-word search stops too. With meaning switched on, those searches already fail today.

**Rollback:** Redeploy the previous image tag through Coolify.

**Open questions:** Why some searches fail each day (step 5).

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2190 (Make the text search service report when half of it has failed).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 3, 5, 6. Hand these to your helper, in this order, once their dependencies are met: 2, 4.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. "Depends on" lines and section 4 name the other issues involved.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. Section 6 separates the live failures seen from their unknown cause.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
