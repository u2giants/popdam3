# PopSG final acceptance (#107)

Counts and results only; no licensed names or paths. Times are EST. Raw evidence is private.
Aggregate detail: [acceptance-2026-12-24.json](acceptance-2026-12-24.json).

## Versions

- Page checks: desktop on build `2bcab834`, phone on the build containing merge `a1b2e355` (PR 2082).
- Production database project: `qsllyeztdwjgirsysgai`.

## Signed-in page checks, December 24, 2026

An administrator was signed in. Desktop was 1440x900 and phone 390x844.

| Check | Desktop | Phone |
|---|---|---|
| Files total 225,142; Guides total 1,799 | pass | pass |
| Filters: PDF 4,446; no preview 2,190; both 3; one licensor 93,199; that licensor and PDF 1,306. All equal direct database counts | pass | not offered, see below |
| Search by phrase: 472 files, 455 of them PDFs; a nonsense word gives 0 and a clear message | pass | pass (472) |
| Guide search and opening a guide | pass | opening passes |
| Paging keeps one total | pass | pass |
| Sort by date both ways and by size | pass | not repeated |
| Preview opens, with next and previous | pass | pass |
| File with no preview shows "Preview failed" and its details | pass | not repeated |
| Settings cards: 4,446 PDFs = 4,132 read + 225 too large + 88 no readable text + 1 failed (empty file) + 0 waiting | pass | pass |

The only failed request was the signed-in person's missing Microsoft profile photo (404).
A staff-role account was checked at the database, not in the page.

Found and fixed in PR 2082:

- On phones, search and sort ran off the right edge of the page.
- "Retry this file" in Settings always failed, because the database has two versions of the retry function.

Not offered: below 1024 px wide the page has no file type, preview or folder filters. Search and paging work there.

## Previews

The 25 JPG, PNG and TIF files that failed September 30 were retried with the repaired button at 2:55 PM. All 25 now have previews.
Now: 222,977 with a preview, 2,165 classified exceptions, 0 unexplained.

## NAS comparison

- PopSG against edgesynology1, the NAS it reads: 0 missing from the NAS, 165 not yet in PopSG, all written that day after the last crawl.
- edgesynology2 has 2 fewer files than edgesynology1. Both exist on edgesynology1 and in PopSG; they have not been copied to that one folder on edgesynology2. Same-size copies are in two other folders there.

## Changed nights

35 crawls in a row completed from November 20 to December 23. New files were added on 18 of those dates.

## Rollback

The two frontend images before `2bcab834` (`617f9a9d`, `73e96c4e`) can still be pulled by the production server.
83,608 inactive file rows are kept, so a file that returns can be reactivated.

