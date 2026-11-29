---
summary: Close-nested coordinator handoff after #1430 closeout — #1505 full vision-v2 drain/no-regression proof and private catalog-gaps follow-ups remain open.
kind: handoff
status: open
issue: 1505
owner: docs/close-nested-1505-catalog
read-when: Resuming #1505 re-tag completion, search no-regression proof, or catalog-gaps blockers.
---

# Handoff — close-nested: #1505 re-tag drain & catalog-gaps coordinator

Written 2026-11-29 2:45 PM EST by the coordinator session (Gemini, edge-dev). This repository is public: private names, SKUs, and eval query strings never appear here.

## 0. BUSINESS DECISIONS ONLY THE OWNER CAN MAKE

- **Optional / not blocking any current work (recommendation: skip unless usage-based guide ranking is desired):** A search-query log table for PopSG does not exist today; if usage-based ranking is wanted in the future, open a dedicated issue for it. Currently no action needed unless requested.
- **No other owner business decisions are pending.** Remaining technical blockers (raw-file shipping gate in the private source-data repo and MFA/CAPTCHA/credential-gated external portals) are tracked as `Blocked —` in the private repo rather than owner asks.

## Tree closed

- **Task 1 — PopSG word-over-picture ranking (`#1430`):** Completed and verified. Merged `popcre/shared-db` PRs `#7223` and `#7237` (promoted to production) and `u2giants/popdam3` PRs `#1522` and `#1525`. Consecutive `Search test set` runs `46297898829` and `46298422081` both scored `137/137`, `65/65`, `65/65` (`0` errors, `0` regressions). Worktrees removed; branch labels deleted.
- **Task 2 — `#1430` Step 10 closeout:** Completed and verified. Live browser checks on both apps, cold `EXPLAIN` audit, signed before/after comment, and closeout PR `#1536` merged (`5e8e163401d30cd86859843b69531ae1845bc7b9`). Issue `#1430` closed with live proof checked. Worktree removed; branch deleted.
- **Task 3 — Re-tag failover (`#1505`):** Completed and verified. `u2giants/popdam3` PRs `#1521` and `#1523` merged; Railway worker deployed (`3f509438-6748-44ca-9418-69ae154e7bac`); `BULK_OPERATIONS.ai-tag-popsg` resumed; live `vision-v2` completions grew with zero new OpenRouter 403 failures. Worktree removed; branches deleted.
- **Task 4 — Finish re-tag + no-regression proof (`#1505`):** Healthy drain verified (`~5,250` completions/hr, ~19.6h remaining until ~10:00 AM EST 2026-11-30). Recorded progress in PR `#1533` (`9afba28d7a76fb2c29ca9d332f2c5b11007bbe97`) and carried forward cleanly below. Worktree removed; branch deleted.
- **Task 5 — Phase 2 file-name to character candidates (`#1505`):** Completed and verified. `popcre/shared-db#7222` promoted (`46284491562`), `u2giants/popdam3#1531` merged (`1f764f9ed4d1eea6a86537739a9d4af1b109f88b`), Railway worker deployed (`fa161006-9190-45b4-b649-afa4b5f3f4bd`), and live 960-file comparison proved more files receive character lists (`589 -> 637`). Worktrees removed.
- **Task 6 — Licensor re-scrape (catalog gaps):** Completed within portal and gate bounds. `u2giants/licensor-source-data` PRs `#190` and `#191` merged. Remaining portals blocked by MFA, CAPTCHA, invalid login, or missing credentials; one completed local re-scrape branch in the private repo is preserved locally because the global raw-archive path gate blocks `*.jsonl` commits.
- **Task 7 — Catalog no-scrape promotion (separate owner session):** Verified complete. `popcre/shared-db#7235` (`20261225151804`) merged (`12:37 PM EST`) and promoted to production (`46292067403`, `success` at `12:53 PM EST`). Claim issue `#7216` is closed.

## Landed

- `u2giants/popdam3`: PRs `#1521`, `#1522`, `#1523`, `#1525`, `#1531`, `#1533`, `#1536`.
- `popcre/shared-db`: PRs `#7222` (`20261225151501`), `#7223` (`20261225151502`), `#7235` (`20261225151804`), `#7237` (`20261225151900`), `#7239`, `#7240` (retired/superseded: `#7217`, `#7228`, `#7229`, `#7233`).
- `u2giants/licensor-source-data`: PRs `#190`, `#191`.

## Open tasks (dependency order)

### 1. Finish re-tag + no-regression proof (#1505)
State: `vision-v2` re-tag is running cleanly at `~5,250` completions/hr (`117,935` completed, `103,099` failed rows retrying, `0` pending as of 2026-11-29 2:24 PM EST), with zero new OpenRouter 402/403 limit errors since 10:26 AM EST. Estimated completion is ~10:00 AM EST on 2026-11-30.
Next: after ~10:00 AM EST on 2026-11-30, query `public.style_guide_tagging_state` (`pipeline='vision'`, `rule_version='vision-v2'`). When `pending = 0` and `failed = 0`, run the `Search test set` workflow (`https://github.com/u2giants/popdam3/blob/main/scripts/search-eval/run.mjs`), confirm scores are at least `137/137` (`dam`), `65/65` (`sg_guides`), `65/65` (`sg_files`) with `0` errors, update `https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1505-popsg-guided-tagger.md` STATUS rows 7–9, tick and close `https://github.com/u2giants/popdam3/issues/1505`, and retire the `#1505` handoffs (`2026-11-27T2110Z` and this file if Task 2 below is also settled).
Done when: `vision-v2` has `0` pending and `0` failed rows, `Search test set` passes at `>= 137/65/65` (`0` errors), and `#1505` is closed.

### 2. Private catalog-gaps follow-ups (independent, private repo `u2giants/licensor-source-data`)
State: Three portals were refreshed and merged in `u2giants/licensor-source-data` PRs `#190` and `#191`. One already-scraped update on a local branch in `u2giants/licensor-source-data` (on `edge-dev`) passed tests but could not ship because the global `never-open-raw-transcript-archives` rule in `ai-task-gates` blocks every `*.jsonl` file path. Seventeen other ranked portals/lists remain blocked by missing 1Password entries, MFA/2FA, CAPTCHA, or invalid credentials.
Next: resolve the `*.jsonl` raw-archive path collision in `popcre/ai-devops` (or convert/store the raw artifact per approved repo convention without bypassing gates) so the preserved branch in `u2giants/licensor-source-data` can ship cleanly; handle any newly unblocked portals only if non-gated credentials become available. Never bypass CAPTCHAs or MFA.
Done when: the preserved private branch is shipped or explicitly retired, and each blocked portal remains documented in the private repo.

## Child handoffs

- https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-11-27T2110Z-edge-dev3-claude-popsg-guided-tagger.md

---

## 1. What this application is

PopDAM and PopSG live in `https://github.com/u2giants/popdam3` (public React/Vite frontend on Coolify, Deno edge functions on Supabase project `qsllyeztdwjgirsysgai`, Railway cloud worker under `https://github.com/u2giants/popdam3/tree/main/apps/worker`). Database schema, migrations, RPCs, and business rules live in `https://github.com/popcre/shared-db` and are mirrored read-only into `shared-db/`. Private licensor source extracts and loaders live in `https://github.com/u2giants/licensor-source-data`.

## 2. What we set out to do this session, and why

Coordinate and close out all seven open tasks from the `#1430` (PopDAM/PopSG semantic search speed and ranking) and `#1505` (catalog-guided PopSG picture re-tag and catalog gaps) workstreams without overlapping edits, verifying every result live on GitHub and production.

## 3. Current state — what is true right now

Checked 2026-11-29 2:42 PM EST:
- `u2giants/popdam3` `main`: `https://github.com/u2giants/popdam3/commit/5e8e163401d30cd86859843b69531ae1845bc7b9`
- `popcre/shared-db` `main`: `https://github.com/popcre/shared-db/commit/6600a3c38c20d597457849d1a56511c5d024039c`
- `u2giants/licensor-source-data` `main`: `https://github.com/u2giants/licensor-source-data/commit/1c9a1d062679db91c473ec486c0a35f86f8113c6`
- `https://github.com/u2giants/popdam3/issues/1430`: **CLOSED** (with live proof, browser checks, cold EXPLAIN audit, and `137/65/65` eval runs).
- `https://github.com/u2giants/popdam3/issues/1505`: **OPEN**; Step 7 (`vision-v2` re-tag) is `RUNNING` in production (`117,935` completed / `103,099` failed / `0` pending at 2:24 PM EST, `~5,250/hr`, ETA ~10:00 AM EST 2026-11-30). Step 7a (`#1521`) and Phase 2 (`shared-db#7222` + `popdam3#1531`) are live. Step 8 (`Search test set` after re-tag finishes) is open.
- `https://github.com/popcre/shared-db/issues/7216`: **CLOSED** (`#7235` promoted via `46292067403`).
- `popcre/shared-db` closeout check: `ai-shared-db-closeout-check` passed (`ok: true`, `0` blocking claims, `0` blocking stages). `promotion-held`: none (`[]`). `promotion-parked`: `#7229` and `#7217` (both superseded by `#7235`) plus 7 older unrelated PRs (`#7192`, `#7164`, `#7119`, `#7076`, `#7071`, `#7024`, `#7006`).
- Advisory open review findings (non-blocking): `https://github.com/u2giants/popdam3/issues/1532` (notes `POPSG_VISION_RULE_VERSION` remained `vision-v2` across `#1531` and suggests a candidate-fetch failure test) and `https://github.com/popcre/shared-db/issues/7226` (`fixer-deferred`, superseded).

## 4. Everything we tried that did NOT work

- **PR `#7228` selector mismatch (`popcre/shared-db`):** Initial rank-aggregation follow-up `20261225151703` merged in `#7228` was marked `never-promote: not on main` by the production promotion selector because PR `.files` metadata differed; solved cleanly by retiring `20261225151703` and re-issuing identical SQL as `20261225151900` in `#7237`.
- **PR `#7237` merge queue dequeue:** `#7237` passed merge-queue checks at `18:09Z` and left the queue (`autoMergeRequest: null`); coordinator nudged Task 1 at `1:21 PM EST` and it merged immediately.
- **Task 7 initial PRs `#7217`, `#7229`, `#7233`:** First two received `promotion-parked` and third failed production promotion gate; solved by owner session in single-pass `#7235` (`20261225151804`), which promoted cleanly.
- **Task 6 raw `.jsonl` shipping & gated portals:** `ai-task-gates check --before ship` refuses any `*.jsonl` file under `never-open-raw-transcript-archives` (`https://github.com/popcre/ai-devops/blob/main/bin/ai-task-gates#L479-L505`), blocking one scraped update in `u2giants/licensor-source-data`; left preserved locally in its `edge-dev` worktree. Seventeen ranked portals/lists failed headless access due to MFA/2FA, CAPTCHA, invalid login, or missing 1Password entries.
- **Task 2 sandboxed browser auth:** The built-in browser subagent verified HTTP 200 on both app URLs and stopped at `AUTH_REQUIRED` (sandbox lacks route/storage helpers); authenticated Playwright checks ran via `op_run` instead.

## 5. Root causes and key findings

- `search_style_guide_library_v2` missed `cha-017` because semantic-only matches outranked guides with text matches and the frontend passed semantic expansion into `p_query` directly. Moving expansion to `p_fallback_query` (`#1522`) and adding `has_text_match` tiering (`#7223`, `#7237`) brought both `sg_guides` and `sg_files` to `65/65` across consecutive runs.
- OpenRouter daily key limits returned HTTP `403` (`Key limit exceeded`), which `isStructuredOutputRerouteError` previously did not route to Straitly. Routing `402`/limit `403` to Straitly with a 5-minute cooldown (`#1521`) eliminated all new 403 failures (`0` since 10:26 AM EST).
- `POPSG_VISION_RULE_VERSION` stayed `vision-v2` when Phase 2 (`#1531`) deployed (~11:45 AM EST), so files that completed before `#1531` deployed will not automatically re-run unless a future rule-version bump is explicitly desired (tracked in advisory `#1532`).

## 6. Exact next steps

1. **Wait for `vision-v2` drain (~10:00 AM EST on 2026-11-30) and verify completion:**
   - Query `public.style_guide_tagging_state` (`pipeline='vision'`, `rule_version='vision-v2'`) via read-only Supabase MCP or `op_run`.
   - You'll know it worked when `pending = 0` and `failed = 0`.
2. **Run final search no-regression proof and close `#1505`:**
   - Trigger `Search test set` workflow (`https://github.com/u2giants/popdam3/blob/main/scripts/search-eval/run.mjs`) on `main`.
   - Update `https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1505-popsg-guided-tagger.md` STATUS rows 7–9 (`✅`), tick checklist items and close `https://github.com/u2giants/popdam3/issues/1505` with a signed comment (`ai-gh-signature`), and delete `HANDOFF.d/2026-11-27T2110Z-edge-dev3-claude-popsg-guided-tagger.md` (plus this handoff if Task 2 above is settled).
   - You'll know it worked when `Search test set` scores `>= 137/137`, `65/65`, `65/65` (`0` errors), the closeout PR merges cleanly, and `#1505` is `CLOSED`.
3. **Unblock preserved private `licensor-source-data` branch (optional/separate):**
   - Inspect the preserved unpushed re-scrape branch in `u2giants/licensor-source-data` on `edge-dev` and either update `popcre/ai-devops` `never-open-raw-transcript-archives` path matching via its normal PR flow or store the private extract without `*.jsonl` refusal.
   - You'll know it worked when `ai-task-gates check --before ship` passes and the branch merges to `u2giants/licensor-source-data` `main`.

## 7. Constraints and gotchas in force

- `u2giants/popdam3` and `popcre/shared-db` are **PUBLIC**: never put licensed names, SKUs, or eval query strings in files, commits, PRs, or issues.
- Never push directly to `main`; use a fresh worktree + PR + `gh pr merge` (never `--admin`/`--squash`).
- Never raise OpenRouter spend limits (paid upgrade forbidden).
- Never solve or bypass CAPTCHAs, MFA, or `ai-task-gates`.
- Quote human times in EST; sign GitHub posts (`ai-gh-signature`); run `git var GIT_COMMITTER_IDENT` before committing.

## 8. Access and environment

- Secrets live only in 1Password vault `vibe_coding`, injected via `op_run` (`op` CLI is not signed in).
- Database reads use read-only Supabase MCP (`get_project_url` first) or `op_run`; schema changes go only through `popcre/shared-db` claim-first + preview + automatic production promotion.
- Private catalog-gaps report and preserved unpushed `u2giants/licensor-source-data` worktree live on `edge-dev3` / `edge-dev` respectively.

## 9. Open questions and risks

- Dated 2026-11-29 2:45 PM EST: `vision-v2` cursor is near the end of its pass with ~527 older failed rows behind the cursor; `taggedRecentlyDefault()` is true so they retry automatically on wrap-around, but verify `failed = 0` explicitly rather than assuming the first pass to EOF finishes all retries.
- Advisory `#1532`: decide during `#1505` closeout whether files completed before `#1531` (~11:45 AM EST) need a Phase 2 rule-version bump or whether current post-drain `Search test set` scores already meet acceptance.

---

## Part (b) — Sub-agent & external work summary

### Agent: Task 1 PopSG Word Ranking (`0c62c947-b83d-4a6b-805a-62ab2c145054`)
- **Asked to do:** Implement PopSG word-over-picture ranking (`#1430`) via `popcre/shared-db` claim-first + automatic promotion and prove two consecutive `137/65/65` `Search test set` runs.
- **Actually did:** Merged `popdam3#1522`, `#1525` and `shared-db#7223` (`20261225151502`), `#7228` (`20261225151703`, retired), `#7237` (`20261225151900`), `#7239`; verified production applies `46280891259` and `46296977329` and consecutive eval runs `46297898829` & `46298422081` (`137/65/65`, `0` errors).
- **Found:** Needed both `p_fallback_query` separation on frontend/eval (`#1522`) and `has_text_match` guide/file rank alignment (`#7237`) for `cha-017` to pass cleanly.
- **PR / branch:** All merged; branches deleted.
- **Worktree:** Finished and removed.
- **Deliberately did NOT do, and why:** Left `#1430` open for Task 2's Step 10 browser/EXPLAIN closeout per dependency order.

### Agent: Task 2 Issue 1430 Step 10 Closeout (`5de0a4c0-5b9a-4d4d-8c23-966df36625c0`)
- **Asked to do:** Complete `#1430` Step 10 live browser checks, cold EXPLAIN audit, signed comment, live proof tick, handoff retirement PR, and close `#1430`.
- **Actually did:** Ran authenticated Playwright checks on both live apps, cold EXPLAIN audit, posted signed comment (`issuecomment-7261320191`), ticked live proof, merged PR `#1536` (`5e8e1634`), and closed `#1430`.
- **Found:** Sandbox browser tool lacked auth/eval helpers (`AUTH_REQUIRED`); verified via `op_run` Playwright instead. Noted `dam.search_group_vectors` bloat (`90 MB`) and `expand_dam_search_queries` latency (`49–83 ms` warm) on `#1430` as optional follow-ups.
- **PR / branch:** `u2giants/popdam3#1536` merged; branch deleted.
- **Worktree:** Finished and removed.
- **Deliberately did NOT do, and why:** Did not touch `apps/worker/` or `#1505` sections.

### Agent: Task 3 Retag Failover (`16c38703-112a-495d-85aa-5208651151b1`)
- **Asked to do:** Route OpenRouter `402`/`403` key-limit errors to Straitly, test, merge, deploy, resume `ai-tag-popsg`, and prove completions grow while limit failures stop.
- **Actually did:** Merged `popdam3#1521` (`b89a9f93`) and `#1523` (`035623a8`), verified Railway deploy `3f509438`, resumed `BULK_OPERATIONS.ai-tag-popsg`, and confirmed completions rose (`101,427 -> 101,432`) with zero OpenRouter 403s.
- **Found:** Both `chatCompletion` and `openRouterFirst` needed the 5-minute cooldown check (`isOpenRouterLimited`).
- **PR / branch:** All merged; branches deleted.
- **Worktree:** Finished and removed.
- **Deliberately did NOT do, and why:** Did not raise OpenRouter spend limits (paid upgrade forbidden) or touch `popsg-catalog-guide.ts`.

### Agent: Task 4 Finish Retag Proof (`c72aa951-3b43-48f5-9f09-b43085952b27`)
- **Asked to do:** Verify `vision-v2` reaches `0` pending / `0` failed and run `Search test set` no-regression proof (`>= 137/65/65`).
- **Actually did:** Measured live production state (`117,935` completed, `103,099` failed retrying, `0` pending, `~5,250/hr`, ETA ~10:00 AM EST 2026-11-30), verified zero new 402/403 errors, updated `issue-1505-popsg-guided-tagger.md` STATUS row 7 via PR `#1533` (`9afba28d`), and posted `#1505` comment `7261171702`.
- **Found:** Remaining drain requires ~19.6 hours at healthy sustained throughput.
- **PR / branch:** `u2giants/popdam3#1533` merged; branch deleted.
- **Worktree:** Finished and removed.
- **Deliberately did NOT do, and why:** Did not sleep 19.6 hours or run final post-retag `Search test set` prematurely; carried forward cleanly.

### Agent: Task 5 Filename Character Lookup (`2a1a9487-4504-4e5e-90a3-c302e8273132`)
- **Asked to do:** Add Phase 2 read-only file-name -> scraped character lookup in `popcre/shared-db`, union into `resolvePopSGGuide`, deploy, and prove more files get character lists.
- **Actually did:** Merged `shared-db#7222` (`ef4a68fd`, promoted via `46284491562`) and `popdam3#1531` (`1f764f9e`, Railway deploy `fa161006`), and proved live over 960 active files (`589 -> 637` files with characters, `0` cross-licensor leaks).
- **Found:** Advisory `#1532` opened by reviewer noting `POPSG_VISION_RULE_VERSION` stayed `vision-v2`.
- **PR / branch:** All merged; branches deleted.
- **Worktree:** Finished and removed.
- **Deliberately did NOT do, and why:** Did not bump `POPSG_VISION_RULE_VERSION` (`vision-v2` left intact for the active run).

### Agent: Task 6 Licensor Catalog Gaps Scrape (`1239089e-70d6-44a5-9944-b9be349e1701`)
- **Asked to do:** Re-scrape ranked licensors from private Section E report in `u2giants/licensor-source-data` using 1Password creds, reporting CAPTCHA/MFA/locked sites as blocked.
- **Actually did:** Refreshed 3 portals/lists and fixed one 404 dictionary edge case via `licensor-source-data#190` and `#191`; scraped and tested one additional portal locally; documented 17 blocked portals/lists cleanly.
- **Found:** `ai-task-gates` `never-open-raw-transcript-archives` blocks `*.jsonl` files including one portal's raw asset archive.
- **PR / branch:** `#190` and `#191` merged; one unmerged local re-scrape branch (`d7cdc5f`) preserved in `u2giants/licensor-source-data` worktree on `edge-dev`.
- **Worktree:** Merged worktrees removed; unmerged re-scrape worktree preserved (`d7cdc5f`); pre-existing `catalog-gaps-2026-11-29` left untouched (had external files).
- **Deliberately did NOT do, and why:** Never bypassed CAPTCHAs, MFA, invalid logins, or `ai-task-gates`.

### External: Task 7 Catalog No-Scrape Promotion (Owner session, `popcre/shared-db#7216`)
- **Verified state:** Merged `popcre/shared-db#7235` (`20261225151804`) at 12:37 PM EST, promoted to production (`46292067403`, `success`) at 12:53 PM EST, and closed `#7216`.
