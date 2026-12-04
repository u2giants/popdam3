# Revert of batch 7be1f37c-7229-44e8-9d41-328918ec62fd

- db: preview
- started: 2026-12-04T18:46:14.399Z
- folders: 1

## Preconditions

- AUTO_SCAN_CONFIG: {"enabled":true,"interval_hours":2}
- SCAN_PROGRESS: "running"
- ShareSync: not checked (preview, scratch preview; pass --sharesync-checked "<who/when>" on prod)
- all passed (scan paused and idle, no active checkouts, sources exist, targets free)

## Customer / program (before)

- Dollar Tree / Seasonal_FH23: 6

## Reverts

- Decor/Character Licensed/____New Structure/In Development/Customer Adopted/_FINISHED/Dollar Tree_finished/Seasonal_FH23 → Dollar Tree_Seasonal_FH23

## Customer / program (after)

- Dollar Tree / Dollar Tree_Seasonal_FH23: 6
- ok customer counts unchanged
- info program changes: Seasonal_FH23: 6 → 0; Dollar Tree_Seasonal_FH23: 0 → 6

- finished: 2026-12-04T18:46:16.667Z
- result: OK
