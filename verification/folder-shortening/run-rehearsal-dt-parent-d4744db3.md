# Folder rename run rehearsal-dt-parent

- batch_id: d4744db3-a1d0-402e-b371-c96abe57bc6c
- db: preview
- disk root: /volume1/mac/_folder_rename_rehearsal
- started: 2026-12-04T18:45:51.788Z
- folders: 1
- skipped: 1

## Already renamed (skipped)

- already renamed in batch 7be1f37c-7229-44e8-9d41-328918ec62fd: Decor/Character Licensed/____New Structure/In Development/Customer Adopted/_FINISHED/Dollar Tree_finished/Dollar Tree_Seasonal_FH23 → Seasonal_FH23

## Preconditions

- AUTO_SCAN_CONFIG: {"enabled":true,"interval_hours":2}
- SCAN_PROGRESS: "running"
- ShareSync: not checked (preview, scratch preview; pass --sharesync-checked "<who/when>" on prod)
- all passed (scan paused and idle, no active checkouts, sources exist, targets free)

## Customer / program (before)

- Dollar Tree / Seasonal_FH23: 6

## Renames (deepest first)

- 2026-12-04 13:45:54.32448-05 Decor/Character Licensed/____New Structure/In Development/Customer Adopted/_FINISHED/Dollar Tree_finished → Dollar_Tree (customer_alias+drop_finished_suffix)

## Postconditions

- ok Decor/Character Licensed/____New Structure/In Development/Customer Adopted/_FINISHED/Dollar Tree_finished: 6 assets before, 6 under new name, 0 left under old

## Customer / program (after)

- Dollar Tree / Seasonal_FH23: 6
- ok customer counts unchanged
- info program counts unchanged
- ok 6 sampled files exist at their new location

- finished: 2026-12-04T18:45:57.212Z
- result: OK
