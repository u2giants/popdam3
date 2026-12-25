---
summary: "AGENTS.md sections 4 to 4.3 moved here: the five anti-collision rules, author lease, check-in, preview rehearsal, per-app extension tables."
kind: living
status: current
read-when: claiming a lane, authoring a migration, or rehearsing on preview safely
---

# AGENTS.md — §4, §4.1 to §4.3 (the five anti-collision rules, operative summary)

> Moved verbatim from `AGENTS.md` by issue #3481 so that file stays a short router. Section numbers and headings are unchanged; a citation of "AGENTS.md §X" resolves here. Relative link targets were re-pointed from this folder; no rule text changed.

## 4. The five anti-collision rules (shared database)

**Full text, including the whole migration-author-lane and reviewer machinery, the post-merge
preview rehearsal and its recovery lane:
[`docs/agents/section-4-anti-collision-rules.md`](../../docs/agents/section-4-anti-collision-rules.md).
Read it in full before you claim a lane, author a migration, or rehearse on preview.** The five
rules below are the operative summary.

**Stopped-owner and check-in rule (2026-10-13, #3618; window widened 2026-10-23):** new author permissions
default to thirty minutes and are capped at one hour; a `--check-in-author`
renewal takes the full hour. Explicitly check in through native `--check-in-author`
every sixty minutes and before protected actions; the migration gate verifies the
actual confirmation timestamp. At normal completion, an external-block stop, or
wrap-up, stop writers and finish native release or `--stop-author` readiness.
An actual successor consumes the create-only ready receipt immediately through
`--handoff-claim-author` (with `--remote-custody` when the original worktree is on
another machine and absent here, #4288); it never waits out the former owner's deadline. Preserve
object/version/source protection. See the current procedure in the full text.

1. **There is no limit on how many unrelated migrations may be authored at once. Preview, merges,
   and production promotion remain one at a time** (owner ruling 2026-09-11, marker #2758, issue
   #2775: no limit on migration author lanes, ever). Exact object claims and version reservations
   still refuse every object/version collision, including against protected relinquished claims.

   **Do not open a migration file first.** Reserve an exact object claim and a
   centrally reserved 14-digit version as one dispatch operation:

   ```bash
   node scripts/check-dispatch-collision.mjs \
     --objects "<every exact object written, comma-separated>" \
     --reserve-version --future-minutes 30

   node scripts/check-dispatch-collision.mjs \
     --task "<issue and outcome>" \
     --objects "<every exact object written, comma-separated>" \
     --version <the reserved version> --claim-body-file claim.md

   gh issue create --body-file claim.md
   ```

   The first command acquires the 14-digit version atomically
   (`refs/db-claims/<version>`, create-if-absent); the second writes the fenced
   claim body to a file so no shell quoting rule can lose the block (#669) and
   prints the filing command.

   **Use `--future-minutes 30` on every reservation that will go through CI
   (#6423).** A reservation stamped "now" sits in CI (~10 min) and the merge
   queue (~15 min) while other migration PRs keep merging; any merge in that
   window carries a higher version, the queue rebases your branch onto it, and
   the `SQL migration guards` check fails it as "backdated" — forcing a renumber
   and another full CI round (PRs #6275 and #6370 each burned three renumbers
   over 7+ hours on 2026-11-15). Thirty minutes covers CI + queue latency with
   margin, so the first CI run is also the last. The allocator computes
   `max(newest version on live origin/main + 1 minute, now + N minutes)` — the
   live read matters because a stale checkout would hand out a version already
   behind main — and the ref create is the atomic serialization point: on
   conflict the allocator bumps and retries, so two sessions can never be handed
   the same number. Future-dated versions are legal everywhere it matters: the
   ledger and every guard compare versions to each other, never to the clock
   (proven end-to-end by `20261116120000`, merged 2026-11-15). Manually pushing
   `refs/db-claims/<version>` remains an accepted fallback; the flag is
   preferred. A reserved version is never freed, so refs abandoned by dead PRs
   permanently consume their versions — a known cost, not a correctness issue.

   Allocation is serialized across computers by a GitHub-backed lock and **fails closed**. The
   created issue body is authoritative and machine-readable — **never hand-edit its fenced
   blocks.**

   - **If you cannot list the objects up front, your task is read-only** — and read-only work
     cannot collide.
   - **An open claim is a lock, not a note.** Close it when the work merges or is abandoned.
     **Expiry never unlocks an object**, and a reserved version is never freed for reuse.
   - **Preview and merge need their own exclusive GitHub-backed leases**, acquired separately;
     a clean author lane does not grant preview. Instructions in chat are not a lock.
   - **Never run `supabase migration repair --status reverted`** when preview aborts with
     `Remote migration versions not found in local migrations directory` — those rows are another
     team's applied work. Land or coordinate the other branch instead. A migration left
     rehearsed-but-unmerged blocks everyone, so **open its PR the same session.**
   - Every open `db-work` issue carries one authoritative `db-work-scope` block. Only
     `ready + structural + claim-first` (or `route: self-service-additive` for additive
     work confined to `{crm,pim,dam,plm}` — merge-time-classifier-enforced, no central triage) can enter an author lane, and it must name
     every exact object. `route: shared-db-orchestrator` remains accepted only as a
     legacy alias for old issues (#3874); it names no session. Outside-sourced writes into curated `core.*` Master Data use
     `curated-master-data` / `curated-master-data-governance` — §6.4 governance. It normally stays
     outside author lanes, but a fork that ships `supabase/migrations/*` must claim a lane before
     authoring so version reservation and exact-object collision locking remain enforced.
   - **A verdict with no coverage statement is not review evidence** (issue #1220). An `APPROVE`
     with no findings and no statement of what was examined is a wrapper or provider failure, not
     a clean review — treat it as `verdict=none`. (`--replace-failed-reviewer`
     was retired by #5409; there is no replacement.) **Silence is
     never approval.**
   - Reviewer rotation, the business-risk gate, and the transport-failure rule (**a wrapper that
     cannot authenticate is a transport failure, not a review — replace it, never pause the
     queue; a real `REVISE` is never a transport failure**) are in the full text.
   - **Guard diagnosis must be reproducible.** Run `node scripts/triage-gate.mjs <guard>` first.
     Do not call a root cause proved without a rerunnable command or verification artifact; after
     ten minutes without proof, label it a `working hypothesis`. Do not announce a proved guard
     incident or close it while triage prints `LEDGER_MISSING`; create the minimal blocker stub
     first. **Owner ruling 2026-10-14: one independent exact-head APPROVE is enough for every
     change, including migrations.** This is the floor `scripts/check-exact-head-approval.mjs`
     enforces (`requiredSlots = 1`). No gate, test or helper may demand two slots.
   - Probe reviewer process/session updates and a non-empty output stream before waiting. Replace
     only when there is no verdict and no progress, or a concrete transport, coverage, or
     truncated-output failure. Never replace `REVISE` or reduce coverage: exhaust active providers
    not failed on the exact head, then fail closed with the exact blocker. The configured rotation is
    GLM 5.3, Qwen 3.8 Max, Muse Spark 1.3 Contributor,
    Gemini 3.8 Flash High, DeepSeek V4.1 Flash, and StepFun Step 5 (Linux machines only), minus the authoring engine (automation still keys this on the marker; see #3874) — exactly
    `ACTIVE_REVIEWERS` in `scripts/lib/lanes/reviewer-roster.mjs`.
    **Preference (owner, 2026-09-27, issue #3592):** the allocator rotates
    among eligible non-Grok reviewers first; Grok was drawn only when that
    preferred pool could not take the exact review (also for slot 2 and replacements), and is
    QUARANTINED since 2026-10-13 (xAI account out of credit), so it is not drawn at all. Gemini
    re-entered on 2026-09-06 (PR #2438) after a live re-qualification. Kimi K3
    was unpaused on 2026-09-07 (PR #2483) after a passing wrapper doctor; it
    is paused again as of 2026-09-22 (see below). Qwen 3.8 Max was unquarantined on 2026-09-07 by owner
    instruction (ai-devops PR #316, merge `795902d8`) and is drawable again.
    **GLM 5.3 is back in the rotation as of 2026-09-30** (owner instruction,
    chat: "add GLM back into the reviewer rotation"; deleted from
    `RETIRED_REVIEWERS` in its historical slot). It was paused 2026-09-18 for
    weekly account-usage rotation with no provider fault. The 2026-09-17 ruling
    that GLM never reviews GLM-orchestrated work still binds.
    **Kimi K3 is paused as of 2026-09-22** (owner instruction, issue #3423): its
    account has been out of credit since 2026-09-17, so every draw on it failed and
    left the PR waiting for a replacement. Restore it with a one-line deletion from
    `RETIRED_REVIEWERS` once the account has credit and its wrapper doctor passes.
    A reviewer already running other reviews is never a reason to wait: there is
    no per-reviewer concurrency limit.
    **DeepSeek V4.1 Flash (`deepseek-v4.1-flash`) is drawable as of 2026-09-23**
    (owner instruction, issue #3468): `ai-deepseek-agent --review` now reads the
    repository through read-only tools (ai-devops PR #730) and passed a live
    qualification and a live governed review. The text-only `deepseek-chat` row,
    RETIRED on 2026-09-01 (issue #2078), stays retired.
    **StepFun Step 5 (`stepfun-step-5-preview`) is drawable as of 2026-09-25 on
    Ubuntu/Linux only** (owner instruction): `ai-stepfun review` runs StepCode with
    read-only tools inside bubblewrap over the sealed evidence packet (ai-devops PR
    #849). StepCode has no Windows build and the sandbox is Linux-only, so on any
    other OS `ai-review-preflight usable` reports it `unsupported-platform` and
    the allocator skips it there like any other unusable provider.
    **Codex GPT-5.6 Sol is NOT in the rotation:** the owner retired it
    permanently on 2026-09-06 (issue #2485) once the other providers were
    working, so it sits in `RETIRED_REVIEWERS` and is not drawable. Its
    `REVIEWERS` row stays, so every durable verdict it already recorded still
    authorizes a merge.

   The `Cross-PR object collision` CI check is only the backstop. By the time it fires, somebody's
   session is already wasted — on 2026-07-31, three of four were.

2. **Preview database first. Production never receives untested schema.** Apply every migration to
   the preview branch, prove it works, *then* promote to production (`qsllyeztdwjgirsysgai`).

   ⚠️ **Exception, #2758: low-risk SQL may skip the preview apply.** Dispatch the production apply
   with `ephemeral_check_run_id` (the job ID of the successful `supabase/tests against an ephemeral
   database` check on the source PR head) instead of `preview_run_id`/`preview_artifact_digest`.
   The gate refuses unless that job's run positively applied each migration and the merged bytes
   equal the tested head, and it refuses outright for anything its conservative classifier does
   not recognise as low-risk (rewrites, long locks, drops, backfills, unknown statements) — those
   still need preview. Target proof, the lane lock and post-apply verification are unchanged.

   ⚠️ **The preview project ref is deliberately NOT written down here.** Preview is rebuilt from
   time to time and its ref changes when it is — `rjyboqwcdzcocqgmsyel` was deleted on 2026-08-18.
   The current ref lives in the repository variable `PREVIEW_PROJECT_REF`, every workflow that
   targets preview reads it from there, an unset variable is refused rather than defaulted, and
   `scripts/check-workflow-preview-ref.test.mjs` fails the guard job if any workflow pins a literal
   again.

   ⚠️ **Merging requires an APPROVE pinned to the EXACT head being merged, and the merge gate now enforces it (#1816, 2026-08-29).** A reviewer assignment is not an approval, and an approval of an earlier head is not an approval of these bytes: answering a `REJECT` with a new commit requires a fresh exact-head review before that commit can merge. Enforced by `scripts/check-exact-head-approval.mjs`, run twice in `guarded-migration-merge` (up front, then re-proven under the merge lock). Before this it was convention only, and PR #1809 merged unapproved bytes onto `main`. Free-text verdicts are unauthorized by default and count only from GitHub's OWNER, MEMBER or COLLABORATOR associations. The gate still does **not** prove the assigned provider is the commenter, because assignment refs do not carry an identity that can be bound to GitHub authorship. Do not cite a pass as proof of who reviewed. Full limits in `docs/agents/section-4-anti-collision-rules.md`. ⚠️ **One exemption, added 2026-09-02 (#2102): a documents-only pull request draws no reviewer and the gate requires no verdict for it — see rule 18. Rulebook files are not documents.** ⚠️ **Merged-PR audit mode (#2839, PR #3375):** running the gate with `APPROVAL_AUDIT=merged` on a merged pull request does not re-read reviewer verdicts; it passes only if the newest `Migration guarded merge authorization` status on the exact head, at or before `merged_at`, is a `github-actions[bot]` success carrying the guarded lane's description (or the documents-only lane's, when the PR's files still classify documents-only). Open PRs refuse in this mode, closed-unmerged PRs refuse, and without the variable the gate stays the live verdict check for every caller. Known limit: the merge commit SHA is recorded but not bound to the authorized head.
   ⚠️ **Refreshing from main keeps the APPROVE (#2758, 2026-09-11; tree-identical re-push and composed carry added 2026-10-14).** An APPROVE recorded at head A still counts at a later head B when A is an ancestor of B and the pull request's own diff against its merge base with main is byte-identical at both, ignoring only `.agent/` evidence files (`scripts/lib/pr-content-equivalence.mjs`, used by the merge gate and the preview gate). **The exclusion is the whole `.agent/` tree**, so it still covers the per-pull-request evidence paths `.agent/work/<work_issue>/<generation>/` introduced by #2708 (2026-09-20); an APPROVE carried forward across a refresh is unchanged by that move. Any change of the author's own, even whitespace in SQL, needs a new review, as does main editing a file the pull request also edits; a refusal at any equivalent head (found through its assignments, returns or verdicts) is never carried past. By the same rule, a main that moved after dispatch no longer stops the guarded merge when the pull request touches no file or migration version main changed, merges into it cleanly, and keeps its own diff; and a production promotion no longer rejects its preview proof because main later gained another migration's verification sidecar, unless that migration names an object the promoted migration names.

   ⚠️ **A tree-identical re-push keeps valid existing reviews (#4206; owner 2026-10-14: "change the rules so that we don't need 2 reviews").** When the git tree is unchanged, or the pull request diff is unchanged ignoring `.agent/`, slot 1 is not re-drawn and no paid attempt is burned to re-pin the same bytes. For equivalent content, the newest valid historical slot-1 assignment may carry forward; the latest valid replacement is used, with its failure binding verified. A returned or refused slot is never revived from an older assignment. A new-head assignment or return controls that slot; an ancestor approval cannot fill a returned or refused new-head slot. Carried reviews do not consume another paid attempt.

   ⚠️ **Owner-quoted allowlist widening for a fresh later draw (source history includes PR #4294).** For a new slot, the earliest live peer anchors policy; a fresh later draw may widen that policy only with a recorded verbatim owner quote and a strict-superset allowlist. A slot's own durable policy controls its retries and replacements exactly. The quote is stored only when widening actually occurs. Narrowing, disjoint policies, unquoted widening, or restricting an unrestricted peer are refused. Fresh peer, carried-history and policy reads are rechecked under the assignment mutex.

   **High-risk migrations are refused a pre-merge preview APPLY (#6574).** A claim-lane apply of a
   migration the risk gate classes high-risk stops in the validate job, before any preview database step.
   The automatic queue rehearses it after merge. Since #8181 no dispatch rehearses an unmerged
   commit, not even as a dry run: it would run a branch's own code with the database login.

   **Merge first, then rehearse on preview from merged `main`, then promote.** A rehearsal runs
   **once** — an applied version can never be applied again, so a re-dispatch and a GitHub
   "Re-run jobs" are both refused, and both refusals are correct. If a rehearsal must be recovered,
   use the historical-recovery lane, never a weakened guard. ⚠️ **Superseded in part, 2026-08-20
   (#1321): that lane cannot recover a POST-merge rehearsal** — it pins producer files to the
   authoring PR's merge commit, so a later main tip fails the pin, and the only way through is to
   supersede the migration with byte-identical SQL. Read the full text before relying on either.
   ⚠️ **NARROWED, 2026-08-20 (marker #1338): the lane DOES recover a post-merge
   rehearsal when the rehearsal ran AT the authoring merge commit.** Recovered cleanly that day for
   `20260820165926` (preview recovery run 32402833543, then production apply 32402996954) with
   `historical_preview_source_pr` + `historical_preview_original_run_map`. **The discriminator is
   not pre-merge versus post-merge — it is whether anything merged BETWEEN the authoring merge
   commit and the rehearsal.** Rehearse in the same breath as the merge and the pin holds; let
   another PR land first and it does not. Do not pay a supersession before trying the lane.

3. **Additive by default (expand, then contract).** Adding a column or table cannot break another
   app. **Renaming or dropping** one another app reads *will*. Only rename/drop after explicit
   owner sign-off and a checked deprecation across all dependent apps.

4. **New timestamped migration files only.** Each change is a new `YYYYMMDDHHMMSS_*.sql` file.
   **Never edit a migration that has already been applied anywhere** — that is how two sessions
   silently clobber each other. Since issue #2037 this is ENFORCED, not merely written down:
   `scripts/check-applied-migration-edit.mjs` runs from main in `applied-migration-edit.yml`, and the
   `SQL migration guards` job requires its verdict (#8181). It refuses
   any pull request that modifies, deletes or renames a migration file whose version is present
   in the preview or production ledger. Fix forward at a new version instead.

5. **Never reuse a timestamp — a duplicate SILENTLY SKIPS a migration.** The ledger
   (`supabase_migrations.schema_migrations`) keys on the **version alone, not the filename**. If
   two migrations share a timestamp, the first to apply claims the version and **the other is
   treated as already-applied and never runs. No error, no warning.** It has happened twice
   (`20260722220000`, `20260728160000`); the first left `dflow.sample_shipment_item` missing from
   production while the ledger claimed success.

   **A duplicate also blocks every future push forever** with
   `duplicate key value violates unique constraint "schema_migrations_pkey"`.

   Now enforced in CI by `scripts/check-sql.sh`. **Before trusting any migration, confirm the
   OBJECT exists (`to_regclass`) — never just the ledger row.** Fixing a collision: re-timestamp
   the loser if its content has not landed anywhere; **delete** it if the content already landed
   via a later re-issue (re-timestamping would apply stale DDL over the newer fixes). Worked
   detail in the full text.
## 4.1 App-specific attributes go in per-app extension tables (decided 2026-07-17)

When an app needs a field on a shared canonical entity (`core.customer`,
`core.factory`, etc.) that other apps don't care about, **do NOT add a column to
the shared `core.*` table.** Put it in a per-app **extension table** in that app's
own schema: `crm.customer_ext`, `dam.customer_ext`, `pim.factory_ext`, etc.

- **Shape:** 1:1 with the core row — `customer_id uuid primary key references
  core.customer(id) on delete cascade` (no surrogate id). A missing ext row means
  "all defaults"; consumers LEFT JOIN it.
- **RLS/grants:** the ext table lives in the app's schema and follows that app's
  existing policy pattern. Remember: an RLS policy is **not** a GRANT — a
  browser-writable app table needs both.
- **Views:** each app's own `api.*` view joins core + *its* ext table. Never one
  mega-view joining every app's ext tables.
- **A column stays on `core.*` only if** two+ apps need it, or it's
  identity/classification (name, status, domain, address), or it feeds cross-app
  joins/shared pickers. Provenance/sync bookkeeping stays in `core.*_source_ref`.
  No jsonb bags for structured fields; **no EAV, ever.**
- The grandfathered CRM-ish columns already on `core.customer`
  (`customer_status`, `chain_type`, `routing_aliases`, `so_patterns`, …) are left
  as-is — do not migrate them out now; just don't add more.

Full implementation guide (DDL template, per-app sections, rollout order):
[`docs/per-app-extension-tables-plan.md`](../../docs/per-app-extension-tables-plan.md).

## 4.2 OWNER RULING — moved

> **4.2 OWNER RULING — prove which database you are connected to before any destructive statement (Albert Hazan, 2026-08-02)**
> Full ruling: [`docs/owner-rulings.md`](../../docs/owner-rulings-part-3.md#42-owner-ruling). Moved 2026-08-20 (issue #1331); text unchanged.
>
> **The operative rule, in full, so nobody has to click through to be safe.** Before any statement
> that writes, changes or removes data, schema or privileges — `INSERT`, `UPDATE`, `DELETE`,
> `TRUNCATE`, `DROP`, `ALTER`, `GRANT`, `CREATE`, a mutating function or RPC, a script, a CI
> workflow, or asking a person including the owner to run one — **in ANY environment, preview and
> production alike, prove which database it is about to run against.** Preview being "the safe one"
> is not an exemption, and **§0.0-B does not narrow this**: §0.0-B decides who authorises a
> statement, §4.2 decides that you know where it lands.
>
> **"Prove" means an explicit check of the live connection target, executed immediately before the
> statement** — never an assumption, a memory, an earlier check, a filename, a branch name, or a
> plan that said "preview". One proof covers what is submitted in the same tool call or the
> immediately following one; **any tool call, reconnect or turn boundary in between invalidates it
> — redo it.** It is settled: do not re-ask it and do not weaken it. The full ruling carries the
> incident behind it and the exact queries that count as proof.
## 4.3 OWNER RULING — moved

> **4.3 OWNER RULING — issues, handovers and plans point at the LIVE reading, never at a number (Albert Hazan, 2026-08-11)**
> Full ruling: [`docs/owner-rulings.md`](../../docs/owner-rulings-part-3.md#43-owner-ruling). Moved 2026-08-20 (issue #1331); text unchanged.
>
> In one line: **never paste a measured count into a document.** Name the query, the view, or the
> dashboard that produces it, so the reader gets today's number instead of the day-you-wrote-it
> number.
