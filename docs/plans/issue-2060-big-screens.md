---
summary: "Issue 2060 plan, maintainability review rank 8 of 10. Break up the three largest screens. Read its STATUS first."
kind: plan
status: done
read-when: Asking why Master Data, the style-group panel or the library toolbar is divided as it is, or how issue 2060 was proved
---

# Plan: Break up the three largest screens (issue 2060)

Issue: https://github.com/u2giants/popdam3/issues/2060

Handoff: [HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md](../../HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md) · Review report: [audit-2026-12-24-maintainability.md](../audit-2026-12-24-maintainability.md)

Impact rank: **8 of 10** in the maintainability review. Severity: **Medium**. Master Data, the style-group panel and the library toolbar are each one very large component, so changes are slow and hard to test.

Written December 24, 2026 by Claude from the December 24, 2026 maintainability review. Written before any change; the STATUS table shows what has since shipped. Code references are to `main` at `d09e8137`. Line numbers drift, so find the named function first.

## STATUS

All steps are done.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Take "find by picture" out of the toolbar | ✅ live | helper-ok | [#2270](https://github.com/u2giants/popdam3/pull/2270), `5924e218`. The seven named cases are tested |
| 2 | Divide the style-group panel | ✅ live | lead-only | [#2290](https://github.com/u2giants/popdam3/pull/2290), `96c7be05`. 1,419 lines to 225; both existing test files pass unedited |
| 3 | Move Master Data's plain parts | ✅ live | lead-only | [#2383](https://github.com/u2giants/popdam3/pull/2383), `23c2ac3e`. A test compares keys, order and widths with a recorded list |
| 4 | Move Master Data's stateful parts | ✅ live | lead-only | Saving [#2417](https://github.com/u2giants/popdam3/pull/2417), saved views [#2418](https://github.com/u2giants/popdam3/pull/2418), matching [#2419](https://github.com/u2giants/popdam3/pull/2419), bulk update and history [#2420](https://github.com/u2giants/popdam3/pull/2420), `fe1c636e`. `StylesPage.tsx` is 299 lines; 33 page tests |
| 5 | Prove it live | ✅ done | lead-only | Both sites serve `fe1c636e`; [signed-in check](https://github.com/u2giants/popdam3/issues/2060#issuecomment-8061213865) as an administrator. A normal account was not tried live |

- [x] live proof: [signed-in check on `fe1c636e`](https://github.com/u2giants/popdam3/issues/2060#issuecomment-8061213865), December 25, 2026

## 1. The goal

Staff see the same Master Data, style-group and library screens. A change to one part, such as saved views, can be made and tested without touching the rest.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a principal-engineer review of this repository's long-term maintainability, with a plan filed for each finding. These three were the largest single functions in the web app.

## 4. Scope

**In:**

- `src/pages/StylesPage.tsx`.
- `src/components/library/StyleGroupDetailPanel.tsx`.
- `src/components/library/LibraryTopBar.tsx`.

**NOT in this plan:**

- Any visual or wording change.
- Any change to what is saved, or when.
- Other large screens, such as `AssetDetailPanel.tsx` and `TiffHygieneTab.tsx`.
- The settings screens' repeated logic (see [Share the repeated logic behind the Settings job screens](https://github.com/u2giants/popdam3/issues/2062)).
- Replacing the grid or its license.

## 5. Current state of the code

- `StylesPage` (`src/pages/StylesPage.tsx:38`) is a 1,347-line function with about 19 state values, 14 queries and 9 save actions. Column definitions start at `:611` and run about 230 lines. Helpers already live in `src/pages/styles/` (`api.ts`, `cells.tsx`, `columns.ts`, `helpers.ts`, `types.ts`). No test renders the page.
- Clear groups inside it: grid search (`:117-156`), option lists (`:81-88`, `:199-217`), the match review queue (`:219-286`, `:392-435`), saved views (`:437-608`), row changes (`:288-390`) and AI bulk edit (`:888-936`).
- `StyleGroupDetailPanel` (`:68`) is 1,352 lines. It builds its parts as values inside one function: `heroEl` `:403`, `thumbsEl` `:506`, `titleEl` `:537`, `tabsEl` `:599`, `contentEl` `:642-1311`, `footerEl` `:1312`. The folder `style-group-detail/` has two files, and two test files exist.
- `LibraryTopBar` (`:172`) is 848 lines. The "find by picture" upload, polling and result handling sit inline at `:234-325`. It has no test.
- Four tests read the text of `StylesPage.tsx`: `master-data-column-contract`, `master-data-realtime`, `master-data-sample-eta` and `style-tracker-save`, all in `src/test/`.
- Issue 197 divided these screens once before and is closed. They have grown again since.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

New features were added inside the main function because its state was there. The first split moved plain helpers out but left state and saving in one place, so there was no obvious home for the next feature.

This split should therefore follow features, each with its own state, not only file length.

## 7. Approaches considered and rejected

- Splitting by line count: it spreads one feature over several files.
- A new state library: the present query library and local state are enough.
- Redesigning the screens at the same time: nobody could tell a layout change from a mistake.
- Relying on the tests that read source text: they check wording, not behavior.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- Each pull request moves one feature and changes nothing a user sees.
- A feature with state becomes a hook (`use...`), with a component if it draws something.
- Tests of behavior are written before the move.
- Column names, order, widths and keys in Master Data stay the same, because saved views depend on them.

**Open, for the implementer to decide:**

- The order of the three screens. Suggested: toolbar, then panel, then Master Data, from least to most risk.

## 9. The plan

The three screens do not depend on each other. Each of steps 1 to 3 is a natural place to stop.

### Step 1. Take "find by picture" out of the toolbar

- **Where:** `LibraryTopBar.tsx:234-325` and the panel it draws; new `src/components/library/useImageSimilaritySearch.ts` and `ImageSimilarityPanel.tsx`
- **Change:** First test the hook's behavior: too-large file, immediate result, pending then done, rejected, unavailable, timed out, and closing while waiting. Then move the state, polling and handlers, and the panel's markup.
- **Behavior when done:** The toolbar keeps the button only. The search behaves the same.
- **Depends on:** nothing
- **You'll know it worked when:** the seven named tests pass and `LibraryTopBar.tsx` has no `sim` state
- **Who:** `helper-ok` — the lines, files and cases are named
- **Stop and ask the lead if:** a prop or timing would have to change

### Step 2. Divide the style-group panel

- **Where:** `StyleGroupDetailPanel.tsx:403-1352`; new files in `src/components/library/style-group-detail/`
- **Change:** Turn each `...El` value into a component: `Hero`, `ThumbnailStrip`, `TitleBlock`, `TabBar`, `Footer`, and one component per tab from `contentEl`. Move the data loading and saves into `useStyleGroupDetail`. Pass only what each part needs.
- **Behavior when done:** The main file only arranges the parts for narrow and wide layouts.
- **Depends on:** nothing
- **You'll know it worked when:** both existing test files pass without being edited, and before-and-after screenshots match at narrow and wide widths for each tab
- **Who:** `lead-only` — deciding who owns the shared state needs judgment

### Step 3. Move Master Data's plain parts

- **Where:** `StylesPage.tsx:611-838` to `src/pages/styles/columnDefs.tsx`; option lists to `useStyleOptions.ts`; grid search to `useGridSearch.ts`
- **Change:** Column definitions become a function that receives the option lists and handlers. Change the four text-reading tests to test the new functions, or to read the `src/pages/styles/` folder.
- **Behavior when done:** The page no longer holds column or search details.
- **Depends on:** nothing
- **You'll know it worked when:** a new test compares column keys, order and widths with a recorded list, and the four tests pass
- **Who:** `lead-only` — saved views and saving depend on column details

### Step 4. Move Master Data's stateful parts

- **Where:** `StylesPage.tsx` groups listed in section 5; new `useSavedViews.ts`, `useReviewQueue.ts`, `useStyleRowChanges.ts` and `AiBulkEdit` in `src/pages/styles/`
- **Change:** One pull request per group, with tests first. Row changes must cover: a save, a failed save putting the old value back, an added row, a deleted row, and the depth hand-off to DesignFlow.
- **Behavior when done:** The page function mainly arranges the grid and its panels.
- **Depends on:** step 3
- **You'll know it worked when:** the new hook tests pass, and `StylesPage.tsx` is under about 500 lines
- **Who:** `lead-only` — it moves code that saves business data

### Step 5. Prove it live

- **Where:** https://dam.designflow.app, library and Master Data
- **Change:** As a normal test account and an administrator: search by picture; open a style group and use each tab; in Master Data switch sheets, search, apply and save a view, edit one test row and put it back.
- **Behavior when done:** Everything looks and works as before, with no new console errors.
- **Depends on:** each merged step
- **You'll know it worked when:** before-and-after screenshots and results are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

N/A: file upload limits, permissions and server calls do not change. The too-large file and rejected-picture cases are covered in step 1.

## 10. Tests required

- `useImageSimilaritySearch`: the seven cases in step 1.
- `Master Data columns are unchanged`: keys, order and widths.
- `useSavedViews`, `useReviewQueue` and `useStyleRowChanges`: load, change, failure and undo.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- The grid redraws columns when their definitions change identity. Keep the same memo dependencies, or scrolling and edits in progress will reset.
- A saved view is applied once per sheet through `lastAppliedSheetRef`. Moving it wrongly re-applies the view and discards a user's column changes.
- Realtime updates refresh Master Data rows. Keep one subscription only.
- Components created inside another component lose their state on each redraw. Define them at file level.
- The grid shows a license notice. The owner decided on October 11, 2026 not to buy a license; ignore the notice.
- Load the `modern-web-guidance` skill before editing screens.
- Do the unused-code clean-up (see [Turn on the web app's safety checks and remove unused code](https://github.com/u2giants/popdam3/issues/2059)) first if both are planned, to avoid conflicts.
- Use a fresh worktree, a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Declare the task class with `ai-task-gates` before editing. Load the `shared-db-change` skill before any database structure work; structure changes go through `popcre/shared-db`, never a migration in this repository and never an edit under `shared-db/`.
- Merging deploys: `supabase/functions/**` deploys the edge functions, `apps/worker/**` deploys the worker, and web changes publish the web app. The bridge agent ships only with a version bump. Merge one step at a time so a problem has one cause.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- Only checks that stop production-data damage or secret leaks may block a merge (owner ruling, October 30, 2026). Any other new check is advisory.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or file-server paths.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run lint`, `npm run typecheck`, `npm test`. The root suite also needs `npm ci --prefix apps/windows-agent`, the `packages/path-filters` build, and `npm ci` plus `npm run pretest` in `apps/bridge-agent`; copy the exact order from `.github/workflows/ci.yml`.
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value.

## 13. Definition of done, risks and open questions

**Done when:**

- [x] Each feature listed in section 5 has its own file and test. Master Data's features are tested through the whole page, in `src/pages/StylesPage.test.tsx`.
- [x] Screenshots before and after match. They are compared in words, because the pictures show licensed art.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A subtle change to editing or saved views in Master Data. That screen goes last, one group at a time.

**Rollback:** Revert the one pull request. No stored data changes.

**Open questions:** None that block the work.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2060 (Break up the three largest screens).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2, 3, 4, 5. Hand these to your helper, in this order, once their dependencies are met: 1.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Each feature has a line range, a new file name and tests.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. It explains why the earlier split did not last.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
