---
summary: Saved, scored search test set for PopDAM and PopSG; run it before and after anything that changes search or tags.
kind: ops
status: current
read-when: changing search, tags or the scoring model
---

# Search test set

A saved, scored definition of good search for PopDAM and PopSG. Run it before and after anything
that changes search or tags, above all the full AI tagging run.

- **Cases and judgments:** database `admin_config` key `SEARCH_EVAL_SET_V1`, never this public repo.
  Licensed names, product codes and file IDs stay out of the repo, issues and reports.
- **Run:** Actions → *Search test set* → Run workflow, with a label such as `before-full-tagging`.
  Compare the job summaries. Reports hold case IDs and scores only.
- **Cost:** live searches at normal speed as the viewer tester. No tagging and no paid model.

## What counts as a pass

| Kind | Pass |
|---|---|
| Exact product code | The right style group is first |
| Nonsense | Nothing returned |
| Misspelling | Rule below, and at least half as many results as the right spelling |
| Everything else | A relevant top-10 result; at least half of judged top-10 results are relevant |
| PopSG guides (not code, nonsense) | A guide named for the search is first, and at least half of the must-find guides appear. Guides that only contain the character may follow: owner ruling Nov 10, 2026, "Keep all five". The test checks order only; it does not check that later results contain the character |

Two optional case checks (#1037): `must_find_all` fails unless every must-find result is in the
first 50; `must_not_contain_other_character` fails when any of the first 20 results is missing from
the case's `with_character` list (every style group that has the named character).

Results that are not judged are reported as *unjudged*. Over 30% unjudged prints a warning: tagging
legitimately changes results, so judge them before comparing scores.

## PopSG: a known name plus other words (#887)

PopSG keyword search needs every word. When the words contain a known licensor, property or
character name plus other words, `popsg-query-embedding` returns that name as `fallback` with
`fallback_kind`:

- `name`: sent to `search_style_guide_library_v2` as `p_fallback_query`. Results matching every
  word in names, folders or tags stay first; the name's own files and guides follow in the order a
  search for the name alone gives. Totals count both.
- `narrowed_name` (a product word is among the other words, or the words are themselves a whole
  known name) and `spelling`: searched only when the first search returns nothing.

## Judging new results

Run `scripts/search-eval/run.mjs --raw <private file>`, then `scripts/search-eval/label.py`, which
applies each case's stored rule and keeps existing labels, then save the output back to the key.
Store new judgments as a new `version` value inside the key. Keep raw files out of the repo.

Current set (Nov 19, 2026): version `2026-11-19-1037`, 137 PopDAM cases. Reference runs: BEFORE 44203103018 (128/137), AFTER 44499851023 (137/137, p95 2.0 s, text-meaning leg on). PopSG cha-017 fails in both and predates #1037.

## How the first judgments were made

119 searches were written from real catalog names and judged against each file's catalog fields,
folder path and tags. The top 10 of the 65 character searches were also checked by eye on contact
sheets of the actual thumbnails; that overrides the rule when they disagree. Product-form queries
rely on catalog fields because flat art does not show the product. PopSG hits are judged by folder,
file name and tags, so a guide that only mentions a character in its PDF body counts as irrelevant.
Only the style-group view is scored, not the single-file view.

## Recovering a long evaluation

Use `--checkpoint <private file> --phase <before-or-after> --run-id <unique-run>
--source-head <deployed-source-head> --label <label>` to save each completed search engine result atomically.
Restarting with the same checkpoint resumes the identical saved set without
replaying completed requests, including failed requests. A changed set, phase, run identity, source head, target or label is refused.
Use a new checkpoint for each before/after run; source identity is supplied explicitly,
so independently verify the deployed source.
Keep the checkpoint private; it contains query result identifiers and catalog details.
The aggregate report includes the set SHA-256, p50/p95 timings and error categories.
The evaluator and per-step timing script send the same PopSG search request.
The timing script measures the main query and its separately ranked fallback
together, including the retry when the first response has no results. When that
empty-result retry runs, it keeps the original picture leg (`p_query_embedding`
and `p_min_semantic_score`), matching `fetchPopSGV2Page` in
`src/pages/popsg/PopSGLibraryPage.tsx`. The embedding and main synonym
measurements can overlap, as they do in PopSG.
Compare identical sets and preserve natural catalog updates as a limitation; do not
interpret expired authentication or unavailable searches as relevance judgments.

Product-code intent follows the [canonical business rule](https://github.com/popcre/shared-db/blob/main/docs/business-rules/digital-asset-classification-and-tags.md#product-code-searches).
Supplemental policy cases can require an actual returned spelling correction.

**Unknown item codes (owner, November 11, 2026 — reverses November 3):** a
complete mixed letter/digit code of 7–64 characters whose format exists in the
catalog but which is not itself in the catalog is searched by words only and
returns no matches; it never runs the picture leg (live example: SQX26DYMM02
returned 450 unrelated groups before the change). Score such a case with
`expect_empty`, not `expect_semantic`. The format check is the indexed
service-only reader from shared-db #5699. Existing catalog code/prefix
behavior is unchanged. Unknown short partials retain existing behavior and
remain an explicit coverage gap.

The consumer bounds its required hint to 1000ms and the remaining original 30s
request budget, with Request cancellation and a same-budget handler-entry fallback.
A hint error, malformed response or deadline produces unavailable/Retry before
embedding or downstream search; it never means an unsupported format or empty
results. Local cancellation proof does not establish hosted gateway propagation
or cancellation of already-started server SQL. Keep policy failures separate
from spelling acceptance and relevance judgments; all 119 original and 21
supplemental AFTER cases remain unstarted pending final deployment/readiness.

## PopDAM: a search that names a licensor (#892)

Pictures match what a product looks like, not whose artwork it is, so a licensor plus a product
form used to be padded with other licensors' look-alike products. When a search (or its corrected
spelling) contains a licensor's whole name, `dam-search-ai` sends that licensor's id to
`search_dam_documents` as `p_filters.semanticLicensorIds` (popcre/shared-db#6003): a result matched
by its picture alone must then belong to that licensor. Keyword matches are never dropped and keep
their picture score; totals stay exact; an explicit licensor filter is left alone; a failed
licensor read skips the rule rather than failing the search. A property-level version of the rule
was tested against the set and rejected (it broke a misspelling case), so only licensors apply.

## Taking a scored run that can be trusted (#892)

Latency in a scored run is easily disturbed. Before accepting a run's p95:

- One run at a time. Two overlapping runs (scored or private) queue behind each other at the
  text-embed service and inflate each other's p95 by a second or more.
- Every merge to `main` starts "Deploy Supabase Edge Functions", docs-only merges included, and
  the format bot may add a second commit. Start a run at least five minutes after the last release
  finished, and check afterwards that no release started while it ran.
- p95 is noisy even when undisturbed (same code, same day: 2.1 s to 4.3 s). Judge speed on two
  clean runs, and time the PopDAM leg alone before blaming a change.
