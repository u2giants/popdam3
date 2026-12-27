---
summary: "Issue 2200 plan, performance review rank 4 of 17. Stop proving the same 9,100 missing files again on every scan. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2200, or changing how files missing from the file server are handled
---

# Plan: Stop proving the same 9,100 missing files again on every scan (issue 2200)

Issue: https://github.com/u2giants/popdam3/issues/2200

Handoff: [HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md](../../HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md) · Review report: [audit-2026-12-24-performance.md](../audit-2026-12-24-performance.md)

Impact rank: **4 of 17** in the performance review. Severity: **Medium**. Each scan spends about ten minutes, and each day tens of thousands of lookups, confirming what is already recorded.

Written December 24, 2026 by Claude from the December 24, 2026 performance review. Plan only; nothing has been changed. Code references are to `main` at `7be17764f`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Record the repeated work in tests | ✅ done | lead-only | [2244](https://github.com/u2giants/popdam3/pull/2244): on unchanged code the 14 existing tests passed and the repeated-work cases failed (1,003 records sent instead of 3) |
| 2 | Use the mark the bridge already has | ✅ done | lead-only | [2244](https://github.com/u2giants/popdam3/pull/2244): `missing-file-reconciliation.ts`, all 20 cases pass |
| 3 | Check marked files once a day | ✅ done | helper-ok | [2244](https://github.com/u2giants/popdam3/pull/2244): `missing-recheck-state.ts`, 11 cases pass; bridge 1.17.21 |
| 4 | Prove it live | ✅ done | lead-only | One day: 375 requests on December 25, 2026 against 3,660 the day before. Test file, December 26: removed, marked by the next scan (11:43 AM EST, bridge 1.17.22), put back, cleared by the next scan (3:08 PM EST, bridge 1.17.23) |

- [x] live proof

## 1. The goal

A file already marked "no longer on the file server" is checked again once a day, not on every scan. A file that disappears today is still handled by the next scan. No record is ever hidden without proof.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`), which scans the files; Windows render agents (`apps/windows-agent/`), which make pictures of them; a desktop helper (`apps/popdam-helper/`); and two Python embedding services. Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a performance review of this repository, with a plan filed for each finding. The review read the code and compared it with ten days of production database statistics and one day of server logs, read-only. The server's logs showed the same 366 requests in every scan, all answering that nothing had changed.

## 4. Scope

**In:**

- `apps/bridge-agent/src/missing-file-reconciliation.ts` and the code that calls it in `apps/bridge-agent/src/index.ts`.
- The server side, `supabase/functions/_shared/retire-missing-handler.ts`, only if a test shows it needs a change.

**NOT in this plan:**

- The rule for when a record may be hidden (owner ruling, November 19, 2026).
- Files picked for a picture on every scan ([issue 2197](https://github.com/u2giants/popdam3/issues/2197)).
- Deleting or cleaning up the 9,138 marked records.

## 5. Current state of the code

- At the end of a scan `reconcileCatalogWithDisk` lists every live record, compares it with the files seen, and collects the ones truly absent from disk into `missing`.
- The list from the server includes `file_missing_at`. The code uses it only to clear the mark when a file is back (line 125). It is dropped when a file is added to `missing`.
- All of `missing` is sent in batches of 25 (lines 172-177). The server looks for a surviving copy for each record (`retire-missing-handler.ts`, about line 101), with up to three lookups each (`surviving-copy.ts:25-65`).
- In bridge 1.17.20 each batch also carries `scanMissingIds`, the ids of every missing record (line 173), so that two files lost in one scan never prove each other's move (issues 1215 and 2092). Version 1.17.20 is in the repository; on December 24 the file server still ran 1.17.19.
- `surviving-copy.ts:46` already leaves marked records out when it looks for proof.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

Measured in production:

| Fact | Value |
|---|---|
| Live records already marked missing | 9,138 of 167,279 |
| Newly marked per day | about 11 |
| Requests per scan for this | 366, taking 8.6 to 12.5 minutes |
| Lookups per day | 70,000 to 100,000 |
| Updates per day that changed nothing | about 9,000 to 11,000 |

The database answers each one quickly. The cost is the number of round trips, about 197 ms each.

When 1.17.20 is installed it gets worse: about 356 KB of ids in each of 366 requests, or about 130 MB a scan and 1.3 GB a day. This is arithmetic, not a measurement.

The cause is that the bridge is told a record is already marked and does not use it.

## 7. Approaches considered and rejected

- Never checking marked records again: a copy found later would never be linked, and the old record would stay beside it for good.
- Leaving `scanMissingIds` out altogether: it is the guard that stops two lost files from proving each other.
- Bigger batches: fewer requests but the same lookups, and retiring many records at once has hit the database time limit before.
- Hiding the 9,138 records: the owner ruled that a file deleted with no copy keeps its record.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Newly missing files are handled on every scan, exactly as today.
- Already marked files are checked again on the first complete scan of each day (New York time).
- `scanMissingIds` lists only records not already marked. This is safe because marked records are never accepted as proof.
- The "too many missing" safety limit still counts every missing record, marked or not.

**Open, for the implementer to decide:**

- Where the bridge remembers the date of the last full check. Suggested: beside any other small state it keeps in its data folder. If the date is lost it runs one extra full check, which does no harm.

## 9. The plan

One pull request and one bridge release. Do it before 1.17.20 is installed on the file server if possible, and share the release with step 5 of [issue 2197](https://github.com/u2giants/popdam3/issues/2197). Re-read the later steps before starting each one.

### Step 1. Record the repeated work in tests

- **Where:** `apps/bridge-agent/src/missing-file-reconciliation.test.ts`
- **Change:** Add: 1,000 marked records and 3 newly missing gives one request with 3 records and no more than 3 ids; the daily check sends all 1,003 but only 3 ids in `scanMissingIds`; the safety limit still refuses when marked plus new exceed it; a marked file that is back is still cleared. One existing test expects the full id list; change it to the new rule and say so in the pull request.
- **Behavior when done:** The first two cases fail on today's code.
- **Depends on:** nothing
- **You'll know it worked when:** the run shows those two failing on unchanged code
- **Who:** `lead-only` — these cases protect the rule about never hiding a file without proof

### Step 2. Use the mark the bridge already has

- **Where:** `missing-file-reconciliation.ts:110-180`
- **Change:** Carry `file_missing_at` into each `missing` entry. Count all entries for the safety limit. Always send the unmarked ones; send the marked ones only when the caller passes `recheckMarked: true`. Build `scanMissingIds` from the unmarked ones, whenever more than one batch is sent.
- **Behavior when done:** A normal scan sends a handful of records.
- **Depends on:** step 1
- **You'll know it worked when:** all cases from step 1 pass and the rest of the file's tests are unchanged
- **Who:** `lead-only` — it decides which records may be hidden

### Step 3. Check marked files once a day

- **Where:** the call to `reconcileCatalogWithDisk` in `apps/bridge-agent/src/index.ts`; the version in `apps/bridge-agent/package.json`
- **Change:** Pass `recheckMarked: true` when no full check has finished today in New York time. Save the date only after the run ends without a refusal or an error. Log how many marked records were skipped or checked.
- **Behavior when done:** One long pass a day, short ones otherwise.
- **Depends on:** step 2
- **You'll know it worked when:** tests pass: the first scan of the day checks all; the second does not; a refused run does not count; a missing date causes a check
- **Who:** `helper-ok` — rule, file and cases are given
- **Stop and ask the lead if:** there is no existing place for small saved state in the bridge

### Step 4. Prove it live

- **Where:** server logs, scan history, and the file table
- **Change:** After the bridge update, record for one day: requests per scan, minutes per scan for this phase, and records newly marked, retired and cleared. Compare with section 6. With one test file made for this purpose, confirm that removing it marks the record and putting it back clears the mark.
- **Behavior when done:** One pass of about 366 requests a day instead of 8 to 10.
- **Depends on:** step 3
- **You'll know it worked when:** the figures and the test file's two states are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| Input | Hostile or odd case | Test |
|---|---|---|
| Record list from the server | `file_missing_at` absent (older server) | new case in step 2: treated as not marked, so sent as today |
| Disk state | a whole folder disappears | step 1 safety-limit case: counts all and refuses |
| Two files with the same content lost in one scan | each could prove the other | new case in step 2: both ids are in `scanMissingIds`, neither is hidden |
| A marked file and a newly lost file with the same content | the marked one offered as proof | new case in `retire-missing-handler.test.ts`: marked records are left out |

## 10. Tests required

- The cases in steps 1 and 3 and the table above.
- These must stay green: `retire-missing-handler.test.ts`, `retire-missing-chunks.test.ts`, `move-candidates.test.ts`.
- Bridge: `npm test --prefix apps/bridge-agent`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Mounting problems look like thousands of missing files. The checks that every scan folder can be read run before and after; keep both.
- A bridge change reaches the file server only after a version bump and an update there.
- Agents and server update separately. The server must keep accepting `scan_missing_ids` in its present form.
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

- [x] Scans after the first of the day send only newly missing records.
- [x] A new loss, a return and a later-found copy are each still handled. (Loss and return: proven live. Later-found copy: covered by tests only, not seen live.)
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A copy that appears later is linked up to a day later than now.

**Rollback:** Release the previous bridge behaviour under a new version number. The server is unchanged.

**Open questions:** None that block the work.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2200 (Stop proving the same 9,100 missing files again on every scan).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 4. Hand these to your helper, in this order, once their dependencies are met: 3.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names the place, the change and a gate for every step and says what must land first, and section 12 covers access.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and marks what was estimated or not checked, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
