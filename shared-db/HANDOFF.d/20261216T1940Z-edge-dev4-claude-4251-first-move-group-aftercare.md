---
issue: 4251
status: OPEN
owner: claude/frosty-carson-f5aaec
---

# Handoff — #4251 first move group: aftercare (first real write, switch-back retirement)

Written 2026-12-16 2:40 PM EST by Claude (session frosty-carson-f5aaec, UUID
1ad90791-0c49-43bb-b99f-726988707aa4, machine edge-dev4).
Issue: https://github.com/popcre/shared-db/issues/4251 (parent #4248).
Full result comment: https://github.com/popcre/shared-db/issues/4251#issuecomment-7758891344

## 1. Goal
Close out the first DesignFlow legacy→canonical move group (12 grid-layout and
UDF tables, `dflow_prod` → `plm`), approved by Uma (DesignFlow DB owner, he/him).
The move itself is done and live. What remains is aftercare: prove the first real
application **write** lands in `plm`, then retire the standby switch-back PR.

## 2. Status
DONE and verified:
- Code release: backend #777, item-master #380, tracking #314, data-syncing #278
  reached main with `MULTI_SCHEMA_TABLES` unset (Uma's limit 1).
- Copy migration `20261225192728_plm_grid_udf_first_move_group_copy_atomic.sql`
  (PRs #7758, #7762) applied to production via automatic promotion run
  49712413873 on 2026-12-15 ~10:30 PM EST. The ledger has 20261225192728; the
  retired 20261225182402 never applied.
- Parity: all 12 tables are identical (row count plus md5 of sorted `to_jsonb` rows).
- Old `dflow_prod` copies are read-only for every app role; `plm` grants match the
  former matrix.
- Switch: 2026-12-15 11:08 PM EST, `MULTI_SCHEMA_TABLES` was set to the 12 tables
  on popcre-core-prod, popcre-item-prod, popcre-tracking-prod, popcre-sync-prod
  and job popcre-item-header-sync-prod (GCP lithe-breaker-323913, us-east4).
  Startup logs show the `plm` placement. Full `MULTI_SCHEMA` is still OFF.
- Reads: `plm` is serving (thousands of scans); `dflow_prod` has had no reads
  since 11:07:55 PM EST on 2026-12-15.
- Claim #7752 closed. Review findings #7759, #7761 and #7757 closed with
  dispositions. Closeout check passed with 0 owned claims or stages.

OPEN:
- [ ] **First real write in `plm`.** As of 2026-12-16 2:35 PM EST, `n_tup_upd = 0`
  on all 12 `plm` tables. Insert and delete counts equal the copy's own rows
  (GridLayout 1583/1583, GridViewState 21 inserted / 15 deleted, grid_cell_notes
  12 / 2, and so on). No user save has happened yet; the cause is quiet usage,
  not an error.
- [ ] **Retire rollback draft PR #7754** (`claude/4251-move-group-rollback`,
  migration 20261225193137, atomic-allowlisted). Keep it until the first real
  write is proven and a few business days pass with no errors. Then close it
  unmerged, with a note, and remove its allowlist entry only if one ever landed
  on main (it did not; it lives only on the branch).
- [ ] Follow-up #7760 (review Note: fixed column lists in the copy) is a Note,
  not Blocking. Leave it for its own session.

## 3. Next actions (in order)
1. Read-only on production (`qsllyeztdwjgirsysgai`):
   `select relname,n_tup_ins,n_tup_upd,n_tup_del from pg_stat_user_tables where schemaname='plm' and relname in (<the 12>)`.
   A write is proven when any `n_tup_upd` > 0, or an insert count exceeds the
   copy baseline in §2.
2. If there is still no write, ask Albert (business question only) whether someone
   can save one grid layout in DesignFlow. Never do it yourself in production.
3. Confirm no write reached `dflow_prod` and no permission-denied errors:
   Cloud Logging for the four services, filtering on `permission denied` and the
   12 table names.
4. Tick the checklist on #4251, close #7754 with a note, and delete this file in
   the same docs-only PR.

## 4. Switching back (rehearsed, under 30 minutes)
Un-draft and merge #7754 (it restores the 528-entry #2873 proofs and copies
`plm` back into `dflow_prod`). Then remove `MULTI_SCHEMA_TABLES` from all four
services and the job together. Only on an actual incident.

## 5. Do not touch
- Full `MULTI_SCHEMA` switch (stays OFF).
- The old `dflow_prod` tables (read-only by design; do not drop them; dropping
  is a later move-group decision for Uma).
- Data-syncing `develop` beyond #278 (still on hold per Uma).

## 6. What did NOT work (and why)
- Applying the copy through the plain CLI lane failed: "LOCK TABLE can only be
  used in transaction blocks". Use the atomic lane
  (`config/atomic-migration-allowlist.json` plus `scripts/atomic_migration_apply.py`).
- An allowlist-only PR for the already-merged version (#7756) was closed. The
  version had to be reissued (182402 retired in `scripts/production_migration_guard.py`).
- Preview apply failed on `setval ... out of bounds (139..)` because the preview
  tables are empty. Fixed by flooring each `setval` at `pg_sequence.seqmin` (#7762).
- `setval` is not transactional. The frozen-grant assertion had to move before it.
- The preview pooler password in 1Password did not work. Use the Supabase
  Management API query endpoint with the CLI access token.

## 7. Preview state (shared rehearsal project mvpkijzfmfcxhnzqogzs)
- `plm."GridViewState".column_group_state` was added by hand on 2026-12-15
  ~9:20 PM EST. Preview's ledger never got 20260817150944/20260828052706.
  This was disclosed on #7752.
- The 12 `plm` sequences sit at their minimum after a begin/rollback dry run.
  This is harmless.

## 8. Unrelated item seen
sync-prod logged COLDLION_MG_MISSED_CALL_ALERT at 7:00 AM EST on 2026-12-16
("146 differences between ColdLion's feed and DesignFlow"). It is not related
to this move. Albert holds a separate session prompt for it.

## 9. Possibly stale facts
- main tip 02555df56 and max migration 20261225192801, checked 2026-12-16 2:35 PM EST.
- The write counters above were read at 2:35 PM EST and reset on a stats reset or restart.
