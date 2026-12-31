---
issue: 2780
status: OPEN
owner: claude/2780-close-nested
summary: "The Superseded label (issue 2748) is live. Two small follow-ups are open: popdam3 issue 2780 and shared-db issue 8699. For the coordinator that starts one session per task."
kind: ops
read-when: Working on issue 2780 or popcre/shared-db issue 8699, or coordinating what is left of the Superseded label
---

# HANDOFF: two follow-ups to the Superseded label (December 31, 2026, 10:05 AM EST, edge-dev4/claude)

## 0. Business decisions only the owner can make

None. Nothing here needs the owner.

**Already settled, do not ask again:**

- The older file gets the label, and so does a design file in a folder named OLD, archive, previous or "do not use" (Albert Hazan, December 25 and 30, 2026).
- A file in such a folder that is newer than every file of the same name outside gets no label ("Q213: B", December 30, 2026, 2:03 PM EST).

Both are recorded in [Superseded design files](https://github.com/popcre/shared-db/blob/main/docs/business-rules/digital-assets-and-file-integrity.md#superseded-design-files).

## 1. What this application is

[PopDAM](https://dam.designflow.app) is POP Creations' internal library of product artwork. Staff search, open and check out design files that live on an office file server. The code is in [u2giants/popdam3](https://github.com/u2giants/popdam3): the website in `src/` (React, served through Coolify) and a worker in `apps/worker/` (Railway). The database is one Supabase Postgres shared by several POP applications. Its structure is changed only in [popcre/shared-db](https://github.com/popcre/shared-db). A Style Group is the set of files of one product.

## 2. What we set out to do, and why

Staff could not see that a newer version had replaced a design file, so they could work from an old one. [Issue 2748](https://github.com/u2giants/popdam3/issues/2748) added a "Superseded" label with its reason, a link to the newer file, a correction by an administrator and a daily check. The full design is in [the plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2748-superseded-label.md), whose STATUS table shows every step done.

## 3. Current state

The label is live for every PopDAM user since December 30, 2026. The setting `SUPERSEDED_LABEL_ENABLED` is `true`. At the last count, on December 30, 4,678 files were labelled, equal to a fresh run of the rule. [Live proof](https://github.com/u2giants/popdam3/issues/2748#issuecomment-8234152397).

**Landed** (each pull request checked as merged on December 31, 2026):

| What | Pull request |
|---|---|
| Table and four functions, migration `20261230184649`, in production | [shared-db 8698](https://github.com/popcre/shared-db/pull/8698) |
| Business rule: choice B, then "live" | [shared-db 8710](https://github.com/popcre/shared-db/pull/8710), [shared-db 8731](https://github.com/popcre/shared-db/pull/8731) |
| Rule and daily check in the worker | [2763](https://github.com/u2giants/popdam3/pull/2763) |
| Label, reason, link and correction on the screens | [2767](https://github.com/u2giants/popdam3/pull/2767) |
| No link to a missing newer file; readable selected row | [2771](https://github.com/u2giants/popdam3/pull/2771), [2776](https://github.com/u2giants/popdam3/pull/2776) |
| Highlight and Refresh follow the label | [2779](https://github.com/u2giants/popdam3/pull/2779) |
| Guides | [2773](https://github.com/u2giants/popdam3/pull/2773) |

Nothing is half-done, uncommitted or unpushed. Neither task below is started.

### Open tasks

The two tasks are independent. They can run at the same time.

#### Task 1. A Superseded label must not point to a deleted newer file

- **Issue:** [popcre/shared-db 8699](https://github.com/popcre/shared-db/issues/8699), a blocking review finding.
- **Repository:** `popcre/shared-db`. Start fresh from `main`; there is no branch to resume.
- **State:** confirmed by reading [the migration](https://github.com/popcre/shared-db/blob/main/supabase/migrations/20261230184649_asset_superseded.sql). `apply_superseded_changes` joins the newer file without checking `is_deleted`, and `get_superseded_labels` returns `newer_asset_id` without checking it.
- **Effect today:** small. The website looks the newer file up itself and shows no link when that file is deleted or missing. The daily check leaves deleted files out, so it corrects such a label on its next run.
- **Next action:** load the skill `shared-db-change`, claim both functions on issue 8699, then write one new forward migration that replaces them. A deleted newer file must be stored and returned as an empty link; the older file keeps its label. Add the case to [the contract test](https://github.com/popcre/shared-db/blob/main/supabase/tests/dam_asset_superseded_contracts.sql). Never edit migration `20261230184649`.
- **Second note of the finding, read but not tested:** if an administrator removes a correction while the daily check clears the same row, the rule `asset_superseded_not_empty` can refuse the second write. By reading the code, that gives an error and no wrong data, and a repeat succeeds. Locking the row first in both functions would prevent it. Confirm this, and include it only if it stays small.
- **Done when:** the contract test passes, the migration is live in production by its own workflow, an administrator and an ordinary test user still get their labels, and issue 8699 is closed with that proof.

#### Task 2. Shift-click after the link starts from the older file

- **Issue:** [2780](https://github.com/u2giants/popdam3/issues/2780).
- **Repository:** `u2giants/popdam3`. Start fresh from `main`; there is no branch to resume.
- **State:** in the Library's "All files" list, the link to a newer version moves the highlight, but a later Shift-click still starts its range from the older file. Only which rows are highlighted is affected; no action works on a selection in this list.
- **Cause:** `onOpenAsset` in [Index.tsx](https://github.com/u2giants/popdam3/blob/main/src/pages/Index.tsx) calls `setSelectedIds` directly, so `lastSelectedIndex` in [useSelectionManager.ts](https://github.com/u2giants/popdam3/blob/main/src/hooks/useSelectionManager.ts) keeps the older row.
- **Next action:** let the selection hook set both together, for example with one function that selects a file by id and sets its row as the start point, or empties the start point when the file is not on the page. Use it in `onOpenAsset`. Add a test.
- **Done when:** Shift-click after the link starts from the newer file, or acts as a plain click when that file is not on the page; a test covers both; it is checked on the live site; and issue 2780 is closed.

### Tree closed

| Session | Work | Final state |
|---|---|---|
| Coordinator, chat 85cc1ac1 | Split the work, checked the results, wrote this file | Closed. Database closeout check passed: no claims, no stages |
| 2748 step 1: Superseded label database, chat 04a5ee21 | shared-db 8698 and 8710 | Closed. Branches removed. It reports that its own closeout check passed |
| 2748 steps 2-4: Superseded rule and daily check, chat 4880e402 | 2763, 2773, shared-db 8731, go-live | Closed. Branches removed |
| 2748 step 5: Superseded label on screens, chat e68ce12b | 2767, 2771, 2776 | Closed. Branches removed |
| Superseded label: highlight and Refresh (2777), chat 0141ec12 | 2779 | Closed. Branch removed |

The side sessions wrote no handoff files of their own. [2764](https://github.com/u2giants/popdam3/pull/2764) was closed unmerged on purpose: 2763 carried the identical file. The worktree folders of the four side sessions on edge-dev4 are reported clean and can go when the sessions are archived.

## 4. What did NOT work

- **The automatic fixer cannot repair issue 8699.** It gave up, because it looks for the merged commit from before the repository's history was replaced. Do not start it again; a session must do it.
- **The first contract test failed on the full test database.** Its correction was first proven on a cut-down local one. Run new database tests on the complete one before you rely on them.
- **Merging 2764 for the worker's types was dropped.** It would have restarted the worker once more for a file that 2763 already carried.
- **A test run on `main` failed right after 8698 merged.** The test machine's database container did not start. The same commit had passed in the merge queue, so it was not the migration.

## 5. Key findings

- **The label compares names within one folder only.** A dated file in a subfolder stays unlabelled even when a newer one sits in the folder above. That is the rule, not a fault. See `superseded_reference.py` in the owner's private Dropbox folder named in the plan, section 6.
- **The website already guards against a deleted or missing newer file** in `useLinkedAsset`, in [useSupersededLabels.ts](https://github.com/u2giants/popdam3/blob/main/src/hooks/useSupersededLabels.ts). Task 1 repairs the database behind it.
- **The generated types wrongly mark some values as never empty**, such as `newer_asset_id` and the correction. The code handles this on purpose; do not "simplify" it.

## 6. Exact next steps

1. Start one session for task 1 and one for task 2, each with its subsection above as the brief. You'll know it worked when both sessions have started.
2. Check each report against GitHub and the live system. You'll know it worked when issues 8699 and 2780 are closed with live proof.
3. Delete this file in a pull request once both are done, and regenerate the index with `ai-doc-health --repo . --fix-index`. You'll know it worked when the file is gone from `main`.

## 7. Constraints and gotchas

- **The history of both repositories was replaced around December 30, 2026.** Start from a fresh fetch. Never push a branch cut from the old history: commit `a642946ad`, for example, is no longer in `main` of popdam3.
- **popdam3 is public.** No real file names, licensed names, item numbers, staff names or server paths in code, tests, issues or screenshots.
- **Never `gh pr merge --auto` in popdam3:** it merges at once without waiting for the checks.
- **Take a turn on [issue 2053](https://github.com/u2giants/popdam3/issues/2053)** before a merge that deploys the website or restarts the worker, and give it back.
- **No worker restart between 12:00 and 2:30 AM EST.** Neither task needs one.
- **shared-db:** claim first, preview first; production only through its automatic promotion. Release every claim at the end and run `ai-shared-db-closeout-check`.
- **Do not switch the label off** for either task.

## 8. Access and environment

- GitHub: `gh` is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Test logins for an administrator and an ordinary PopDAM user are in the 1Password vault `vibe_coding`; search it for "PopDAM" and "tester".
- Production database: read-only questions only, with the 1Password item "Supabase DB Password - shared POP database".
- The setup of a fresh worktree and the test commands are in [the plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2748-superseded-label.md), sections 10 and 12.

## 9. Open questions and risks

- Whether to lock the row for the second note of issue 8699 is the implementer's choice (see task 1).
- A label that changes and then updates on Refresh was proven in a local run and a test, not on a real file, because that would mean correcting one (December 31, 2026).
- A stored correction was proven to survive the daily check's own save function, not a complete daily run (December 30, 2026).
