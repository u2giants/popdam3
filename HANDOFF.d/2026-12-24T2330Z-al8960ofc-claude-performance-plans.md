---
issue: 2197
status: OPEN
owner: claude/f845e0f2
---

# Performance review: seventeen improvement plans, none started

The review is complete. Every finding has an issue and a plan. No fix has been written.

## 0. Business decisions only the owner can make

None now. Issue [2206](https://github.com/u2giants/popdam3/issues/2206) step 3 may bring one: whether very short or ordinary-word character names should count as a match.

## 1. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. It has a React website (https://dam.designflow.app), Supabase edge functions on a database shared with other POP applications, a Railway worker, a bridge agent on the office file server, Windows render agents and a desktop helper.

## 2. What we set out to do, and why

On December 24, 2026 the owner asked for a performance review (algorithms, repeated work, memory, blocking calls, caching, payload size, database queries), with a plan for each finding filed as a GitHub issue. The report is [docs/audit-2026-12-24-performance.md](https://github.com/u2giants/popdam3/blob/main/docs/audit-2026-12-24-performance.md).

## 3. Current state

| # | Severity | Issue | Plan |
|---|---|---|---|
| 1 | High | [Stop every scan re-reading the same 3,350 files, and give edited files a new picture](https://github.com/u2giants/popdam3/issues/2197) | [plan](../docs/plans/issue-2197-scan-picture-loop.md) |
| 2 | High | [Load the Library's filter lists only when the filter panel is open](https://github.com/u2giants/popdam3/issues/2198) | [plan](../docs/plans/issue-2198-closed-filter-queries.md) |
| 3 | High | [Tag new PopSG files without walking the whole library twice](https://github.com/u2giants/popdam3/issues/2199) | [plan](../docs/plans/issue-2199-popsg-tagging-passes.md) |
| 4 | Medium | [Stop proving the same 9,100 missing files again on every scan](https://github.com/u2giants/popdam3/issues/2200) | [plan](../docs/plans/issue-2200-missing-file-rechecks.md) |
| 5 | Medium | [Remove finished one-picture jobs from the shared job record](https://github.com/u2giants/popdam3/issues/2201) | [plan](../docs/plans/issue-2201-job-record-size.md) |
| 6 | Medium | [Ask for job status once per screen, not once per card](https://github.com/u2giants/popdam3/issues/2202) | [plan](../docs/plans/issue-2202-shared-job-polling.md) |
| 7 | Medium | [Stop recounting the whole library each time someone returns to the tab](https://github.com/u2giants/popdam3/issues/2203) | [plan](../docs/plans/issue-2203-library-counts.md) |
| 8 | Medium | [Let idle agents ask for work less often](https://github.com/u2giants/popdam3/issues/2204) | [plan](../docs/plans/issue-2204-idle-agent-polling.md) |
| 9 | Medium | [Fetch only the agent details the page header shows](https://github.com/u2giants/popdam3/issues/2205) | [plan](../docs/plans/issue-2205-agent-status-payload.md) |
| 10 | Medium | [Let the PopSG folder tagger know all 17,000 character names, quickly](https://github.com/u2giants/popdam3/issues/2206) | [plan](../docs/plans/issue-2206-popsg-character-names.md) |
| 11 | Medium | [Stop rewriting unchanged file records because a number is compared with text](https://github.com/u2giants/popdam3/issues/2207) | [plan](../docs/plans/issue-2207-unchanged-row-rewrites.md) |
| 12 | Medium | [Load the Library's first page once, not twice](https://github.com/u2giants/popdam3/issues/2208) | [plan](../docs/plans/issue-2208-library-double-load.md) |
| 13 | Low | [Use larger batches in the nightly Style Group rebuild](https://github.com/u2giants/popdam3/issues/2209) | [plan](../docs/plans/issue-2209-rebuild-batch-size.md) |
| 14 | Low | [Stop repeating lookups for every file the bridge sends](https://github.com/u2giants/popdam3/issues/2210) | [plan](../docs/plans/issue-2210-ingest-repeated-lookups.md) |
| 15 | Low | [Reload Master Data once after a burst of new rows, not once per row](https://github.com/u2giants/popdam3/issues/2211) | [plan](../docs/plans/issue-2211-master-data-reloads.md) |
| 16 | Low | [Release PDF memory as soon as each file is read](https://github.com/u2giants/popdam3/issues/2212) | [plan](../docs/plans/issue-2212-pdf-memory-release.md) |
| 17 | Low | [Remove the six-second wait when checking out a file that is already on the computer](https://github.com/u2giants/popdam3/issues/2213) | [plan](../docs/plans/issue-2213-checkout-wait.md) |

All plans are at step 1. Code references are to `main` at `7be17764f`.

## 4. What did not work

- Issue 1280 fixed the scan loop on December 6, but its live proof was never made, and the loop is still there. Make the live proof for [2197](https://github.com/u2giants/popdam3/issues/2197) before closing it.
- Render records are deleted after three days, so they cannot show older gaps. The date on the stored picture file can.
- `pg_stat_statements` was reset on December 14 at 5:42 PM EST. Compare per day.

## 5. Root causes and key findings

- Two rules disagree about which files need a picture. That causes both the endless scan work and the old pictures on edited files ([2197](https://github.com/u2giants/popdam3/issues/2197)).
- Screens ask for data nobody is looking at, or ask again too soon ([2198](https://github.com/u2giants/popdam3/issues/2198), [2203](https://github.com/u2giants/popdam3/issues/2203), [2208](https://github.com/u2giants/popdam3/issues/2208), [2202](https://github.com/u2giants/popdam3/issues/2202), [2205](https://github.com/u2giants/popdam3/issues/2205), [2211](https://github.com/u2giants/popdam3/issues/2211)).
- Jobs start from the beginning because they are not told what is new ([2199](https://github.com/u2giants/popdam3/issues/2199), [2200](https://github.com/u2giants/popdam3/issues/2200)).
- One settings row serves as the job list and only ever grows ([2201](https://github.com/u2giants/popdam3/issues/2201)).

## 6. Exact next steps

One session owns one issue from step 1 to live proof.

| Order | Issues | Why |
|---|---|---|
| First | [2197](https://github.com/u2giants/popdam3/issues/2197) | largest cost, and staff see old pictures. Emergency stop: section 7 of its plan |
| At once, one session | [2198](https://github.com/u2giants/popdam3/issues/2198), then [2208](https://github.com/u2giants/popdam3/issues/2208), then [2203](https://github.com/u2giants/popdam3/issues/2203) | all edit `src/pages/Index.tsx` |
| At once | [2200](https://github.com/u2giants/popdam3/issues/2200) | bridge only; best before bridge 1.17.20 is installed on the file server |
| At once | [2205](https://github.com/u2giants/popdam3/issues/2205), [2209](https://github.com/u2giants/popdam3/issues/2209), [2213](https://github.com/u2giants/popdam3/issues/2213), [2211](https://github.com/u2giants/popdam3/issues/2211) | separate files or settings |
| After agreeing turns with 2091 | [2199](https://github.com/u2giants/popdam3/issues/2199) | same file, `auto-tag-new.ts` |
| At once, in `popcre/shared-db` | [2201](https://github.com/u2giants/popdam3/issues/2201) | database only; [2202](https://github.com/u2giants/popdam3/issues/2202) is easier after it |
| After agreeing turns with 2060 and 2105 | [2202](https://github.com/u2giants/popdam3/issues/2202) | same job screens |
| After [2197](https://github.com/u2giants/popdam3/issues/2197) step 2 | [2207](https://github.com/u2giants/popdam3/issues/2207) | same server file, small change |
| After [2197](https://github.com/u2giants/popdam3/issues/2197) is measured | [2204](https://github.com/u2giants/popdam3/issues/2204) | otherwise its figures mix with the picture backlog |
| Any time, no paid job running | [2206](https://github.com/u2giants/popdam3/issues/2206) | worker release, then a full run |
| One week after [2197](https://github.com/u2giants/popdam3/issues/2197) and [2207](https://github.com/u2giants/popdam3/issues/2207) | [2210](https://github.com/u2giants/popdam3/issues/2210) | may no longer be worth doing |
| With the next bridge release | [2212](https://github.com/u2giants/popdam3/issues/2212) | both agents |

Bridge releases: [2197](https://github.com/u2giants/popdam3/issues/2197) step 5, [2200](https://github.com/u2giants/popdam3/issues/2200), [2204](https://github.com/u2giants/popdam3/issues/2204) step 3 and [2212](https://github.com/u2giants/popdam3/issues/2212) can share one.

Only one session at a time may edit `agent-api/index.ts` ([2197](https://github.com/u2giants/popdam3/issues/2197), [2207](https://github.com/u2giants/popdam3/issues/2207), [2210](https://github.com/u2giants/popdam3/issues/2210), and issues 2054, 2057 and 2108). The [maintainability handoff](2026-12-24T1751Z-916-alien-claude-maintainability-plans.md) and the [architecture handoff](2026-12-24T2002Z-916-alien-claude-architecture-plans.md) hold the same rule for their issues. Check their state first.

### Working order for a coordinator

The owner asked for one coordinator session with a separate nested session for each issue: Claude Opus 5.6, low effort. The coordinator plans turns, checks results and reports. It does not write the fixes itself.

- Each nested session gets one issue, its own worktree from fresh `origin/main`, and that issue's lead launch prompt. It works from the first open row of its STATUS table to live proof.
- Run at most five at once. Sessions in the same row below take turns, in the order shown. A turn ends when the pull request is merged and its deployment checked, not when the whole issue closes.

| Row | Turn order |
|---|---|
| Server file `agent-api/index.ts` | [2197](https://github.com/u2giants/popdam3/issues/2197) steps 1 to 3, then [2207](https://github.com/u2giants/popdam3/issues/2207), then [2210](https://github.com/u2giants/popdam3/issues/2210) |
| Library page `Index.tsx` | [2198](https://github.com/u2giants/popdam3/issues/2198), then [2208](https://github.com/u2giants/popdam3/issues/2208), then [2203](https://github.com/u2giants/popdam3/issues/2203) |
| Bridge releases, one at a time | [2200](https://github.com/u2giants/popdam3/issues/2200), then [2197](https://github.com/u2giants/popdam3/issues/2197) step 5, then [2204](https://github.com/u2giants/popdam3/issues/2204) step 3, then [2212](https://github.com/u2giants/popdam3/issues/2212) |
| Windows agent releases, one at a time | [2204](https://github.com/u2giants/popdam3/issues/2204) step 2, then [2212](https://github.com/u2giants/popdam3/issues/2212) |
| Worker releases, one at a time, no paid job running | [2199](https://github.com/u2giants/popdam3/issues/2199), then [2206](https://github.com/u2giants/popdam3/issues/2206) |
| Job record and job screens | [2201](https://github.com/u2giants/popdam3/issues/2201), then [2202](https://github.com/u2giants/popdam3/issues/2202) |
| Alone | [2205](https://github.com/u2giants/popdam3/issues/2205), [2211](https://github.com/u2giants/popdam3/issues/2211), [2209](https://github.com/u2giants/popdam3/issues/2209), [2213](https://github.com/u2giants/popdam3/issues/2213) |

- [2201](https://github.com/u2giants/popdam3/issues/2201) is done in `popcre/shared-db`, claim-first, with the `shared-db-change` skill.
- Some proofs need days: one day for [2207](https://github.com/u2giants/popdam3/issues/2207), [2200](https://github.com/u2giants/popdam3/issues/2200) and [2204](https://github.com/u2giants/popdam3/issues/2204), three nights for [2209](https://github.com/u2giants/popdam3/issues/2209), a week for [2203](https://github.com/u2giants/popdam3/issues/2203), [2199](https://github.com/u2giants/popdam3/issues/2199), [2201](https://github.com/u2giants/popdam3/issues/2201) and [2210](https://github.com/u2giants/popdam3/issues/2210). That session writes the date and exact check in its issue, leaves `- [ ] live proof` open, and stops. The coordinator starts a short session on that date. Nothing else waits for it.
- The coordinator checks each pull request, deployment and issue itself before calling a turn done, and updates the STATUS tables.
- A nested session that makes no progress for 30 minutes is stopped and its work given to a new one.

Finished when all seventeen issues are closed with live proof. Then delete this file.

## 7. Constraints and gotchas

- Use a branch and pull request; never push to `main`. Database structure changes start in `popcre/shared-db`.
- Each worker merge interrupts running jobs. Check the Operations page first.
- Installed agents update separately from the server. Never remove a field one of them reads.
- The refusal in `handleQueueRender` stops a real loop caused by file dates being touched. Narrow it; do not remove it.
- Never hide a missing file without proof of a copy (owner ruling, November 19, 2026).
- The repository is public: no secret values, staff names, licensed names, SKUs or file-server paths.

## 8. Access and environment

- GitHub: `gh` is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Production figures: read-only through the Supabase connection.
- Secrets are in the 1Password vault `vibe_coding`. Never print a value.

## 9. Open questions and risks

- How many files edited before December 10 also have old pictures. [2197](https://github.com/u2giants/popdam3/issues/2197) step 4 counts them.
- Why the rebuild batch was set to 200. [2209](https://github.com/u2giants/popdam3/issues/2209) step 1 looks for it.
- How much memory the live agents use. [2212](https://github.com/u2giants/popdam3/issues/2212) step 3 measures it.
- Storage needed for up to 160,000 large pictures. [2197](https://github.com/u2giants/popdam3/issues/2197) step 4 measures the first thousand.
- Line numbers will drift. Find the named function first.
