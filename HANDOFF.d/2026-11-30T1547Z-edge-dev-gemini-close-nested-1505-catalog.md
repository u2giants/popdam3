---
summary: Close-nested coordinator handoff after #1582/#1586 and private catalog-gaps PR #201 — #1505 vision-v2 z.ai subscription drain and final Search test set proof remain open.
kind: handoff
status: open
issue: 1505
owner: docs/close-nested-1505-20261130
read-when: Resuming #1505 vision-v2 re-tag completion and Search test set no-regression proof.
---

# Handoff — close-nested: #1505 z.ai re-tag drain & catalog-gaps closeout

Written 2026-11-30 10:48 AM EST by the coordinator session (`9e52f374`, Gemini on `edge-dev`). This repository is public: private licensor names, SKUs, and eval query strings never appear here.

## 0. BUSINESS DECISIONS ONLY THE OWNER CAN MAKE

- **None — nothing in this workstream needs the owner.**
- **Already settled — do NOT re-ask (2026-11-30 10:01 AM EST, `#1505`):** Owner ruling verbatim: *"i want everything going through the subscription."* Every `z-ai/` GLM call must go through the z.ai GLM Coding Plan subscription only (`admin_config.ZAI_CODING_ONLY = {"value": "on"}`, base `ZAI_CODING_CONCURRENCY = 6`). Never reintroduce OpenRouter fallback for GLM without a new owner ruling.
- **Optional / outside current work (recommendation: skip unless usage-based guide ranking is desired):** A search-query log table for PopSG does not exist today; if usage-based ranking is wanted in the future, open a dedicated issue for it.

## Tree closed

- **Coordinator (`9e52f374-d568-4191-90bd-83d502b97879`):** Pulled canonical repos, launched and coordinated Task 1 and Task 2 in parallel from fresh `origin/main` worktrees, verified PRs `#1582`, `#1586`, and private repo PR `#201` against GitHub and production, retired superseded `2026-11-29T1945Z` coordinator handoff, and merged this handoff PR.
- **Task 1 — `#1505` finish re-tag + no-regression proof (`bcbf9356-36f0-4cf0-b938-dcd0958d0d90`):** Completed worker `contentFilter` terminal-failure fix and status sync (`u2giants/popdam3#1582` and `#1586` merged; Railway deploy `8170407097` `success`); caught and reversed an external `ZAI_CODING_ONLY="off"` write at 10:35:16 AM EST; verified `0` new OpenRouter 401s after restore. Worktrees removed; remaining ~17h drain + final `Search test set` proof carried forward below.
- **Task 2 — Private catalog-gaps follow-ups (`c623bd46-1c2e-451b-8af0-2d17c1ae1f29`):** Completed and verified (`u2giants/licensor-source-data#201` merged `47dd033c08bf4b6979852ad0eb206e09c746d8a6` at 10:45 AM EST). Preserved branch retired cleanly after proving parity with already-shipped capture, `*.jsonl` tooling converted to `.json.gz` so `ai-task-gates` passes without weakening gates, one newly unblocked portal captured, and 16 remaining blocked portals documented in the private repo. Both worktrees removed.

## Landed (verified merged)

- `u2giants/popdam3`:
  - [`#1582`](https://github.com/u2giants/popdam3/pull/1582) (commit [`7994ac2c`](https://github.com/u2giants/popdam3/commit/7994ac2cb530c21b007f16514b82f0f4512d56e0), merged `10:37:08 AM EST`, Railway deploy `8170407097` `success` at `10:38:00 AM EST`): classifies z.ai `1301` / `contentFilter` as terminal (`error_code='content_filtered'`), skips terminal `content_filtered` and `image_unavailable` rows in `isDone` (`popsg-ai-tag.ts`), removes duplicate z.ai call in `callTagAssetModel` under `ZAI_CODING_ONLY=on`, and fixes the `zai-coding.ts` error prefix (`zai-coding` instead of `OpenRouter`).
  - [`#1586`](https://github.com/u2giants/popdam3/pull/1586) (commit [`27828b86`](https://github.com/u2giants/popdam3/commit/27828b868dc9efb07b077f59e2e6aa4534588d1d), merged `10:44:56 AM EST`): updated [`docs/plans/issue-1505-popsg-guided-tagger.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1505-popsg-guided-tagger.md) STATUS rows 7–9.
- `u2giants/licensor-source-data` (private):
  - [`#201`](https://github.com/u2giants/licensor-source-data/pull/201) (commit [`47dd033c`](https://github.com/u2giants/licensor-source-data/commit/47dd033c08bf4b6979852ad0eb206e09c746d8a6), merged `10:45:09 AM EST`): retired preserved `feat/sesame-rescrape-2026-11-29` branch (`d7cdc5f`), updated tooling to `.json.gz`, captured one newly unblocked portal, and documented remaining blocked portals in [`outputs/catalog-gaps-2026-11-30/FOLLOWUP.md`](https://github.com/u2giants/licensor-source-data/blob/main/outputs/catalog-gaps-2026-11-30/FOLLOWUP.md).

## Open tasks (dependency order)

### 1. Finish vision-v2 PopSG re-tag & run Search test set no-regression proof (#1505)
State: `vision-v2` re-tag is running on z.ai GLM Coding Plan subscription only (`admin_config.ZAI_CODING_ONLY = {"value": "on"}`, `ZAI_CODING_CONCURRENCY = 6`, `BULK_OPERATIONS.ai-tag-popsg.status = running`, `run_id = popsg-guided-20261127`). Live verified counts at `10:46:44 AM EST` on `2026-11-30`: `completed = 205,287`, `failed (ai_call) = 15,745` (latest `10:41:58 AM EST`, pre-restore), `failed (content_filtered) = 2` (latest `10:45:56 AM EST`), `pending = 0`, with `0` new `OpenRouter 401` errors since `10:42:00 AM EST`. Post-`#1575` sustained rate is `~920/hr` (~15.3/min); updated ETA is **~4:00 AM EST on 2026-12-01** (~17.2 hours remaining).
Next: after ~4:00 AM EST on 2026-12-01, query `public.style_guide_tagging_state` (`pipeline='vision'`, `rule_version='vision-v2'`) grouped by `status, error_code`. Confirm `admin_config.ZAI_CODING_ONLY` stayed `{"value": "on"}` (and `0` new `OpenRouter 401` rows). Only once `pending = 0` and retryable `failed = 0` (every remaining `failed` row is strictly terminal `content_filtered` or `image_unavailable`, reported transparently), trigger the `Search test set` workflow (`https://github.com/u2giants/popdam3/blob/main/scripts/search-eval/run.mjs`) on `main`, confirm scores are at least `137/137` (`dam`), `65/65` (`sg_guides`), `65/65` (`sg_files`) with `0` errors (compare against baseline run `46033084361` per [`docs/plans/issue-1505-popsg-guided-tagger.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1505-popsg-guided-tagger.md)), update STATUS rows 7–8 in [`docs/plans/issue-1505-popsg-guided-tagger.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1505-popsg-guided-tagger.md), tick and close [`https://github.com/u2giants/popdam3/issues/1505`](https://github.com/u2giants/popdam3/issues/1505) with a signed comment, and retire `https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-11-27T2110Z-edge-dev3-claude-popsg-guided-tagger.md` and this handoff file.
Done when: `vision-v2` has `pending = 0` and retryable `failed = 0` (any terminal `content_filtered`/`image_unavailable` counts documented), `Search test set` passes at `>= 137/65/65` (`0` errors), and `#1505` is `CLOSED`.

## Child handoffs

- [`HANDOFF.d/2026-11-27T2110Z-edge-dev3-claude-popsg-guided-tagger.md`](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-11-27T2110Z-edge-dev3-claude-popsg-guided-tagger.md) (open `#1505` original workstream handoff; do not edit — retire only when `#1505` closes).
- Superseded coordinator handoff `HANDOFF.d/2026-11-29T1945Z-edge-dev-gemini-close-nested-1505-catalog.md` is retired in this PR (its Task 2 is landed in `u2giants/licensor-source-data#201`, and its Task 1 state is carried forward above).
- Related sibling handoffs on `main` (do not edit; coordinate/check if overlapping): [`HANDOFF.d/2026-11-30T1530Z-edge-dev3-claude-glm-subscription-tagger.md`](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-11-30T1530Z-edge-dev3-claude-glm-subscription-tagger.md), [`HANDOFF.d/2026-11-30T1530Z-hetz-claude-popsg-failed-retry.md`](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-11-30T1530Z-hetz-claude-popsg-failed-retry.md).

---

## 1. What this application is

PopDAM and PopSG live in [`u2giants/popdam3`](https://github.com/u2giants/popdam3) (public React/Vite frontend on Coolify, Deno edge functions on Supabase project `qsllyeztdwjgirsysgai`, Railway cloud worker under [`apps/worker`](https://github.com/u2giants/popdam3/tree/main/apps/worker)). Database schema, migrations, and RPCs live in [`popcre/shared-db`](https://github.com/popcre/shared-db) and are mirrored read-only into `shared-db/`. Private licensor source extracts and loaders live in [`u2giants/licensor-source-data`](https://github.com/u2giants/licensor-source-data).

## 2. What we set out to do this session, and why

Coordinate and close out the two remaining open tasks from [`2026-11-29T1945Z-edge-dev-gemini-close-nested-1505-catalog.md`](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-11-29T1945Z-edge-dev-gemini-close-nested-1505-catalog.md): (1) verify the overnight `vision-v2` PopSG picture re-tag drain and run final `Search test set` no-regression proof (`#1505`), and (2) ship or retire the preserved private extract branch in `u2giants/licensor-source-data` blocked by the `*.jsonl` gate and recheck remaining catalog-gap portals.

## 3. Current state — what is true right now

Checked `2026-11-30 10:46 AM EST`:
- `u2giants/popdam3` `main`: [`27828b86`](https://github.com/u2giants/popdam3/commit/27828b868dc9efb07b077f59e2e6aa4534588d1d) (`#1586`), plus `#1582` ([`7994ac2c`](https://github.com/u2giants/popdam3/commit/7994ac2cb530c21b007f16514b82f0f4512d56e0)) deployed to Railway (`8170407097` `success` at `10:38:00 AM EST`).
- `u2giants/licensor-source-data` `main`: [`47dd033c`](https://github.com/u2giants/licensor-source-data/commit/47dd033c08bf4b6979852ad0eb206e09c746d8a6) (`#201`, merged `10:45:09 AM EST`). Preserved branch `feat/sesame-rescrape-2026-11-29` and task worktree removed cleanly.
- [`https://github.com/u2giants/popdam3/issues/1505`](https://github.com/u2giants/popdam3/issues/1505): **OPEN**; Step 7 (`vision-v2` re-tag) is `RUNNING` in production (`205,287` completed, `15,745` `ai_call` failed retrying, `2` `content_filtered` terminal, `0` pending, `~920/hr`, ETA ~4:00 AM EST 2026-12-01). Step 9 (Phase 2) is `✅`; Step 8 (`Search test set`) awaits drain completion.
- `admin_config.ZAI_CODING_ONLY`: `{"value": "on"}` (restored `10:41:49 AM EST`); `0` `OpenRouter 401` errors since `10:42:00 AM EST`.

## 4. Everything we tried that did NOT work

- **Pre-`#1582` `contentFilter` handling:** `api.z.ai` code `1301` (`contentFilter`) was wrapped in `OpenRouterError` by [`apps/worker/src/zai-coding.ts`](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/zai-coding.ts), retried a second time against `api.z.ai` by `callTagAssetModel` in [`apps/worker/src/handlers/ai-tagging-shared.ts`](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/ai-tagging-shared.ts), and written as retryable `status='failed', error_code='ai_call'`, which would have prevented `failed = 0` forever. Fixed in [`#1582`](https://github.com/u2giants/popdam3/pull/1582).
- **External `ZAI_CODING_ONLY="off"` write at `10:35:16 AM EST`:** An external service-role write (`updated_by = NULL`) set `admin_config.ZAI_CODING_ONLY` to `{"value": "off"}`, causing `1,588` fallback `OpenRouter 401` failures between `10:35` and `10:41 AM EST` before Task 1 restored `{"value": "on"}`. Cause of the external write was not traced to a specific concurrent session.
- **Deleting a tracked `*.jsonl` file directly in `u2giants/licensor-source-data`:** Confirmed `git rm` of a tracked `*.jsonl` still trips `ai-task-gates` `raw_archive_path`; Task 2 worked cleanly within existing gates by retiring the redundant branch (content already shipped in PR `#192`) and moving future tooling outputs to `.json.gz`.

## 5. Root causes and key findings

- **Why the 10:00 AM EST ETA slipped to ~4:00 AM EST 2026-12-01:** After the 2026-11-30 10:01 AM EST owner ruling (`ZAI_CODING_ONLY=on`, PR `#1575`), all `z-ai/` calls run through the subscription at `ZAI_CODING_CONCURRENCY=6` (~920 completions/hr) rather than OpenRouter/Straitly (~5,250/hr), so clearing the remaining ~15.7k failed rows takes ~17.2 hours.
- **Terminal vs. retryable failures in `style_guide_tagging_state`:** [`apps/worker/src/handlers/popsg-ai-tag.ts`](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/popsg-ai-tag.ts) `isDone` now treats `status = 'failed'` with `error_code IN ('content_filtered', 'image_unavailable')` as terminal for the current `rule_version` so those files do not loop infinitely or stall `taggedRecentlyDefault()` on wrap-around.

## 6. Exact next steps

1. **Wait for `vision-v2` drain (~4:00 AM EST on 2026-12-01) and verify completion:**
   - Query `public.style_guide_tagging_state` (`pipeline='vision'`, `rule_version='vision-v2'`) grouped by `status, error_code`, plus `admin_config.ZAI_CODING_ONLY` and `BULK_OPERATIONS->'ai-tag-popsg'` via read-only Supabase access (`1Password` vault `vibe_coding`, item `tfjjww3u5vmaawzl5uf4d7vsfm`).
   - *You'll know it worked when:* `ZAI_CODING_ONLY` is `"on"`, `pending = 0`, and retryable `failed` rows (`error_code` other than `'content_filtered'` and `'image_unavailable'`) = `0`.
   - *Fallback if `taggedRecentlyDefault()` stopped wrap-around early with retryable `failed` rows left:* inspect remaining `error_code`/`error_detail` rows before manually resetting cursor or retrying.
2. **Run final `Search test set` no-regression proof and close `#1505`:**
   - Trigger the `Search test set` workflow (`https://github.com/u2giants/popdam3/blob/main/scripts/search-eval/run.mjs`) on `main` (and compare against baseline `46033084361`).
   - In a fresh `popdam3` worktree, update [`docs/plans/issue-1505-popsg-guided-tagger.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1505-popsg-guided-tagger.md) STATUS rows 7–8, delete `HANDOFF.d/2026-11-27T2110Z-edge-dev3-claude-popsg-guided-tagger.md` and this handoff file, merge via PR, tick checkboxes and close [`#1505`](https://github.com/u2giants/popdam3/issues/1505) with a signed comment.
   - *You'll know it worked when:* `Search test set` passes at `>= 137/137` (`dam`), `65/65` (`sg_guides`), `65/65` (`sg_files`) with `0` errors, the closeout PR is `MERGED`, and `#1505` is `CLOSED`.

## 7. Constraints and gotchas in force

- `u2giants/popdam3` and `popcre/shared-db` are **PUBLIC**: never put licensed names, SKUs, or eval query strings in files, commits, PRs, or issues.
- Never push directly to `main`; use a fresh worktree + PR + `gh pr merge` (never `--admin`/`--squash`, and `u2giants/popdam3` rejects `--auto`).
- Never reintroduce OpenRouter fallback for `z-ai/` GLM (`ZAI_CODING_ONLY=on`, owner ruling 2026-11-30 10:01 AM EST).
- Never bypass CAPTCHAs, MFA, or `ai-task-gates`. Quote human times in EST; sign GitHub posts (`ai-gh-signature`); run `git var GIT_COMMITTER_IDENT` before committing.

## 8. Access and environment

- Secrets live only in 1Password vault `vibe_coding`, injected via `op_run` (`ai_readonly_reader` item `tfjjww3u5vmaawzl5uf4d7vsfm`, service-role item `3hhxwrljnaq2tykxi7hplq5ryi`).
- Railway project `8645c5fe-ae60-413e-8464-508456c65365`, service `f777713f-d0f8-4f9b-9685-37c9090c98ef` (auto-deploys on `apps/worker/**` changes on `main`).

## 9. Open questions and risks

- **Dated 2026-11-30 10:48 AM EST — Unattributed `ZAI_CODING_ONLY="off"` write:** Watch `admin_config.ZAI_CODING_ONLY` during the drain; if another session or UI save flips it to `"off"` again, audit which `admin-api` / Settings path wrote `updated_by = NULL` and lock it down.
- **Dated 2026-11-30 10:48 AM EST — `205` older structured-output/timeout failures:** Watch whether those rows succeed on wrap-around under `zai-coding` or repeat; if a handful fail deterministically with non-retryable structured-output errors, document their exact count/causes before deciding closeout.
- **Dated 2026-11-29 2:45 PM EST — Advisory `#1532`:** Decide during `#1505` closeout whether files completed before `#1531` (~11:45 AM EST 2026-11-29) need a future Phase 2 rule-version bump or whether post-drain `Search test set` scores already satisfy acceptance.

---

## Part (b) — Sub-agent work summary

### Agent: Task 1 Finish Retag Proof (`bcbf9356-36f0-4cf0-b938-dcd0958d0d90`)
- **Asked to do:** Verify `vision-v2` counts (`pending=0, failed=0` gate), investigate post-`#1575` `contentFilter` failures, run `Search test set` if drained (or update `#1505` plan/issue with verified progress and ETA), commit/PR/deploy, and run `wrap-up`.
- **Actually did:** Proved `#1575` Railway deploy `8169523571` succeeded (`10:05:07 AM EST`), traced `1301 contentFilter` duplicate z.ai call and infinite-retry bug, shipped [`#1582`](https://github.com/u2giants/popdam3/pull/1582) (merged `7994ac2c`, deployed `8170407097` `success`), detected and reversed an external `ZAI_CODING_ONLY="off"` flip (`10:35:16 AM EST` -> restored `10:41:49 AM EST`), verified `0` new OpenRouter 401s after restore, synced [`docs/plans/issue-1505-popsg-guided-tagger.md`](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1505-popsg-guided-tagger.md) via [`#1586`](https://github.com/u2giants/popdam3/pull/1586) (`27828b86`), and posted signed `#1505` progress update.
- **Found:** Remaining drain takes ~17.2h at ~920/hr (`ETA ~4:00 AM EST 2026-12-01`) under `ZAI_CODING_ONLY=on`; `contentFilter` (`1301`) would have prevented `failed = 0` without `#1582`.
- **PR / branch:** `u2giants/popdam3#1582` and `#1586` merged; branches deleted.
- **Worktree:** `coord-1505-finish-retag-20261130` removed cleanly.
- **Deliberately did NOT do, and why:** Did not run final `Search test set` proof or close `#1505` because ~15,745 retryable `failed` rows are still draining; did not reintroduce OpenRouter fallback (`ZAI_CODING_ONLY=on` owner ruling).

### Agent: Task 2 Private Catalog Gaps (`c623bd46-1c2e-451b-8af0-2d17c1ae1f29`)
- **Asked to do:** Unblock/ship or retire preserved private branch `feat/sesame-rescrape-2026-11-29` (`d7cdc5f`) in `u2giants/licensor-source-data` without bypassing `ai-task-gates`, check 17 previously blocked portals against 1Password, ship via PR, and clean up worktrees.
- **Actually did:** Verified `git rm` of tracked `*.jsonl` still triggers `ai-task-gates` `raw_archive_path`, proved `d7cdc5f` matched the capture already shipped in PR `#192`, updated private repo tooling/docs to `.json.gz`, retired `feat/sesame-rescrape-2026-11-29`, captured one newly unblocked portal, documented 16 remaining blocked portals in [`outputs/catalog-gaps-2026-11-30/FOLLOWUP.md`](https://github.com/u2giants/licensor-source-data/blob/main/outputs/catalog-gaps-2026-11-30/FOLLOWUP.md), and merged [`u2giants/licensor-source-data#201`](https://github.com/u2giants/licensor-source-data/pull/201) (`47dd033c`), with all local test suites passing on `main`.
- **Found:** No `popcre/ai-devops` gate change was needed because the preserved commit's data was already on `main` via `.json.gz` capture.
- **PR / branch:** `u2giants/licensor-source-data#201` merged; `feat/catalog-gaps-followup-20261130` and `feat/sesame-rescrape-2026-11-29` deleted.
- **Worktree:** Both worktrees removed cleanly.
- **Deliberately did NOT do, and why:** Never bypassed CAPTCHAs, MFA/2FA, invalid credentials, or `ai-task-gates`; never leaked private portal details into public repositories.
