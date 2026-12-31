---
summary: Runbook for Supabase CLI and database credentials, silent Windows runner traps and governed-review tooling gotchas relocated from AGENTS.md (#1331).
kind: ops
status: current
read-when: fixing Supabase CLI login or credential problems and hosted-Supabase gotchas
---

# shared-db runbooks — credentials, CLI, and hosted-Supabase gotchas

Relocated from `AGENTS.md` on 2026-08-20 (issue #1331, PR #1212): §9, §10.1, §10.2, §10.3 and §11
in full. **Text unchanged, section numbers unchanged** — `AGENTS.md §10.2` still resolves.
`AGENTS.md` carries the headlines and points here.

## 9. Supabase CLI and database credential runbook

Use the canonical credentials in 1Password. Do not work around auth failures with
manual SQL, dashboard edits, copied browser tokens, embedded remote URLs, or
one-off connection strings. If the normal path fails, fix the credential/tool
login path and then prove it with `supabase projects list`, `supabase link`, and
`supabase db push --dry-run`.

Production items in the `vibe_coding` vault:

```text
Supabase CLI Personal Access Token
Supabase DB Password - shared POP database
Supabase Preview Branch Credentials - shared POP database (shared-db-schema-rehearsal)
```

Canonical production login/link flow:

```bash
SUPABASE_ACCESS_TOKEN="$(op read 'op://vibe_coding/Supabase CLI Personal Access Token/SUPABASE_ACCESS_TOKEN')"
export SUPABASE_ACCESS_TOKEN && supabase login
supabase projects list

SUPABASE_DB_PASSWORD="$(op read 'op://vibe_coding/Supabase DB Password - shared POP database/password')"
export SUPABASE_DB_PASSWORD && supabase link --project-ref qsllyeztdwjgirsysgai
supabase db push --dry-run
```

Important gotchas from the 2026-07-08 PopDAM style-group repair:

- Setting `SUPABASE_ACCESS_TOKEN=...` for one command may still leave the
  installed CLI unauthorized. Run `supabase login` with it exported and verify with
  `supabase projects list` before deciding the PAT is bad.
- A DB password that works through `supabase link --password` can look rejected
  if a child process reads an unexported shell variable. Export or pass the
  variable in the same command before building URLs or invoking Node scripts.
- Direct IPv6 database connections can fail from some hosts. Prefer the linked
  Supabase CLI path for migrations. If a direct connection is required, use the
  Supabase pooler host `aws-1-us-east-1.pooler.supabase.com`, port `6543`, user
  `postgres.qsllyeztdwjgirsysgai`, database `postgres`, with the same production
  DB password.
- After fixing or rotating any credential, update the matching 1Password item
  notes so the next AI session sees the durable usage path.
- **Ad-hoc read-only checks use `ai_readonly_reader` (#7132), never `postgres`
  and never an application runtime login** (`designflow_prod_backend_runtime`
  and friends). Supavisor pools per login, so a session setting a tool leaves
  behind on port 6543 stays on that tool's own backends. On 2026-11-25 a helper
  connected as the DesignFlow backend login with
  `PGOPTIONS='-c default_transaction_read_only=on'`; the setting stuck to the
  shared backends and production role saves failed. Rules: user
  `ai_readonly_reader.qsllyeztdwjgirsysgai`, password in 1Password item
  `Supabase DB login ai_readonly_reader - shared POP database (production, read-only)`
  (item `tfjjww3u5vmaawzl5uf4d7vsfm`; `op://vibe_coding/tfjjww3u5vmaawzl5uf4d7vsfm/password`);
  wrap queries in `BEGIN READ ONLY; …; COMMIT;`; never pass `PGOPTIONS`/`options=`
  or run a session-level `SET` through 6543. The role reads every business
  schema (row rules bypassed) but no password or sign-in token column, and
  holds no write privilege. Its grants cover tables that existed when
  migration 20261225141301 ran; a table created later is unreadable until a
  migration grants it (`plm` default privileges stay pinned to `service_role`).
  LOGIN and the password are set outside git, as for `oracle_directory_reader`.

Gotchas added 2026-07-16 (each cost real time; all verified):

- **`psql` is NOT installed on the Windows dev machines.** Do not plan an ad-hoc
  query path around it. Use Node + the `pg` package (install it into a scratch dir)
  against the pooler above, as user `postgres.qsllyeztdwjgirsysgai`. This is how the
  Coldlion import and its verification were actually run.
- **`op run --env-file <(echo …)` (process substitution) fails on Windows.** The
  native `op.exe` cannot read the msys `/proc/<pid>/fd/<n>` path
  (`The system cannot find the path specified`). Write a real temp env-file holding
  only the `op://` reference. See `docs/coldlion-erp-api-reference.md` → Reproduce.
- **Never route the 1Password MCP `op_run` tool through `bash` on Windows.** A bare
  `bash` there is **WSL**, and WSL does not inherit the injected Windows env, so
  secrets arrive as empty strings and the call fails in a way that looks like a
  broken tool. `op_run` is fine — use a native child: `command` runs via cmd.exe
  (`%VAR%`), or PowerShell (`$env:VAR`), or `node` (`process.env.VAR`). Its `argv`
  form is a direct spawn with **no shell** (no `$VAR`/`%VAR%` expansion, no
  builtins). Resolved secrets are redacted from output as `«REDACTED:NAME»`.
  Background: `u2giants/ai-devops` → `templates/system/machine-atlas.md`.
- **General rule these share:** presence is not capability. A tool answering
  `--version` (or a reference resolving) proves nothing about whether the operation
  works. Exercise the real operation before trusting it — and before blaming a tool
  for an empty result, confirm the platform, resolved executable, shell, cwd, and
  environment boundary you are actually running in.

Preview branch credentials live in 1Password item
`Supabase Preview Branch Credentials - shared POP database (shared-db-schema-rehearsal)`.
Use the same pattern: authenticate the CLI with the Supabase PAT, then link to
the current preview project (its ref changes when preview is rebuilt; read it with
`ai-private-config value supabase_shared_preview_ref`, never from a guide) with that branch's database password
before running preview dry-runs or pushes.

**That title cannot be used in an `op://` reference** (verified 2026-07-29): the
parentheses are invalid in a secret reference and `op read` fails with
`invalid character in secret reference: '('`. Address the item by **ID** instead —
the password lives in the `DB_PASSWORD` field:

```bash
PREVIEW_DB_PASSWORD="$(op read 'op://vibe_coding/qbvfk7umc3n75ejekd65zwd4ty/DB_PASSWORD')"
supabase link --project-ref "$(ai-private-config value supabase_shared_preview_ref)" --password "$PREVIEW_DB_PASSWORD"
```

Item IDs can be re-keyed by 1Password, so if that ID 404s, re-resolve it with
`op item list --vault vibe_coding --format json` and match on the title.

## 10.3 A CLI runner that "succeeds" silently on Windows — check the entry guard (added 2026-07-31)

A Node CLI in `tools/` that builds its direct-invocation guard **by hand** does nothing on
Windows and **exits 0**:

```js
// BROKEN — always false on Windows
import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}`
```

`import.meta.url` yields `file:///C:/…` (three slashes); the hand-built string yields
`file://C:/…` (two). No output, no error, **no `ingest.sync_run` row** — it reads as success.
`tools/sync-coldlion-vendors.mjs` shipped this and any Windows run since 2026-07-22 imported
nothing while looking fine (fixed 2026-07-31, PR #334). **Always use
`pathToFileURL(process.argv[1]).href`.** Every other tool in `tools/` already did.

Related, unfixed: those runners tell you to install `pg` in a scratch dir and set `NODE_PATH`.
**`NODE_PATH` is CommonJS-only** — `await import("pg")` resolves relative to the tool's own
location, so this does not work for ESM tools.

## 10.4 Governed-review tooling: four traps that each cost a session (added 2026-10-01)

Learned across seven review rounds on PR #3389. Each of these looks like something it is not.

### A wrapper `doctor` exiting 1 with no named check is LOCAL version drift, not a dead provider

`reviewerExecutionPreflight` runs the wrapper's own `doctor` before any reviewer starts, and
refuses with, verbatim:

> `doctor could not be run (exit 1) and named no check` — this is a **LOCAL** dependency fault on
> this machine, not a provider fault. Fix the local service and retry the same reviewer. Do NOT
> pause the reviewer and do NOT record `provider_unavailable` against it.

**Take that literally.** The refusal reads like an outage, and pausing a provider is the wrong
reflex: it removes a healthy reviewer from the rotation for every machine, and the fault stays
here. Observed with `ai-grok-review`, whose doctor printed
`version policy: UNQUALIFIED — installed 1.0.41, requires exactly 1.0.13`.

- Reproduce the runner's own probe rather than running the wrapper by hand:
  `node -e "import('./scripts/manage-migration-coordination.mjs').then(m=>m.githubIo.reviewerDoctor('<wrapper>').then(r=>console.log(r.ok, r.failingChecks)))"`
- **Never pipe a by-hand doctor run through `head`.** `wrapper doctor | head -30; echo exit=$?`
  reports `head`'s status, so a failing doctor reads as `exit=0`. That misread cost an hour.
- Fix it by pointing the wrapper at the already-downloaded qualified build —
  `AI_GROK_BIN="$HOME/.grok/downloads/grok-<qualified>-windows-x86_64"` — **not** by
  `grok update --version`, which downgrades the user's default install for every other use.

### The wrapper CLIs are not interchangeable

`run-governed-review.mjs` forwards everything after `--` to the drawn wrapper, and the wrappers
disagree about their first argument. `ai-deepseek-agent` takes `send` / `reply <session>`; the
others take `new <session>` / `ask <session>`. Both spellings pass the brief with `--prompt-file`,
because for `ai-deepseek-agent` — which has no prompt flag and would fold the path into the message
as literal text — the runner reads the file and passes it as a private `--file` (issue #3479).

Getting this wrong refuses **before** a reviewer starts and spends no capacity, so it is cheap. It
is not grounds to replace the reviewer: the draw stays valid and the same `--assignment-id` works.

### A reviewer can burn its whole budget on reasoning and return nothing

One round ended with `finish_reason: stop`, 28,372 reasoning tokens, and no answer text at all —
the model had drafted findings internally and never emitted them. The runner correctly refuses
("no recordable terminal verdict") and saves diagnostics under
`~/.cache/shared-db/review-wrapper-failures/`. **Read the private response file named there before
concluding anything**: it is the only place the lost reasoning survives, and in that instance it
contained one correct finding worth acting on.

This is a truncated-output failure, not an outage. Nothing is paused; re-draw.

### Live-register assertions make CI and your worktree disagree

A test that asserts a verdict for a real entry in `docs/coldlion-open-questions.md` passes locally
and fails in CI whenever `main` has reworded that entry, because **CI tests the merge of the pull
request into `main`** while the worktree carries the branch's copy. It looks exactly like a
platform difference and is not. Before trusting a one-test CI failure on a docs-coupled guard,
re-run the assertion against `git show origin/main:<path>` — not against the checked-out file.

### And one that is not about tooling at all

A reviewer finding is **evidence, not an instruction**. One round reported that a dollar tag inside
a string literal wrongly ends a dollar-quoted body early. PostgreSQL dollar quoting has no escapes,
so a bare `$$` inside a `$$`-tagged body really does close it and such SQL is invalid; the code
written to answer the report made the scanner skip a *genuine* closing tag that followed a comment
on the same line, and two tests were written asserting behaviour the database rejects. Check a
finding against the language before acting on it, and say so in the evidence packet when you
decline one.

## 10.1 Clean-slate local replay is unsupported — use the dependency closure

Applying every migration in filename order against an empty local Postgres **cannot
work, and never could**. This is by design, not a bug, and not something to "fix".

Roughly 170 of the migration files are intentionally **empty markers**. They exist so
the Supabase CLI ledger lines up with objects that were created *before* `shared-db`
became canonical (legacy PopDAM/DesignFlow tables). Nothing in this repo ever creates
those objects. So on a from-scratch database, every later migration that references one
fails. A full replay produces ~63 failures of exactly this class: `assets`,
`style_groups`, `style_guide_files`, `style_tracker_rows`, `licensors`, `user_roles`,
`admin_config`, the `dflow.sample*` / `plm.sample*` families, `has_app_access()`, and
`supabase_migrations.schema_migrations`.

**Do not read this as a migration ordering bug.** Two separate AI sessions burned time
concluding that `20260323165935_assets_updated_at_trigger.sql` ran before
`20260326212850_assets_add_updated_at_column.sql`. Both of those files are empty markers.
They cannot fail. The filenames merely look misordered.

**Deploys are not affected.** CI links to a live project and runs `supabase db push`,
which applies only migrations missing from that project's ledger. The markers are already
recorded there, so they are skipped. Production remains dry-run + allowlist bounded.

**To exercise a migration locally**, apply only its dependency closure, not the whole set.
For anything touching the core domain tables that is:

```
20260621150714_foundation.sql
20260621150815_app_core.sql
20260621151024_domain_tables.sql
20260621151155_api_rls_realtime.sql
<your migration>
```

plus a shim for what hosted Supabase provides and stock Postgres does not: schema `auth`
with a minimal `auth.users` table and `auth.jwt()` / `auth.uid()` / `auth.role()`
functions, and the roles `service_role`, `authenticated`, `anon`, `supabase_admin`
(some migrations also want `authenticator`, an `extensions` schema with `pg_trgm`, and
`storage` tables). `scripts/check-sql.sh` plus `supabase db push --dry-run` against
preview remain the authoritative gates.

**Known limitation:** because of the above, this repo alone cannot rebuild the shared
project from nothing. That is a disaster-recovery gap, not a day-to-day one. Closing it
would need a checked-in baseline schema dump (new file outside `migrations/`, so it would
not violate the never-edit-a-prior-migration rule). Not done as of 2026-07-29.

## 10.2 Grants in `public` are locked down by default (added 2026-07-29 — READ THIS BEFORE CREATING A FUNCTION)

**A behaviour change landed on preview AND production on 2026-07-29. It affects every
migration that creates a function in `public`, in every workstream.**

An event trigger, `lock_down_new_public_function_execute_trg`, now fires on every
`CREATE FUNCTION` / `CREATE PROCEDURE` in schema `public` and immediately revokes EXECUTE
from **PUBLIC and `anon`**. The `public`-schema default privileges for role `postgres` no
longer grant EXECUTE to `anon`/`authenticated` either.

**What this means for you:** a new function in `public` is reachable by **nobody except
`postgres` and `service_role`** unless your migration grants it explicitly. Always state
the grant:

```sql
create or replace function public.f(...) ... ;

revoke execute on function public.f(...) from public, anon, authenticated;
grant  execute on function public.f(...) to service_role;   -- and/or authenticated
```

Notes and traps:

- The trigger revokes `anon`/PUBLIC only — **never `authenticated`** — deliberately, so a
  later `create or replace` that merely patches a function body cannot silently strip an
  app-facing grant. Do not "improve" it to include `authenticated`.
- Because `create or replace` reports the `CREATE FUNCTION` tag, it **does** re-strip
  `anon`. If a function must genuinely be anon-callable, re-grant *after* the create.
- Its failures are `raise warning` only, so a failed revoke shows up in the Postgres log
  and nowhere else. There is **no automated alarm yet** that the lockdown still holds.
- `anon` holds schema `USAGE` on **`public` only** — every other schema is closed to it at
  the schema level. That is why `public` is the schema that matters here.
- **Views ignore RLS unless created with `security_invoker = true`.** A view owned by
  `postgres` (which is `BYPASSRLS`) runs as owner and defeats the RLS on its base tables,
  and a view has no RLS of its own — so the GRANT is the only guard. Three views leaked
  ~16,600 rows to `anon` this way. When you add a view over an RLS-protected table, either
  set `security_invoker = true` or revoke `anon`/PUBLIC explicitly, and verify with the
  anon key.

**Before removing EXECUTE from any function, prove nobody calls it (#8152).** Run
`node tools/find-rpc-callers.mjs --functions api.name,public.name <checkout> ...` on a fresh
checkout of every application repository. `caller-unknown` means an application passes the
function name as a variable, so the search cannot tell; it is never evidence of no caller.
Those functions keep their access until production logs over a normal working period show no
calls. Migration `20261225010205` skipped this and broke the live PopCRM Overview page.

Full background, the audit queries to re-run, and what was deliberately left alone:
[`docs/security/public-schema-execute-audit.md`](../../docs/security/public-schema-execute-audit.md)
and [`docs/security/public-schema-anon-read-audit.md`](../../docs/security/public-schema-anon-read-audit.md).

**Before creating any database LOGIN role:** read [`docs/security/pg-net-direct-login-rule.md`](../../docs/security/pg-net-direct-login-rule.md)
(owner ruling §6.21: no new direct database logins except trusted in-house server services).

**Still pending on production:** `20260729120000_lock_down_public_security_definer_execute.sql`
hard-codes `revoke ... on function public.sync_clickup_tasks(...)`, which does not exist on
production yet. Promote it **together with or after** the ClickUp migrations
(`20260728174500...`), never before, or the apply aborts with `undefined_function`. Its
production-safe equivalent (`20260729130000`) is already applied, so nothing is exposed in
the meantime.

## 11. Hosted-Supabase gotchas (do not relearn these the hard way)

These bit the CRM production cutover (2026-06-21). PM/PIM will hit the same ones.

- **PostgREST schema exposure is control-plane config, NOT SQL.** The
  `alter role authenticator set pgrst.db_schemas = ...` + `notify pgrst,'reload config'`
  statements in `20260621151419_crm_rls_realtime.sql` do **not** take effect on
  hosted Supabase — the platform overrides them. To expose non-default schemas
  (`api, crm, pim, core`) you must call the Management API:
  `PATCH https://api.supabase.com/v1/projects/{ref}/postgrest`
  with `{"db_schema":"public,graphql_public,api,crm,pim,core"}`. It is a per-project
  setting; **re-confirm it after any project restore/clone**, and set it on the
  preview branch too. If supabase-js suddenly 404s on `api.*`/`crm.*`, check this first.
- **`service_role` has no rights on non-`public` schemas by default.** Server-side
  scripts/workers using the service-role key get "permission denied for schema core/crm"
  until granted. The grants live in `20260621164759_service_role_grants.sql`
  (usage + ALL on tables/sequences for `app, core, crm, pim, plm, ingest, api`,
  plus default privileges). Re-run/verify after adding new schemas.
- **Supabase Auth has one `site_url`; every app needs explicit redirect allowlist entries.**
  The production project's Auth `site_url` is `https://crm.designflow.app`, so OAuth
  flows for PM/DAM/SG/master-data apps must pass an explicit app-origin `redirectTo`
  and that origin must be in `uri_allow_list`. Keep bare origin, trailing-slash origin,
  and `/**` wildcard entries for `crm`, `crm-dev`, `pm`, `pm-dev`, `pm-ci`, `dam`,
  `sg`, and `master` designflow hosts. If Microsoft SSO from one app lands on CRM,
  check `GET /v1/projects/qsllyeztdwjgirsysgai/config/auth` before changing frontend
  routing.
- **Ingested domains are never customers.** `crm.ingested_domain` is CRM-private
  email triage data only. It must not FK to, promote into, source-ref, join as,
  feed picker lists for, or otherwise associate with `core.customer`. The
  corrective migration `20260629034500_remove_ingested_domain_customer_association.sql`
  removed `api.customer_list`, `crm.promote_ingested_domain(...)`,
  `crm.ingested_domain.promoted_customer_id`, and all legacy-ingest source refs
  customer source refs after 3,741 polluted refs were found in production.
- **`unique nulls not distinct (external_source, external_id)`** on `crm.*` and
  `core.*` tables means you cannot bulk-insert many rows with both columns NULL —
  the second NULL/NULL row collides. Importers must set a real
  `external_source` and a unique `external_id` per row.
- **Cross-schema FKs (e.g. `crm.department.company_id → core.company`) are real and
  enforced**, but PostgREST embed syntax (`select=...,company:company_id(...)`)
  may report "no relationship found" because the schema cache does not auto-detect
  cross-schema FKs. The constraint is still there — verify with `pg_constraint`,
  not with a failed embed.
- **An RLS policy is NOT a table GRANT.** A `for all`/`crm_write`-style policy lets
  a role write *rows it is allowed to*, but Postgres still checks the table-level
  privilege first. The baseline only ran `grant select on all tables in schema crm
  to authenticated` (reads), and `grant ... on all tables` does not cover tables
  created later. So a browser `insert`/`update`/`delete` against a `crm.*` table that
  has `crm_write` but no DML grant fails with `permission denied for table ... (42501)`
  — distinct from an RLS rejection (`new row violates row-level security policy`).
  Every directly-written `crm.*` table needs an explicit `grant insert, update, delete
  ... to authenticated` alongside its policy; see
  `20260715220500_grant_crm_write_dml_to_authenticated.sql` and
  `docs/app-migration-notes/popcrm-web-20260716.md`.
- **Add a policy only where row security is on (issue #8171).** Postgres ignores a policy
  while `relrowsecurity` is off; the grant alone gives the access. The `dflow_prod` tables
  have row security off by design, because their services sign in with their own logins. So
  a read for Oracle or any other login there is only `grant select (<columns>)`: never add
  a policy, and never switch row security on to make one work. Check first:
  `select relrowsecurity from pg_class where oid = '<schema>."<table>"'::regclass;`. If it
  is on, the login needs both the grant and a policy. Do not copy the policy from the older
  Oracle read migrations (`20261225172445`, `20261225172447`, `20261225193804`,
  `20261226163600`, `20261226165710`); `20261226233948` removed those. The advisory step
  "Look for access rules with no effect" in the database contract tests warns about a new one.
- **Admin-only read RPCs cannot be live-proven with the read-only role (#3947, #4081,
  2026-10-08).** `api.db_data_admin_*` list functions refuse the read-only inspection role.
  The working proof method: one production transaction, `set local role authenticated` with
  the JWT claims of an active administrator, page the function to the end, assert, then
  `ROLLBACK`. No writes; record the method on the issue with the result.
- **A migration without its work-record file cannot promote (#3947, 2026-10-08).**
  Migration `20261008001142` merged but automatic promotion refused it because the
  matching `.agent/work/<issue>/...` work record was absent from the merged change; it had
  to be re-delivered as `20261008005647` (PR #4074) with the record included. Check the
  work-record pair is in the PR before merging, not after.

A contract test that inserts many fixture rows and then queries them must run analyze on those tables inside the same transaction. Autovacuum cannot see uncommitted rows, and an earlier rolled-back test can leave statistics saying zero rows, so the planner may pick a very slow plan. Adding analyze took one test from 83-118 s in the forced slow state to 4-5 s without changing any assertion.

Evidence: supabase/tests/dam_search_total_group_files_contracts.sql

<!-- kb-decision {"id":"shared-db.slow-contract-test-statistics-slow-contract-tests-analyze-fixture-tables","kind":"incident","scope":"slow-contract-test-statistics","authority":"application","date":"2026-12-23","status":"settled","source":"docs/agents/runbooks-credentials-cli-and-gotchas.md#11-hosted-supabase-gotchas-do-not-relearn-these-the-hard-way","terms":["slow contract test","analyze fixture rows","planner statistics","supabase/tests"],"bindings":[],"includes":["A contract test that inserts many fixture rows and then queries them must run analyze on those tables inside the same transaction. Autovacuum cannot see uncommitted rows, and an earlier rolled-back test can leave statistics saying zero rows, so the planner may pick a very slow plan. Adding analyze took one test from 83-118 s in the forced slow state to 4-5 s without changing any assertion."],"excludes":[],"exception_to":[],"supersedes":[]} -->

In a contract test, run analyze on a referenced fixture table before a bulk insert that points at it, not only before the final read. Foreign-key checks and row triggers plan their lookups during the insert, so an analyze placed later cannot help them. In one test 74 of 94 seconds of an 800,000-row insert was a single foreign-key check planned without statistics.

Evidence: supabase/tests/db_data_admin_scraped_properties_opa_groups.sql

<!-- kb-decision {"id":"shared-db.slow-contract-test-foreign-keys-slow-contract-tests-analyze-before-the-bulk-insert","kind":"incident","scope":"slow-contract-test-foreign-keys","authority":"application","date":"2026-12-23","status":"settled","source":"docs/agents/runbooks-credentials-cli-and-gotchas.md#11-hosted-supabase-gotchas-do-not-relearn-these-the-hard-way","terms":["slow contract test","foreign key check","analyze before bulk insert","planner statistics"],"bindings":[],"includes":["In a contract test, run analyze on a referenced fixture table before a bulk insert that points at it, not only before the final read. Foreign-key checks and row triggers plan their lookups during the insert, so an analyze placed later cannot help them. In one test 74 of 94 seconds of an 800,000-row insert was a single foreign-key check planned without statistics."],"excludes":[],"exception_to":[],"supersedes":[]} -->

The check `supabase/tests against an ephemeral database` may start from a copy saved by the push run on main. New migrations use the after-pass-1 copy. The after-pass-2 copy is only for an identical migration list: with newer ones the schema ends up wrong and every contract test still passes. Any other difference means the full rebuild. Repository variable CONTRACT_DB_COPY=off forces it. Close PostgreSQL with pg_ctl before copying; docker stop leaves a crashed copy.

Evidence: scripts/contract_db_copy.py

<!-- kb-decision {"id":"shared-db.contract-test-saved-copy-contract-test-database-starts-from-a-saved-copy","kind":"rule","scope":"contract-test-saved-copy","authority":"application","date":"2026-12-23","status":"settled","source":"docs/agents/runbooks-credentials-cli-and-gotchas.md#11-hosted-supabase-gotchas-do-not-relearn-these-the-hard-way","terms":["saved database copy","contract-test replay","CONTRACT_DB_COPY","pass 1 pass 2 snapshot"],"bindings":[],"includes":["The check `supabase/tests against an ephemeral database` may start from a copy saved by the push run on main. New migrations use the after-pass-1 copy. The after-pass-2 copy is only for an identical migration list: with newer ones the schema ends up wrong and every contract test still passes. Any other difference means the full rebuild. Repository variable CONTRACT_DB_COPY=off forces it. Close PostgreSQL with pg_ctl before copying; docker stop leaves a crashed copy."],"excludes":[],"exception_to":[],"supersedes":[]} -->

When pass 2 requires an object removed by a later pass-1 migration, keep the older object through pass 2 and apply the later removal before saving or testing the finished CI database.

Evidence: supabase/tests/fixtures/ci-post-replay-cleanup.sql

<!-- kb-decision {"id":"shared-db.ci-bootstrap-cleanup-clean-up-retired-ci-objects-after-pass-2","kind":"incident","scope":"ci-bootstrap-cleanup","authority":"application","date":"2026-12-28","status":"settled","source":"docs/agents/runbooks-credentials-cli-and-gotchas.md#11-hosted-supabase-gotchas-do-not-relearn-these-the-hard-way","terms":["CI baseline","pass 2 replay","retired schema objects"],"bindings":[],"includes":["When pass 2 requires an object removed by a later pass-1 migration, keep the older object through pass 2 and apply the later removal before saving or testing the finished CI database."],"excludes":[],"exception_to":[],"supersedes":[]} -->

A migration that uses create or replace on a function first made by a plain create function must stop when that function does not exist yet. Without the stop, it applies in replay pass 1 and the original then fails in pass 2 as a duplicate, which removes everything else the original creates. Start with a to_regprocedure check that raises an exception.

Evidence: supabase/migrations/20261231172516_pdf_answer_freshness.sql

<!-- kb-decision {"id":"shared-db.replay-order-function-replacement-replace-a-function-only-after-its-original-migration","kind":"incident","scope":"replay-order-function-replacement","authority":"application","date":"2026-12-31","status":"settled","source":"docs/agents/runbooks-credentials-cli-and-gotchas.md#11-hosted-supabase-gotchas-do-not-relearn-these-the-hard-way","terms":["create or replace function","replay pass 1","already exists with same argument types","contract test function does not exist"],"bindings":[],"includes":["A migration that uses create or replace on a function first made by a plain create function must stop when that function does not exist yet. Without the stop, it applies in replay pass 1 and the original then fails in pass 2 as a duplicate, which removes everything else the original creates. Start with a to_regprocedure check that raises an exception."],"excludes":[],"exception_to":[],"supersedes":[]} -->
