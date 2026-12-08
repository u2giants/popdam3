---
summary: "Issue 5758 Step 8 thirty-day after-measurement: ColdLion flapping still gone, rotation running weekly, but PopSG search-document HOT ratio is 0% (gate 70% not met)."
kind: proof
status: done
read-when: checking whether the #5758 anti-bloat fixes held a month after landing
---

# #5758 Step 8 after-measurement — 30 days (read-only production survey)

Read 2026-12-07 10:13 PM EST (2026-12-08T03:13Z) as `supabase_read_only_user`
on the production project. SELECT-only; no writes were made. Baseline:
[../20261105T2318Z/baseline.md](../20261105T2318Z/baseline.md); 7-day reading:
[../20261112T1950Z/after-7d.md](../20261112T1950Z/after-7d.md).

Counter-window caveat: `pg_stat_statements` was reset 2026-11-22 12:04 AM EST.
Per-table counters in `pg_stat_user_tables` have their own (longer, unknown)
window. Verdicts use table contents where possible.

## A. Step 1 — ColdLion description flapping: still gone (PASS)

Nightly `coldlion.change_log` `updated` rows since the 7-day reading
(days with no rows omitted):

| day (UTC) | item_merch_group | item_header | all kinds |
|---|---|---|---|
| 2026-11-12 | 0 | 2 | 20 |
| 2026-11-13 | 0 | 6 | 12 |
| 2026-11-14 | 0 | 2 | 3 |
| 2026-11-17 | 627 | 512 | 1,164 |
| 2026-11-19 | 625 | 722 | 1,391 |
| 2026-11-20 | 7,622 | 3,103 | 14,521 |
| 2026-11-24 | 2 | 6 | 24 |
| 2026-11-25 | 74 | 121 | 358 |
| 2026-11-26 | 0 | 10 | 23 |
| 2026-11-28 | 0 | 16 | 16 |
| 2026-11-30 | 0 | 0 | 1 |
| 2026-12-02 | 88 | 58 | 207 |
| 2026-12-03 | 0 | 18 | 19 |
| 2026-12-04 | 0 | 6 | 9 |
| 2026-12-05 | 4 | 18 | 24 |
| 2026-12-07 | 0 | 1 | 2 |

About 17,800 `updated` rows in 26 days (~690/day) versus ~30,000/day for the
two flapping tables alone at baseline: a **>97% drop, held for a month**.
The one large day (2026-11-20) is real change, not flapping: **0 of all
9,042** `item_merch_group` updates since 2026-11-12 are description-only, and
**0 of the newest 3,000** `item_header` updates are description-only
(baseline 2,994/3,000 and 2,981/3,000).

Label resolution: **63,018 of 252,995** slots have no `merch_group_detail`
match (7-day: 68,278 of 252,576; baseline 68,289 of 252,269). Better, not
worse.

## B. Step 2 — rotation: running every Sunday (PASS)

`cron.job` 18 `coldlion-change-log-rotation` (Sun 3:00 AM EST) succeeded on
11-08, 11-15, 11-22, 11-29 and 12-06 (each 27–48 s). Job 22
`hts-rag-ingest-jobs-retention` (Sun 3:15 AM EST) succeeded on the same
Sundays. `change_log` now: **992,591 rows** (7-day: 1,012,333), oldest
2026-09-14; heap 1,053 MB, total 1,400 MB (7-day 1,032 / 1,364 MB). Rows are
being thinned (45,076 deletes on the current counters) but the space is not
returned: deleted rows sit as dead tuples (`n_dead_tup` 45,076, no
autovacuum recorded on the table). Growth has stopped; shrinking needs a
vacuum, which is the weekly check's call (#5886).

## C. Step 4 — PopSG search rows: queue state off the wide row (PASS), HOT gate (FAIL)

- `public.style_guide_search_embedding_jobs`: 104,157 inserts, 104,157
  deletes, 2 updates (both HOT). Lease/attempt/error state stays off the wide
  row, and finished jobs are cleaned.
- `public.style_guide_search_documents`: **312,643 updates, 0 HOT (0%)**.
  The plan's gate is **at least 70% HOT. Not met.** Moving queue state off the
  row did not make the remaining updates HOT. Row-level evidence:
  `document_updated_at` moved on ~61,700 rows since 2026-11-12, 59,430 of them
  on 2026-11-27 (a bulk rebuild); the other updates do not change
  `document_updated_at` (likely embedding/keyword writes inside database
  functions, which `pg_stat_statements` does not show at top level). With 14
  indexes and an indexed column changing on every write, HOT is not possible
  without a design change. No action taken here; routed to the weekly check
  (#5886) for a decision.

## D. Other readings

- `hts_rag.hts_rag_rulings`: 3,419 MB total on a 184 MB heap (7-day: 3,284 MB).
  Index bloat still present; already on the weekly check.
- `plm.item_import_unresolved`: 26,637 rows; 1,114,395 inserts / 1,114,213
  deletes. Still rebuilt each sweep (Step 3d stays open by plan condition).

## Verdict per plan gate

| Gate | Result |
|---|---|
| Step 1: nightly `updated` rows down >90% | **PASS, month-proven (>97%)** |
| Step 1: labels still resolve | **PASS** (63,018 unmatched, fewer than baseline) |
| Step 2: rotation runs weekly | **PASS** (5 of 5 Sundays); dead space awaits vacuum |
| Step 4: queue state off wide rows | **PASS** (jobs table 2 updates) |
| Step 4: `style_guide_search_documents` HOT ≥ 70% | **FAIL (0%)** — routed to #5886 |
| Step 8 (this file): 30-day reading | **done** |

Reproduce: the queries in the baseline file, plus
`pg_stat_user_tables` for the five tables above and `cron.job_run_details`
for jobs 18 and 22.
