---
summary: "Issue 2197 plan, performance review rank 1 of 17. Stop every scan re-reading the same 3,350 files, and give edited files a new picture. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2197, or changing scan selection, render queueing or stored pictures
---

# Plan: Stop every scan re-reading the same 3,350 files, and give edited files a new picture (issue 2197)

Issue: https://github.com/u2giants/popdam3/issues/2197

Handoff: [HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md](../../HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md) · Review report: [audit-2026-12-24-performance.md](../audit-2026-12-24-performance.md)

Impact rank: **1 of 17** in the performance review. Severity: **High**. The bridge reads an estimated 1.2 to 1.6 TB a day from the office file server for nothing, and pictures of edited files have not been refreshed since about December 10.

Written December 24, 2026 by Claude from the December 24, 2026 performance review. Plan only; nothing has been changed. Code references are to `main` at `7be17764f`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Record both faults in tests | ✅ live | lead-only | `_shared/agent-api-render-need.test.ts`: cases a and e failed on unchanged code, b, c, d and f passed. [PR 2236](https://github.com/u2giants/popdam3/pull/2236), live since December 24, 2026, 9:30 PM EST; three scans then ran |
| 2 | Use one rule in both places | ✅ live | lead-only | `needsHiresRender` is called by the selector and `handleQueueRender`; allowance 3. [PR 2236](https://github.com/u2giants/popdam3/pull/2236), live since December 24, 2026, 9:30 PM EST; three scans then ran |
| 3 | Mark the picture out of date when content changes | ✅ live | lead-only | `contentChanged`, `versionedPictureUrl`; also covers an edit saved through a check-in and one that lands during a render. [PR 2236](https://github.com/u2giants/popdam3/pull/2236), live since December 24, 2026, 9:30 PM EST; three scans then ran |
| 4 | Prove it live, then refresh the pictures already out of date | 🟡 743 pictures marked, 30 left on December 27, 12:20 PM EST; pace raised in [PR 2433](https://github.com/u2giants/popdam3/pull/2433), final check December 29, 2026 | lead-only | [figures and exact check](https://github.com/u2giants/popdam3/issues/2197#issuecomment-8061675734) |
| 5 | Skip the full read for unchanged files | ✅ live since December 26, 2026, 12:46 PM EST (bridge 1.17.23); scans take 21 minutes instead of 26 | lead-only | [PR 2321](https://github.com/u2giants/popdam3/pull/2321), [figures](https://github.com/u2giants/popdam3/issues/2197#issuecomment-8105060714) |

- [ ] live proof

## 1. The goal

Each scan does only new work. Files that still need a large picture get one, once, so the backlog shrinks to zero. When a designer saves a file again, PopDAM shows the new picture soon after the next scan.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`), which scans the files; Windows render agents (`apps/windows-agent/`), which make pictures of them; a desktop helper (`apps/popdam-helper/`); and two Python embedding services. Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a performance review of this repository, with a plan filed for each finding. The review read the code and compared it with ten days of production database statistics and one day of server logs, read-only. The scan history showed that every completed scan for a week "updated" 3,348 to 3,420 existing files, even when nothing had changed. Following those files through the code gave the loop below. Checking what the same gate does to edited files gave the second fault. An earlier plan for this loop, [issue 1280](https://github.com/u2giants/popdam3/issues/1280), was closed on December 6 without its live proof.

## 4. Scope

**In:**

- The rule that decides whether a file still needs a render: `supabase/functions/_shared/hires-backfill.ts` and `handleQueueRender` in `supabase/functions/agent-api/index.ts`.
- Marking a stored picture out of date when the file's content changes, in `handleIngest`.
- The picture address saved by `handleCompleteRender`.
- Skipping the full-file read in the bridge for unchanged files.
- A one-time refresh of pictures that are already out of date.

**NOT in this plan:**

- The comparison that rewrites unchanged rows ([issue 2207](https://github.com/u2giants/popdam3/issues/2207)), missing-file checks ([issue 2200](https://github.com/u2giants/popdam3/issues/2200)) and repeated ingest lookups ([issue 2210](https://github.com/u2giants/popdam3/issues/2210)).
- Changing which agent renders. `WINDOWS_RENDER_POLICY` stays `primary`.
- PopSG style-guide pictures; they use another queue.
- Re-running AI tags on refreshed pictures. Record the count and leave it to the normal tagging runs.

## 5. Current state of the code

- For each request of up to 500 files, `handleCheckChanged` (`agent-api/index.ts:2442`) calls `createHiresBackfillSelector` (`_shared/hires-backfill.ts:12-23`). It returns the first 10 unchanged files that have a picture, have no `hires_url`, and are at least 800 pixels or of unknown size.
- The bridge processes them. `processFile` in `apps/bridge-agent/src/index.ts` runs `computeQuickHash` and then `computeContentSha256` (about line 1268), which reads the whole file. Only then does `shouldDeferToWindows` (line 779) answer "defer", always, because the live policy mode is `primary`.
- The bridge asks for a render. `handleQueueRender` (`agent-api/index.ts:1979`) refuses at lines 2010-2011 with `already_has_thumbnail`, because the file has a small picture. That refusal was added on purpose: the file server's own indexer touches file dates, and without it untouched files were rendered again and again.
- The Windows agent already returns everything needed. `processJob` (`apps/windows-agent/src/index.ts`, about line 540) uploads the small and large pictures and reports both addresses and the size, and `handleCompleteRender` (`agent-api/index.ts:2153`) saves them. All five file types complete this way today.
- `claim_render_jobs` hands out the oldest job first.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

**The loop.** The selector picks a file because it has no large picture. The queue refuses it because it has a small one. Nothing changes, so the next scan picks the same file. Run with simulated data, the real selector chose the same 10 files on each of three scans.

| Measured | Value |
|---|---|
| Existing files "updated" per scan, last week | 3,348 to 3,420, with 0 to 136 new files |
| Render requests in one day | about 33,500, nearly all refused |
| Stored size of the files re-read in the last scan | about 160 GB for 3,320 files |
| Scans per day | 8 to 10, each 50 to 90 minutes |
| Share of all agent requests to the server | about 35% of 193,000 a day |
| Live files with a large picture | 4,121 of 167,223 |

The daily terabytes are an estimate: stored file sizes times scans. Network traffic was not measured.

**Edited files.** The same refusal applies when a file really changed. While the policy is `primary` (last changed December 10), the bridge makes no pictures itself. Render records are kept for three days; in that time 120 files with pictures were edited and none was rendered again. For nine files edited on December 23 the stored picture's own date was checked: all nine pictures date from November or early December. 714 live files have been saved since the evening of December 10.

**The address never changes.** The Windows agent stores pictures as `thumbnails/<asset id>.jpg` with a one-year "never changes" cache instruction. A re-render writes the same address, so a browser that saw the old picture keeps it, and the database trigger that refreshes picture search (`dam.assets_enqueue_image_embed_trg_fn`) does not fire. That trigger, the bridge's name check (`THUMBNAIL_NAME`, `check-changed-preflight.ts:114`) and `isAllowedThumbnailUrl` all already accept an address ending in `?...`.

## 7. Approaches considered and rejected

- Having the bridge send `hires_backfill_eligible: false` in `primary` mode. One line, and it stops the loop, but the large pictures used for AI tagging would never be made and edited files would stay out of date. Keep it as the emergency stop.
- Removing the refusal entirely: the date-touch loop it prevents would come back.
- Setting the policy back to `shared` or `fallback_only`: it moves rendering onto the file server and hides the fault.
- Rendering the whole backlog at once: about 160,000 jobs would sit in front of new artwork for days, because the oldest job is served first.
- A new "reason" column on the render queue: a shared database change that the existing columns make unnecessary.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- One shared rule answers "does this file still need a render?". The selector and the queue both call it, so they can never disagree again.
- A file whose date moved but whose content did not is not rendered again.
- The bridge stays the only place that asks for file renders during scans (issue 1094).
- The allowance starts at 3 files per request, not 10. That is about 1,000 files a scan, roughly 35 minutes of rendering, so new artwork is not held long behind the backlog.
- The large-picture feature is kept, not switched off.

**Open, for the implementer to decide:**

- Whether to raise the allowance after a week of watching the queue. Raise it only while new artwork is still rendered promptly.
- The exact text of the version suffix. It must depend only on the file's content or saved date, so the same content always gives the same address.

## 9. The plan

Steps 1 to 3 may be one or two pull requests; steps 1 and 2 alone stop the loop. Only one session at a time may edit `agent-api/index.ts`; agree turns with the sessions on [issue 2207](https://github.com/u2giants/popdam3/issues/2207), [issue 2210](https://github.com/u2giants/popdam3/issues/2210), [issue 2054](https://github.com/u2giants/popdam3/issues/2054) and [issue 2057](https://github.com/u2giants/popdam3/issues/2057). Step 5 needs a bridge release and can share it with [issue 2200](https://github.com/u2giants/popdam3/issues/2200). Re-read the later steps before starting each one.

### Step 1. Record both faults in tests

- **Where:** a new `supabase/functions/_shared/agent-api-render-need.test.ts`, built like `agent-api-db-failures.test.ts`, which drives the real router with a stand-in database; and `tests/hires-backfill.test.mjs`
- **Change:** Add these cases: (a) picture, no large picture, unknown size: the render is queued; (b) picture and large picture: refused; (c) picture known to be under 800 pixels: refused; (d) a file completed by a render is not selected by the next check; (e) content changed by an ingest, then a render request: queued, even when a large picture existed; (f) date changed, content the same, large picture present: refused.
- **Behavior when done:** Cases a and e fail on today's code; the others pass.
- **Depends on:** nothing
- **You'll know it worked when:** the test run shows exactly a and e failing on unchanged code
- **Who:** `lead-only` — these cases define the rule every later step follows

### Step 2. Use one rule in both places

- **Where:** `_shared/hires-backfill.ts`; `handleQueueRender` (`agent-api/index.ts:1979`)
- **Change:** Move the selector's conditions into an exported function, for example `needsHiresRender(asset)`, and call it from the selector. In `handleQueueRender`, also load `hires_url`, `width`, `height`, `quick_hash` and `thumbnail_error`, and refuse a file that has a picture only when the function says no render is needed. Change the allowance from 10 to 3.
- **Behavior when done:** Backfill files are rendered once and drop out of the selection. Date-touched files that already have a large picture are still refused.
- **Depends on:** step 1
- **You'll know it worked when:** cases a, b, c, d and f pass
- **Who:** `lead-only` — a wrong rule restarts one of two endless loops

### Step 3. Mark the picture out of date when content changes

- **Where:** `handleIngest`, the existing-file path (about `agent-api/index.ts:1408-1480`); `handleCompleteRender`, `saveThumbnail` (`:2186`)
- **Change:** On ingest, when the stored `quick_hash` is not empty and the new one differs (same hash version), or both full hashes exist and differ, and the bridge sent no new picture, set `hires_url` to null and `width` and `height` to 0 in the same update. The rule from step 2 then lets the render through. The old small picture stays visible until the new one arrives. On completion, when the file's `modified_at` is later than its `created_at`, save the picture addresses with a version suffix made from `modified_at`. Leave other addresses exactly as they are, so the backfill does not send 160,000 unchanged pictures through picture search again.
- **Behavior when done:** Saving a file leads to one new render, a new address, a refreshed picture in every browser and a refreshed picture-search entry.
- **Depends on:** step 2
- **You'll know it worked when:** case e passes, and new cases pass: the same content gives the same address twice; a never-edited file keeps its plain address; an edit that arrives while a render is running still ends with a render of the newest content
- **Who:** `lead-only` — it decides when staff see a different picture

### Step 4. Prove it live, then refresh the pictures already out of date

- **Where:** scan history, `render_queue`, and the stored pictures
- **Change:** After deployment watch two scans. Record files updated, render jobs created and completed, the oldest waiting job, and live files with a large picture. Then list live files where `modified_at` is later than `created_at` and the stored picture's own date (a header request to its address) is older than `modified_at`. Save those rows' old values to a private file so they can be restored. Then set `hires_url` to null and width and height to 0 on them, 200 at a time. The next scans refresh them. Put counts, never file names, in the issue.
- **Behavior when done:** The count of large pictures rises by about 1,000 a scan and no file is picked twice.
- **Depends on:** step 3
- **You'll know it worked when:** this issue shows two scans with no file repeated, a falling backlog, and ten refreshed files checked by eye
- **Who:** `lead-only` — it changes live rows and judges live results

### Step 5. Skip the full read for unchanged files

- **Where:** `contentHashForIngest` (`apps/bridge-agent/src/content-sha256.ts`), called by `processFile`; `handleCheckChanged` in `agent-api/index.ts`; the version in `apps/bridge-agent/package.json`
- **Change:** The change check marks a file it picks only for a missing picture with `has_content_hash` in `existing_thumbnails`, when its record already has a full hash. The bridge skips `computeContentSha256` and leaves `content_sha256` out of the ingest message only when it gets that mark, the quick hash still matches the record and Windows does the render. The server treats an absent field as "leave as stored". Every other file is read as before.
- **Corrected December 25, 2026:** the first version skipped every unchanged file. 91,688 of 167,282 live files had no full hash, and being read for a picture is the only thing that fills it (issue 1198). They would have stayed without the proof used for a file moved to another volume.
- **Behavior when done:** The bridge no longer reads whole files only to compute a hash the record already has.
- **Depends on:** step 4. The server part and the bridge part can go live in either order.
- **You'll know it worked when:** bridge tests show no full read for an unchanged file with a stored full hash, and one read for a file without one, a changed file and an unmarked file; after release, the number of live files without a full hash keeps falling and scan time falls
- **Who:** `lead-only` — a missed hash on a changed file weakens the proof used for moved files (issue 1198)

### Adversarial cases

| Input | Hostile or odd case | Test |
|---|---|---|
| Render request from the bridge | a file with a finished large picture is asked for again | case b |
| File date from the file server | date touched, content unchanged | case f |
| Hash from the bridge | missing, or made by a newer hash version | new case in step 3: the picture is not marked out of date |
| Render result | a failed render of a file that already has a picture | new case in step 3: the picture address is kept and the file is not selected forever |
| Large picture address | absent because the source is small | case c, and the completed-file case d |

## 10. Tests required

- The cases named in steps 1, 3 and 5 and in the table above.
- These must pass without being edited: `dam-render-completion.test.ts`, `agent-api-db-failures.test.ts`, `retire-missing-handler.test.ts`, and the bridge's change-check and render-request tests.
- Bridge: `npm test --prefix apps/bridge-agent`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- After repeated failures `handleCompleteRender` (about line 2247) sets `thumbnail_error` to `no_preview_or_render_failed` even when the file has a good picture. For backfill files that is what stops endless retries. Keep it, and check that every screen still shows the picture when both fields are filled.
- Unknown size is stored as 0 on about 163,900 files. Treat 0 and empty the same.
- Render records are deleted after three days, so collect proof promptly.
- `docs/plans/issue-1280-hires-backfill-selection.md` still says open. Mark it replaced by this plan when step 2 lands.
- Use a fresh worktree, a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Declare the task class with `ai-task-gates` before editing. Load the `shared-db-change` skill before any database structure work; structure changes go through `popcre/shared-db`, never a migration in this repository and never an edit under `shared-db/`.
- Merging deploys: `supabase/functions/**` deploys the edge functions, `apps/worker/**` the worker, `apps/windows-agent/**` a new Windows agent, and web changes publish the web app. The bridge agent ships only with a version bump and an update on the file server. Merge one step at a time so a problem has one cause.
- Production is read-only except through the normal deployment and the live steps named above. No silent failures, no hard-coded values, no workaround that removes a working feature.
- Only checks that stop production-data damage or secret leaks may block a merge (owner ruling, October 30, 2026). Any other new check is advisory.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or file-server paths.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run lint`, `npm run typecheck`, `npm test`. The root suite also needs `npm ci --prefix apps/windows-agent`, the `packages/path-filters` build, and `npm ci` plus `npm run pretest` in `apps/bridge-agent`; copy the exact order from `.github/workflows/ci.yml`.
- Production figures: read-only questions through the Supabase connection, project `qsllyeztdwjgirsysgai`. The statistics view `pg_stat_statements` was last reset on December 14, 2026 at 5:42 PM EST; compare per day, not totals.
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value.

## 13. Definition of done, risks and open questions

**Done when:**

- [ ] Two scans in a row select no file twice, and "updated" counts match real changes plus the backfill allowance.
- [ ] Files edited after release show a new picture after the next scan.
- [ ] Pictures already out of date are refreshed and the number is recorded.
- [ ] The longest wait for new artwork during the backfill is recorded and acceptable.
- [ ] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** Rendering adds load on the Windows machine and storage for up to 160,000 large pictures. Measure the first thousand and record the projection.

**Rollback:** Revert the pull request of the step that failed. To stop the backfill at once, set the allowance to 0; edited files still refresh.

**Open questions:** How many files edited before December 10 also have old pictures. Step 4 counts them; 5,963 live files were saved again after PopDAM first saw them.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2197 (Stop every scan re-reading the same 3,350 files, and give edited files a new picture).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 3, 4, 5. No step goes to a helper.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names the place, the change and a gate for every step and says what must land first, and section 12 covers access.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and marks what was estimated or not checked, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
