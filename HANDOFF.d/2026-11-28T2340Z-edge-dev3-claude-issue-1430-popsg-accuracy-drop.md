---
summary: "#1430 Step 10 stopped: PopSG eval fell to 59/65 guides, 55/65 files (was 64/65). Find the cause, fix it, then finish Step 10 closeout."
kind: handoff
status: open
read-when: resuming u2giants/popdam3#1430 Step 10 or the PopSG accuracy drop
---

# #1430 — PopSG accuracy drop blocks Step 10 closeout

## 1. Goal
Restore PopSG search accuracy to the plan's bar (65/65 guides, 65/65 files, 0 errors on `SEARCH_EVAL_SET_V1`) without losing the #1430 speed wins. Then finish Step 10 of the plan: https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1430-semantic-search-speed.md#L434-L455

## 2. Done so far (verified)
- Steps 1–9 are merged and live. Their STATUS rows are ✅ with evidence (docs PR u2giants/popdam3#1462, merge `37a329b2a`).
- The shared-db ledger has 20261225150400, 150401, 150402, 150501 and 150300 (Step 9). The claim issues popcre/shared-db#7170 and #7173 are closed, and `ai-shared-db-closeout-check` returns ok.
- Step 10 run 1 is Actions run 46015551815 (label `issue-1430-post-run1`, 2026-11-27 9:24 AM EST):
  - dam 137/137, p50 1,065 / p95 2,197 ms; code kind 280 / 499 ms.
  - sg_guides 59/65, 923 / 2,917 ms.
  - sg_files 55/65, 600 / 1,845 ms, with a warning that 37% of top results are unjudged.
- Step 10 run 2 is Actions run 46016410403 (label `issue-1430-post-run2`):
  - dam 137/137, 1,483 / 3,216 ms (busier window); code 564 / 1,009 ms.
  - sg_guides 59/65 and sg_files 55/65 again, with the identical failed case IDs (6 guides, 10 files; 4 overlap).
- The last pre-#1430 reading is run 45024815680 (2026-11-22): sg_guides 64/65 and sg_files 64/65. So this is a regression, not noise.
- Failures by kind:
  - guides: character 34/38, misspelling 13/15.
  - files: character 30/38, misspelling 13/15.
  - licensor and nonsense: all pass.
- No errors in either run.

## 3. Not done
Step 10 items 2 to 7 (browser checks, cold EXPLAIN, signed report, tick live proof, closeout PR, close #1430) are all untouched. #1430 must stay open.

## 4. Fix plan (do in order)
1. **Find which change moved the results.** Download the reports for runs 45024815680 and 46015551815 (`gh run download <id>`) and diff `failed_case_ids` per engine. Work only in `$TMPDIR` and never paste query text anywhere public.
2. **Suspect A — Step 9 (shared-db migration 20261225150300, popcre/shared-db#7168).** It rewrote `public.search_style_guide_library_v2` to join `public.style_guide_file_groups_snapshot` inline. The files engine's jump in unjudged results (37%) means the returned row set changed, not just the order.
   - Test it: as the test viewer (1Password item `mbspkosvp2rf25qxhqufipxqca`), call the current function, then the pre-150300 body, on the failing cases. Recover that body from the migration before 150300 in popcre/shared-db `supabase/migrations/`, and run it in a transaction you roll back, on preview only.
   - If the row sets differ, fix it forward with a new shared-db migration. Claim first per the `shared-db-change` skill, and reserve a version after 20261225150501. The new migration must keep the inline summary but restore the old candidate selection and ranking exactly.
   - Prove the old and new bodies give the same rows on all 65 cases before merging.
3. **Suspect B — Step 8 (u2giants/popdam3#1432, `7301666ba`).** It moved the spelling correction into `popsg-query-embedding`'s `corrected` field. The eval harness (https://github.com/u2giants/popdam3/blob/main/scripts/search-eval/run.mjs#L77-L100) still calls `action: "spelling"` separately.
   - Check that the edge `spelling` action and `corrected` still return the same correction for the misspelling cases.
   - Check that `fallback` / `expansion` from `popsg-query-embedding` did not change for the character cases. Character misses are the largest group, and named-character fallback lives in that response.
   - If the edge response changed, restore the old fields in `supabase/functions/dam-search-ai`. Keep the single round trip.
4. **Suspect C — unrelated drift since Nov 22** (new crawls changing the library, or judgments needed). If neither A nor B reproduces the misses, it may be new unjudged results. Check whether the 37% unjudged share is new files from a crawl after Nov 22. If it is, judge them; do not change code.
5. After the fix, run two "Search test set" runs (`gh workflow run search-eval.yml -f label=issue-1430-post-runN`). Wait with `ai-gh-wait`, not `gh run watch`. Both runs need 137/65/65 with 0 errors.

## 5. Then finish Step 10 (plan items 2–7)
- Browser checks on dam.designflow.app and sg.designflow.app.
- Cold `EXPLAIN (ANALYZE, BUFFERS)`, read-only.
- The signed before/after comment on #1430 (with `$AI_GH_SIGNATURE`, and no licensed names, SKUs or raw queries).
- Tick `- [x] live proof`.
- A closeout PR that marks row 10, sets frontmatter `status: done`, and deletes both https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-11-26T2212Z-edge-dev-antigravity-issue-1430-semantic-search-speed-plan.md and this file. Merge it.
- Close #1430.

## 6. Tried and ruled out
- Not a flaky run: two consecutive runs gave the identical failures.
- Not errors: `errors_by_type` is empty in both runs.
- PopDAM is unaffected (137/137).

## 7. Open review findings, not blocking (the automatic fixer owns them)
popcre/shared-db#7175, #7180, #7187: extra test coverage for Steps 6 and 7.

## 8. Safety
- Shared-db changes are claim-first, and preview comes before production through the automatic promotion only.
- Never commit secrets; use `op_run` with `op://` refs.
- Times are in EST.

## 9. Verify done
- Two eval runs at 137/65/65 with 0 errors.
- #1430 closed with live proof ticked.
- Both handoff files gone from `main`.
