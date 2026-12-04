# Revert of batch d4744db3-a1d0-402e-b371-c96abe57bc6c

- db: preview
- started: 2026-12-04T18:46:12.018Z
- folders: 1

## Preconditions

- AUTO_SCAN_CONFIG: {"enabled":true,"interval_hours":2}
- SCAN_PROGRESS: "running"
- ShareSync: not checked (preview, scratch preview; pass --sharesync-checked "<who/when>" on prod)
- all passed (scan paused and idle, no active checkouts, sources exist, targets free)

## Customer / program (before)

- Dollar Tree / Seasonal_FH23: 6

## Reverts

- Decor/Character Licensed/____New Structure/In Development/Customer Adopted/_FINISHED/Dollar_Tree → Dollar Tree_finished

## Customer / program (after)

- Dollar Tree / Seasonal_FH23: 6
- ok customer counts unchanged
- info program counts unchanged

- finished: 2026-12-04T18:46:14.263Z
- result: OK
