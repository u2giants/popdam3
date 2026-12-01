---
summary: Handoff after #1505 vision-v2 full re-tag completion (221,034 completed, 0 failed) and Search test set run 46666155269 (136/137, 64/65, 64/65; sole miss mis-086 filed as #1608).
kind: handoff
status: open
issue: 1505
owner: coord/1505-retag-proof-20261201
read-when: Closing #1505 after #1608 spelling tie-break fix or deciding whether 46666155269 satisfies #1505 closeout.
---

# Handoff — #1505 vision-v2 re-tag complete; final Search test set gated on #1608 (`mis-086`)

Written `2026-12-01 9:30 AM EST` (`7b578f24`). This repository is **PUBLIC**: private licensor names, SKUs, and eval query strings never appear here.

## 0. BUSINESS DECISIONS ONLY THE OWNER CAN MAKE

- **Optional decision (skip if fixing `#1608` first):** `#1505` `vision-v2` re-tag is 100% done (`221,034` completed, `0` failed, `0` pending) and `Search test set` run [`46666155269`](https://github.com/u2giants/popdam3/actions/runs/46666155269) scored `136/137` (`dam`), `64/65` (`sg_guides`), `64/65` (`sg_files`) with `0` errors — `38/38` PopSG `character` and `10/10` `licensor` cases passed, and the single miss (`mis-086`) is an unrelated `dam-search-ai` spelling tie-breaker regression ([`#1608`](https://github.com/u2giants/popdam3/issues/1608)). Either fix `#1608` and re-run `Search test set` to hit `>= 137/65/65`, or confirm `#1505` can close now on `46666155269`.

## 1. What this application is

PopDAM and PopSG live in [`u2giants/popdam3`](https://github.com/u2giants/popdam3) (React/Vite web app, Deno edge functions on Supabase project `qsllyeztdwjgirsysgai`, Railway cloud worker under [`apps/worker`](https://github.com/u2giants/popdam3/tree/main/apps/worker)). Schema and migrations live in [`popcre/shared-db`](https://github.com/popcre/shared-db).

## 2. What we set out to do this session, and why

Verify completion of the `#1505` `vision-v2` PopSG picture re-tag (`run_id = popsg-guided-20261127`), run the `Search test set` workflow on `main` (`>= 137/137`, `65/65`, `65/65`, `0` errors), and close [`#1505`](https://github.com/u2giants/popdam3/issues/1505) if the gate passes.

## 3. Current state — what is true right now

Checked `2026-12-01 9:16–9:29 AM EST`:
- `public.style_guide_tagging_state` (`pipeline='vision'`): **`221,034` completed (`rule_version='vision-v2'`)**, **`0` failed** (`0` retryable, `0` `content_filtered`, `0` `image_unavailable`), **`0` pending**. Latest completion: `2026-11-30 9:15:58 PM EST`. `public.style_guide_file_tags` (`source='vision_ai'`): `2,694,155` links across `221,034` files. `0` `OpenRouter 401` rows since `2026-11-30 10:42:00 AM EST`.
- `admin_config.BULK_OPERATIONS -> 'ai-tag-popsg'`: `status = "completed"`, `run_id = "popsg-guided-20261127"`, `cursor = "ffffbf64-bb7b-470e-831d-17c9b2f7a8a4"`.
- `admin_config.ZAI_CODING_ONLY`: DB value is `{"value": "on"}` (`updated_at = 2026-11-30 10:41:49.955 EST`), which PRs [`#1592`](https://github.com/u2giants/popdam3/pull/1592) and [`#1594`](https://github.com/u2giants/popdam3/pull/1594) ignore in [`apps/worker/src/zai-coding.ts`](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/zai-coding.ts#L77-L84) (tries z.ai subscription first, overflows to OpenRouter on busy/limited/errored, and retries up to 8 OpenRouter hosts on sensitive-content refusals; see [`docs/KNOWN_QUIRKS-ai-tagging.md`](https://github.com/u2giants/popdam3/blob/main/docs/KNOWN_QUIRKS-ai-tagging.md#L157-L173)).
- Newly crawled files: `221,064` active files currently have thumbnails (`221,034` tagged + `30` newly discovered by the `2026-11-30 9:00:15 PM EST` nightly crawl, `created_at` `9:10:33 PM EST`, with UUIDs behind the final cursor).
- `Search test set` run [`46666155269`](https://github.com/u2giants/popdam3/actions/runs/46666155269) (`2026-12-01 9:20:10–9:25:46 AM EST`, label `issue-1505-after-vision-v2`):
  - `dam`: `136/137` (`0` errors, `precision_top10 = 0.977`, `p50 = 1166 ms`, `p95 = 2985 ms`, failed: `["mis-086"]`)
  - `sg_guides`: `64/65` (+4 vs baseline [`46033084361`](https://github.com/u2giants/popdam3/actions/runs/46033084361) `60/65`, `0` errors, `precision_top10 = 0.854`, `unjudged_share = 0.003`, `p50 = 726 ms`, `p95 = 2868 ms`, failed: `["mis-086"]`)
  - `sg_files`: `64/65` (+7 vs baseline `46033084361` `57/65`, `0` errors, `precision_top10 = 0.998`, `unjudged_share = 0.018`, `p50 = 572 ms`, `p95 = 1764 ms`, failed: `["mis-086"]`)
- [`docs/plans/issue-1505-popsg-guided-tagger.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1505-popsg-guided-tagger.md) STATUS rows 7–8 updated; [`#1608`](https://github.com/u2giants/popdam3/issues/1608) opened for `mis-086`.
- Unretired predecessor handoffs (kept per rule since `#1505` is still open): [`2026-11-27T2110Z-edge-dev3-claude-popsg-guided-tagger.md`](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-11-27T2110Z-edge-dev3-claude-popsg-guided-tagger.md) and [`2026-11-30T1547Z-edge-dev-gemini-close-nested-1505-catalog.md`](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-11-30T1547Z-edge-dev-gemini-close-nested-1505-catalog.md). Sibling handoffs `2026-11-30T1530Z-*` untouched.

## 4. Everything we tried that did NOT work

- **Closing `#1505` on run `46666155269`:** Not done because the task gate explicitly requires `>= 137/137` (`dam`), `>= 65/65` (`sg_guides`), `>= 65/65` (`sg_files`) with `0` errors, and `mis-086` failed across all three engines (`136/64/64`).

## 5. Root causes and key findings

- **Why `mis-086` regressed identically on `dam`, `sg_guides`, and `sg_files` (unrelated to `#1505`):**
  - `mis-086` is a two-word `misspelling` query: word 1 (5 letters) is in `SEARCH_SPELLING_NAMES` and matches `3,495` `dam_search_keys` rows; word 2 (5 letters) is a typo (`0` `dam_search_keys` rows).
  - `1,377` rows were added to `core.character` starting `2026-11-29 7:43:31 PM EST` (after `46298422081` passed at `2:00 PM EST` on `2026-11-29`), and `admin_config.SEARCH_SPELLING_NAMES` refreshed at `2026-12-01 9:08:58 AM EST`.
  - In [`supabase/functions/_shared/search-spelling.ts`](https://github.com/u2giants/popdam3/blob/main/supabase/functions/_shared/search-spelling.ts#L64-L83), `nearestWord` gives every `SEARCH_SPELLING_NAMES` word equal `weight = 1_000_000` and breaks ties alphabetically (`candidate < best`). One newly added `core.character` word sits at edit distance `1` from word 2 and sorts alphabetically first among the 3 distance-1 candidates (`cand_idx = 0`), causing `checkSpelling` to rewrite `mis-086` to an unrelated catalog word across both PopDAM and PopSG.

## 6. Exact next steps

1. **Resolve [`#1608`](https://github.com/u2giants/popdam3/issues/1608)** (or obtain owner/coordinator authorization to accept run `46666155269` for `#1505` since PopSG `character` `38/38` and `licensor` `10/10` passed with `0` vision-v2 regression).
   - *You'll know it worked when:* `Search test set` on `main` passes at `>= 137/137` (`dam`), `>= 65/65` (`sg_guides`), `>= 65/65` (`sg_files`) with `0` errors (or `#1505` acceptance is explicitly confirmed).
2. **Close [`#1505`](https://github.com/u2giants/popdam3/issues/1505):**
   - Update [`docs/plans/issue-1505-popsg-guided-tagger.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1505-popsg-guided-tagger.md) (`status: done`, STATUS row 8 `✅` with final run ID), tick remaining `#1505` checkboxes and close `#1505` with a signed comment, and delete `HANDOFF.d/2026-11-27T2110Z-edge-dev3-claude-popsg-guided-tagger.md`, `HANDOFF.d/2026-11-30T1547Z-edge-dev-gemini-close-nested-1505-catalog.md`, and this handoff file in the closeout PR.
   - *You'll know it worked when:* closeout PR is `MERGED` and `#1505` is `CLOSED`.

## 7. Constraints and gotchas in force

- `u2giants/popdam3` is **PUBLIC**: never put licensed names, SKUs, or eval query strings in files, commits, PRs, or issues.
- Never push directly to `main`; merge via plain `gh pr merge <n>` (no `--admin`, `--squash`, or `--auto`).
- Never reinstate `ZAI_CODING_ONLY` subscription-only mode or revert `#1592`/`#1594`.
- Sign GitHub posts (`ai-gh-signature`); quote human times in EST (`America/New_York`).

## 8. Access and environment

- Read-only Postgres verification uses 1Password vault `vibe_coding`, item `tfjjww3u5vmaawzl5uf4d7vsfm` via `op_run`.
- `Search test set` workflow: [`search-eval.yml`](https://github.com/u2giants/popdam3/blob/main/.github/workflows/search-eval.yml).

## 9. Open questions and risks

- **Dated `2026-12-01 9:30 AM EST`:** `30` active thumbnail files from the `2026-11-30 9:00:15 PM EST` nightly crawl remain untagged by `vision-v2` because `BULK_OPERATIONS.ai-tag-popsg.status` reached `completed` (`run_id = popsg-guided-20261127`); handle via normal incremental PopSG tagging if desired.
- **Dated `2026-11-29 2:45 PM EST` — Advisory `#1532`:** Files completed before Phase 2 (`#1531`) still carry `rule_version='vision-v2'`; `38/38` PopSG `character` eval cases already pass.
