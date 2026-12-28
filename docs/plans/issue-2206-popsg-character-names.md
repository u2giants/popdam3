---
summary: "Issue 2206 plan, performance review rank 10 of 17. Let the PopSG folder tagger know all 17,000 character names, quickly. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2206, or changing how PopSG tags come from folder and file names
---

# Plan: Let the PopSG folder tagger know all 17,000 character names, quickly (issue 2206)

Issue: https://github.com/u2giants/popdam3/issues/2206

Handoff: [HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md](../../HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md) · Review report: [audit-2026-12-24-performance.md](../audit-2026-12-24-performance.md)

Impact rank: **10 of 17** in the performance review. Severity: **Medium**. The tagger knows only the first 1,000 of 17,012 character names, and loading the rest as it stands would make it about nine times slower.

Written December 24, 2026 by Claude from the December 24, 2026 performance review. Code references are to `main` at `7be17764f`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Record today's output | ✅ done | lead-only | 60 made-up paths recorded from the unchanged tagger; the paging tests failed on it |
| 2 | Read every name, and look up instead of looping | ✅ merged and live | lead-only | same tags on 5,000 real files with today's names; seven times faster with every name loaded; [pull request 2469](https://github.com/u2giants/popdam3/pull/2469), live December 25, 2026, 12:03 PM EST |
| 3 | Compare before saving | ✅ done | lead-only | figures on the issue; ordinary-word names settled by question 139 ([rule](https://github.com/popcre/shared-db/pull/8426)); question 140 led to step 3a |
| 3a | Add the official Property from the licensor's own file record | ✅ live, setting written in step 4 | lead-only | lookup: shared-db pull requests [8472](https://github.com/popcre/shared-db/pull/8472) and [8514](https://github.com/popcre/shared-db/pull/8514), on production December 25, 2026; tagger: pull requests [2538](https://github.com/u2giants/popdam3/pull/2538) and [2604](https://github.com/u2giants/popdam3/pull/2604); question 154 answered December 26, 2026: all files, add ([rule](https://github.com/popcre/shared-db/pull/8578)) |
| 4 | Run it and measure | Open. 91,761 of the original 225,774 files done. About 134,013 files and the folder step remain. Use the private checkpoint and the [run procedure](../../HANDOFF.d/2026-12-27T1725Z-al8960ofc-claude-popsg-tag-run-night-2.md). | lead-only | December 28, 2026, 3:19 AM EST: 25,000 added at 27.7 ms per file. The disk safeguard ended the run and the worker turn was returned. [Checkpoint proof](https://github.com/u2giants/popdam3/issues/2206#issuecomment-8144308556). |

- [ ] live proof

## 1. The goal

A style-guide file in a folder named after a character gets that character's tag, whichever of the 17,012 characters it is, and a full run is faster than today.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`), which scans the files; Windows render agents (`apps/windows-agent/`), which make pictures of them; a desktop helper (`apps/popdam-helper/`); and two Python embedding services. Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a performance review of this repository, with a plan filed for each finding. The review read the code and compared it with ten days of production database statistics and one day of server logs, read-only. Reading the tagger for slow loops showed that it compares every name with every folder. Checking how many names it compares showed that most are never loaded.

## 4. Scope

**In:**

- `loadTaxonomy`, `inferTaxonomyTags` and `inferPopSGTags` in `apps/worker/src/handlers/popsg-tags.ts`.

**NOT in this plan:**

- Picture-based AI tagging ([issue 2199](https://github.com/u2giants/popdam3/issues/2199)).
- The character list itself, which is owned by the shared database.
- New rules for which names count as a match, except where step 3 shows a clear false match.

## 5. Current state of the code

- `loadTaxonomy` (about line 500) reads `core.licensor`, `core.property`, `core.character` and two alias tables, each in one request with no paging. The API returns at most 1,000 rows for a request and reports no error.
- `inferTaxonomyTags` (about line 386) tests every name of three or more letters against each folder name and file name.
- `inferPopSGTags` (about line 405) builds the lookup tables again for each file (`buildPopSGTaxonomyLookups`).
- `readAll` in `handlers/popsg-catalog-guide.ts:135` already reads a table page by page. It is the function to reuse.
- This section describes the code before step 2.

## 6. Findings and root cause

- `core.character` has 17,012 rows, so about 16,000 names are never seen. `core.property` has 856 rows and will pass 1,000 before long.
- The last full run, in July, took 3 hours 5 minutes for 216,417 files. With all names loaded and no other change, the comparison work grows about nine times (estimate from the number of names).
- Without an `order`, which 1,000 names are loaded is not guaranteed to be the same each time.

Two separate faults meet here: a silent row limit, and a loop over all names for each folder. Fixing only the first would make runs very slow, so they are fixed together.

This changes results. Files will gain character tags they should already have had. Some names are ordinary words or very short, so some new tags may be wrong; step 3 checks that before anything is saved.

## 7. Approaches considered and rejected

- Raising the API's row limit: it affects every application on the shared database.
- Moving the matching into the database: the matching rules and their tests are in the worker.
- A search library: grouping names by their first word is enough and adds nothing to maintain.
- Loading all names and accepting slow runs: the worker runs one job at a time.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- For the names loaded today, the output stays exactly the same: tag, facet, source, confidence and evidence.
- Lists are read completely, in a fixed order, and a failed page fails the load.
- The lookup tables are built once per loaded list, not once per file.
- No full run is started until the comparison in step 3 has been looked at.

**Open, for the implementer to decide:**

- Whether very short or ordinary-word names need a stricter rule. Decide from the step 3 sample. If the answer depends on what a name means to the business, ask the owner with examples.

## 9. The plan

Steps 1 and 2 are one pull request. Step 3 comes before any run that saves tags. Re-read the later steps before starting each one.

### Step 1. Record today's output

- **Where:** `apps/worker/src/handlers/popsg-tags.test.ts`
- **Change:** Build about 60 made-up paths and a made-up name list covering: a name inside a longer word, several names in one folder, names that share a first word, a one-word and a five-word name, accents, codes, aliases and years. Save the present output as the expected result. Add a test in which the stand-in database returns 1,000 rows a page and holds 2,500 names.
- **Behavior when done:** The first set passes; the paging test fails.
- **Depends on:** nothing
- **You'll know it worked when:** only the paging test fails on unchanged code
- **Who:** `lead-only` — the expected results protect 216,000 files' tags

### Step 2. Read every name, and look up instead of looping

- **Where:** `popsg-tags.ts` (`loadTaxonomy`, `inferTaxonomyTags`, `inferPopSGTags`)
- **Change:** Read all five lists with `readAll`, ordered by id. When the list is loaded, group names by their normalized first word and build the lookup tables once, kept with the cached list. For each folder or file name, take its words in turn and test only names starting with that word, with the same phrase test as today. Return matches in the original order.
- **Behavior when done:** Same tags for the same names, far fewer comparisons.
- **Depends on:** step 1
- **You'll know it worked when:** all step 1 tests pass, and a timing test over 10,000 made-up paths and 17,000 names is faster than the old code with 1,000 names
- **Who:** `lead-only` — it reshapes logic that decides saved tags

### Step 3. Compare before saving

- **Where:** a read-only script, kept outside the repository, run against production data
- **Change:** For a random 5,000 files compute tags with the old and new code. Report how many files gain tags, which names cause the most new tags, and a sample of 50 to check by eye. Keep names out of the issue; put the sample in the private bake-off folder.
- **Behavior when done:** The effect is known before it reaches staff.
- **Depends on:** step 2
- **You'll know it worked when:** counts are on this issue, no tag present before is lost, and the ten most frequent new names have been checked
- **Who:** `lead-only` — it judges whether new tags are right

### Step 3a. Add the official Property from the licensor's own file record

- **Why:** The owner's answer to question 140: use the style-guide assets' file names, which belong to a style guide, which belongs to a Property.
- **Where:** `public.popsg_file_official_properties` (shared database) and `apps/worker/src/handlers/popsg-official-property.ts`
- **Rule:** Same file name, same licensor's folder, and an approved creative-to-submission decision in force. If several records share the name, only a Property that all of them have counts; a record without any Property means no name. Inferred links give nothing. The one creative-site entry that covers all Mickey art is left out, because ruling 6.44 divides it into three Properties.
- **Setting:** `admin_config` key `POPSG_OFFICIAL_PROPERTY` = `{ mode: off|add|replace, files: all|listed, listed: { "<Property>": ["<file id>"] }, lookupIds: ["<file id>"] }`. No setting means off.
- **`lookupIds` (optional):** with `files: listed`, only these files are looked up, while every listed file still keeps its tag. Each one must also be in `listed`. It has no effect with `files: all`.
- **The setting in use (question 154, December 26, 2026: "all files, and add"):** `mode: add`, `files: all`, `listed` = the 7,492 files below, no `lookupIds`. The folder's Property stays and the official one is added beside it. The exact value holds licensed names, so it is kept in the private folder as `setting-q154-A.json`.
- **The listed files:** `listed` holds 7,492 files and the Property tag each has today: the 5,445 question 140 files, and 2,047 whose folder carries a short form of an official name or the name of a known group. With `add`, a listed file always keeps that tag beside its other Properties; with `replace` or `off`, only while nothing else gives it one (pull request [2646](https://github.com/u2giants/popdam3/pull/2646); before that, `add` dropped it too, so the full run starts only once it is live).
- **Counts, all 225,774 files:** 138,997 get an official Property. 32,701 of them would otherwise have none. With `replace`, 35,851 lose a folder Property. (Pull request 8514 took 421 names away: another record of the same file name has no Property.)
- **Removals that stand:** 1,925 files end without the Property they have today, because the word is ordinary or names a character or a general group.
- **Failure:** A failed or cut-off lookup, or a setting that is not valid, fails the batch. No file is saved as if it had no record.
- **Speed:** Recent runs saved one file at a time at 57 to 83 ms each, so a full run would take 3.5 to 5 hours with or without the lookup. The tagger now saves four files at once, all taking their tags in the same order. The lookup took 14.7 seconds for 5,000 files, about 11 minutes for all.
- **Known limit:** About five files share a file name with another film's art. A rule that also asks for a word in common with the path would remove about 20,000 names, almost all right, to catch them, so it was left out.
- **Not included:** Characters from the same records, now https://github.com/u2giants/popdam3/issues/2537.
- **Old names and search:** PopSG search matches whole words in the file name, the folder path and the tags, and the Property filter uses the folder, not the tags. In the forecast of December 26, 2026, 44,313 files lose a Property name they have today, but only 1,079 of them would no longer be found by it, all through two ordinary words that were never their Property. So no name was added to `listed`.
- **Search index:** changed files are copied to the search index 5,000 an hour, by the hourly job. A copied file loses its picture-search entry until POP's own graphics computer makes it again.
- **You'll know it worked when:** the tests pass, and after step 4 no listed file is left without a Property

### Step 4. Run it and measure

- **Where:** Settings, Operations page
- **Change:** Save all tags right before the run, and set `POPSG_OFFICIAL_PROPERTY` as described in step 3a. Start the full run at a quiet time with no paid job running. After its first 5,000 files, check the pace and that none failed; stop if it would take longer than July's run. Record duration, files changed and tags added.
- **The save:** `save.py` in the private bake-off folder `popdam3/2026-12-25-popsg-character-names` wrote all 1,213,565 folder-name, file-name and folder tags to `save-2026-12-26-before-run`. The run touches no other tags. No tag in the save was set or confirmed by a person.
- **Undo:** (1) Stop the job. (2) Set `POPSG_OFFICIAL_PROPERTY` to `{ "mode": "off", "files": "all" }`. (3) Run `restore.py apply <save folder> <last file id the run reached>` from the same folder. Take that id from `style_guide_tagging_state` (the highest file id completed since the start), not from the job's cursor: a batch in progress when the job is stopped is still saved. `check` first shows the counts and changes nothing. It takes the run's tags out and puts the saved ones back with their own ids and dates. It keeps tags a person set, confirmed or rejected, and files added after the save. It can be run again safely. Rehearsed on a local database with 875 files: every saved row came back identical.
- **Totals just before the run (December 26, 2026):** unchanged at 138,997, 32,701, 35,851 and 1,925, on 225,774 files.
- **Behavior when done:** Every file has its character tags, in less time than July's run.
- **Depends on:** steps 3 and 3a
- **You'll know it worked when:** the figures are on this issue and ten files are checked in PopSG
- **Who:** `lead-only` — it changes live tags and is a live-proof judgment

### Adversarial cases

| Input | Hostile or odd case | Test |
|---|---|---|
| Name list | exactly 1,000 or 2,000 rows | step 1 paging test, extra sizes |
| Name list | a page fails in the middle | the load fails; no tags are saved from a partial list |
| Name | shorter than three letters, or only punctuation | step 1: ignored as today |
| Folder name | very long, or hundreds of words | step 2 timing test includes one |

## 10. Tests required

- The tests in steps 1 and 2.
- All worker tests: `npm run build --prefix apps/worker && npm test --prefix apps/worker`.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- The run saves its place with a `consensus:` cursor and a fingerprint of the rules. If the fingerprint should change with the larger list, a run in progress restarts; start step 4 with none in progress.
- Tests must use made-up names. The repository is public.
- Each worker deployment interrupts running jobs.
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

- [ ] All names are loaded and the count is logged.
- [ ] No existing tag is lost, and new tags were checked before saving.
- [ ] A full run takes less time than July's.
- [ ] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** Wrong new tags for ordinary-word names. Step 3 is the control.

**Rollback:** Revert the pull request and run again; tags from folder names are recomputed by each run.

**Open questions:** How many files gain a tag. Step 3 answers it.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2206 (Let the PopSG folder tagger know all 17,000 character names, quickly).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 3, 3a, 4. No step goes to a helper.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names the place, the change and a gate for every step and says what must land first, and section 12 covers access.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and marks what was estimated or not checked, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
