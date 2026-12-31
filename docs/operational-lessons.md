---
summary: Owner rulings and proven dead ends from the October and November 2026 work that no other guide records.
kind: living
status: current
read-when: planning a bulk data change, tagging run, scan, search change or shared-database release for PopDAM
---

# Operational lessons

Taken from handoffs retired on 2026-12-24 (issue #977) because no other guide held them. Open work from the
same handoffs is in the carryover file in `HANDOFF.d/`.

## Owner rulings

- Signing out a login whose access was revoked needs Albert's approval each time (October 2026).
- Roles are picked per person in the settings screen, never as a blanket tier (October 2026).
- Two staff without a Microsoft sign-in identity get no PopPIM access (October 2026).
- The 2024 "to delete" marking on NAS files was honoured for three assets: records hidden, files untouched
  (2026-10-27, issue #486).
- Copied character links cannot be told apart afterwards, so an undo leaves them in place (2026-11-03).
- New sheets get the free tags automatically (2026-11-04).
- Four empty (0-byte) PDFs were "old enough that they can be disregarded" (November 2026).
- Which names in old records are designers, and their correct spellings, is settled in the 2026-11-05
  comment on issue #680. Use the spelling in `core.creative_designer`. A lone first name counts only when it
  belongs to a known designer.

## Session decisions to keep

- 452 unresolved records were deliberately left unchanged: never guess a match (November 2026).
- Sibling-request rows are gone since December 30, 2026 (issue 2107); repeated `asset_path_history` rows stay (2026-11-19).

## Undo records

Three data cleanups on 2026-11-04 saved their previous values under these keys. Keep them:
`DESIGNER_OWNER_ANSWERS_BACKUP_2026_11_04`, `DESIGNER_SPELLING_CLEANUP_BACKUP_2026_11_04` and
`ALBERT_TECHNICAL_REMOVAL_BACKUP_2026_11_04`.

## Bulk changes

- Hide or retire in groups of 25 and delete in groups of 50 keys. Longer lists pass the 8 KB URL limit.
- When batching a `DISTINCT ON` query, number the rows after it, not before.
- More than 8 tagging calls at once overloaded saving. Pressing start clears rescan mode.
- `quick_hash` samples a file. Equal hashes do not prove equal files.
- The idea that the same five files failed every scan was wrong; check the names each time.
- The flipping of asset names is fixed (#1233). Do not redo it.
- Database paths written before and after the scan-root change differ. Resolve them through `SCAN_ROOTS`,
  never by listing the stored path directly.
- Starting a scan is `deployment` class for `ai-task-gates`.

## Search

- Target: 95% of searches within 3 seconds. At least 131 of the 137 scored searches must qualify.
- The scorecard rejects a file result below half of the expected total.
- Raising the vector `LIMIT` alone does nothing under the index's own cap. `relaxed_order` returns
  approximate order, which is fine because results are ranked again.
- Migration 20261022191243 dropped the spelling index. Use `dam_search_keys`, and judge by a count, not a
  limited sample.

## Shared-database releases

- Before blaming a change for a failed merge check, run the same check on plain `main`. Identical trees have
  both passed and failed.
- One migration is promoted per train. A migration built on a `DO` block needs its sidecar file. A
  backdated migration stamp is rejected.
- A foreign key to `core.customer` broke the customer-merge test; store the id as a plain value.
- `plm.guard_production_po_number` forbids duplicate order numbers, so that case cannot be a test fixture.

## Diagnostics that did not work

- The Supabase analytics log endpoints returned 404, and reading NAS container logs was denied.
- Matching a Gemini price by its exact OpenRouter name misses most models; try the `:batch` and `-001` forms.
