# Handoff — PopSG: rank word matches above picture-only matches (#1430)

Written 2026-11-29 9:05 AM EST by the #1430 accuracy side session (Claude, edge-dev3).

## 1. Goal
Owner Albert approved on 2026-11-29: in PopSG style-guide search, guides whose
files match the query **words** (file names, folder path, PDF text, accepted
tags) must rank above guides that match only through **picture-derived** signals
(vision tags / image embeddings). Done means the private eval reaches PopDAM
137/137, PopSG guides 65/65, and PopSG files 65/65 on **two consecutive clean runs**.

## 2. Current state (verified)
- Runs 46086265114 and 46086759523 (popdam3 Actions, search-eval) scored
  137/137, 64/65, and 64/65. The only miss in both was case `cha-017`, in both
  guides and files.
- The `cha-017` A/B with #1430 changes off vs on fails both ways, so it existed
  before #1430 and was not caused by it.
- The vision-tag cache rebuild is done (0 stale search documents). The
  rebuild cron unscheduled itself. Duplicate migration 151400 was retired in
  popcre/shared-db PR 7215 (merged), and finding 7213 is closed.
- Shared-db closeout check: ok, 0 claims and 0 stages held by this session.

## 3. Diagnosis of cha-017
- The query is a character name. The character **is** in core.character, and
  the older note saying it was missing was wrong.
- No guide is named after the character.
- The top 4 ranked guides are other team guides of the same licensor. Their
  files contain the query words **0 times**, so they score through
  image/semantic signals only.
- The first relevant guide ranks 5th and has 75 files whose text matches the
  words.
- Eval rule: a sg_guides case passes only when result #1 is relevant.

## 4. Where to change
- Shared-db function `search_style_guide_library_v2` (and, for files, the
  matching file-level search RPC) in
  https://github.com/popcre/shared-db/tree/main/supabase/migrations
- Proposed rule: compute per guide `kw_hits` = files where
  `search_vector @@ query`. Order by `(kw_hits > 0) DESC` first, then the
  existing blended score. Apply the same tier to files: keyword-matching files
  come before semantic-only files.
- Keep picture-only matches in the results, just below the keyword matches.
  Never delete tag data (owner rule).

## 5. Process (mandatory)
Load the `shared-db-change` skill. Claim the exact objects on the existing
shared-db issue for #1430 work. Take the version from the lane tool, then follow
the order PR → preview → automatic promotion. Do not apply anything to
production by hand. Each failed or held version is retired in
`scripts/production_migration_guard.py` and listed in both test files.

## 6. Verification
Run the search-eval workflow in popdam3:
https://github.com/u2giants/popdam3/blob/main/scripts/search-eval/run.mjs
It is already aligned with live requests (PR 1497). It must pass twice in a row
at 137/65/65 after the promotion reaches production. Also confirm that no other
case regresses: compare per-case results with run 46086759523.

## 7. Risks
Some legitimately picture-only searches (for example, "red truck") depend on
semantic results. Tiering only reorders the results and removes none. Check that
the mis-* misspelling cases still pass, because they depend on the spelling and
semantic leg.

## 8. Private data
Eval queries live only in admin_config `SEARCH_EVAL_SET_V1`. Never put licensed
names, queries or SKUs in PRs, issues or commits. Use case ids only.

## 9. Related
- Issue #1430 in popdam3. Picture tagging problem: #1499. Guided re-tag: PR 1507.
- Separate running session: PopSG full-screen style guide view (UI only, unrelated).
