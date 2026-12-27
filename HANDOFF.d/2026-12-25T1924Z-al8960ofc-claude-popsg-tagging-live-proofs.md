---
issue: 2199
status: OPEN
owner: claude/2199-handoff
---

# Handoff: two live proofs for PopSG tagging of new files

Written December 25, 2026 (EST) by Claude chat "Performance 2199: PopSG tagging passes". The code is merged and live. Only two dated, read-only proofs are left on [issue 2199](https://github.com/u2giants/popdam3/issues/2199).

## 0. Business decisions only the owner can make

None. Nothing in this workstream needs the owner.

Already settled, do not ask again: when Meta refuses for billing, PopSG tagging follows the ruled order (second Meta key, OpenRouter, backup), a refusal costs a file no attempt, and the attempts lost on December 24 are given back (owner, December 24, 2026, Q110 = A; [decision](https://github.com/u2giants/popdam3/blob/main/docs/decisions/2026-12-24-image-tagging-order-when-meta-refuses.md)). Exhausted direct credit is a normal state, not a fault.

## 1. What this application is

PopDAM is POP Creations' internal library of product artwork (https://dam.designflow.app). PopSG is its style-guide side. A background worker on Railway ([apps/worker](https://github.com/u2giants/popdam3/tree/main/apps/worker), TypeScript) runs long jobs; one of them, `ai-tag-popsg`, sends each new style-guide file to a paid picture model and saves the tags. Data is in a shared Supabase Postgres database. A job's state is one entry in the `admin_config` row `BULK_OPERATIONS`.

## 2. What we set out to do, and why

One new style-guide file made the worker walk the whole library two or three times, up to three hours. The goal: automatic runs look only at new files, and one run a week covers the whole library so older missed files are still found. The plan is [issue-2199-popsg-tagging-passes.md](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2199-popsg-tagging-passes.md). On the way we found that Meta billing refusals used up files' attempts; that became [issue 2312](https://github.com/u2giants/popdam3/issues/2312), closed with live proof.

## 3. Current state

- [PR 2305](https://github.com/u2giants/popdam3/pull/2305) (short runs, weekly full pass): merged and live since December 25, 2026, 12:40 AM EST, [commit](https://github.com/u2giants/popdam3/commit/bc919c96652f4aaa27acb5c42c07a6df14dc886f).
- [PR 2333](https://github.com/u2giants/popdam3/pull/2333) (refusal order): merged and live since 12:02 AM EST the same day, [commit](https://github.com/u2giants/popdam3/commit/a7d8753ea98a5052cfd5c37274c492bc95da17a0).
- [PR 2423](https://github.com/u2giants/popdam3/pull/2423) (status row): merged.
- First full pass: December 25, 12:45 to 3:22 AM EST. One walk, 434 files tagged, 223,177 skipped, 0 failed. Before: three walks, 669,298 skipped.
- **Not proven yet:** the first short run, and the first weekly full pass. Both need new style-guide files; the owner expects none for about two weeks.
- Two scheduled checks in Albert's Claude desktop app on computer al8960ofc do the rest, on weekdays in January and February 2027: `popsg-weekly-full-pass-check` (about 6:09 PM EST) and `popsg-short-run-check` (about 5:36 PM EST). First runs: January 1, 2027. Last: February 26, 2027. Each posts its proof on issue 2199 and turns itself off. If still on after that, they start again in January 2028. They run only while the app is open; a missed run starts when it is next opened.

## 4. What did not work

- Reading `tagged` as the exact number of files: the first pass counted 432 for 434 files. One progress save timed out, the group was looked at again and two finished files were skipped. Count rows in `style_guide_tagging_state` instead.
- Reading the tag's `model` to see which Meta key was used: both keys record the same model. The worker log line "ai-tag: tagging now uses" names the step.
- `npm test` in the worker on Windows: the script sets variables the Unix way. Run `SUPABASE_URL=http://localhost SUPABASE_SERVICE_ROLE_KEY=test npx tsx --test $(find src -name '*.test.ts')` in `apps/worker` with Git Bash.
- Comparing run times before and after: the old run was full of refused calls and the new one shared the worker with the nightly rebuild. Compare walks and skipped files.

## 5. Root causes and key findings

- The check that queues runs is [auto-tag-new.ts](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/auto-tag-new.ts). It asks for a full pass when none is recorded in the last 7 days under the current rule version, otherwise for a run with `created_since`, 14 days back. The run itself is [popsg-ai-tag.ts](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/popsg-ai-tag.ts).
- `progress.full_pass` holds the finish time and rule version of the last full pass and is carried from run to run. An administrator's run is not recorded there.
- **Order to expect:** the weekly full pass is due from January 1, 2027, 3:22 AM EST. So the first new file after that starts the full pass, and only files arriving after it start a short run.
- The 5-minute check for new files sometimes hits its 10-second limit when the database is busy (six times on December 24 and 25, three of them before PR 2305). It tries again five minutes later. It was not fixed.

## 6. Exact next steps

1. Nothing until new files arrive; the scheduled checks do the work. If they are gone, run this read-only query yourself. You'll know it worked when it returns one row.

   ```sql
   select o->>'status' status, o->'params' params, o->>'started_at' started, o->>'updated_at' updated,
          o->'progress'->>'tagged' tagged, o->'progress'->>'skipped' skipped,
          o->'progress'->>'failed' failed, o->'progress'->'full_pass' full_pass
   from (select value->'ai-tag-popsg' o from admin_config where key = 'BULK_OPERATIONS') x;
   ```

2. Weekly full pass: you'll know it worked when `full_pass.finished_at` is later than 2027-01-01T08:22:03Z.
3. Short run: you'll know it worked when `status` is `completed`, `params` has `automatic` and a `created_since` about 14 days back, `tagged` is at least 1, `failed` is 0 and `skipped` is a few thousand at most.
4. Post both on issue 2199, tick its remaining boxes, set STATUS step 4 in the issue and the plan to done, and delete this file in the same pull request. You'll know it worked when no box on the issue is open; then close it.

If a short run starts while the full pass is due, or new files wait more than a working day without any run, that is a fault: start at `fullPassDue` and `popsgPending` in auto-tag-new.ts.

## 7. Constraints and gotchas

- Read-only: never start, stop or change a tagging run for the proof. No file may be tagged or paid for twice.
- A run overwrites the state of the one before it, so read the short run on the day.
- The repository is public: no staff names, licensed names, file names, SKUs, secrets or file-server paths.
- Worker releases go one at a time, never over a running paid job; turns are agreed on [issue 2053](https://github.com/u2giants/popdam3/issues/2053).
- Work in your own worktree; pull requests only, never push to `main`.

## 8. Access and environment

- Database: the launcher [supabase-mcp.sh](https://github.com/u2giants/popdam3/blob/main/scripts/mcp/supabase-mcp.sh) with `--read-only`. Credentials live in the 1Password vault `vibe_coding`. The scheduled checks use a small query script in Albert's private Dropbox folder `ai/popdam3-issue-2199`.
- Worker logs: Railway; the identifiers are in [INFRASTRUCTURE.md](https://github.com/u2giants/popdam3/blob/main/docs/INFRASTRUCTURE.md).
- The 434 old rows from before the give-back are in the private Dropbox folder `ai/popdam3-issue-2312`.

## 9. Open questions and risks

- OpenRouter and the backup model were never needed live; only tests cover those two steps.
- If the proofs have not come by February 26, 2027, the checks go quiet. Then extend their schedule or use the query above.
- December 25, 2026: the checks were moved to January and February because the owner expects no files before then.
