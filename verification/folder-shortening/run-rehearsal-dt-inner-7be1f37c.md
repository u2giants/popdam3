# Folder rename run rehearsal-dt-inner

- batch_id: 7be1f37c-7229-44e8-9d41-328918ec62fd
- db: preview
- disk root: /volume1/mac/_folder_rename_rehearsal
- started: 2026-12-04T18:45:33.561Z
- folders: 1
- skipped: 0

## Preconditions

- AUTO_SCAN_CONFIG: {"enabled":true,"interval_hours":2}
- SCAN_PROGRESS: "running"
- ShareSync: not checked (preview, scratch preview; pass --sharesync-checked "<who/when>" on prod)
- all passed (scan paused and idle, no active checkouts, sources exist, targets free)

## Customer / program (before)

- Dollar Tree / Dollar Tree_Seasonal_FH23: 6

## Renames (deepest first)

- 2026-12-04 13:45:38.233151-05 Decor/Character Licensed/____New Structure/In Development/Customer Adopted/_FINISHED/Dollar Tree_finished/Dollar Tree_Seasonal_FH23 → Seasonal_FH23 (strip_customer)

## Postconditions

- ok Decor/Character Licensed/____New Structure/In Development/Customer Adopted/_FINISHED/Dollar Tree_finished/Dollar Tree_Seasonal_FH23: 6 assets before, 6 under new name, 0 left under old

## Customer / program (after)

- Dollar Tree / Seasonal_FH23: 6
- ok customer counts unchanged
- info program changes: Dollar Tree_Seasonal_FH23: 6 → 0; Seasonal_FH23: 0 → 6
- ok 6 sampled files exist at their new location

- finished: 2026-12-04T18:45:41.818Z
- result: OK
