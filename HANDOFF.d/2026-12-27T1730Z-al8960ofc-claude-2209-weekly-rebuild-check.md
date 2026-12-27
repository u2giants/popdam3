---
issue: 2209
status: OPEN
owner: unassigned; pick up from issue 2209
---

# Nightly Style Group rebuild: one weekly full run is still to be watched

## 0. Business decisions only the owner can make

None. The sweep of sections 1 to 9 found no open owner question.
Already settled, do not ask again: the owner approved the plan's live steps on December 24, 2026.

## 1. What this application is

PopDAM is POP Creations' internal library of product artwork (https://dam.designflow.app). Files of one product form a
"style group". A Railway worker rebuilds the groups every night at 1:00 AM EST by calling a database function,
`rebuild_style_groups_batch`, for a fixed number of files at a time. Once a week the run is "full".
The database is shared with other POP applications; its structure belongs to popcre/shared-db.

## 2. What we set out to do, and why

[Issue 2209](https://github.com/u2giants/popdam3/issues/2209): the same result with less database work, a few minutes
sooner, by using larger batches (the setting `REBUILD_ASSET_BATCH_SIZE`).
[Plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2209-rebuild-batch-size.md).

## 3. Current state (December 27, 2026, 12:30 PM EST)

- The setting is **200**. 500 was tried on December 25 and 26 and rejected; 1,000 was ruled out. The reason is in
  [configuration.md](https://github.com/u2giants/popdam3/blob/main/docs/configuration.md), merged in
  [2612](https://github.com/u2giants/popdam3/pull/2612). No code was changed.
- With the new function from [popcre/shared-db#8417](https://github.com/popcre/shared-db/pull/8417), the December 27
  run at 200 took 594 s, against 1,692 s and 1,924 s on December 23 and 24
  ([result](https://github.com/u2giants/popdam3/issues/2209#issuecomment-8114533800)).
- Not done: watching the first weekly full run, due December 29 or 30. The live proof is unticked and the issue is open
  until then. **Nothing checks this automatically**; the timer ended with the chat.

## 4. What did not work

- Batches of 500: slower on both nights (2,023 s and 1,884 s in calls, slowest call 50 s).
- Subtracting old counter readings: the statistics row disappeared before December 27. Read it before the run.
- Counting changed groups hours later: later changes overwrite the dates (351 just after the run, 629 by 12:20 PM EST).
- The request log alone: it missed 6 of 208 calls on December 26.

## 5. Findings

- The gain came with the new function, not with the batch size. The database was also upgraded on December 26, about
  6:19 to 6:30 PM EST, and its share of the time gain is not separated.
- The rebuild can say "completed" while its last step, the character links of
  [2347](https://github.com/u2giants/popdam3/issues/2347), timed out. It did on December 26 and 27. That issue owns it.
- No completed full run is recorded between December 14 and 27: the 1:00 AM runs of December 14 to 22 stopped with an
  error. How the saved "last full" date came to say December 22 was not traced.

## 6. Exact next steps

1. About 12:50 AM EST on December 29, take the "before" reading (query A in the
   [instructions](https://github.com/u2giants/popdam3/issues/2209#issuecomment-8126151795)). You know it worked when the rebuild counter row and its call count are saved.
2. About 2:15 AM EST, confirm it was the full run and measure it with the same instructions. If it was not the full run,
   repeat on December 30. You know it worked when every condition in their section 2 is true.
3. Post the figures on issue 2209 against the pass conditions in their section 5. You know it worked when each condition
   has a yes or no.
4. If all pass: tick the live proof there and in the plan, delete this file, and close the issue. You know it worked when
   the issue is closed and this file is gone from main.

## 7. Constraints

- Read-only. Change no setting, and never change this one while a rebuild is running.
- Do not fix the character-link step here; post on 2347.
- Public repository: no staff names, licensed names, SKUs, secrets or file-server paths.
- Database structure changes only through popcre/shared-db.

## 8. Access

GitHub as `u2giants`; the Supabase connection for project `qsllyeztdwjgirsysgai` (database and logs). No secret is needed.
On the office Windows computers, `TZ=America/New_York date` in Bash prints GMT; use `TZ=EST5EDT`.

## 9. Risks

- The full run may check more files than a nightly one, so it may take longer without anything being wrong. Compare time
  per 1,000 files.
- If it fails, the setting is not the first suspect: it was 200 on December 23, 24 and 27 too.
