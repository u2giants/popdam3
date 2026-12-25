---
summary: PopDAM performance review, December 24, 2026. Seventeen ranked findings with measured cost, each linked to its plan, and what was checked and rejected
kind: proof
status: current
read-when: Prioritizing speed or cost work, or checking whether a slow part is already known
---

# PopDAM performance review, December 24, 2026

**Verdict: most of the waste is work repeated for no result, not slow code.** Three findings are serious. The file scan re-reads the same 3,350 files every time and never finishes with them. The Library runs its slowest questions for a panel that is closed. Automatic PopSG tagging walks the whole library to tag a few new files.

The same fault that keeps the scan busy also stops edited files from getting a new picture. That is a fault staff can see, so finding 1 comes first.

Each finding has its own GitHub issue holding a complete fix plan, with a copy in `docs/plans/`. Nothing has been fixed yet.

The review covers `main` at `7be17764f`. Three other reviews were made the same day: [security](audit-2026-12-24-security.md), [maintainability](audit-2026-12-24-maintainability.md) and [architecture](audit-2026-12-24-architecture.md). Their findings are not repeated here.

## 1. How it was measured

- Code was read in all six programs, and each finding was checked again in the code before it was written down.
- Database figures come from production statistics between December 14, 5:42 PM EST and December 24, about 6 PM EST, and from one day of server logs. All questions were read-only.
- Figures marked "estimate" are calculated from those numbers and were not measured directly.
- Not measured: network traffic at the office file server, memory of the live agents, and page speed on staff computers.

## 2. Findings, highest impact first

### 1. Every scan re-reads the same 3,350 files, and edited files keep their old picture

**High.** [Issue 2197](https://github.com/u2giants/popdam3/issues/2197), [plan](plans/issue-2197-scan-picture-loop.md)

**Where:** `supabase/functions/_shared/hires-backfill.ts`, `handleQueueRender` in `supabase/functions/agent-api/index.ts`, `processFile` in `apps/bridge-agent/src/index.ts`

**Impact:** about 160 GB read per scan and 8 to 10 scans a day; about a third of all agent requests. 120 files edited in three days were not given a new picture.

**Why:** one rule picks files that lack a large picture; another refuses to make it because a small one exists.

**Fix:** one shared rule, and mark a picture out of date when the file's content changes.

### 2. The Library loads filter lists while the filter panel is closed

**High.** [Issue 2198](https://github.com/u2giants/popdam3/issues/2198), [plan](plans/issue-2198-closed-filter-queries.md)

**Where:** `src/pages/Index.tsx`

**Impact:** about 3.1 seconds of database time for each fresh visit, against 0.2 seconds for the cards. One list has taken 7 seconds; the limit is 8.

**Why:** the lists are requested whether or not anyone can see them.

**Fix:** request them when the panel opens.

### 3. Automatic PopSG tagging walks the whole library twice

**High.** [Issue 2199](https://github.com/u2giants/popdam3/issues/2199), [plan](plans/issue-2199-popsg-tagging-passes.md)

**Where:** `apps/worker/src/handlers/popsg-ai-tag.ts`, `apps/worker/src/auto-tag-new.ts`

**Impact:** the last run tagged 1 file, skipped 445,903 and held the only worker for 61 minutes.

**Why:** the run is not told which files are new, and one success starts another full pass.

**Fix:** look only at recent files, with one full pass a week.

### 4. Files already marked missing are proved missing again on every scan

**Medium.** [Issue 2200](https://github.com/u2giants/popdam3/issues/2200), [plan](plans/issue-2200-missing-file-rechecks.md)

**Where:** `apps/bridge-agent/src/missing-file-reconciliation.ts`

**Impact:** 366 requests and about ten minutes per scan for 9,138 known records. The next bridge version would add an estimated 1.3 GB of uploads a day.

**Why:** the bridge is told which records are marked and does not use it.

**Fix:** check marked records once a day.

### 5. The shared job record is 93% old finished jobs

**Medium.** [Issue 2201](https://github.com/u2giants/popdam3/issues/2201), [plan](plans/issue-2201-job-record-size.md)

**Where:** the `BULK_OPERATIONS` settings row; `src/hooks/useSingleAssetTagging.ts`

**Impact:** a 325 KB record is read about 16,400 times a day by the worker alone; saves used 1,504 seconds in ten days.

**Why:** one entry is added for each picture tagged by hand, and none is removed.

**Fix:** remove old finished entries safely, inside the database.

### 6. Each job card downloads that record on its own timer

**Medium.** [Issue 2202](https://github.com/u2giants/popdam3/issues/2202), [plan](plans/issue-2202-shared-job-polling.md)

**Where:** `src/hooks/usePersistentOperation.ts`

**Impact:** about 26 requests a minute from one idle administrator tab, about 8.5 MB before compression (estimate).

**Why:** the timer belongs to the card, not to the page.

**Fix:** one shared request, paused when the tab is hidden.

### 7. Two whole-library counts repeat when someone returns to the tab

**Medium.** [Issue 2203](https://github.com/u2giants/popdam3/issues/2203), [plan](plans/issue-2203-library-counts.md)

**Where:** `src/hooks/useStyleGroups.ts`, `useUngroupedCount` and `useTotalAssetCount`

**Impact:** about 1,100 counts and 930 seconds of database time in ten days.

**Why:** the answers are treated as old after 30 seconds.

**Fix:** five minutes, plus the Refresh button.

### 8. Idle agents ask for work every few seconds

**Medium.** [Issue 2204](https://github.com/u2giants/popdam3/issues/2204), [plan](plans/issue-2204-idle-agent-polling.md)

**Where:** `apps/windows-agent/src/index.ts`, `apps/bridge-agent/src/handlers/sibling-scan.ts`

**Impact:** about 92,000 of 193,000 agent requests a day, for 448 finished pictures.

**Why:** the interval is the same whether there is work or not.

**Fix:** wait longer after empty answers, and return to full speed on the first job.

### 9. The "agents online" sign downloads each agent's full history

**Medium.** [Issue 2205](https://github.com/u2giants/popdam3/issues/2205), [plan](plans/issue-2205-agent-status-payload.md)

**Where:** `src/hooks/useAgentStatus.ts`

**Impact:** about 62 KB, about four times a minute, on every page an administrator has open.

**Why:** the whole details value is requested for five small parts.

**Fix:** request the five parts.

### 10. The PopSG folder tagger knows 1,000 of 17,012 character names

**Medium.** [Issue 2206](https://github.com/u2giants/popdam3/issues/2206), [plan](plans/issue-2206-popsg-character-names.md)

**Where:** `apps/worker/src/handlers/popsg-tags.ts`

**Impact:** missing character tags. Loading all the names without a faster comparison would make a three-hour run about nine times slower (estimate).

**Why:** the list is read without paging, so the API cuts it off silently; every name is compared with every folder.

**Fix:** read the full list, and look names up by their first word.

### 11. Unchanged file records are rewritten

**Medium.** [Issue 2207](https://github.com/u2giants/popdam3/issues/2207), [plan](plans/issue-2207-unchanged-row-rewrites.md)

**Where:** `handleIngest` in `supabase/functions/agent-api/index.ts`

**Impact:** 259,025 needless updates in ten days, 94% of all updates to the file table.

**Why:** the file's identity number is text on one side and a number on the other, so it always looks changed.

**Fix:** compare it as text.

### 12. The Library loads its first page twice

**Medium.** [Issue 2208](https://github.com/u2giants/popdam3/issues/2208), [plan](plans/issue-2208-library-double-load.md)

**Where:** `src/pages/Index.tsx`, the visibility date

**Impact:** about half a second of database time and 448 KB for each fresh visit.

**Why:** a default value is applied after the answer has been given its name.

**Fix:** apply the default first.

### 13. The nightly Style Group rebuild uses small batches

**Low.** [Issue 2209](https://github.com/u2giants/popdam3/issues/2209), [plan](plans/issue-2209-rebuild-batch-size.md)

**Where:** the `REBUILD_ASSET_BATCH_SIZE` setting

**Impact:** an estimated 1 to 5 minutes a night.

**Why:** each batch has a fixed cost, and there are several hundred.

**Fix:** raise the setting in steps.

### 14. Taking in a file repeats lookups

**Low.** [Issue 2210](https://github.com/u2giants/popdam3/issues/2210), [plan](plans/issue-2210-ingest-repeated-lookups.md)

**Where:** `handleIngest`; `supabase/functions/_shared/licensing-resolution.ts`

**Impact:** an estimated 1.8 GB a day of agent details read for two flags, and up to six lookups per file. It shrinks when finding 1 is fixed.

**Why:** values already loaded are read again.

**Fix:** use them, and remember licensing answers for a minute.

### 15. Master Data reloads everything for each new row

**Low.** [Issue 2211](https://github.com/u2giants/popdam3/issues/2211), [plan](plans/issue-2211-master-data-reloads.md)

**Where:** `src/pages/StylesPage.tsx`

**Impact:** up to 25 MB and 140 requests per reload; about 43 full loads in ten days.

**Why:** there is no wait for a burst of changes to end.

**Fix:** wait half a second, as Orders does.

### 16. PDF memory is released late

**Low.** [Issue 2212](https://github.com/u2giants/popdam3/issues/2212), [plan](plans/issue-2212-pdf-memory-release.md)

**Where:** five places in the two agents

**Impact:** a test grew from 64 to 680 MB over 40 files; with release it stayed at 64 MB. Live memory was not measured.

**Why:** opened documents are left for the system to collect.

**Fix:** release each one when done, as two other places already do.

### 17. A checkout waits six seconds for a file already on the computer

**Low.** [Issue 2213](https://github.com/u2giants/popdam3/issues/2213), [plan](plans/issue-2213-checkout-wait.md)

**Where:** `apps/popdam-helper/src/main/seafileAdapter.ts`

**Impact:** six seconds per SeaDrive checkout. Few are made today.

**Why:** three readings, three seconds apart.

**Fix:** make the first readings quick.

## 3. Coverage of the seven areas asked about

| Area | Findings |
|---|---|
| Inefficient algorithms or data structures | 3, 10 |
| Repeated work, unnecessary loops, one-by-one queries | 1, 3, 4, 8, 11, 14 |
| Memory | 16 |
| Blocking work | No fault worth a plan. The few blocking calls run at start-up or rarely |
| Missing or short-lived caching | 2, 7, 12, 14 |
| Large payloads | 5, 6, 9, 15 |
| Database queries | 2, 7, 10, 13 |

## 4. Checked, no plan needed

- Item lookups, AI settings lookups and one-second PopSG polling were slow earlier. They were fixed on December 24 and belong to [issue 804](https://github.com/u2giants/popdam3/issues/804).
- Style Group profiles are made one at a time. It matters only if they are run for the whole library again.
- Reading a whole changed file to fingerprint it is deliberate; it is how moved files are recognised.
- The scan keeps its file list in memory on purpose, so that a stopped scan never hides files.
- The large grid component loads only on the pages that use it.
- Thumbnails, uploads and temporary folders in the agents are already streamed or cleaned up.
- TIFF tools have small inefficiencies, but their queue is empty.
- `core.property` has 856 rows and is read without paging in one place, close to the 1,000-row limit. Finding 10 fixes that place.

## 5. Not covered

These worker files were not reviewed in depth: `ai-tag-bakeoff.ts`, `openrouter.ts`, `gemini-batch.ts`, `batch-provider.ts`, `meta-tag-response-state.ts` and `provider-health.ts`. In the agents, `indra-provision.ts`, `pdf-ai-vision.ts` and `model-pool-core.ts` were only searched for known patterns.
