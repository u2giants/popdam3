# PopSG final acceptance (#107)

**Acceptance pending (#2397).** Evidence through December 24, 2026, 10:50 PM EST. Gates 2, 3, 6 and 8 remain open.

Counts and results only; no licensed names or paths. Times are EST. Raw evidence is private.
Aggregate detail: [acceptance-2026-12-24.json](acceptance-2026-12-24.json).

## Versions

- Page checks: desktop on build `2bcab834`; phone on the build containing merge `a1b2e355` (PR 2082); guide counts and the checks after the crawl on `7bd2de15` (PR 2304).
- Windows agent `0.17.7.264` (`80c7b03a`); bridge `1.17.21` (`bd2e5349`).
- Production database project: https://qsllyeztdwjgirsysgai.supabase.co.
- Missing for the test window: Edge deployment run ID and function versions, and the Railway worker commit SHA. Verify each against the deployed revision before sign-off.

## Signed-in page checks, December 24, 2026

An administrator was signed in. Desktop was 1440x900 and phone 390x844.

| Check | Desktop | Phone |
|---|---|---|
| Files total 225,142; Guides total 1,799 | pass | pass |
| Filters: PDF 4,446; no preview 2,190; both 3; one licensor 93,199; that licensor and PDF 1,306. All equal direct database counts | pass | pass since PR 2227 |
| Search by phrase: 472 files, 455 of them PDFs; a nonsense word gives 0 and a clear message | pass | pass (472) |
| Guide search and opening a guide | pass | opening passes |
| Paging keeps one total | pass | pass |
| Sort by date both ways and by size | pass | not repeated |
| Preview opens, with next and previous | pass | pass |
| File with no preview shows "Preview failed" and its details | pass | not repeated |
| Settings cards: 4,446 PDFs = 4,132 read + 225 too large + 88 no readable text + 1 failed (empty file) + 0 waiting | pass | pass |

The only failed request was the signed-in person's missing Microsoft profile photo (404).
A staff-role account was checked only at the database. The phrase result above does not establish a match on text extracted from a known active PDF.

Found and fixed in PR 2082:

- On phones, search and sort ran off the right edge of the page.
- "Retry this file" in Settings always failed, because the database has two versions of the retry function.

Found and fixed in PR 2304: in Style Guides view the preview filters and the Size and Z-A sorts counted folders as guides.
"Has preview" showed 20,843 guides out of 1,799. After the crawl, on desktop and at phone width, the page shows 1,802 guides: 1,801 with a preview and 1 without. The database gives the same numbers.

PR 2227 added the file type, preview and folder filters on phones. All 24 filter totals matched desktop.

## Previews

The 25 JPG, PNG and TIF files that failed September 30 were retried with the repaired button at 2:55 PM. All 25 now have previews.
Now: 222,977 with a preview, 2,165 classified exceptions, 0 unexplained.

## NAS comparison

- PopSG against edgesynology1, the NAS it reads: 0 missing from the NAS, 165 not yet in PopSG, all written that day after the last crawl.
- edgesynology2 has 2 fewer files than edgesynology1. Both exist on edgesynology1 and in PopSG; they have not been copied to that one folder on edgesynology2. Same-size copies are in two other folders there.

The [comparison summary](acceptance-2026-12-24.json) hashes three path sets. None is the SHA-256 of the private ledger recording each difference, timestamps, reason and disposition. Record a private ledger reference and its SHA-256 here, keeping licensed names and paths private.

## Changed nights

36 crawls in a row completed from November 20 to December 24, all with the guard ok. Up to December 23, new files were added on 18 of those dates.

## The December 24 crawl

An ordinary scheduled run, 9:00 to 10:07 PM.

| Check | Result |
|---|---|
| Run | completed, guard ok, 0 stale rows remaining, 0 files deactivated |
| Files | 225,774 found and 225,774 active, 632 more than the night before |
| The 165 files from the NAS comparison | all 165 active, all with previews |
| Previews | 223,609 with a preview + 2,165 classified exceptions = 225,774; 0 unexplained |
| PDF run | restarted by itself at 10:08 PM, finished at 10:44 PM |
| PDFs | 4,455 = 4,138 read + 227 too large + 88 no readable text + 2 failed + 0 waiting |
| Freshness | reconciled 9:17 PM; refreshes finished 10:07 PM (guide folders) and 10:30 PM (default totals) |
| Signed-in page | 225,774 files, 2,165 without a preview, 1,802 guides; Settings cards equal the table above; a one-word search returned 15,222 files |

Between the crawl and the 10:30 PM refresh, the unfiltered totals still showed 225,282 files and 1,800 guides. They refresh at most once an hour while the search index is still changing.
The PDF run waited about 35 minutes because the Windows agent starts it only when no preview jobs are running.
One new PDF failed after three tries: a page image was over the 6 MB limit for AI reading. The file is listed and has a preview, but its text cannot be searched. The other failure is the empty file.

## Rollback

The two frontend images before `2bcab834` (`617f9a9d`, `73e96c4e`) can still be pulled by the production server.
83,608 inactive file rows are kept, so a file that returns can be reactivated.

## The plan's eight acceptance gates

| Gate (plan section 9.11) | Evidence |
|---|---|
| 1. Three ordinary crawls in a row finish unattended | 36 in a row, November 20 to December 24 |
| 2. NAS and PopSG compared in one window, nothing unexplained | Open. The comparison explains all 165 differences. The ledger reference and hash are missing. |
| 3. The guard blocks mass removal | Open. The [baseline](crawl-guard-baseline-2026-09-03.json) recommends thresholds. December 24 was a normal crawl. Attach a preview test showing a large nonzero drop triggers `attention_required` with zero rows deactivated. |
| 4. Every active file has a preview, a queued job or a classified reason | 0 unexplained |
| 5. No PDF waiting; unresolved sources explained | 0 waiting; the old source matcher was retired October 30 ([POPSG.md](../../docs/POPSG.md)) |
| 6. Signed-in page checks | Open. Record the staff browser journey in Files and Guides on desktop and phone, including separate filename, path, tag and known active PDF text searches. Keep queries private. |
| 7. Desktop and phone layouts, no unexpected errors | page checks; only the missing profile photo failed to load |
| 8. Site answers and the live build matches a merged commit | Open pending Edge and worker verification. `/library`, `/files` and `/settings` return 200; the header shows `7bd2de1`, the merge of PR 2304 |
