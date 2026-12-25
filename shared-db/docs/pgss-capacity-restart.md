---
summary: "Fixed #8154 return of pg_stat_statements.max to 10000, plus spill logging, in one controlled Postgres restart (preview-first, NY window)."
kind: ops
status: current
read-when: "reviewing, executing or undoing the fixed pg_stat_statements.max change and controlled restart for issue 8154"
---

# Fixed statement capacity and controlled restart for issue 8154

Owner: [issue 8154](https://github.com/popcre/shared-db/issues/8154).
The store was raised from `5000` to `40000` on November 22, 2026 for the
[issue 5609](https://github.com/popcre/shared-db/issues/5609) acceptance test, which
passed the next day. It was never lowered, and every read of the statistics now
writes hundreds of MB of temporary files
([baseline](verification/database-efficiency/20261224T200848Z/statement-store-baseline.md)).
This route returns it to `10000` and turns on logging of temporary files over
`64MB`. `pg_stat_statements.max` has `context = postmaster`, so this needs a
controlled Postgres restart through Supabase's Management API
(`PUT /v1/projects/{ref}/config/database/postgres` with `restart_database: true`).
Retire this route after issue 8154 has its live proof and is closed.

`track_io_timing` and `log_min_duration_statement` are **not** set here: the
Management API's settings list has neither (checked December 24, 2026). Neither
needs a restart, so they can follow as an ordinary migration.

## Before and after a production run

- No production promotion may be running; the native `production` lock enforces it.
- Save the `pg_stat_user_indexes` counters first. The restart can clear counters
  that the unused-index reviews compare (issue 8161).
- To undo it, open a pull request that changes the target back to `40000` in the
  plan, both scripts and their tests, and sets `source_pr` to that pull request.
  Then run this same route in the next window. Every known earlier value is
  already accepted as a starting point. Temporary-file logging stays on unless
  that pull request also sets `log_temp_files` to `-1`, its value before.

## Scope, modes, and safety controls

- Fixed operation: `config/pgss-capacity-restart.json` authorizes only
  `pg-stat-statements-capacity-restart/v1`, `work_issue = 8154`,
  `pg_stat_statements.max = 10000`, `log_temp_files = 64MB`,
  `restart_database = true`. Its `source_pr`
  must be set to the actual positive PR number before merge.
- Explicit mode input on `.github/workflows/apply-pgss-capacity-restart.yml`:
  - `preview_only` (default): rehearses the full config override merge,
    controlled restart, and post-restart verification on preview only.
  - `preview_and_production`: runs preview first; production runs only after a
    same-run, same-attempt, same-source, same-plan preview receipt proves
    preview reached `effective_capacity = 10000` with `pending_restart = false`.
- Maintenance window guard: the `production` target fails closed outside the
  owner-authorized New York disruptive window (**Friday 6:00 PM through Sunday
  5:00 AM `America/New_York`**). Preview rehearsal may run at any time. The owner
  ordered the restart "now" on December 25, 2026, 8:43 AM New York: one exception,
  December 25, 9:00 AM to 12:00 PM New York. It is a fixed date and expires by
  itself. (The earlier 2:30 to 3:00 AM exception passed unused.)
- Native locking: uses existing `preview-maintenance` and `production` exclusive
  refs via `scripts/pgss-restart-exclusive.mjs` without introducing a new lock lane.
- Point-of-use target identity: before any `PUT`, `preview` verifies that its
  target ref appears as a `project_ref` entry in
  `GET /v1/projects/{parent}/branches` against the canonical production parent
  project (failing closed if absent), and `production` verifies
  `GET /v1/projects/{ref}` returns a matching `id`.
- Override preservation: reads `GET /config/database/postgres`, verifies no
  concurrent drift immediately before `PUT`, preserves every other existing
  override verbatim, and sends at most one `PUT`.
- Post-restart verification: polls read-only catalog (`supabase_read_only_user`,
  `transaction_read_only = on`) until `pg_postmaster_start_time()` advances,
  `pg_stat_statements.max = '10000'`, `log_temp_files = '64MB'`, `pending_restart = false`, and the single
  surviving protected #5610 index (`idx_assets_tags`; the other three #5610
  candidates having been dropped by migration
  `20261225050100_drop_verified_unused_indexes_5610.sql`) remains
  `valid = true, ready = true` across the restart, matching its exact
  production OIDs and definition MD5 on production.
- Privacy: receipts contain only hashes, target fingerprints, and bounded
  numeric/boolean fields; no secrets, tokens, raw vendor responses, or project
  identifiers are printed.
