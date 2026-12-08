# Handoff — PopSG search-document 70% HOT gate: retire after a measured week

Written 2026-12-08 ~12:00 PM EST by Claude (session vigorous-payne-ddba82, machine edge-dev4).
Issue: https://github.com/popcre/shared-db/issues/5886 (also #5758).

## 1. Goal
Close the #5758 Step 4 finding that `public.style_guide_search_documents` shows
0% HOT updates against a ≥70% gate. Do it by retiring the gate for this table,
after one measured 7-day counter window confirms the table is quiet. If it is not
quiet, reopen a real fix instead.

## 2. Status
- Diagnosis done and merged: PR https://github.com/popcre/shared-db/pull/7537
  (merge f9ba942, 2026-12-07 11:11 PM EST). Evidence file:
  https://github.com/popcre/shared-db/blob/main/docs/verification/db-anti-bloat-5758/20261208T0404Z/sg-search-hot-diagnosis.md
- Signed decision and Codex second opinion are on #5886 (comments of 2026-12-07 11:0x PM and 11:21 PM EST).
- Not done: the 7-day measurement and the gate retirement.

## 3. What we know
- Every writer changes an indexed column (`search_vector` GIN, `document_updated_at`
  btree, `embedding` HNSW and partial-index predicates). HOT is structurally
  impossible for them. No-op guards already exist.
- Counter baseline 2026-12-08 04:04Z: `n_tup_upd` 312,643, `n_tup_hot_upd` 0,
  249,345 live rows. Fresh 30-min window: 0 updates. Estimated rate ≈ 0.0008
  updates/row/day (from row timestamps, not counters).
- The design that would still not reach 70% is a side table for `embedding`
  plus HNSW. It is rejected by the plan's Step 4 criterion.

## 4. What was tried and rejected
Fillfactor, dropping the 0-scan indexes, and BRIN on `document_updated_at`.
None of them can make these writes HOT (see the evidence file).

## 5. Open items
- Read the db-bloat-weekly report on #5886 from Monday 2026-12-14 ~6:00 AM EST
  (workflow `.github/workflows/db-bloat-weekly.yml`, cron `0 11 * * 1`).

## 6. Next action
If 7-day updates/row/day ≤ 0.2: open a prose PR that records the window under
`docs/verification/db-anti-bloat-5758/` and marks the Step 4 ≥70% HOT gate retired
for this table in https://github.com/popcre/shared-db/blob/main/plan_db-anti-bloat-safeguards.md.
Merge it through the queue and post the signed outcome on #5886 and #5758.
If > 0.2: name the writer and open a migration claim on #5886 per `shared-db-change`.

## 7. Verification
Merged PR, plus signed comments on #5886 and #5758 quoting the measured counters.

## 8. Automation already in place
A one-time local scheduled task `sg-search-hot-gate-decision` on edge-dev4 fires
2026-12-14 8:00 AM EST with these same instructions. If it runs and posts on
#5886, this handoff is done: delete this file.

## 9. Constraints
Production is read-only. No claims are held. Never touch `public.assets`. Sign
GitHub posts. Quote times in EST.
