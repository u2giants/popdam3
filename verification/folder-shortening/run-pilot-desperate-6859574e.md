# Folder rename run pilot-desperate

- batch_id: 6859574e-0221-4e07-8c79-d278c5c7b948
- db: prod
- disk root: /volume1/mac
- started: 2026-11-24T20:12:09.328Z
- folders: 6

## Preconditions

- all passed (scan paused and idle, no active checkouts, sources exist, targets free)

## Snapshot

- locked snapshot of share mac: GMT-05-2026.11.24-15.12.21

## Renames (deepest first)

- 2026-11-24T20:12:24.702Z Decor/Character Licensed/____New Structure/In Development/Customer Adopted/_FINISHED/Desperate Signs_finished/Desperate Enterprises FH24 → Enterprises FH24 (strip_customer)
- 2026-11-24T20:12:27.459Z Decor/Character Licensed/____New Structure/In Development/Customer Adopted/_FINISHED/Desperate Signs_finished/Desperate_SS23 → SS23 (strip_customer)
- 2026-11-24T20:12:41.406Z Decor/Character Licensed/____New Structure/In Development/Customer Adopted/_FINISHED/Desperate Signs_finished/Shane Desperate Signs FH23 → FH23 (strip_customer)
- 2026-11-24T20:12:43.383Z Decor/Character Licensed/____New Structure/In Development/Customer Adopted/_FINISHED/Desperate Signs_finished → Desperate (customer_alias+drop_finished_suffix)
- 2026-11-24T20:12:48.267Z Decor/Character Licensed/____New Structure/In Development/Customer Adopted/Desperate Signs/Shane Desperate Signs SS24 → SS24 (strip_customer)
- 2026-11-24T20:12:58.746Z Decor/Character Licensed/____New Structure/In Development/Customer Adopted/Desperate Signs → Desperate (customer_alias)

## Postconditions

- ok Decor/Character Licensed/____New Structure/In Development/Customer Adopted/_FINISHED/Desperate Signs_finished/Desperate Enterprises FH24: 0 assets before, 0 under new name, 0 left under old
- ok Decor/Character Licensed/____New Structure/In Development/Customer Adopted/_FINISHED/Desperate Signs_finished/Desperate_SS23: 49 assets before, 49 under new name, 0 left under old
- ok Decor/Character Licensed/____New Structure/In Development/Customer Adopted/_FINISHED/Desperate Signs_finished/Shane Desperate Signs FH23: 0 assets before, 0 under new name, 0 left under old
- ok Decor/Character Licensed/____New Structure/In Development/Customer Adopted/_FINISHED/Desperate Signs_finished: 49 assets before, 49 under new name, 0 left under old
- ok Decor/Character Licensed/____New Structure/In Development/Customer Adopted/Desperate Signs/Shane Desperate Signs SS24: 37 assets before, 37 under new name, 0 left under old
- ok Decor/Character Licensed/____New Structure/In Development/Customer Adopted/Desperate Signs: 41 assets before, 41 under new name, 0 left under old
- ok 20 sampled files exist at their new location

- finished: 2026-11-24T20:13:47.487Z
- result: OK

## Watch and notes (added 2026-12-24 for #1328; sources linked)

The executor wrote everything above. This section records what was observed afterwards and what was not.

- **Run time.** 3:12–3:13 PM EST on Tuesday 2026-11-24, not the off-hours window step 5.3 asks for. The owner asked for it then: "do those renames right now" ([record](https://github.com/u2giants/popdam3/issues/963#issuecomment-7143258071)).
- **ShareSync idle before the run: not recorded.** The run log's precondition line does not cover it, and no other record shows it was checked. The executor checks it since #1754.
- **Scanning.** Paused for the run (precondition above) and turned back on afterwards ([record](https://github.com/u2giants/popdam3/issues/963#issuecomment-7143258071)).
- **Next scan, 5:11 PM EST the same day: passed.** 90 live assets, the same as before; 0 new, 0 retired; customer still Desperate Signs ([record](https://github.com/u2giants/popdam3/issues/963#issuecomment-7146647780)).
- **Watch length: about 18.5 hours, not 24.** The owner asked on 2026-11-25: "can we do it manually now so we can move this forward?" ([results](https://github.com/u2giants/popdam3/issues/963#issuecomment-7165670305)).
- **ShareSync: passed.** The read copy showed the new names within a minute, replayed as renames; 403 entries on both units.
- **Hyper Backup: passed.** Backblaze 8:20–9:26 PM EST on 2026-11-24; edgesynology1 to bac 1:05 AM EST on 2026-11-25.
- **Older copies: passed.** A renamed file still lists its version from before the rename.
- **Synology Drive on a designer PC: not checked.** The session had no access to one.

Stored customer and program, read from production on 2026-12-24 (read-only):

| Folder | Customer | Program | Live assets |
|---|---|---|---|
| `Customer Adopted/Desperate` | Desperate Signs | SS24 | 37 |
| `Customer Adopted/Desperate` | Desperate Signs | One Piece Metal Signs FH25 2025 | 4 |
| `Customer Adopted/_FINISHED/Desperate` | Desperate Signs | SS23 | 49 |

That is all 90 assets. No count by program was taken before the rename, so this shows the values now, not a before-and-after comparison. The program values follow the shortened folder names, as intended; the stored customer did not change.
