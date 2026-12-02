---
summary: "Procedure for promoting to production with a migration backlog (formerly AGENTS 5.1): never include-all on full repo, pruned temp checkout, per-file atomicity."
kind: ops
status: current
read-when: promoting migrations to production when other workstreams are pending
---

# Promoting to production when a backlog exists

> **This was `AGENTS.md` §5.1 until 2026-08-20.** Moved because `AGENTS.md` had reached 229 KB
> against its own 80 KB ceiling (issue #1331). Text below is unchanged, and `AGENTS.md §5.1`
> still points here.

### 5.1 Promoting to production when a backlog exists — NEVER `--include-all` on the full repo set, ALWAYS inside the pruned temp checkout (learned 2026-07-23; recipe corrected 2026-07-27; wording made self-consistent 2026-08-09)

> ✅ **The #611 gate is DISCHARGED — corrected 2026-08-12.** It **RAN** on 2026-08-10 against
> `main` tip `bc29d36` on the pinned **Supabase CLI 2.105.0**
> ([`scripts/experiment_611_db_push_atomicity.sh`](../scripts/experiment_611_db_push_atomicity.sh);
> full result in
> [`docs/verification/issue-611-db-push-atomicity-20260810.md`](../docs/verification/issue-611-db-push-atomicity-20260810.md)).
> **Licensor batches are no longer blocked by #611.** This block previously still read *"no
> licensor batch may go until … has been RUN"*, directly contradicting §5.1-A two hundred lines
> below, which has recorded the gate as discharged since 2026-08-10. A reader following the old
> wording would have blocked a promotion that is in fact cleared.
>
> ⚠️ **The gate REOPENS on any Supabase CLI version bump** — the result is pinned to **2.105.0**.
> If you are not on 2.105.0, re-run the script and re-record before promoting. **Read §5.1-A in
> full before you promote anything**: everything else it says still binds, in particular that
> `db push` is atomic **per FILE, not per batch**, and that **"PREFLIGHT OK" is not an approval**.

Production almost always has **pending migrations from other workstreams that sit *before* your
own** (e.g. DB Data Admin write paths, DAM taxonomy cutover, PopSG — several deliberately
unpromoted). When that is true, `supabase db push` **refuses to run** and suggests
`--include-all`.

**The rule has two halves, and they are not in conflict — read both before you run anything:**

- **Forbidden:** `--include-all` against the **full repo set** in `$GITHUB_WORKSPACE` (or any
  checkout that still contains other workstreams' pending files). There it promotes *every* pending
  migration at once, including work another team has deliberately kept off production.
- **Required:** `--include-all` **inside the pruned bounded temp checkout** built in step 2 below,
  once the dry run has confirmed the file list. There the migrations you must not promote are no
  longer on disk, so the flag cannot reach them, and without it the push will not finish.

What decides it is **which set of files is on disk**, never the flag itself.

Apply **only your own** migration with a bounded temp checkout:

1. `git worktree add --detach <tmp> origin/main`
2. In the temp checkout, delete **only the PENDING migration files you are not promoting**
   (repo copy is untouched — you only shrink the local set the CLI compares).
   **Do NOT delete the already-applied files.** The CLI compares the local folder against
   *every* `schema_migrations` row, so removing applied files makes `db push` abort with
   `Remote migration versions not found in local migrations directory` and suggest
   `supabase migration repair --status reverted …` — do **not** run that repair; restore the
   files instead (`git checkout -- supabase/migrations`, then delete just the pending ones).
   *(Corrected 2026-07-27 — "delete everything except your own file" does not work.)*
3. `supabase link --project-ref qsllyeztdwjgirsysgai --password "$PROD_DB_PASSWORD"`
4. `supabase db push --dry-run` → **confirm it lists only your migrations**.

Historical recovery is apply-only. A historical-input `mode=dry-run` applies nothing, writes no recovery proof, and its green ledger-only artifact is not evidence. Immediately before every required preview run, resolve the live marker, run `node scripts/manage-migration-coordination.mjs --prepare-preview-dispatch <issue>` (adding `--claim-number <claim>` when more than one merged historical claim exists), rerun the read-only selector with a fresh repository-variable and preview-ledger read, then manually dispatch only the stored matching instruction.
   If your file sorts *before* the remote max, the dry run says "Found local migration files to
   be inserted before the last migration on remote database" and asks for `--include-all`.
   **In this bounded temp checkout that flag is the correct and safe way to finish** — the
   migrations you must not promote are no longer on disk, so it cannot reach them. Run
   `supabase db push --include-all --dry-run` first and confirm it names **exactly** your files,
   then drop `--dry-run`. The §5.1 prohibition is on `--include-all` against the **full repo
   set**, never against a verified bounded set.
5. Verify the real objects in the DB (`pg_constraint`/`pg_trigger`/`pg_get_viewdef`), **not** just
   `supabase_migrations.schema_migrations` — the ledger can record a migration whose object is
   absent (seen on preview 2026-07-23).
6. Remove the temp worktree.

Two traps: (a) "pending" is **not** "filename version > remote max" — production had gaps far
below its highest version; diff the full local file list against every `schema_migrations` row.
(b) This shared working copy is actively churned by other sessions — its branch and untracked
files shift between turns; do sensitive git work (branch off `origin/main`, apply) in a dedicated
`git worktree`, not the main checkout.

A third habit worth breaking: **promote the original file; do not casually hand-copy it into a
new "bounded forward" migration.** Copying the SQL under a fresh timestamp can reach production,
but normally leaves the original pending forever and duplicates hundreds of lines. The narrow
exception is the stranded-version case documented below: when an original can no longer earn
qualifying preview evidence, reissue only under an explicit owner ruling, hard-block the original,
and prove executable-SQL equivalence. Issue #1517 applies that exception to Warner
`20260814170749`, replaced by `20260825201330`. Two sessions copied SQL without this retirement
contract in July 2026 (`20260723183000_step11_bounded_production_forward.sql`,
`20260727154500_db_data_admin_bounded_production_forward.sql`), which is why three already-live
migrations still had to be replayed as no-ops on 2026-07-27 just to close the ledger gap. Full
worked example, including the verification queries:
[`docs/migration-backlog-triage-2026-07-27.md`](../docs/migration-backlog-triage-2026-07-27.md).

**Data migrations declare themselves (issue #5932):** a migration that performs only data work and creates no catalog object carries a `-- catalog-verification: no-op <reason, at least 20 characters>` line in its own header; the claim is checked, and a genuinely pure-data file (only DML — INSERT/UPDATE/DELETE/COPY; no CREATE/ALTER/DROP of catalog objects) is recorded as a note by the post-apply catalog verification instead of refused.

#### 5.1-A The lane is now RUNNABLE — how a production apply actually happens (built 2026-08-10, issue #617/#660)

**Everything in §5.1 above still describes the mechanics.** What changed is that you no longer
perform them by hand. The workflow
[`.github/workflows/shared-supabase-migrations.yml`](https://github.com/popcre/shared-db/blob/main/.github/workflows/shared-supabase-migrations.yml)
now has an `apply` mode that does the whole bounded-temp-checkout recipe for you, under gates.
Before 2026-08-10 that job opened with a step called `Refuse production apply`, so the lane could
never run at all — which is why four licensor features queued up behind it.

**Normal path (issue #2716): do not manually reconstruct or dispatch these inputs.** After the
guarded merge, dispatch only the governed merged-main preview rehearsal. When that rehearsal
succeeds for one source pull request, its final qualification job re-proves the exact-head durable
verdict, latest guarded-merge authorization, current `main`, activated policy, and unique preview
artifact. It also resolves exactly one open structural work issue from GitHub's source-PR linkage,
then independently re-admits that issue against its current scope and the PR's actual migration
files. It writes immutable automatic review evidence and dispatches this same workflow with the
exact production allowlist, `APPLY <sha>` confirmation, source PR, admitted work issue, and both
artifact digests.

The automatic dispatch queues behind this workflow's single global concurrency group. The
production job then acquires the exclusive production lock and repeats the governed evidence
checks. Automatic v2 evidence fails to an engineer if unproven recovery or an unresolved material
objection is derived. If the SQL-derived classes (permanent data loss/rewrite, expected downtime,
material access change) are present, it proceeds only when the allocator-assigned AI reviewer's
durable exact-head APPROVE on the source PR carries one `production-risk-assessment` block naming
the exact main SHA, the exact ordered versions, the source PR and a written assessment of every
flagged class (owner ruling 2026-09-30, `docs/owner-rulings.md` §6.23: Albert is not a technical
reviewer). Draw that review with the allocator (a fresh `--review-slot` on the merged source PR
head), never out of rotation; never ask Albert, and never use a `production-owner-decision` block. Missing or ambiguous qualification evidence stops
before dispatch; any failed recheck after dispatch still stops before a database write with
`ENGINEER ACTION REQUIRED`. It never falls back to asking Albert to name versions. Manual
production dispatch is a recovery/engineering path only and is not authorized by the automatic
policy. That recovery path still requires the successful review-evidence workflow run ID and its
exact `sha256:` artifact digest; #2716 removes transcription only from the ordinary automatic path.

**Pre-merge risk fold (2026-10-24).** The FIRST governed review may carry the risk assessment
before the merge, so one review usually suffices instead of two. The allocator-invoked runner
(`scripts/run-governed-review.mjs`) accepts `--production-risk-classes` and
`--production-risk-allowlist` WITHOUT `--production-risk-main` on an open source PR; the request
section states honestly that the block binds the reviewed PR head (schema
`shared-db-production-risk-assessment/v2`, `head_sha` in place of `main_sha`) and that the
promoted main does not exist yet. The production gate accepts such a block only after re-proving,
live through the GitHub API at apply time, that the reviewed head is an ancestor of the exact
promoted main and that each allowlisted migration's blob is byte-identical at both
(`scripts/prove-production-risk-acceptance.mjs`); the apply pin and promotion freeze still refuse
a main that moved. If that re-proof fails, the v2 block authorizes nothing and the merged-head
(slot 2) review described above remains the fallback, unchanged.

**Owner-override confirmation (owner ruling 2026-10-22, affirmed standing 2026-10-23,
`docs/owner-rulings.md` §6.30).** The production apply workflow also accepts a confirmation of
exactly `OWNER-OVERRIDE <sha>`. It skips only the automated business-risk gate and records
`owner_override` evidence naming the owner, date, exact SHA and ordered allowlist. An AI
dispatcher uses it when reviewer tooling is failing, skipped or undrawable — the owner has
accepted that business risk; he performs no technical review (§6.23 unchanged). Every other
gate still binds: exact target pin, production lock, ordered allowlist, hard blocks, and
post-apply live verification. The automated gate returns the moment a reviewer is drawable.

**Three gates, and NONE of them is sufficient alone:**

1. **`production-apply-review`** — deterministic. The typed string, the exact SHA, and the whole
   guard chain (`parse_allowlist` → hard blocks, the §6.8 all-four bundle, the §6.5 hold, the
   co-presence rules → `validate_candidates` → whole-batch preflight). This job fails the run.
2. **IMMUTABLE REVIEW EVIDENCE.** Dispatch the non-writing
   `production-apply-review-evidence.yml` workflow with the exact current 40-character main SHA,
   exact ordered allowlist, and verdict. GitHub records the authenticated reviewer actor and
   uploads strict canonical JSON. Only `APPROVE` succeeds. The apply dispatch must pin that run by
   its decimal run ID and canonical `sha256:` artifact digest. The verifier rejects URLs, paths,
   stale or failed runs, another repository/workflow/SHA, altered or expired artifacts, unknown
   JSON fields, a non-APPROVE verdict, a different actor, and any missing, duplicate, reordered,
   subset or superset allowlist. It runs both before and after the environment wait. Because
   GitHub artifacts expire, the second check copies the verified JSON into the final apply
   evidence. This contract is provider- and model-neutral. Never add a provider or model name.
   The recorded `reviewer_actor` is the authenticated GitHub operator who records the recovery
   decision; it is not a claim that this person read the SQL. The technical review is the
   allocator-assigned exact-head review APPROVE on the source pull request, which the merge gate
   already enforces.

   **OWNER RULING, 2026-09-28 (#3656):** Albert Hazan, verbatim: "i don't need an independent
   production reviewer. remove that requirement". The separately registered independent reviewer
   identity added by #3641 (`config/production-independent-reviewers.json`, the
   `production-independent-review.yml` workflow and the v3 operator record) is removed. Manual
   recovery again uses this v1 record. Every other gate stays: exact-head AI review, exact main,
   ordered allowlist, preview proof, target proof, business-risk evidence and the environment.
3. **`environment: production`.** Keep this binding. It remains the deployment boundary even
   after its separate manual-reviewer rule is removed.

**OWNER RULING, 2026-08-12:** permanently remove Albert's required-reviewer click only after this
repo-side evidence gate merges and passes CI/read-only proof. Albert does not review code, so the
click adds no technical safety. Removing it is not permission to weaken any exact-SHA,
confirmation, dependency, preview, fresh-ledger, bounded-checkout, dry-run, apply, post-ledger,
catalog-verification, or artifact gate. The GitHub environment change is a separate phase and is
not made by this repository patch.

**Issue #646, also fixed here:** `production-dry-run` is **off** the `production` environment.
It used to sit on it, so Albert was asked to approve every practice run — and a gate that fires
on harmless events trains its holder to click approve without reading, which is the last habit
you want on the one run that writes. The dry-run job is now read-only (`link`,
`migration list`, `db push --dry-run`) and ungated. **If you ever add a mutating command to it,
put the environment back first.**

**Customer #1 is a canary, not a licensor feature.** `20260810140000_production_lane_canary.sql`
creates one table, inserts one row, and is read by nothing. It goes through the lane first so a
lane failure can never be confused with a migration failure. This lane has already produced two
failures that looked like migration faults and were neither — both lexer bugs in
`scripts/production_migration_guard.py` (`$$` inside a comment, then prose inside a string
literal). Do not send Disney, Paramount, NBCU or Warner through untested write machinery.

> ## ⚠️ A MIGRATION CAN BE MERGED, CORRECT, REHEARSED — AND STILL UNPROMOTABLE FOREVER
>
> **2026-09-07 clarification (#2509, transfer #2552):** The warning below concerns a
> rehearsal whose source provenance can no longer be proved. While the original
> source PR is still open, a normal merge retaining its actual tested commit can
> restore membership in that same PR without changing migration bytes. PR #2513
> demonstrated that prerequisite: GitHub again listed its original tested commit,
> and both producer closures matched current main. This is not permission to graft
> ancestry, replay an applied version, or relax a gate; fresh exact-head review,
> producer/artifact checks, and the complete production gate remain mandatory.
>
>
> **Learned the expensive way on 2026-08-25 (issue #679). Two migrations died of this in one
> afternoon.** The production business-risk gate byte-binds a rehearsal to the run that actually
> applied the bytes (`prove_historical_original_apply_runs`). That run's commits must belong to
> the authoring pull request or to exact `main`'s history. **A squash merge deletes the branch
> commit**, so a pre-merge preview rehearsal can end up bound to a commit that exists nowhere in
> `main` — and the gate refuses it. Refusal wording:
>
>     preview run commit <sha> is not contained in the history of exact main (compare status 'diverged')
>     original apply run <id> dispatched at <sha> produced evidence with a different
>     .github/workflows/shared-supabase-migrations.yml than the merge commit <sha> of the pull
>     request that authored <version>
>
> **There is no recovery.** Preview already has the version applied, and an applied version never
> re-applies there, so it can never acquire a qualifying rehearsal. The only route is a fresh
> version number carrying the same SQL, and hard-blocking the original — which is what
> `20260825124200` and `20260825130500` are.
>
> **So: rehearse from MERGED main (`merged_preview_source_pr`), not from the PR branch**, and
> when a rehearsal was pre-merge, expect to replace the version rather than argue with the gate.
> The gate is right — nobody ever ran those bytes under that change's own machinery.
>
> Two second-order traps this exposed, both real: replacing a version whose file ALSO rewrote a
> function means the replacement must NOT re-assert that function if a later migration already
> carries the repaired body (you would silently revert it — #1459's own trap, reintroduced by its
> fix); and `main` moves under you mid-promotion, invalidating the exact-SHA evidence (#1344), so
> pin the SHA and re-check it immediately before every dispatch.
>
> Related open work: #1200, #1321, #1344, #1391, #1436.

**Three limits you must not read past.**

- ⚠️ **"PREFLIGHT OK" IS NOT AN APPROVAL.** `strip_sql` removes dollar-quoted bodies on purpose
  (names inside a function body resolve at CALL time), which means a `do $$ … $$` block hides its
  apply-time references from the scanner completely. A batch whose real dependency lives inside a
  DO block passes preflight and still aborts on production. The preflight may REJECT; it can never
  certify. The authoritative gate is the rehearsal against a production-shaped database.
- ⚠️ **`db push` is atomic PER FILE, NOT per batch. Issue #611 was MEASURED, and the gate is
  DISCHARGED.** The experiment
  [`scripts/experiment_611_db_push_atomicity.sh`](../scripts/experiment_611_db_push_atomicity.sh)
  RAN on the hetz VPS on 2026-08-10 against `main` tip `bc29d36`, on the pinned **Supabase CLI
  2.105.0**, with the tripwires `ledger rows seeded: 424` and `container TLS: on` both confirmed.
  Full result, both binary checksums, every Q1–Q6 block and the complete raw log:
  [`docs/verification/issue-611-db-push-atomicity-20260810.md`](../docs/verification/issue-611-db-push-atomicity-20260810.md).
  **Licensor batches are no longer blocked by #611.**

  **What was FOUND — say it this way, and no wider:**
  - A migration's SQL and its `supabase_migrations.schema_migrations` row **are written in one
    transaction, per FILE.** Proven, not inferred: blocking the ledger insert with a `BEFORE
    INSERT` trigger took the file's perfectly valid SQL down with it (exception seen **t**, table
    absent **f**, ledger row absent **f**).
  - **The BATCH is NOT one transaction.** File A stayed applied **with its ledger row** after file
    B failed. **A 63-migration run that dies on file 40 leaves files 1–39 applied and ledgered. A
    mid-batch failure does NOT leave production unchanged.**
  - **The feared state did not appear.** Nothing produced SQL-applied-without-a-ledger-row.

  **The operational consequences — these are the point:**
  - **Promote in SMALL, BOUNDED batches.** The bigger the batch, the more of it is already
    committed and unrecoverable-as-listed after a mid-run failure.
  - **Expect the recovery path to be "the fix ALONE."** The applied files stay applied; the next
    allowlist contains only what still needs to run.
  - **The one-directional co-presence rules below, and the already-applied refusal in
    `validate_candidates` (`scripts/production_migration_guard.py`), are CORRECT AS WRITTEN. The
    experiment confirms the assumption they rest on. DO NOT SOFTEN THEM** and do not "tidy" the
    asymmetry away — the asymmetry is exactly what keeps "the fix alone" a legal recovery.

  **Scope — do not overstate this, which is why the gate existed.** The result is for **CLI
  2.105.0 only** and is **conditional on file contents**, not a universal law about `db push`. A
  CLI version bump **reopens #611**: re-run the script and re-record. During earlier review a
  reviewer asserted this answer by reasoning, was challenged, retracted, and dropped its own
  confidence from 85% to 30% — the answer above is measured, and only what was measured.

  **Why it mattered — the two bad outcomes it ruled out:**
  - *SQL without a ledger row:* a re-run replays the same SQL and dies on duplicate-object
    errors, and a `CREATE` can be left standing on production without the security migration
    that was supposed to follow it.
  - *Ledger row without SQL:* `validate_candidates` refuses that version forever (it rejects any
    allowlist containing an applied version), and preflight starts trusting objects that do not
    exist. Recovery requires manual ledger surgery on production.

- 🚫 **MIGRATION AUTHORS: `CREATE INDEX CONCURRENTLY` CANNOT BE PUSHED AT ALL.** The same
  experiment (Q4) found that CLI 2.105.0 sends a migration file down a **pipeline**, and
  PostgreSQL refuses `CREATE INDEX CONCURRENTLY` inside one:
  `ERROR: CREATE INDEX CONCURRENTLY cannot be executed within a pipeline (SQLSTATE 25001)`.
  The whole file rolls back cleanly — safe, but the migration **fails outright** and takes the
  rest of its batch with it. The same applies to anything else PostgreSQL refuses inside a
  transaction block or pipeline: `REINDEX … CONCURRENTLY`, `VACUUM`,
  `REFRESH MATERIALIZED VIEW … CONCURRENTLY`, `CREATE DATABASE`, `ALTER SYSTEM`. **Write a plain
  `CREATE INDEX`.** If a concurrent build is genuinely required for a large table, it must be run
  as a deliberate out-of-band operation, never as a migration file.
  **Scan result, 2026-08-10 at `bc29d36`:** all **424** migrations were searched
  case-insensitively (multi-line tolerant) — **ZERO hits**, including **zero in the 63-migration
  production backlog `20260724060000` → `20260810140000`**. The promotion plan is unaffected. The
  only matches for the word "concurrently" are prose inside two error messages
  (`20260802140000_acknowledge_taxonomy_sync_alert_rpc.sql`,
  `20260802150000_taxonomy_alert_actor_heuristic_word_anchors.sql`). That is a point-in-time
  result; this bullet is a standing constraint on new migrations.

**The co-presence rules are ONE-DIRECTIONAL, and that is not an oversight.** Three security
pairings are enforced in `parse_allowlist`: `20260810020000` requires `20260810090000` (between
them `service_role` holds TRUNCATE on 23 tables, and TRUNCATE does not fire row-level triggers);
`20260810070000` requires `20260810080000`; `20260810030000` requires both `20260810110000` and
`20260810120000`. **The reverse is deliberately NOT enforced.** `validate_candidates` refuses any
allowlist containing an already-applied version, so if a run dies between a create and its fix,
the fix ALONE is the only legal recovery allowlist. A symmetric rule would refuse that recovery
and force an operator to edit the safety guard under pressure while production sits exposed.
Do not "tidy" it into symmetry.

A named CLOSED historical claim in native preview preparation selects proof, not custody: a declared acting session may prepare only after the existing candidate path proves the uniquely selected claim, exact merged source PR, main ancestry, admitted issue/PR and complete scope/source/route gates. These checks run again under the preparation mutex. Any matching open claim, unreadable claim, malformed or ambiguous history, unmerged source or admission mismatch refuses before ready-record publication. OPEN claims still require their actual lease owner; this route neither adopts nor edits a historical claim.

An explicit `migration_train_ref` on a mapped historical preview APPLY may qualify
an immutable latest DISPATCHED **production** train through the existing automatic
job. This narrow preview input has exactly two ordered versions from two authoring
PRs, an exact current-main and recovered-source/merge map, full native source proof
for both PRs and exactly one common open work issue. The last entry selects the
source whose unchanged guarded-merge, durable verdict and current scope admission
must pass before automatic review evidence or dispatch. A durable rejection still
refuses. Other maps remain refused; ordinary single-source handling is unchanged.
This route accepts preview proof only, never ephemeral substitution. It uses the
same v2 evidence artifact and serial production workflow with the verified train
ref; it creates no manual production authority. Genuine native train authorization
and dry-run provenance remain prerequisites. After a workflow change, launch a new
historical recovery on reviewed current main; original apply runs retain their
native historical byte/provenance checks. Qualification is not database delivery
or application acceptance, and current reviewer-capability blockers remain open.

## Owner-approval holds (added 2026-12-02)

Most holds on automatic production promotion are advisory review findings: an
open issue labelled `review-finding` that names the source PR. The trigger
stops holding for one of those after 30 minutes and closes it as adopted
(owner ruling 2026-10-29). That rule is unchanged.

Some holds are a person's approval gate instead, for example Uma's approval of
a DesignFlow database change (shared-db#7287). Mark those with **both** labels:
`review-finding` and `owner-approval-hold`. For such an issue the trigger:

- never stops holding because of time, a newer PR head, or a fixer retry;
- never posts an adoption note or closes the issue;
- prints `owner-hold: PR #N ...` in every run so the held lane is visible.

The only way to release it is to close the issue after the approval is posted
on it. Code: `OWNER_APPROVAL_LABEL` in `scripts/review_finding_hold.py` and
`scripts/automatic_promotion_candidates.py`. Tests:
`scripts/test_promotion_orphan_gaps_6701.py` (`OwnerApprovalHold`).
