---
summary: "Explains the pre-adoption baseline SQL letting a from-empty CI replay build schema no migration creates (issue #754); never applied to live DBs"
kind: living
status: current
read-when: debugging from-empty migration replay or ephemeral CI database failures
---

# `supabase/ci-bootstrap/` — what a from-empty replay needs that the migrations do not supply

**Nothing in this directory is a migration. Nothing in it is ever applied to preview or
production.** It exists for one consumer: the throwaway Supabase stack that
`.github/workflows/database-contract-tests.yml` creates inside a GitHub runner.

## The problem this closes (issue #754)

This repository was adopted on top of an already-populated database. So a set of
relations — `public.assets`, the legacy popdam tables, the `plm.*` legacy mirrors —
exist in preview and production with **no migration here that creates them**.

Measured on the first-ever CI execution of `supabase/tests/` (PR #741, issue #731):
replaying all 429 migrations into an empty database applied **363** and failed **66**.
Everything downstream of those 66 was missing from the ephemeral schema, so **26 of the
40 contract test files were quarantined** — they ran, their output was published, and
they could not pass. The lane proved only the subset of the contract provable from the
repository alone.

Two artifacts were missing. They are here, and with them **15 of those 26 files now
pass** and the pass-1 replay failures fall from **66 to 10** (measured, run 31500417400).
The 11 that remain each carry the actual error they fail with in
`supabase/tests/ci-quarantine.txt`; three of them are candidate real defects in the tests
themselves, exposed for the first time now that the schema is complete enough to reach
the failing line.

## `010_pre_adoption_baseline.sql`

The baseline supplies the older schema that the throwaway database needs to replay
migrations. It includes only schema definitions and access rules.

Functions, triggers and grants are not optional extras, and each was learned the hard way
from a measured run:

* Without `public.has_role()` the very first reconcile migration aborts and the eighteen
  migrations downstream of it never create their own tables. Adding the functions is what
  took the failures from 41 to 11.
* Without the triggers, `20260723113000` aborts on
  `trigger set_assets_updated_at for table assets does not exist`.
* Without the grants, three tests fail on `permission denied` with every object present.

The functions are emitted **twice**. `pg_proc` returns them in name order, which is not
dependency order, and a SQL-language function is validated when it is created:
`claim_pdf_backfill_batch` calls `is_style_guide_source_pdf`, and `c` sorts before `i`.
`CREATE OR REPLACE` is idempotent, so a second pass resolves every forward reference
without anyone hand-maintaining an ordering.

The job summary compares statement errors with the two expected failures by
routine and error text. The first function block cannot create
`public.claim_pdf_backfill_batch` or `public.compute_primary_sort_tier` before
`public.is_style_guide_source_pdf` exists. The second function block creates them.
The summary also names migrations and access rules when baseline SQL can undo
a pass-1 change that pass 2 leaves unresolved. These checks are advisory.

**No rows. Not one.** No production data, no personal data, no licensed data. Test data
belongs in `020_test_fixture_seed.sql` and is synthetic.

### Why it is not a migration, and must not become one

A new migration inserted at the **front** of an already-applied sequence cannot re-run
against preview or production: their ledgers are long past this point, and a back-dated
version is exactly what the Guard B backdating check exists to stop. The deployed
databases already contain every object in the file — applying it there would be a no-op
at best and a conflict at worst. The only consumer that needs it is a from-empty replay,
which only ever happens inside the CI runner. So it lives outside
`supabase/migrations/`, owns no version, and is applied only by the workflow.

### When to trim it

Keep the baseline at its pre-adoption shape. A wholesale recapture would replace
the older definitions that guarded migrations expect to find. When a migration in
pass 1 takes ownership of a definition or access rule, remove the superseded
baseline entry and note the owning migration. If pass 2 needs the older object
to replay, keep it for that pass and apply the later change immediately after.
For example, [`ci-post-replay-cleanup.sql`](../tests/fixtures/ci-post-replay-cleanup.sql) removes the three retired production-order
copy tables after the older policy migration has replayed. The
[replay runbook](../../docs/agents/runbooks-credentials-cli-and-gotchas.md#11-hosted-supabase-gotchas-do-not-relearn-these-the-hard-way)
also describes how saved copies use this sequence.

The full rebuild on `main` publishes catalog names and definition hashes for
the baseline's objects. The weekly read-only drift job compares that snapshot
with production and includes the result in [the rolling drift issue](https://github.com/popcre/shared-db/issues/6356).

## `020_test_fixture_seed.sql`

Four active authenticated profiles, one Licensor, one Property, one Customer, one
Factory, one ColdLion source ref. That is the whole of it.

**Two rules this file learned by breaking things.**

* **Give every fixture row an explicit `code`.** `core.licensor` is declared
  `unique nulls not distinct (code)`, so at most one row in the table may have a null
  code. A fixture that omits it silently consumes that single slot and the next test to
  insert a licensor dies on `duplicate key value violates unique constraint
  licensor_code_key`. That is exactly what happened to
  `clickup_task_import_contracts.sql` — a passing test broken by fixture data, which is
  the worst way for a seed to fail. `core.property` and `core.factory` carry the same
  rule. `core.customer` is `core.company` renamed and has no `code` column at all.
* **Go in through the real front door.** `public.handle_new_user()` is a real
  pre-adoption trigger on `auth.users` and refuses any signup with no open invitation.
  The seed creates the invitation and lets the trigger run. Do **not** disable a guard to
  make a fixture load — a seed that switches off the thing under test is worse than no
  seed at all.

**Every row is invented.** Names are prefixed `ZZ Fixture` so that a row escaping into a
real database is instantly recognisable as test scaffolding. Email addresses use the
RFC 2606 reserved `.invalid` top-level domain, which cannot resolve and cannot belong to
anyone. The workflow **fails the job** if any address outside `fixture.invalid` appears
in the file.

If you need another fixture row, **invent it**. Do not copy one from preview or
production "just to get the shape right" — the shape is in `supabase/migrations`, and the
PII forward guard will catch you.

Roles are not seeded here: `20260621150815_app_core.sql` already inserts all six.
`app.app_access` is not seeded here either: each test grants and revokes its own inside
its own transaction, which is the behaviour under test.

## How the workflow uses them

```
start empty stack
  PASS 1   replay migrations, record successes and failures
  BASELINE apply 010_pre_adoption_baseline.sql
  PASS 2   re-run ONLY the pass-1 failures
  CLEANUP  apply ci-post-replay-cleanup.sql
  SEED     apply 020_test_fixture_seed.sql
  TESTS    run every supabase/tests/*.sql
```

The baseline lands **between** the passes, not before pass 1. Some of its columns are
typed with enums that `20260621150714_foundation.sql` creates (`app.entity_status`).
Applied first, the baseline would have to create those types itself, and foundation's
unguarded `CREATE TYPE` would then fail — trading one gap for a worse one.

Both passes print their counts in the job summary, so what is still missing is a number
on every run rather than a footnote in a file nobody opens.
