---
summary: "Plan to work out the contract-test replay pass-2 repairs once instead of 633 times, cutting that step from about 130 s to 54 s"
kind: plan
status: done
read-when: changing database-contract-tests.yml pass 2 or check_pass2_routine_supersession.py, or speeding up the contract-test check
---

# Plan: work out the pass-2 ordering repairs once

Tracking issue: [#7965](https://github.com/popcre/shared-db/issues/7965).
Session handoff: retired 2026-12-23, when the live proof passed.

## STATUS

| Step | State | Evidence |
|---|---|---|
| 0. Design, build and trial | ✅ done 2026-12-22 | Code: branch `claude/pass2-plan-once`, commit `af897bf89`. Trial: run [51142735492](https://github.com/popcre/shared-db/actions/runs/51142735492), harness on branch `throwaway/pass2-trial` commit `7419b0324` |
| 1. Refresh the branch and re-prove it | ✅ done 2026-12-22 | Commit `c7c68da18`; real check run [51189245401](https://github.com/popcre/shared-db/actions/runs/51189245401) passed: pass 1 84 s, pass 2 53 s |
| 2. Land it | ✅ done 2026-12-22 | Pull request [#7987](https://github.com/popcre/shared-db/pull/7987), merge `10afed58c` |
| 3. Live proof and clean-up | ✅ done 2026-12-23 | Runs [51251725439](https://github.com/popcre/shared-db/actions/runs/51251725439) 81 s / 51 s, [51252082562](https://github.com/popcre/shared-db/actions/runs/51252082562) 62 s / 43 s, [51253200557](https://github.com/popcre/shared-db/actions/runs/51253200557) 100 s / 64 s (pass 1 / pass 2). First promotion after the merge: #7977, preview route, run [51252647950](https://github.com/popcre/shared-db/actions/runs/51252647950) |

**Nothing is left to do.** Trial branch `throwaway/pass2-trial` is deleted (its last commit was
`7419b0324`). The figures and the next slow steps are recorded on #7965.

Reviewed on 2026-12-22 by GLM, then by Gemini Neon High. Both found the design correct. Steps 1
to 3 and section 13 were corrected after those reviews.

## 1. The ultimate goal

Every database change waits for one long safety check before it can merge, and again in the
merge queue. When this is done, that check finishes more than a minute sooner each time and
catches exactly the same problems. If a step conflicts with this goal, the goal wins: stop and
flag it. In particular, never trade away a check to gain time.

## 2. What this application is

`popcre/shared-db` holds the structure of POP Creations' shared Supabase database, used by the
CRM, DAM, PM/PIM and DesignFlow apps. Default branch `main`; changes go by branch, pull request
and merge queue. Nothing is deployed by this plan: it changes a GitHub Actions workflow and one
Python helper.

The check is the job named `supabase/tests against an ephemeral database` in
`.github/workflows/database-contract-tests.yml`. It starts an empty throwaway PostgreSQL,
replays every migration, then runs every file in `supabase/tests/`.

- **Pass 1** applies all 1,471 migrations in filename order. 633 cannot apply from empty.
- **The baseline** then adds objects no migration creates.
- **Pass 2** re-runs those 633 in filename order. 517 apply and 116 still fail, as expected.

An old migration re-run in pass 2 can overwrite something a newer migration installed. So before
each file the workflow asks `scripts/check_pass2_routine_supersession.py` for a query. That query
snapshots the newer routine definitions, grants and drops, which are put back afterwards.

## 3. What triggered this work

Albert asked for faster, less troublesome CI on 2026-12-22. A debate with GLM rejected splitting
the test across machines and ranked this step next, after two slow test files were fixed in
[#7962](https://github.com/popcre/shared-db/pull/7962) (merged 2026-12-22).

## 4. Scope

**In:** the pass-2 helper, its call in the workflow, and its unit tests.

**NOT in this plan:** splitting the job; changing pass 1; combining the ledger insert with each
migration; the inert 4-second limit in `db_data_admin_scraped_properties_opa_groups.sql`; any
migration, schema or data; the release guard `scripts/production_business_risk_gate.py`.

## 5. Current state of the code

On `main` (`df7b1f1e6`), the pass-2 loop calls the helper once per file. The change is complete on
branch `claude/pass2-plan-once`, open as pull request #7987:

- `scripts/check_pass2_routine_supersession.py`: new `--plan-dir` option and `write_plan()`. The
  per-file logic moved unchanged into `repair_query()`. Calling it for one file still works.
- `.github/workflows/database-contract-tests.yml`: one call before the pass-2 loop writes
  `$RUNNER_TEMP/pass2-plan/<migration>.query` for each file; the loop reads that file. If the call
  fails or an answer file is missing, the job exits 2.
- `scripts/test_check_pass2_routine_supersession.py`: class `Pass2PlanOnceTests`, three tests.

## 6. Key findings and root cause

1. Each call starts Python, and when the migration declares a routine (360 of 633 do) it parses
   up to all 1,471 files again. This was most of the step.
2. **The answer cannot change during pass 2.** Only migrations LATER than a file affect its
   answer. Pass 2 runs in filename order, so when a file's turn comes no later pass-2 file has
   run. The only later files proven applied are the pass-1 successes, known before pass 2 starts.
   The old workflow comment about a "still-older pass-2 file later in this loop" describes a case
   that cannot occur, so the change removes it.
3. Only the question is asked early. The snapshot query itself still runs against the live
   database immediately before each file, exactly as before.

Measurements from run 51142735492, in seconds. Pass 1 is unchanged and shows runner speed.

| Version | Pass 1 | Pass 2 | Pass 2 ÷ pass 1 |
|---|---|---|---|
| Old | 100, 85, 87 | 147, 120, 122 (average 130) | 1.40–1.47 |
| New | 98, 65, 93 | 63, 42, 58 (average 54) | 0.62–0.65 |

Allowing for runner speed, the saving is about 70 s. The trial's "old" jobs also built the unused
plan, which adds roughly 4 s to their figures.

Proof that the result is the same:

- All six jobs produced identical hashes for the full schema dump (210,307 lines, grants
  included), migration ledger, applied record and failed record, with 37 repairs each.
- One "new" job then ran all 480 test files: 463 passed, 0 failed, the rest quarantined as usual.
- Emptying a single answer file changed the schema hash (36 repairs), so the comparison is
  sensitive. In run [51139693446](https://github.com/popcre/shared-db/actions/runs/51139693446),
  removing all repairs made 18 test files fail.
- Offline, 2,840 answers across three lists matched the original helper asked file by file with
  the record growing. Its messages matched too.

## 7. Approaches considered and REJECTED

- **Split the test files across machines.** Setup is most of the job and would repeat on each.
- **Remember parsed files between calls** (run 51139693446). Results were identical, but it saved
  only about 20 s because 633 processes still started and loaded the cache.
- **Run all of pass 2 inside one Python process.** It rewrites the apply, restore and record
  logic that release evidence depends on, for little more than this change gains.
- **Batch the ledger inserts.** `20260723112940_dam_core_taxonomy_ledger_barrier.sql` reads the
  ledger during the replay, so each row must be present in order.
- **Skip the repair for migrations that look harmless.** That removes a safeguard.

## 8. Design decisions

**Locked (2026-12-22):** answers are computed once from the pass-1 applied record; a list that is
out of order, duplicated or already partly applied is refused; the check name, artifact name and
record files stay exactly as they are.

**Open:** nothing. Step 2 says when to land.

## 9. The plan

### Step 1. Refresh the branch and re-prove it — `lead-only`

Lead-only because it judges whether the trial evidence still applies.

- In a new worktree on `claude/pass2-plan-once`, merge `origin/main`.
- Run `git log df7b1f1e6..origin/main -- .github/workflows/database-contract-tests.yml scripts/check_pass2_routine_supersession.py`.
- If it lists nothing, the trial still holds. If either file changed, merge
  `claude/pass2-plan-once` and `origin/main` into `throwaway/pass2-trial`, start it with
  `gh workflow run database-contract-tests.yml --ref throwaway/pass2-trial`, and compare again.
- **You'll know it worked when** `python scripts/test_check_pass2_routine_supersession.py` passes
  (47 tests on 2026-12-22) and, if the trial was re-run, its old and new jobs report the same
  results for the schema dump, ledger, applied record and failed record.
- The trial's "old" jobs use a hand-kept copy of the original helper, `bench/old_check.py`. If
  `main` changed the helper, update that copy too, or the comparison proves nothing.
- Migrations added since the trial need no new trial. The pull request's own check replays them.

### Step 2. Land it — `lead-only`

Lead-only because it merges a change to a required check.

**What landing can disturb.** Very little, so do not wait for a quiet moment.

- Normal promotions use the preview rehearsal and do not read these two files. The logs of the
  last 8 production applies up to 2026-12-22 all show that route.
- If this lands while a migration is between its preview and its production apply, that attempt can
  be refused, because the helper is not on the harmless list in
  `scripts/check-main-tip-freshness.mjs`. The message is "main moved after preview" or "has moved
  past the dispatched commit". Both match `STALE_MAIN_RE` in
  `scripts/automatic_promotion_candidates.py`, so it costs no attempt and the lane tries again.
- The required job `SQL migration guards` in `shared-supabase-migrations.yml` already holds queue
  merges while a promotion freeze is live. Do not add a wait by hand. A freeze can last 45 minutes
  but the job waits only 30, so the queue may drop this pull request. That is not a fault in the
  change: queue it again.
- One rare case loses something. When an old preview is being reused for recovery and the gate
  refuses it, `qualify_automatic_route` in `scripts/production_business_risk_gate.py` can fall
  back to this check's own result. `prove_ephemeral_ci_evidence` then needs the pull request's
  copies of both files to match `main`. A pull request merged with the old copies, including one
  already in the queue, loses that fallback. It is not used for high-risk migrations.

1. Fix the review-record failure. The check `Tools offline tests` fails with "truth-audit semantic
   inventory drift in scripts/check_pass2_routine_supersession.py ... found 2, recorded 1". A
   detector counts the word "missing" in scripts, and a new comment in `write_plan()` uses it. Change
   `# the replay itself reports a missing file` to `# the replay itself reports an absent file`.
   `node scripts/check-throughput-truth-audit.mjs` must then print "truth audit OK". This also
   clears `Queue-sensitive checks (aggregate)`, which only repeats that failure.
2. In the pull request description, change `Closes #7965` to `Refs #7965`. Keep closing words out
   of the title and commit messages too, because the queue makes merge commits. Merging must not close
   the issue before step 3 proves the result. This also clears `Handoff contract`, which refuses
   a pull request that closes an issue while its handoff file is still open.
3. Let the checks pass on the new commit.
4. Look once for a recovery in progress:
   `gh pr list --repo popcre/shared-db --state all --label promotion-parked`, and the same for
   `promotion-held`. If another session is recovering one
   right now, let that attempt finish, for at most 30 minutes. Otherwise continue.
5. Queue it with `gh pr merge 7987`.

- **You'll know it worked when** the pull request is merged through the queue with checks green.

### Step 3. Live proof and clean-up — `helper-ok`

Helper-ok because the commands and pass conditions are exact.

- For the first three real runs after the merge, read the seconds for the steps `Replay every
  migration, recording failures (pass 1)` and `Re-run the migrations that failed, now on the
  baseline (pass 2)`. Take them from each step's `started_at` and `completed_at` in
  `gh api repos/popcre/shared-db/actions/runs/<run>/jobs`. Use only runs that contain
  the merged change and where both steps have conclusion `success`; skipped steps show 0 s. Report every step over 10 s, which ranks the next speed-up.
- From each run's job log, read the line `Pass 2: <n> of <n> now apply, <n> still fail.`
- Find the first migration promoted after the merge. Report its run and which route it used.
- The lead then records both on #7965, closes it, deletes branch `throwaway/pass2-trial`, sets this plan's
  status to done and retires the handoff. The two file changes, with `docs/INDEX.md` refreshed by
  `ai-doc-health --repo . --fix-index`, go in one documents-only pull request.
- **You'll know it worked when** pass 2 takes under 0.8 times pass 1 in all three runs, every
  required check passed, and one promotion has gone through by either route.
- **Stop-and-ask trigger:** a failed or refused promotion other than the two messages in step 2, a
  pass 2 above that ratio, or a changed count of migrations that apply in pass 2 that new
  migrations do not explain.

There is no context cut between steps; one session can do all three.

## 10. Tests required

`Pass2PlanOnceTests` in `scripts/test_check_pass2_routine_supersession.py`, already written:

| Input | Hostile case | Test |
|---|---|---|
| Pass-2 list | Out of order, duplicated | `test_out_of_order_duplicate_or_already_applied_list_is_refused` |
| Applied record | Already contains a pass-2 file | same test, third case |
| Pass-2 list | Names a file that is missing | `test_missing_migration_gets_no_answer_file` |
| Applied record | Grows while pass 2 runs | `test_plan_equals_asking_per_file_as_the_record_grows` |

`node --test scripts/throughput-guard/check-throughput-truth-audit.test.mjs` must also pass.
The whole Python file must stay green, as must the workflow step
`Prove pass-2 routine restoration against live PostgreSQL`.

## 11. Constraints and gotchas

- Never point this workflow at preview or production, and never add credentials to it.
- Do not rename the job or the artifact `supabase-contract-test-logs`; the release guard reads both.
- Keep both edited files in ONE pull request, so evidence is disturbed once.
- Avoid the word "missing" in new script text: the truth-audit detector counts it.
- Never push to `main` directly. AI review is advice and does not block.
- In Git Bash on Windows, `gh run watch` is refused; check status at intervals instead.

## 12. Access and environment

GitHub CLI signed in as `u2giants`. Python 3 for unit tests. No database login, secret or preview
access is needed: the only database is the throwaway one inside the GitHub runner.

## 13. Definition of done, risks and open questions

**Done when:** the change is merged through the queue with checks green; three real runs are
recorded on #7965; one later promotion has succeeded by either route; the trial branch is deleted; this plan and
its handoff are closed.

**Risks:** a recovery promotion loses its fallback because its copies differ from `main` (step 2).
Merge `main` into an open pull request. For one already merged, use the documented repairs in
`docs/agents/worktrees-and-handoffs.md`: fix forward under a new version, or retire and reissue.
**Rollback:** revert the single pull request. The same small landing effects apply.

**Accepted, not exercised:** the recovery fallback has not been run with the new files. It is too
rare to wait for.

## Self-audit

1. *Could a new session execute this without asking?* Yes: sections 2, 5 and 6 explain the
   system, section 9 gives commands and pass conditions, and section 12 covers access.
2. *Is all background included?* Yes: findings and measurements are in section 6, rejected
   designs in section 7, and the landing effects in step 2.
3. *Is the goal clear enough to steer by?* Yes: section 1 puts equal protection above speed.

## Lead launch prompt

```text
Read plan_pass2-plan-once.md in popcre/shared-db, STATUS first, then issue #7965.
The design is settled and the code is on branch claude/pass2-plan-once. Do not redesign it.
Step 1 is done. Do step 2 yourself. Hand step 3 to your helper, then verify its figures yourself.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high)
for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker, makes no design decisions, merges and
posts nothing, asks you when a stop-and-ask trigger fires, and is taken back after 30 minutes stuck.
Do not wait for a quiet moment to merge; step 2 says what landing can disturb.
```
