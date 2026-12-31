---
summary: "Issue 2748 plan: a Superseded label on design files that a newer file has replaced. Rule, table, daily check, screens, undo. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2748, or changing how PopDAM labels files as Discontinued or Superseded
---

# Plan: "Superseded" label on replaced design files (issue 2748)

Issue: https://github.com/u2giants/popdam3/issues/2748

Business rule: [Superseded design files](https://github.com/popcre/shared-db/blob/main/docs/business-rules/digital-assets-and-file-integrity.md#superseded-design-files) in `popcre/shared-db`. That page is the authority; this plan says how to build it.

Written December 30, 2026 by Claude. Code references are to `main` at `c0e45811a`. Line numbers drift, so find the named function first.

## STATUS

**Live since December 30, 2026, in variant B.** Every step is done. The text below is the plan as it was written; how the label works now is in [Bulk jobs](../BULK_JOBS.md#superseded-labels).

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 0 | Confirm Albert's go-ahead and his choice, A or B | ✅ done | lead-only | Albert started the build himself. His choice, 2:03 PM EST: "Q213: B", recorded in [shared-db PR 8710](https://github.com/popcre/shared-db/pull/8710) |
| 1 | Table and four functions in the shared database | ✅ done | lead-only | [shared-db PR 8698](https://github.com/popcre/shared-db/pull/8698), migration `20261230184649` |
| 2 | Rule module and its tests | ✅ done | helper-ok | [PR 2763](https://github.com/u2giants/popdam3/pull/2763) |
| 3 | Prove the rule against the private expected list | ✅ done | lead-only | 4,673 expected, 4,673 found, 0 differences: [counts](https://github.com/u2giants/popdam3/issues/2748#issuecomment-8231811082) |
| 4 | Daily check in the worker | ✅ done | lead-only | [PR 2763](https://github.com/u2giants/popdam3/pull/2763) |
| 5 | Labels, reason and correction on three screens | ✅ done | helper-ok | [PR 2767](https://github.com/u2giants/popdam3/pull/2767) |
| 6 | First live run, with the label still hidden | ✅ done | lead-only | 4,678 stored, 4,678 computed again, 0 differences: [first live run](https://github.com/u2giants/popdam3/issues/2748#issuecomment-8233838133) |
| 7 | Switch on, check each screen, prove correction and undo | ✅ done | lead-only | All five live checks pass: [results and timings](https://github.com/u2giants/popdam3/issues/2748#issuecomment-8234152397) |
| 8 | Guides, issue and handoff closed | ✅ done | helper-ok | [Bulk jobs](../BULK_JOBS.md#superseded-labels), [schema](../SCHEMA.md#27b-damasset_superseded-2748-owned-by-popcreshared-db), [setting](../configuration.md), and the rule page in [shared-db PR 8731](https://github.com/popcre/shared-db/pull/8731) |

Built differently from the plan:

- When the safety stop refuses a run, the check looks again after a day, not every 15 minutes.
- Reading ends at an empty page, not at a short one, because the database may return fewer rows than asked for.

- [x] live proof

---

# Part 1. Why

## 1. The goal

A person looking at a design file in PopDAM can see at once that a newer version has replaced it, and can open the newer one. Today PopDAM shows both files as equals, so staff can work from, or send out, an old file.

**If a step conflicts with this goal, the goal wins: stop and flag it.** A wrong label is worse than a missing one, because staff would skip a file that is still good. When in doubt, no label.

## 2. What this application is

PopDAM (https://dam.designflow.app) is POP Creations' internal library of product artwork. Staff search, tag, open and check out design files that live on an office file server. PopSG, its style-guide side, shares the code and is not touched here.

- Repository `u2giants/popdam3`, branch `main`. Website: React and Vite in `src/`, served through Coolify. Long jobs: a Node worker in `apps/worker/`, on Railway. Server functions: `supabase/functions/`.
- Database: one Supabase Postgres shared by several POP applications. Its structure is owned by the repository `popcre/shared-db`; the folder `shared-db/` here is a read-only copy.
- Each file PopDAM knows is one row in `public.assets`. A **Style Group** is the set of files of one product. A **style number** is POP's product code, 11 or 12 letters and digits, usually at the start of a file name.

## 3. What triggered this work

PopDAM used to show "Current version" and "Superseded" without knowing either. On December 25, 2026 Albert Hazan had both removed and "Discontinued" shown instead ([issue 2109](https://github.com/u2giants/popdam3/issues/2109)). The same day he explained how staff mark a newer file, and asked for all the terms in use. A folder of 456,968 files was read to find them. On December 30, 2026 he answered question 136 with choice A: the older file gets the label, and so does a file in an OLD-type folder.

## 4. Scope

**In:** the label, its reason, a link to the newer file, a correction by a person, a daily check, an off switch.

**NOT in this plan:**

- Moving, renaming, hiding or deleting any file.
- Search order, filters, covers, tags, exports, or a "hide superseded" filter.
- A "Current version" label. The owner had it removed.
- png and jpg pictures, PopSG files, and types PopDAM does not hold (tif, psb, indd, eps).
- The Library's picture grid. "Discontinued" is not shown there either.
- The meaning of "Discontinued", which is about the product. One file can show both labels.

---

# Part 2. What we already know

## 5. Current state of the code

Nothing of this feature exists: no table, no function, no job, no screen. Existing parts to build on:

- **"Discontinued" is shown in exactly three places**, each a check on `asset.workflow_status === "discontinued"`: the file panel (`src/components/library/AssetDetailPanel.tsx`, title block, near line 446), the Library list (`src/components/library/AssetListView.tsx`, near line 141) and a Style Group's file list (`src/components/library/style-group-detail/FilesTab.tsx`, near line 89).
- **`src/components/library/discontinuedLabel.test.tsx` asserts that "Superseded" never appears.** Its helper `expectOneDiscontinuedLabel` must change in step 5, on purpose.
- **A once-a-day background check already exists**: `maybeFollowColdLion` in `apps/worker/src/handlers/late-licensing.ts`, built from `backgroundCheck` and `followMayRun`, and called from `runMaintenance` in `apps/worker/src/operation-schedule.ts`. It never blocks the job loop, and gives way to file scans, to running jobs and to the night (midnight to 5 AM in New York).
- **Access today** (read from production, December 30, 2026): every signed-in user can read `assets`; only administrators can change a row. There are 3 administrators and 39 other users.

## 6. Key findings

**Measured on PopDAM's own files** (read-only, December 30, 2026, about noon EST; 123,511 ai, psd and pdf files that are neither deleted nor missing):

| | Choice A | Choice B |
|---|---|---|
| By file name | 1,077 | 1,077 |
| By folder | 3,734 | 3,596 |
| **Total** | **4,811** | **4,673** |

- **The rule agrees with the December 25 list.** That list holds 1,668 files by name, of which PopDAM holds 1,070. The rule labels 1,055. For the other 15, the newer file is not in PopDAM. It labels 22 files that are not on the list: 10 that end in "old" and 12 replaced by a "round 2" file. Both terms are in the ruling; the first script left them out.
- **Names and dates can disagree.** In 49 pairs the marked file is older than the plain one, because staff kept saving the plain file. Nobody in such a pair gets the label from it.
- **138 files in OLD-type folders are newer than every file of the same name outside.** This is the whole difference between choices A and B. In 49 of the 138 the name has no style number, so the file outside may be unrelated.
- **Only 1,272 of the folder files can be linked to a newer file.** The rest say only that they are in an OLD folder.
- **Changing `public.assets` is expensive.** The table has 26 triggers. An update can refresh search text, group counts and default flags, and some start new embedding or rendering work. So the label must not be a column there.
- **The website cannot reach the `dam` schema.** The API exposes `public, graphql_public, api, crm, pim, core, app`. A table in `dam` is reached through functions in `public`, as the existing `dam` tables are.
- **Two limits:** a signed-in user's database call ends after 8 seconds, and a read returns at most 1,000 rows. A result cut at 1,000 looks complete, so page by id.

**Private evidence**, in the owner's Dropbox folder `ai/popdam3-superseded-file-names-2026-12-25`. It holds real file names. Never copy any of it into GitHub, an issue or a log:

| File | What it is |
|---|---|
| `superseded_reference.py` | The rule as one runnable script, the source for step 2 |
| `popdam_files_2026-12-30.csv.gz` | The file list it ran on |
| `expected_2026-12-30.csv` | The result: file id, reason, newer file id, choice A, choice B |
| `would_label.csv`, `compare.py` | The December 25 list, and the comparison with it |

## 7. Approaches rejected, and why

| Rejected | Why |
|---|---|
| A new column on `public.assets` | 26 triggers fire on an update; thousands of label writes could start needless search and tagging work |
| A new `workflow_status` value | That field comes from the folder and means a stage; it would overwrite "Discontinued" and be reset by the next scan |
| Working it out in the browser | A page holds some of the files, not all the files beside each one |
| Working it out in one database query | More than 20 ordered name patterns are hard to test in SQL, and 8 seconds is short for 123,000 rows |
| Working it out when a file arrives | A new file changes the label of older ones, and a rename or a date change does too. A daily full comparison cannot miss a case |
| A job in the operations queue (`operation-policy.js`) | It would need a lane, conflicts, cursors and a button. The daily background check is smaller |
| The first script's folder test | It also took folders named unused, rejected, discontinued and backup. The ruling names four kinds. The wider test labels 1,345 more files |
| Counting "copy", a bare 2, "wip" or "approved" | The ruling excludes them: they do not reliably mean newer |

## 8. Decisions

**Locked** (owner, December 25 and 30, 2026):

- The older file gets the label. So does a design file in a folder named OLD, archive, previous or "do not use".
- (1) and (2) count only on a design file that is newer and of a different size.
- A date in the file system must agree with the name.
- Nothing is built until Albert starts the build himself, in a separate session.

**Locked** (engineering, December 30, 2026): a separate table in `dam`; a full comparison once a day; a person's correction always wins and is never overwritten; the label starts hidden.

**Open, for the owner to decide:** do the 138 files in OLD-type folders that are newer than every same-named file outside get the label?

- **Variant A:** yes. The folder alone decides, as his answer to question 136 reads. 4,811 files get the label.
- **Variant B:** no. Someone may have put the newest file in the wrong folder, so the date decides. 4,673 files get the label.

Recommendation: B, because a wrong label is worse than a missing one (section 1). The steps are written for A. Text marked **[Variant B]** replaces it if he picks B.

**Default, unless Albert says otherwise:** only administrators can correct a label, because only they can change a file's details today.

**Open for the implementer:** exact wording and placement of the reason line, component names, and how the check splits its pages.

---

# Part 3. How to build it

## 9. The steps

Steps 1 and 2 can run at the same time. Step 3 needs 2. Step 4 needs 1 and 3. Step 5 needs 1. Steps 6 to 8 come in order. **Cut point:** after step 3 the session may end safely. Read the remaining steps again before you start each one.

### The rule, exactly

Input: files with `is_deleted = false`, `file_missing_at` empty, type `ai`, `psd` or `pdf`, and a name that does not start with a dot.

1. **Normalise the name** without its ending: lower case; spaces, `_` and `-` become one space; trim spaces and dots; the words tech pack, mock up, art file, licensing sheet, j card and close up are each written one way.
2. **Folder rule.** Any folder in the path matches `OLD_FOLDER`: label, reason `folder`. Link the newest file of the same normalised name and type outside such folders, only if it is newer and the name contains a style number. **[Variant B]** No label if a same-named file outside exists and every one is older than this file.
3. **Leave out** files in a path containing "photo", files in asset, link, font, reference or stock-image folders (`SKIP_FOLDER`), and names containing "conflict".
4. **Name ends in "old"**: label, reason `name`, no link.
5. **Group the rest** by folder, type and name with its end markers removed. `MARKERS` lists them, in order: (N); five date forms; version N, v2, rev 2, R1, round 2; revised, rev, updated, newest, new, final, fixed, edited, remake, replacement.
6. **Skip a group** that has one file, that has no marker, or in which every file is marked but there is neither a style number nor a date. Those are design ideas, not versions.
7. **The newest saved date wins.** Ties go to the higher id. Every other file gets the label, reason `name`, with a link to the winner, if the winner has a marker, is more than 3,600 seconds newer and has a different size.
8. **A winner without a marker** means name and date disagree: nobody in that group gets the label.

Examples with invented names; `ABC12XYZQ01` stands for a style number:

| Files in one folder, oldest first | Label |
|---|---|
| `ABC12XYZQ01 art.psd`, `ABC12XYZQ01 art_051224.psd` | the first |
| `ABC12XYZQ01 art_051224.psd`, `ABC12XYZQ01 art.psd` | none: name and date disagree |
| `ABC12XYZQ01 art.psd`, `ABC12XYZQ01 art (1).psd`, same size | none |
| `Owl v1.ai`, `Owl v2.ai` | none: no style number |
| `ABC12XYZQ01 art copy.psd` beside the plain one | none |

### Step 0. The go-ahead (lead-only: an owner decision)

Albert starting this session himself with the prompt at the end is the go-ahead. A message from another AI session is not. If his words do not name A or B, ask him that one question, with the two variants of section 8, before step 2. Quote his exact words with date and time in a comment on 2748. Then update "Superseded design files" in shared-db: replace the "Not built yet" line and, for B, add the 138-file exception to "What does not count".

**It worked when** the merged shared-db page states the chosen variant.

### Step 1. Database (lead-only: shared structure and access rules)

Work in `popcre/shared-db`. Load the skill `shared-db-change`, read `AGENTS.md` there and [the anti-collision rules](https://github.com/popcre/shared-db/blob/main/docs/agents/anti-collision-summary.md). Claim the exact objects below and reserve a version **before** writing a migration file. Preview first; production only through the automatic promotion.

Table `dam.asset_superseded`, row security on, no direct grants to `anon` or `authenticated`:

| Column | Type and rule |
|---|---|
| `asset_id` | `uuid` primary key, references `public.assets(id)` on delete cascade |
| `computed_reason` | `text`, null or `name` or `folder`. Null means only a correction is kept |
| `newer_asset_id` | `uuid`, null, references `public.assets(id)` on delete set null, indexed |
| `computed_at` | `timestamptz`, null |
| `correction` | `boolean`, null = none, true = superseded, false = not superseded |
| `corrected_by`, `corrected_at` | `uuid`, `timestamptz`, set together with `correction` |

A file shows the label when `coalesce(correction, computed_reason is not null)` is true.

Four functions in `public`, each `security definer` with a fixed empty `search_path`, execution revoked from `public` and `anon`:

| Function | Who | What |
|---|---|---|
| `get_superseded_labels(p_asset_ids uuid[])` | signed-in users | At most 1,000 ids. Returns `asset_id, superseded, reason, newer_asset_id, corrected` for files that have a row and are not deleted. Returns nothing while the setting `SUPERSEDED_LABEL_ENABLED` in `admin_config` is not exactly `true` |
| `set_superseded_correction(p_asset_id uuid, p_superseded boolean)` | administrators, checked inside with `public.has_role(auth.uid(), 'admin')` | Saves the correction and who made it. Null removes it; a row with neither a reason nor a correction is deleted |
| `list_computed_superseded(p_after uuid, p_limit integer)` | service role only | Computed rows in id order, for the daily comparison |
| `apply_superseded_changes(p_set jsonb, p_clear uuid[])` | service role only | At most 500 changes. Writes only the three computed columns, never a correction. Ignores ids that no longer exist. Returns the counts |

Add contract tests in that repository's `supabase/tests`: a signed-in user reads through the function and is refused on the table; a non-administrator is refused a correction; `apply_superseded_changes` leaves a correction as it was; clearing a corrected row keeps the correction; the setting absent, false and true; a deleted file takes its row along; a deleted newer file only empties the link.

**It worked when** those tests pass, the migration is live in production by its own workflow, and an administrator and an ordinary test user each get the expected answer from production. Test logins are in 1Password (section 12). Then run "Deploy Supabase", which writes `src/integrations/supabase/types.ts`, and `npm run types:refresh` in `apps/worker`.

### Step 2. Rule module (helper-ok: a port of a finished script, checked by step 3)

New `apps/worker/src/superseded-rule.ts`: a pure function `findSuperseded(files)` that returns a map from file id to `{ reason, newerAssetId }`. No database, no clock, no settings. Port `superseded_reference.py` line by line and keep the order of `MARKERS`. Traps in the port: JavaScript dates are in milliseconds; use `new RegExp("(?:…)$")` without the `g` flag; `strip(" .")` removes both characters from both ends; a file name may contain several dots, and only the last part is its ending.

Tests in `apps/worker/src/superseded-rule.test.ts`, invented names only: the five examples above, and every row of the adversarial table that names this file.

**It worked when** `npm test --prefix apps/worker` passes. **Stop and ask the lead when** a pattern behaves differently in JavaScript, or a test and the script disagree. Do not change a pattern to make a test pass.

### Step 3. Proof against the private list (lead-only: it handles private names)

In a scratch folder outside the repository, unpack `popdam_files_2026-12-30.csv.gz`, run `findSuperseded` over it and compare id, reason and newer file id with `expected_2026-12-30.csv`, using column `choice_a` or, **[Variant B]**, `choice_b`.

**It worked when** there are zero differences: 4,811 files for A, 4,673 for B. Post only the counts on 2748. Delete the scratch copy.

### Step 4. Daily check (lead-only: it decides what production shows)

New `apps/worker/src/handlers/superseded-labels.ts`, exported as `maybeRefreshSupersededLabels` and called at the end of `runMaintenance`. Copy the shape of `followWhenDue` and `backgroundCheck`: look every 15 minutes, finish one full comparison a day, start only when `followMayRun` allows.

1. Read the files through `db.from("assets")`, ordered by id, 1,000 at a time, `id > last`. Select only id, file type, filename, path, size, modified date. Ask `followMayRun` before each page. If it says no, drop the run and begin again at the next check; the read is short.
2. **Any failed page ends the run and writes nothing.** A partial list would remove good labels.
3. Run `findSuperseded`, read the stored rows with `list_computed_superseded`, and send only the differences, 500 at a time.
4. **Safety stop:** if more than 1,000 rows are stored and the run would clear more than half of them, write nothing and log an error with the counts. It protects against an empty or half-moved catalog.
5. Log one line: files read, labelled by name, labelled by folder, set, cleared, seconds. Never a file name or path.

A repeated or interrupted run is harmless, because every write is a difference. A restart of the worker starts the daily comparison again, which then finds nothing to write. The check runs whether the label is on or off, so the data is ready before anyone sees it. It uses no AI and costs nothing.

Tests in `superseded-labels.test.ts` with fake reads and writes: second run writes nothing; a failed page writes nothing; the safety stop; a file that loses its reason is cleared; a refused time of day does nothing; changes above 500 are split.

**It worked when** the tests, `npm run build --prefix apps/worker` and `node scripts/check-db-columns.mjs` pass.

### Step 5. Screens (helper-ok: follows an existing label in three named files)

- New hook `src/hooks/useSupersededLabels.ts`: takes the ids on screen, calls `get_superseded_labels` in groups of at most 200, returns a map. On an error it returns an empty map and logs a warning, so a file list never breaks because of a label.
- **Three labels**, directly after "Discontinued" and in the same style: the title block of `AssetDetailPanel.tsx`, the row in `AssetListView.tsx`, the row in `FilesTab.tsx`. `AssetListView` and `FilesTab` receive the map from their parent, so that tests need no database.
- **File panel only**, a line under the title: "A newer version exists: *name*" with a link that opens that file; or "This file is in an OLD folder"; or "Marked by a person". Read the newer file's name from `assets` by id. If it is gone, show the line without a link.
- **Administrators only** (`useIsAdmin`): a small button, "Not superseded" on a labelled file and "Mark as superseded" on any other `ai`, `psd` or `pdf` file. On a corrected file it reads "Undo correction". It calls `set_superseded_correction`, shows a message on failure, and refreshes the labels.

Change `discontinuedLabel.test.tsx`: "Current version" must still never appear; "Superseded" appears only on a file in the map. Add `src/components/library/supersededLabel.test.tsx`: label in all three places; both labels together; no button for a non-administrator; the three reason lines; an empty map after an error.

**It worked when** `npm run lint`, `npm run typecheck` and `npm test` pass and the lead has seen all three screens in a local run. **Stop and ask the lead when** a parent component has no single place that knows the ids on screen, or another file has to change its data loading.

### Step 6. First live run, label hidden (lead-only: production proof)

Take a turn on [issue 2053](https://github.com/u2giants/popdam3/issues/2053) (section 11), then merge the worker and the website. The setting does not exist yet, so nobody sees a label. The check starts by itself within 15 minutes when no job or scan runs between 5 AM and midnight EST; do not start or stop a job to hurry it. Compare the stored rows with a fresh run of the rule on that day's catalog.

**It worked when** the log line is there, the stored rows equal the fresh run exactly, the total is within about 5% of 4,811 (A) or 4,673 (B) or the difference is explained, and no search, embedding or tagging work was queued because of it.

### Step 7. Switch on and prove it (lead-only: live judgment)

Set `SUPERSEDED_LABEL_ENABLED` to `true` with the admin function `set-config`, the way the Settings screens do. Then check in the live site, with screenshots kept private because they show real names:

1. One labelled and one unlabelled file in each of the three places, and the link to the newer file.
2. One `folder` file, one `name` file, and one pair whose name and date disagree, which has no label.
3. As an administrator, "Not superseded" on one file; it stays after the next daily check. Then undo it.
4. As an ordinary user: the label is there, the button is not.
5. Setting to `false`: the label is gone after a reload. Setting back to `true`.

To prove point 3 the same day, call `apply_superseded_changes` as the service role with that one file's own computed values and show that the correction is unchanged.

**It worked when** all five are posted on 2748 as plain results without file names.

### Step 8. Close (helper-ok: named documents only)

Update `docs/BULK_JOBS.md` (the daily check), `docs/SCHEMA.md` (the table), `docs/configuration.md` (the setting) and this STATUS table; run `ai-doc-health --repo . --fix-index`. In shared-db, replace the "Not built yet" line if step 0 left it. Delete the handoff file, close 2748, tell the coordinator.

**It worked when** the pull request is merged and 2748 is closed with the proof of step 7. **Stop and ask the lead when** a guide contradicts this plan.

### Adversarial cases

| Input | Hostile case | Test |
|---|---|---|
| File name | A style number ending in digits read as a version or date | `superseded-rule.test.ts`: "a style number is never a marker" |
| File name | Two markers, `art_REV_051224` | `superseded-rule.test.ts`: "removes several markers" |
| File name | Only markers, one letter, empty, or very long | `superseded-rule.test.ts`: "short and marker-only names never throw" |
| File name | Numbered ideas without a style number | `superseded-rule.test.ts`: "design ideas are not versions" |
| File name | Conflict copies of the file sync | `superseded-rule.test.ts`: "sync conflict files are left out" |
| Folder | "Gold", "Golden", "Bold", "Unfolded" contain "old" | `superseded-rule.test.ts`: "old must be a word" |
| Folder | rejected, unused, backup, discontinued | `superseded-rule.test.ts`: "only the four ruled folder kinds" |
| Saved date | Marked file older; equal dates; under an hour apart | `superseded-rule.test.ts`: "dates must agree with the name" |
| Size | Same size as the winner; size 0 or empty | `superseded-rule.test.ts`: "a plain copy is not a version" |
| Folder file newer than the one outside | Choice A or B | `superseded-rule.test.ts`: "newer file in an OLD folder" |
| Catalog read | A page fails, or the list is empty | `superseded-labels.test.ts`: "a failed read writes nothing", "safety stop" |
| Correction request | An ordinary user calls the function directly | shared-db contract test: "correction refused" |
| Label request | More than 1,000 ids, null, or ids of deleted files | shared-db contract test: "label request limits" |
| Computed write | A signed-in user calls a service function | shared-db contract test: "service functions refused" |

Unknown size: treat it as 0, as the script does. Two unknown sizes then count as equal and give no label.

## 10. Tests

New: `superseded-rule.test.ts`, `superseded-labels.test.ts`, `supersededLabel.test.tsx`, and the contract tests in shared-db. Changed: `discontinuedLabel.test.tsx`. Must stay green: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build --prefix apps/worker`, `npm test --prefix apps/worker`, `node scripts/check-db-columns.mjs`, `node scripts/check-dropped-db-errors.mjs`, `node scripts/check-test-runners.mjs`.

## 11. Constraints and gotchas

- **The repository is public.** No real file names, licensed names, item numbers, staff names, server addresses or paths in code, tests, logs, issues or screenshots.
- Database structure only through `popcre/shared-db`, claim first. Never a migration in this repository, never SQL in the dashboard.
- Branch and pull request. **Never `gh pr merge --auto` here**: it merges at once without waiting for the checks. Merge when the checks are green. AI review is advice; do not wait for it.
- **Turns:** issue 2053 is closed, but its comments are where PopDAM chats take turns for the worker, the website and the server functions. Read the newest ones before a merge that deploys, post your turn and the version to go back to, merge one at a time, then give the turn back.
- No worker restart between 12:00 and 2:30 AM EST. A merge that changes `apps/worker` restarts the worker.
- Start or stop no other production job. Spend nothing on AI.
- This plan does not need `agent-api/index.ts`, `admin-api/index.ts`, `agent-handlers.ts` or `ci.yml`. Only one session at a time may edit those, so stay out.
- In the worker, imports end in `.js`. Never swallow a database error: `check-dropped-db-errors.mjs` looks for it.
- Look at every screen change with your own eyes, light and dark.
- Use POP's [standard terms](https://github.com/popcre/shared-db/blob/main/docs/business-rules/standard-terms.md) on screen, such as Style Group.

## 12. Access and environment

- GitHub: `gh` is signed in as `u2giants`; sign posts with `$AI_GH_SIGNATURE`.
- Fresh worktree of `origin/main`: `npm ci`, `npm ci --prefix apps/worker`; the full order is in `.github/workflows/ci.yml`. Page tests need `NODE_OPTIONS=--no-experimental-webstorage`. Run worker tests from Git Bash. `npm run dev` serves the site.
- Production database: read-only questions only. The password is the 1Password item "Supabase DB Password - shared POP database" in vault `vibe_coding`; pass it to `psql` without printing it, with `default_transaction_read_only=on`.
- Test logins for an administrator and an ordinary PopDAM user are in the same vault; search it for "PopDAM" and "tester".
- Worker log and version: the Railway connector. Website and rollback: [deployment guide](../deployment.md).

---

# Part 4. Landing it

## 13. Definition of done, undo, risks

**Done when:**

- [x] Albert's go-ahead and his choice, A or B, are recorded in shared-db.
- [x] Table and functions are live, with their tests.
- [x] Zero differences from the private expected list.
- [x] Worker and website merged with green checks, and the running versions match the merged commits.
- [x] The first live run equals a fresh run of the rule.
- [x] The five live checks of step 7 are on issue 2748.
- [x] Guides updated, handoff deleted, issue closed.

**Undo, smallest first:**

1. Set `SUPERSEDED_LABEL_ENABLED` to `false`: every label is gone at the next page load. The data stays.
2. Revert the worker or website pull request; the parts do not depend on each other at run time.
3. Clear the computed rows with `apply_superseded_changes`. Corrections stay.
4. Drop the table and functions with a new shared-db migration. No file and no `assets` row was ever changed.

**Risks and open points:**

| Risk | What to do |
|---|---|
| Staff disagree with many labels | Look at the corrections by reason. If one term causes most, ask Albert about that term; do not change the rule alone |
| An OLD-type folder is renamed or shortened on the file server | The next daily check follows the new path. A mass change meets the safety stop; check the counts by hand. If the change is right, clear the computed rows with `apply_superseded_changes`; the next check then fills the table again |
| The daily check never gets a quiet moment because jobs always run | If it has not finished within 24 hours, let it run beside jobs. It only reads `assets` and writes its own small table |
| The label call slows the Library | It asks only for the ids on screen. Measure it first cold and then warm; over 300 ms, check the query plan |
| A folder file links to an unrelated file with the same name | The link requires a style number in the name. If one still appears, require the same Style Group too |

## Self-audit (December 30, 2026)

1. **Could a new session with no context carry this out without asking?** Yes. Sections 2, 3 and 5 give the background; section 9 gives the exact rule, the files, the table and the proof for each step; section 12 gives access. It needs one answer from the owner, A or B; section 8 gives him both, and both are covered.
2. **Is every finding and rejected idea in it?** Yes. Section 6 has the measured numbers and where the private evidence is; section 7 has eight rejected approaches; section 8 separates locked from open. The audit found and closed three gaps: who may correct a label today, the test that forbids the word "Superseded", and the 22 files that differ from the December 25 list.
3. **Is the goal clear enough to judge a wrong step?** Yes. Section 1 says a wrong label is worse than a missing one, which settles unclear cases.

## Launch prompt for the lead session

```text
You lead issue 2748 in u2giants/popdam3: a "Superseded" label on design files that a newer file has replaced.
Read AGENTS.md, then docs/plans/issue-2748-superseded-label.md in full, STATUS first, then the handoff it links.
Albert starts this session himself; that is the go-ahead. If he has not named variant A or B (plan, section 8), ask him that one question before step 2. Quote his exact words on the issue. For B, follow the text marked [Variant B].

You do steps 0, 1, 3, 4, 6 and 7 yourself. Hand steps 2, 5 and 8 to your helper, in that order; step 2 can run while you do step 1.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md

The helper returns finished work or an evidenced blocker. It makes no design decision, merges nothing and posts nothing. It asks you when a "Stop and ask" line in its step applies. Take the step back after 30 minutes without progress. The helper never receives the private files.

You check yourself: zero differences from the private expected list, every test in section 10, all three screens by eye, and the five live checks of step 7.
Shared-database work starts in popcre/shared-db with a claim. Never use "gh pr merge --auto" in popdam3. Take a turn on issue 2053 before a merge that deploys. The repository is public: no real file names anywhere.
Update the STATUS table after each step, with a link as evidence.
```
