// Tests for the two migration guards in scripts/check-sql.sh.
//
// Guard A (added by PR #322): no two migrations may share the leading 14-digit
// version, because Supabase's ledger keys on the version alone and silently
// skips the loser. This file tests it but does not change it.
// Guard B (added here): a branch may not add a migration whose version sorts
// before the newest version already on the base branch -- that is how the
// 2026-07-28 collision on version 20260728160000 was created.
//
// The script is driven as a subprocess against throwaway fixture directories
// through its CHECK_SQL_* test seams, so these tests never touch
// supabase/migrations. One test runs the guards over the real repository to
// prove they pass as-is.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const gitBash = 'C:\\Program Files\\Git\\bin\\bash.exe'
const bashCommand = process.platform === 'win32' && existsSync(gitBash) ? gitBash : 'bash'

/** Git Bash on Windows wants forward slashes. */
const toBashPath = (p) => p.replace(/\\/g, '/')

function makeFixture(filenames) {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-sql-'))
  for (const name of filenames) {
    writeFileSync(path.join(dir, name), '-- fixture migration\nselect 1;\n')
  }
  return dir
}

/**
 * Run the migration guards in scripts/check-sql.sh.
 * `mainNewest` injects "newest version already on the base branch"; pass null
 * to let the script resolve it from git. `env` adds/overrides environment
 * variables (used to exercise the base-ref-unavailable path).
 */
function runGuards(migrationsDir, { mainNewest = null, env = {} } = {}) {
  const childEnv = {
    ...process.env,
    CHECK_SQL_MIGRATIONS_ONLY: '1',
    ...env,
  }
  if (migrationsDir) childEnv.CHECK_SQL_MIGRATION_DIR = toBashPath(migrationsDir)
  if (mainNewest) childEnv.CHECK_SQL_MAIN_NEWEST = mainNewest

  const result = spawnSync(bashCommand, ['scripts/check-sql.sh'], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: childEnv,
  })

  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  }
}

function withFixture(filenames, fn) {
  const dir = makeFixture(filenames)
  try {
    return fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}

test('passes when every migration version is unique', () => {
  withFixture(
    [
      '20260801120000_first.sql',
      '20260801130000_second.sql',
      '20260801140000_third.sql',
    ],
    (dir) => {
      const { status, stderr } = runGuards(dir, { mainNewest: '20260801100000' })
      assert.equal(status, 0, `expected a pass. stderr:\n${stderr}`)
    },
  )
})

// #5937 behavior 1: a `-- promote-by: <UTC timestamp>` header declares the
// migration's promotion deadline; the SQL guards validate it so a mistyped
// deadline can never silently lose its priority in the selector.
test('Guard C passes on a well-formed promote-by header', () => {
  withFixture(['20260801120000_urgent.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_urgent.sql'),
      '-- promote-by: 2026-11-07T03:00:00Z\nselect 1;\n')
    const { status, stderr } = runGuards(dir, { mainNewest: '20260801100000' })
    assert.equal(status, 0, `expected a pass. stderr:\n${stderr}`)
  })
})

test('Guard C fails on a malformed promote-by header and names the file', () => {
  withFixture(['20260801120000_urgent.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_urgent.sql'),
      '-- promote-by: tonight\nselect 1;\n')
    const { status, stderr } = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(status, 0)
    assert.match(stderr, /malformed promote-by deadline header/)
    assert.match(stderr, /20260801120000_urgent\.sql/)
    assert.match(stderr, /2026-11-07T03:00:00Z/)
  })
})

test('Guard C rejects a timezone-less promote-by header', () => {
  withFixture(['20260801120000_urgent.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_urgent.sql'),
      '-- promote-by: 2026-11-07T03:00:00\nselect 1;\n')
    const { status, stderr } = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(status, 0)
    assert.match(stderr, /malformed promote-by deadline header/)
  })
})

test('Guard A fails and names BOTH colliding files', () => {
  withFixture(
    [
      '20260801120000_clickup_incremental_task_import.sql',
      '20260801120000_popdam_user_tables_foreign_keys.sql',
      '20260801130000_unrelated.sql',
    ],
    (dir) => {
      const { status, stderr } = runGuards(dir, { mainNewest: '20260801100000' })
      assert.notEqual(status, 0)
      assert.match(stderr, /duplicate migration version\(s\) detected/)
      assert.match(stderr, /version 20260801120000 is claimed by/)
      assert.match(stderr, /20260801120000_clickup_incremental_task_import\.sql/)
      assert.match(stderr, /20260801120000_popdam_user_tables_foreign_keys\.sql/)
    },
  )
})

test('Guard A reports every version when more than one collides', () => {
  withFixture(
    [
      '20260801120000_a.sql',
      '20260801120000_b.sql',
      '20260801130000_c.sql',
      '20260801130000_d.sql',
    ],
    (dir) => {
      const { status, stderr } = runGuards(dir, { mainNewest: '20260801100000' })
      assert.notEqual(status, 0)
      assert.match(stderr, /version 20260801120000 is claimed by/)
      assert.match(stderr, /version 20260801130000 is claimed by/)
    },
  )
})

// There is deliberately no allowlist of "known historical duplicates". Both past
// collisions (20260722220000 and 20260728160000) are resolved on disk -- the
// superseded file was deleted after its DDL was re-issued as
// 20260728174500_clickup_incremental_task_import_reissue.sql -- so nothing needs
// grandfathering. If either version ever collides again that is a regression,
// and this test pins that it fails exactly like any other duplicate.
test('a historically-collided version is NOT grandfathered if it collides again', () => {
  withFixture(
    [
      '20260728160000_clickup_incremental_task_import.sql',
      '20260728160000_popdam_user_tables_foreign_keys.sql',
    ],
    (dir) => {
      const { status, stderr } = runGuards(dir, { mainNewest: '20260728150000' })
      assert.notEqual(status, 0)
      assert.match(stderr, /version 20260728160000 is claimed by/)
      assert.match(stderr, /20260728160000_clickup_incremental_task_import\.sql/)
      assert.match(stderr, /20260728160000_popdam_user_tables_foreign_keys\.sql/)
    },
  )
})

test('Guard B fails a backdated migration and explains the rename fix', () => {
  withFixture(['20260728120000_backdated_migration.sql'], (dir) => {
    const { status, stderr } = runGuards(dir, { mainNewest: '20260729210000' })
    assert.notEqual(status, 0)
    assert.match(stderr, /backdated migration\(s\) detected/)
    assert.match(stderr, /newest migration version already on the base branch is 20260729210000/)
    assert.match(stderr, /20260728120000_backdated_migration\.sql/)
    assert.match(stderr, /HOW TO FIX: rename each file above to a NEW 14-digit timestamp/)
    assert.match(stderr, /pure rename/)
  })
})

test('Guard B allows a migration timestamped after the base branch newest', () => {
  withFixture(['20260801120000_forward_dated_migration.sql'], (dir) => {
    const { status, stdout } = runGuards(dir, { mainNewest: '20260729210000' })
    assert.equal(status, 0)
    assert.match(stdout, /Guard B: no migration sorts before/)
  })
})

test('Guard B allows a migration stamped in the FUTURE: versions compare to each other, never to the clock (#6423)', () => {
  // A --future-minutes reservation is AHEAD of wall-clock on purpose, so the
  // backdating guard must never gain a "not yet valid" leg. This pins that:
  // the added version is one hour in the future, main's newest is "now".
  const stamp = (date) => date.toISOString().replace(/[-:T]/g, '').slice(0, 14)
  const nowVersion = stamp(new Date())
  const futureVersion = stamp(new Date(Date.now() + 60 * 60_000))
  withFixture([`${futureVersion}_future_dated_reservation.sql`], (dir) => {
    const { status, stdout } = runGuards(dir, { mainNewest: nowVersion })
    assert.equal(status, 0, `a future-dated version must pass Guard B. stdout:\n${stdout}`)
    assert.match(stdout, /Guard B: no migration sorts before/)
  })
})

test('Guard B skips with a loud warning when the base ref is unavailable', () => {
  withFixture(['20260801120000_forward_dated_migration.sql'], (dir) => {
    const { status, stderr } = runGuards(dir, {
      env: { GITHUB_BASE_REF: 'check-sql-test-branch-that-does-not-exist' },
    })
    assert.equal(status, 0, `expected a skip, not a failure. stderr:\n${stderr}`)
    assert.match(stderr, /Guard B \(backdated migration\) SKIPPED/)
    assert.match(stderr, /fetch-depth: 0/)
  })
})

test('Guard A still enforces duplicates when Guard B has to skip', () => {
  withFixture(['20260801120000_a.sql', '20260801120000_b.sql'], (dir) => {
    const { status, stderr } = runGuards(dir, {
      env: { GITHUB_BASE_REF: 'check-sql-test-branch-that-does-not-exist' },
    })
    assert.notEqual(status, 0)
    assert.match(stderr, /duplicate migration version\(s\) detected/)
  })
})

test('the real supabase/migrations directory passes both guards', () => {
  const { status, stderr } = runGuards(null)
  assert.equal(status, 0, `check-sql.sh failed on the real repo:\n${stderr}`)
})

test('verify-cost guard rejects direct and dynamic reads of plm data', () => {
  withFixture(['20260801120000_expensive_verify.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_expensive_verify.sql'), `
      -- Self-verification
      do $verify$
      begin
        execute 'select count(*) from plm.large_table';
        raise notice 'verify passed';
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /verification must not read source_capture_inventory or plm\.\* data/)
    assert.match(result.stderr, /20260801120000_expensive_verify\.sql/)
  })
})

test('verify-cost guard rejects the expensive inventory view', () => {
  withFixture(['20260801120000_inventory_verify.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_inventory_verify.sql'), `
      do $verification$
      begin
        perform count(*) from api.source_capture_inventory;
      end
      $verification$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /reads api\.source_capture_inventory/)
  })
})

test('verify-cost guard allows catalogue-only verification and ignores comments', () => {
  withFixture(['20260801120000_catalogue_verify.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_catalogue_verify.sql'), `
      -- Verification must never read plm.large_table.
      do $verify$
      begin
        if not exists (select 1 from pg_catalog.pg_class where relname = 'large_table') then
          raise exception 'verify: expected relation missing';
        end if;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.equal(result.status, 0, result.stderr)
  })
})

test('check-sql keeps the verify-cost guard wired into the required suite', () => {
  const script = readFileSync(path.join(repoRoot, 'scripts', 'check-sql.sh'), 'utf8')
  assert.match(script, /check-migration-verify-cost\.mjs/)
})

// --- Verify-cost guard: the cases external review (grok-4.6, PR #1954) found -
//
// The first version of the guard matched the NAMES anywhere inside a
// verification block. Each test below is one of the concrete slip-pasts or
// false refusals the review demonstrated. They are behavioural: every one of
// them goes through `check-sql.sh` exactly as CI does.

test('verify-cost guard sees a block declared with an explicit LANGUAGE clause', () => {
  withFixture(['20260801120000_language_verify.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_language_verify.sql'), `
      do language plpgsql $verify$
      begin
        perform count(*) from plm.large_table;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /reads a plm object/)
  })
})

test('verify-cost guard sees a block whose DO keyword is separated by a comment', () => {
  withFixture(['20260801120000_commented_verify.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_commented_verify.sql'), `
      do /* nothing to see here */ $verify$
      begin
        perform count(*) from api.source_capture_inventory;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /reads api\.source_capture_inventory/)
  })
})

test('verify-cost guard refuses a file it cannot parse instead of passing it', () => {
  withFixture(['20260801120000_decoy_tag.sql'], (dir) => {
    // A decoy dollar tag that never closes. PostgreSQL ignores it inside the
    // comment; the first version of the guard stopped scanning at it and
    // reported the file clean.
    writeFileSync(path.join(dir, '20260801120000_decoy_tag.sql'), `
      select 'do $x$ never closed';
      do $verify$
      begin
        perform count(*) from plm.large_table;
      end
      $verify$;
    `.replace("'do $x$ never closed'", "'do $x$ never closed"))
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /unterminated/)
  })
})

test('verify-cost guard refuses a verification block that reaches plm through search_path', () => {
  withFixture(['20260801120000_search_path_verify.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_search_path_verify.sql'), `
      do $verify$
      begin
        set local search_path to plm, public;
        perform count(*) from large_table;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /plm through search_path/)
  })
})

test('verify-cost guard allows catalogue lookups that merely NAME the expensive objects', () => {
  withFixture(['20260801120000_catalogue_lookups.sql'], (dir) => {
    // Every line here is the shape the guard's own documentation tells authors
    // to use. None of them reads a row. The first version refused all of them,
    // which would have blocked migration 20260820004338.
    writeFileSync(path.join(dir, '20260801120000_catalogue_lookups.sql'), `
      do $verify$
      begin
        if to_regclass('api.source_capture_inventory') is null then
          raise exception 'verify: api.source_capture_inventory is missing';
        end if;
        if pg_get_viewdef('api.source_capture_inventory'::regclass, true) not like '%capture%' then
          raise exception 'verify: the inventory view body changed';
        end if;
        if not has_table_privilege('authenticated', 'api.source_capture_inventory', 'select') then
          raise exception 'verify: the read grant is missing';
        end if;
        if to_regprocedure('plm.finalize_capture(uuid)') is null then
          raise exception 'verify: no plm.finalize_capture(uuid) routine exists';
        end if;
        if not exists (
          select 1 from information_schema.columns
          where table_schema = 'plm' and table_name = 'large_table'
        ) then
          raise exception 'verify: expected column metadata missing';
        end if;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.equal(result.status, 0, result.stderr)
  })
})

// --- Guard B2: backdated against a LIVE LEDGER (#651) ----------------------
//
// Guard B compares a branch only against the BASE BRANCH, and `main` is not
// what the databases have actually run. Measured live on 2026-08-12:
//   preview    (rjyboqwcdzcocqgmsyel): 430 applied, newest 20260812211000
//   production (qsllyeztdwjgirsysgai): 426 applied, newest 20260812020000
//   repository:                        437 migration files
//
// PREVIEW IS NOT A SUPERSET OF PRODUCTION -- 20260810140000 and 20260810180000
// are applied on production but not on preview -- so these tests deliberately
// drive the two ledgers to DIFFERENT verdicts for the SAME added version. A
// guard that took a merged or assumed-ahead view would pass them both and
// would be wrong.

/** A ledger file: one 14-digit version per line, as `select version ...` emits. */
function makeLedger(versions) {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-sql-ledger-'))
  const file = path.join(dir, 'ledger.txt')
  writeFileSync(file, versions.join('\n') + '\n')
  return file
}

/** Guard B2 needs the base VERSION SET, not just the base maximum. */
function makeBaseVersions(versions) {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-sql-base-'))
  const file = path.join(dir, 'base.txt')
  writeFileSync(file, versions.join('\n') + '\n')
  return file
}

function makeDiff(file, addedLine) {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-sql-diff-'))
  const diff = path.join(dir, 'change.diff')
  writeFileSync(diff, `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -0,0 +1 @@\n+${addedLine}\n`)
  return diff
}

function makeReplacementDiff(file, removedLine, addedLine) {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-sql-diff-'))
  const diff = path.join(dir, 'change.diff')
  writeFileSync(diff, `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-${removedLine}\n+${addedLine}\n`)
  return diff
}

function makeAddedFileDiff(file, lines) {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-sql-diff-'))
  const diff = path.join(dir, 'change.diff')
  writeFileSync(diff, `diff --git a/${file} b/${file}\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}`).join('\n')}\n`)
  return diff
}

/** A deleted file's raw diff text: `+++ /dev/null`, matching real `git diff` output. */
function deletedFileDiffText(file, lines) {
  return `diff --git a/${file} b/${file}\ndeleted file mode 100644\n--- a/${file}\n+++ /dev/null\n@@ -1,${lines.length} +0,0 @@\n${lines.map((line) => `-${line}`).join('\n')}\n`
}

/** An added file's raw diff text, for composing multi-file diffs in order. */
function addedFileDiffText(file, lines) {
  return `diff --git a/${file} b/${file}\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}`).join('\n')}\n`
}

/** Concatenate raw diff texts in order into one diff file, as `git diff` would for multiple files. */
function makeMultiFileDiff(chunks) {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-sql-diff-'))
  const diff = path.join(dir, 'change.diff')
  writeFileSync(diff, chunks.join(''))
  return diff
}

test('issue 1684 EOL guard rejects a new combined-table dependency', () => {
  withFixture(['20260801120000_fixture.sql'], (dir) => {
    const result = runGuards(dir, {
      mainNewest: '20260801100000',
      env: { CHECK_SQL_EOL_DIFF_FILE: toBashPath(makeDiff('apps/example/query.ts', 'select * from core.properties_and_characters')) },
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /net-new runtime or migration references/)
  })
})

test('issue 1684 EOL guard permits maintenance with no net-new dependency', () => {
  withFixture(['20260801120000_fixture.sql'], (dir) => {
    const result = runGuards(dir, {
      mainNewest: '20260801100000',
      env: { CHECK_SQL_EOL_DIFF_FILE: toBashPath(makeReplacementDiff('apps/example/query.ts', 'select * from core.properties_and_characters', 'select id from "core"."properties_and_characters"')) },
    })
    assert.equal(result.status, 0, result.stderr)
  })
})

test('issue 1684 EOL guard catches quoted and search-path-relative references', () => {
  for (const addedLine of ['select * from "core"."properties_and_characters"', 'set search_path = core; select * from properties_and_characters']) {
    withFixture(['20260801120000_fixture.sql'], (dir) => {
      const result = runGuards(dir, {
        mainNewest: '20260801100000',
        env: { CHECK_SQL_EOL_DIFF_FILE: toBashPath(makeDiff('apps/example/query.sql', addedLine)) },
      })
      assert.notEqual(result.status, 0)
    })
  }
})

test('issue 1684 EOL guard does not confuse the separate dflow tables with core', () => {
  withFixture(['20260801120000_fixture.sql'], (dir) => {
    const result = runGuards(dir, {
      mainNewest: '20260801100000',
      env: { CHECK_SQL_EOL_DIFF_FILE: toBashPath(makeDiff('apps/example/query.sql', 'select * from dflow.properties_and_characters union all select * from "dflow_prod"."properties_and_characters"')) },
    })
    assert.equal(result.status, 0, result.stderr)
  })
})

test('issue 1684 EOL guard permits a declared replacement body for an existing RPC dependency', () => {
  withFixture(['20260801120000_fixture.sql'], (dir) => {
    const diff = makeAddedFileDiff('supabase/migrations/20260828000000_maintain_tree.sql', [
      '-- maintains-eol-dependency: function api.db_data_admin_licensor_property_tree',
      'create or replace function api.db_data_admin_licensor_property_tree() returns bigint language sql as $body$',
      '  select count(*) from "core"."properties_and_characters";',
      '$body$;',
    ])
    const result = runGuards(dir, { mainNewest: '20260801100000', env: { CHECK_SQL_EOL_DIFF_FILE: toBashPath(diff) } })
    assert.equal(result.status, 0, result.stderr)
  })
})

test('issue 1684 EOL guard rejects undeclared or out-of-body references in a maintenance migration', () => {
  for (const lines of [
    ['create or replace function api.db_data_admin_licensor_property_tree() returns bigint language sql as $body$', 'select count(*) from core.properties_and_characters;', '$body$;'],
    ['-- maintains-eol-dependency: function api.db_data_admin_licensor_property_tree', 'create or replace function api.db_data_admin_licensor_property_tree() returns bigint language sql as $body$', 'select 1;', '$body$;', 'select * from properties_and_characters;'],
  ]) {
    withFixture(['20260801120000_fixture.sql'], (dir) => {
      const diff = makeAddedFileDiff('supabase/migrations/20260828000000_bad_maintenance.sql', lines)
      const result = runGuards(dir, { mainNewest: '20260801100000', env: { CHECK_SQL_EOL_DIFF_FILE: toBashPath(diff) } })
      assert.notEqual(result.status, 0)
    })
  }
})

test('issue 1684 EOL guard allows only its exact transition migrations', () => {
  withFixture(['20260801120000_fixture.sql'], (dir) => {
    for (const file of [
      'supabase/migrations/20260827222039_eol_core_properties_and_characters.sql',
      'supabase/migrations/20260829004145_separate_property_and_character.sql',
    ]) {
      const result = runGuards(dir, {
        mainNewest: '20260801100000',
        env: { CHECK_SQL_EOL_DIFF_FILE: toBashPath(makeDiff(file, 'drop table core.properties_and_characters;')) },
      })
      assert.equal(result.status, 0, result.stderr)
    }
  })
})

// Regression coverage for a bug an independent review of PR #1712 found:
// the allowlist for the final #1684 separation migration named an OLD,
// superseded filename, and a separate parser bug (see below) was masking
// the guard failure that mismatch should have produced.
test('issue 1684 EOL guard allows the current final separation migration by its exact reserved filename', () => {
  withFixture(['20260801120000_fixture.sql'], (dir) => {
    const result = runGuards(dir, {
      mainNewest: '20260801100000',
      env: {
        CHECK_SQL_EOL_DIFF_FILE: toBashPath(
          makeDiff('supabase/migrations/20260829004145_separate_property_and_character.sql', 'drop table core.properties_and_characters restrict;'),
        ),
      },
    })
    assert.equal(result.status, 0, result.stderr)
  })
})

test('issue 1684 EOL guard rejects the OLD superseded filename for the final separation migration', () => {
  withFixture(['20260801120000_fixture.sql'], (dir) => {
    const result = runGuards(dir, {
      mainNewest: '20260801100000',
      env: {
        CHECK_SQL_EOL_DIFF_FILE: toBashPath(
          makeDiff('supabase/migrations/20260827224649_separate_property_and_character.sql', 'drop table core.properties_and_characters restrict;'),
        ),
      },
    })
    assert.notEqual(result.status, 0, 'a stale/renamed filename must not ride on the allowlist')
    assert.match(result.stderr, /net-new runtime or migration references/)
  })
})

// Regression coverage for the parser bug that masked the filename mismatch
// above on PR #1712: a deleted file's removed lines were attributed to
// whichever file the parser last saw `+++ b/...` for, because a deleted
// file's own hunk header is `+++ /dev/null` and never matches that regex.
// On PR #1712 the deleted test file
// supabase/tests/core_properties_and_characters_eol.sql sorted immediately
// after the final migration file in the diff, so its 65 removed references
// were subtracted from the migration's own net-new count -- turning a real
// violation into an apparent pass.
test('issue 1684 EOL guard does not let a deleted file after it mask a migration violation', () => {
  withFixture(['20260801120000_fixture.sql'], (dir) => {
    const diff = makeMultiFileDiff([
      // Not on the allowlist -- this must fail on its own net-new references.
      addedFileDiffText('supabase/migrations/20260829000000_unrelated_migration.sql', [
        'drop table core.properties_and_characters restrict;',
        'drop table core.properties_and_characters restrict;',
        'drop table core.properties_and_characters restrict;',
        'drop table core.properties_and_characters restrict;',
      ]),
      deletedFileDiffText('supabase/tests/core_properties_and_characters_eol.sql', [
        'select * from core.properties_and_characters;',
        'select * from core.properties_and_characters;',
        'select * from core.properties_and_characters;',
        'select * from core.properties_and_characters;',
      ]),
    ])
    const result = runGuards(dir, { mainNewest: '20260801100000', env: { CHECK_SQL_EOL_DIFF_FILE: toBashPath(diff) } })
    assert.notEqual(result.status, 0, 'the deleted test file must never absorb another file\'s net-new references')
    assert.match(result.stderr, /net-new runtime or migration references/)
    assert.match(result.stderr, /20260829000000_unrelated_migration\.sql: reference count increased by 4/)
  })
})

const baseEnv = () => ({ CHECK_SQL_BASE_VERSIONS: toBashPath(makeBaseVersions(['20260101000000'])) })

test('Guard B2 passes a migration timestamped after everything the ledger holds', () => {
  const dir = makeFixture(['20260101000000_base.sql', '20260899000000_new.sql'])
  const result = runGuards(dir, {
    env: {
      ...baseEnv(),
      CHECK_SQL_PREVIEW_LEDGER: toBashPath(makeLedger(['20260812200000', '20260812211000'])),
    },
  })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Guard B2: no added migration is behind or duplicated in preview/)
  assert.match(result.stdout, /2 applied, newest 20260812211000/)
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

test('Guard B2 CATCHES THE #651 BLIND SPOT: passes Guard B, behind the live ledger', () => {
  // The whole point of the issue. 20260812100000 sorts AFTER the base branch's
  // newest (20260101000000), so Guard B clears it -- and it is behind what
  // preview has already applied, so it would apply out of order or be skipped.
  const dir = makeFixture(['20260101000000_base.sql', '20260812100000_new.sql'])
  const result = runGuards(dir, {
    env: {
      ...baseEnv(),
      CHECK_SQL_PREVIEW_LEDGER: toBashPath(makeLedger(['20260812200000', '20260812211000'])),
    },
  })
  assert.match(result.stdout, /Guard B: no migration sorts before/, 'Guard B must CLEAR it')
  assert.equal(result.status, 1, 'Guard B2 must fail it')
  assert.match(result.stderr, /sort BEFORE what preview has already applied/)
  assert.match(result.stderr, /20260812100000/)
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

test('Guard B2 evaluates EACH ledger independently -- preview is not a superset of production', () => {
  // Same added version, two live environments, two different correct answers.
  // 20260812100000 is behind preview's newest (20260812211000) but ahead of
  // production's (20260812020000). Merging the ledgers, or trusting whichever
  // looks ahead, would lose one of these verdicts.
  const dir = makeFixture(['20260101000000_base.sql', '20260812100000_new.sql'])
  const result = runGuards(dir, {
    env: {
      ...baseEnv(),
      CHECK_SQL_PREVIEW_LEDGER: toBashPath(makeLedger(['20260812200000', '20260812211000'])),
      // The two versions production has and preview does not are REAL.
      CHECK_SQL_PRODUCTION_LEDGER: toBashPath(
        makeLedger(['20260810140000', '20260810180000', '20260812020000']),
      ),
    },
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /sort BEFORE what preview has already applied/)
  assert.match(result.stdout, /no added migration is behind or duplicated in production/)
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

test('Guard B2 fails a version that is ALREADY IN the ledger', () => {
  // The silent-skip class: the version is in supabase_migrations already, so
  // the file never runs and the push still reports success.
  const dir = makeFixture(['20260101000000_base.sql', '20260812211000_dup.sql'])
  const result = runGuards(dir, {
    env: {
      ...baseEnv(),
      CHECK_SQL_PREVIEW_LEDGER: toBashPath(makeLedger(['20260812200000', '20260812211000'])),
    },
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /ALREADY APPLIED in preview/)
  assert.match(result.stderr, /SILENTLY SKIPPED/)
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

test('Guard B2 ignores versions the branch did not add', () => {
  // Seven files already on main (20260810140000 ... 20260811070000) are pending
  // in preview and ALL sort below preview's newest. Checking every local file
  // rather than only the added ones would fail this guard on main itself, and
  // a guard that is red on an untouched branch gets switched off.
  const dir = makeFixture(['20260101000000_base.sql', '20260810140000_already_on_main.sql'])
  const result = runGuards(dir, {
    env: {
      CHECK_SQL_BASE_VERSIONS: toBashPath(makeBaseVersions(['20260101000000', '20260810140000'])),
      CHECK_SQL_PREVIEW_LEDGER: toBashPath(makeLedger(['20260812211000'])),
    },
  })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Guard B2: no added migration is behind or duplicated in preview/)
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

test('Guard B2 REFUSES to read an unparseable ledger as an empty one', () => {
  // NO SILENT FAILURES. An empty read would make every added version look new
  // and clear the guard -- the false-clear shape this repository keeps hitting.
  const dir = makeFixture(['20260101000000_base.sql', '20260899000000_new.sql'])
  const ledgerDir = mkdtempSync(path.join(tmpdir(), 'check-sql-ledger-'))
  const ledger = path.join(ledgerDir, 'garbage.txt')
  writeFileSync(ledger, 'ERROR: connection refused\n')
  const result = runGuards(dir, {
    env: { ...baseEnv(), CHECK_SQL_PREVIEW_LEDGER: toBashPath(ledger) },
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /contains no 14-digit versions/)
  assert.match(result.stderr, /Refusing to treat an unreadable ledger as an empty one/)
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

test('Guard B2 fails when a ledger file is NAMED but absent', () => {
  // Naming a file that is not there is a wiring fault, not an absence, and
  // must not degrade to the "not configured" warning path.
  const dir = makeFixture(['20260101000000_base.sql', '20260899000000_new.sql'])
  const result = runGuards(dir, {
    env: { ...baseEnv(), CHECK_SQL_PREVIEW_LEDGER: '/nonexistent/ledger.txt' },
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /ledger file \/nonexistent\/ledger\.txt does not exist/)
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

test('Guard B2 WARNS LOUDLY when unconfigured, and fails under CHECK_SQL_REQUIRE_LEDGER', () => {
  // Doing nothing quietly is precisely the #651 defect, so the unconfigured
  // path is never silent. CI, where the credentials exist, sets the strict
  // variable so the absence is fatal rather than advisory.
  const dir = makeFixture(['20260101000000_base.sql', '20260899000000_new.sql'])

  const lenient = runGuards(dir, { env: baseEnv() })
  assert.equal(lenient.status, 0, lenient.stderr)
  assert.match(lenient.stderr, /Guard B2 \(backdated against a LIVE LEDGER\) did not run/)
  assert.match(lenient.stderr, /CHECK_SQL_PREVIEW_DB_URL/)

  const strict = runGuards(dir, { env: { ...baseEnv(), CHECK_SQL_REQUIRE_LEDGER: '1' } })
  assert.equal(strict.status, 1)
  assert.match(strict.stderr, /is set, so this is an ERROR rather than a warning/)
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

test('Guard B2 refuses to run when the ADDED set cannot be determined', () => {
  // Without the base ref there is no way to tell which versions this branch
  // adds, and checking every local file would fail on main. Configuring a
  // ledger and then silently checking nothing is the failure being fixed.
  const dir = makeFixture(['20260101000000_base.sql', '20260899000000_new.sql'])
  const result = runGuards(dir, {
    mainNewest: '20260101000000',
    env: { CHECK_SQL_PREVIEW_LEDGER: toBashPath(makeLedger(['20260812211000'])) },
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /could not be determined/)
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

test('issue 1235 rejects every unsafe expected-count template shape', () => {
  for (const sql of [
    `do $$ begin if v_expected_counts ? 'assets' and (v_expected_counts ->> 'assets')::numeric <> 1 then null; end if; end $$;`,
    `do $$ declare v_count bigint; begin v_count := (v_expected_counts ->> 'assets')::bigint; end $$;`,
    `do $$ begin if p_expected_counts ? v_key and (p_expected_counts ->> v_key)::numeric > 0 then null; end if; end $$;`,
  ]) {
    withFixture(['20260899000000_bad_expected_count.sql'], (dir) => {
      writeFileSync(path.join(dir, '20260899000000_bad_expected_count.sql'), sql)
      const result = runGuards(dir, { env: baseEnv() })
      assert.equal(result.status, 1, `unsafe shape passed:\n${sql}`)
      assert.match(result.stderr, /unsafe expected-count JSON pattern detected/)
    })
  }
})

test('issue 1235 permits a typed JSON number assigned through numeric', () => {
  withFixture(['20260899000000_safe_expected_count.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260899000000_safe_expected_count.sql'), `
      do $$ declare v_count bigint; begin
        if jsonb_typeof(v_expected_counts -> 'assets') <> 'number' then raise exception 'bad count'; end if;
        v_count := (v_expected_counts ->> 'assets')::numeric::bigint;
      end $$;
    `)
    const result = runGuards(dir, { env: baseEnv() })
    assert.equal(result.status, 0, result.stderr)
  })
})

// ---------------------------------------------------------------------------
// ISSUE #2130. Four shapes the verify-cost guard could not see. Each of these
// migrations reads exactly what the guard exists to refuse; each one passed.
// ---------------------------------------------------------------------------

test('verify-cost guard sees a read inside an ESCAPE string handed to execute', () => {
  withFixture(['20260801120000_escape_string_verify.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_escape_string_verify.sql'), `
      do $verify$
      begin
        execute E'select count(*) from plm.large_table';
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /reads a plm object/)
  })
})

test('verify-cost guard reads an escape string as ONE literal, not two', () => {
  // The backslash escape must not close the literal early. If it did, the text
  // after it would be scanned as if it were SQL and the file would be refused
  // for a read that is really inside a message.
  withFixture(['20260801120000_escape_message.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_escape_message.sql'), `
      do $verify$
      begin
        raise exception E'verify: the operator\\'s count from plm.large_table was wrong';
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.equal(result.status, 0, result.stderr)
  })
})

test('verify-cost guard sees TRUNCATE spelled with the optional TABLE keyword', () => {
  withFixture(['20260801120000_truncate_table_verify.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_truncate_table_verify.sql'), `
      do $verify$
      begin
        truncate table plm.large_table;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /reads a plm object/)
  })
})

test('verify-cost guard finds the DO keyword past a long comment', () => {
  withFixture(['20260801120000_long_lead_verify.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_long_lead_verify.sql'), `
      do /* ${'why this verification exists. '.repeat(40)} */ $verify$
      begin
        perform count(*) from plm.large_table;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /reads a plm object/)
  })
})

test('verify-cost guard refuses a statement-level search_path set before the block', () => {
  withFixture(['20260801120000_file_scope_search_path.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_file_scope_search_path.sql'), `
      set search_path to plm, public;
      do $verify$
      begin
        perform count(*) from large_table;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /statement-level search_path/)
  })
})

test('verify-cost guard allows the SET search_path ATTRIBUTE of a function', () => {
  // 223 migrations in this repository carry this clause. It is scoped to the
  // function it defines and cannot change what a later block resolves, so
  // refusing it would refuse the repository's ordinary way of writing SQL.
  withFixture(['20260801120000_function_search_path.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_function_search_path.sql'), `
      create or replace function api.f() returns void
        language sql
        set search_path = plm, core, public
      as $body$ select 1 $body$;
      do $verify$
      begin
        if to_regprocedure('api.f()') is null then
          raise exception 'verify: api.f() is missing';
        end if;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.equal(result.status, 0, result.stderr)
  })
})

test('verify-cost guard refuses SET SESSION search_path inside the block', () => {
  // The in-block rule and the file-scope rule must agree on the spellings they
  // recognise; `session` was only in the second one (external review, PR #2139).
  withFixture(['20260801120000_session_search_path.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_session_search_path.sql'), `
      do $verify$
      begin
        set session search_path to plm;
        perform count(*) from large_table;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /plm through search_path/)
  })
})

test('verify-cost guard reads a QUOTED search_path value', () => {
  // The schema name sits inside a string literal, whose contents the scannable
  // view blanks. Matching the keywords there but reading the VALUE from the
  // comment-only mask is what sees it (external review, PR #2139).
  withFixture(['20260801120000_quoted_search_path.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_quoted_search_path.sql'), `
      set search_path to 'plm';
      do $verify$
      begin
        perform count(*) from large_table;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /statement-level search_path/)
  })
})

test('verify-cost guard refuses set_config of search_path to plm', () => {
  withFixture(['20260801120000_set_config_search_path.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_set_config_search_path.sql'), `
      do $verify$
      begin
        perform set_config('search_path', 'plm', false);
        perform count(*) from large_table;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /plm through search_path/)
  })
})

test('verify-cost guard sees REFRESH MATERIALIZED VIEW as a read', () => {
  withFixture(['20260801120000_refresh_matview.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_refresh_matview.sql'), `
      do $verify$
      begin
        refresh materialized view concurrently plm.big_rollup;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /reads a plm object/)
  })
})

test('verify-cost guard finds the DO keyword past a comment longer than any window', () => {
  // 20 000 characters was the previous window. The lead is now trimmed before it
  // is read, so the distance no longer decides anything (external review, PR #2139).
  withFixture(['20260801120000_very_long_lead.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_very_long_lead.sql'), `
      do /* ${'why this verification exists. '.repeat(1200)} */ $verify$
      begin
        perform count(*) from plm.large_table;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /reads a plm object/)
  })
})

test('verify-cost guard finds DO past a long comment in the LANGUAGE gap', () => {
  // The comment sits BETWEEN `do` and `language`, so `language plpgsql` survives at
  // the end of the lead and the blanked comment pushes `do` out of any tail window.
  // Collapsing the whitespace before reading the tail is what sees it.
  withFixture(['20260801120000_language_gap_lead.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_language_gap_lead.sql'), `
      do /* ${'why this verification exists. '.repeat(40)} */ language plpgsql $verify$
      begin
        perform count(*) from plm.large_table;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /reads a plm object/)
  })
})

test('verify-cost guard reads a LINE-WRAPPED search_path value', () => {
  // The value begins on the line after `to`. Delimiting it without skipping the
  // leading whitespace first cut it off at its own opening newline and read it as
  // empty, so the set passed.
  withFixture(['20260801120000_wrapped_search_path.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_wrapped_search_path.sql'), `
      do $verify$
      begin
        set local search_path to
          plm, public;
        perform count(*) from large_table;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /plm through search_path/)
  })
})

test('verify-cost guard refuses SELECT set_config standing before the block', () => {
  // `select set_config(...)` is the ONLY valid file-scope spelling, and it never
  // begins a statement -- so the statement-start test, which exists to spare the SET
  // ATTRIBUTE of a CREATE FUNCTION, must not be applied to it.
  withFixture(['20260801120000_file_scope_set_config.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_file_scope_set_config.sql'), `
      select set_config('search_path', 'plm', false);
      do $verify$
      begin
        perform count(*) from large_table;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /statement-level search_path/)
  })
})

test('verify-cost guard sees VACUUM and CLUSTER written with their options', () => {
  withFixture(['20260801120000_vacuum_options.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_vacuum_options.sql'), `
      do $verify$
      begin
        vacuum (analyze) plm.large_table;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /reads a plm object/)
  })
})

test('verify-cost guard sees REINDEX table and index forms', () => {
  for (const [name,statement] of [
    ['table', 'reindex table plm.large_table;'],
    ['index-options', 'reindex (verbose) index concurrently plm.large_index;'],
  ]) withFixture([`20260801120000_reindex_${name}.sql`], (dir) => {
    writeFileSync(path.join(dir, `20260801120000_reindex_${name}.sql`), `
      do $verify$
      begin
        ${statement}
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /reads a plm object/)
  })
})

test('verify-cost guard sees a quoted LANGUAGE name on a DO block', () => {
  withFixture(['20260801120000_quoted_language.sql'], (dir) => {
    writeFileSync(path.join(dir, '20260801120000_quoted_language.sql'), `
      do language "plpgsql" $verify$
      begin
        perform count(*) from plm.large_table;
      end
      $verify$;
    `)
    const result = runGuards(dir, { mainNewest: '20260801100000' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /reads a plm object/)
  })
})

// Issue #3280 governed review (grok-4.6): a merge_group run checks out the queue
// group commit SHA, so no origin/<base> remote tracking ref is created even at
// fetch-depth: 0. The EOL guard used to hard-fail there. It must now fetch the
// base branch explicitly, and must still fail closed when nothing can resolve it.
function makeDetachedCheckoutRepo() {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-sql-mq-'))
  const upstream = path.join(dir, 'upstream.git')
  const work = path.join(dir, 'work')
  const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8' })
  spawnSync('git', ['init', '--bare', '-b', 'main', upstream], { encoding: 'utf8' })
  spawnSync('git', ['init', '-b', 'main', work], { encoding: 'utf8' })
  mkdirSync(path.join(work, 'scripts'), { recursive: true })
  mkdirSync(path.join(work, 'supabase', 'migrations'), { recursive: true })
  writeFileSync(path.join(work, 'supabase/migrations/20260101000000_seed.sql'), ['-- seed','select 1;',''].join(String.fromCharCode(10)))
  cpSync(path.join(repoRoot, 'scripts'), path.join(work, 'scripts'), { recursive: true })
  git(work, 'config', 'user.email', 'test@example.com')
  git(work, 'config', 'user.name', 'test')
  git(work, 'add', '-A')
  git(work, 'commit', '-m', 'seed')
  git(work, 'remote', 'add', 'origin', toBashPath(upstream))
  git(work, 'push', 'origin', 'main')
  const head = git(work, 'rev-parse', 'HEAD').stdout.trim()
  // Reproduce the merge_group checkout: detached at a SHA, with every
  // origin/* remote tracking ref removed. The objects are present; the ref is not.
  git(work, 'checkout', '--detach', head)
  git(work, 'branch', '-D', 'main')
  git(work, 'update-ref', '-d', 'refs/remotes/origin/main')
  return { dir, work }
}

function runEolGuardIn(work, env = {}) {
  return spawnSync(bashCommand, ['scripts/check-sql.sh'], {
    cwd: work,
    encoding: 'utf8',
    env: { ...process.env, CHECK_SQL_MIGRATIONS_ONLY: '1', GITHUB_BASE_REF: '', ...env },
  })
}

test('issue 3280 EOL guard fetches the base branch when no origin/main ref exists', () => {
  const { dir, work } = makeDetachedCheckoutRepo()
  try {
    const result = runEolGuardIn(work)
    assert.ok(
      !String(result.stderr).includes('EOL guard cannot resolve base'),
      `EOL guard should have fetched the base branch, stderr was: ${result.stderr}`,
    )
    // Round 2 (muse-spark-1.3-contributor): asserting only the ABSENCE of the
    // error string would pass if the guard died for some other reason. Assert
    // the run actually succeeded.
    assert.equal(result.status, 0, `guards should have passed, stderr was: ${result.stderr}`)
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})

test('issue 3280 EOL guard still fails closed when the base cannot be fetched at all', () => {
  const { dir, work } = makeDetachedCheckoutRepo()
  try {
    spawnSync('git', ['remote', 'remove', 'origin'], { cwd: work, encoding: 'utf8' })
    const result = runEolGuardIn(work)
    assert.ok(
      String(result.stderr).includes('EOL guard cannot resolve base'),
      `EOL guard should have failed closed, stderr was: ${result.stderr}`,
    )
    assert.notEqual(result.status, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})

// ---------------------------------------------------------------------------
// PG* env transport (issue #3944): the connection URI must NEVER appear in
// psql's process argv.  These tests stub psql on PATH and capture its argv +
// environment to prove the URL stays out of argv and the PG* variables carry
// the connection target instead.
// ---------------------------------------------------------------------------

function makePsqlStubDir() {
  const dir = mkdtempSync(path.join(tmpdir(), 'psql-stub-'))
  const capture = path.join(dir, 'capture.txt')
  // A shell stub (works under Git Bash on Windows and plain bash on Linux)
  // that records its argv and the PG* environment, then succeeds.
  const stub = `#!/usr/bin/env bash
{
  echo "ARGV: $*"
  echo "PGHOST=\${PGHOST:-}"
  echo "PGPORT=\${PGPORT:-}"
  echo "PGUSER=\${PGUSER:-}"
  echo "PGPASSWORD=\${PGPASSWORD:-}"
  echo "PGDATABASE=\${PGDATABASE:-}"
  echo "PGSSLMODE=\${PGSSLMODE:-}"
} > "${toBashPath(capture)}"
exit 0
`
  writeFileSync(path.join(dir, 'psql'), stub, { mode: 0o755 })
  return { dir, capture }
}

function runGuardsWithPsqlStub(migrationsDir, env) {
  const { dir: stubDir, capture } = makePsqlStubDir()
  try {
    const childEnv = {
      ...process.env,
      CHECK_SQL_MIGRATIONS_ONLY: '1',
      PATH: `${stubDir}${path.delimiter}${process.env.PATH}`,
      ...env,
    }
    if (migrationsDir) childEnv.CHECK_SQL_MIGRATION_DIR = toBashPath(migrationsDir)
    // Provide a fake base-versions file so Guard B2 scope is known and the
    // ledger query path is exercised.
    const baseFile = path.join(stubDir, 'base-versions.txt')
    writeFileSync(baseFile, '20260101000000\n')
    childEnv.CHECK_SQL_BASE_VERSIONS = toBashPath(baseFile)
    childEnv.CHECK_SQL_MAIN_NEWEST = '20260101000000'

    const result = spawnSync(bashCommand, ['scripts/check-sql.sh'], {
      cwd: repoRoot,
      encoding: 'utf8',
      env: childEnv,
    })
    const captured = existsSync(capture) ? readFileSync(capture, 'utf8') : ''
    return { status: result.status, stderr: result.stderr ?? '', captured }
  } finally {
    rmSync(stubDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}

test('pg_url_to_env: URL never appears in psql argv; PG* env carries the target', () => {
  withFixture(
    ['20260301120000_a.sql', '20260301130000_b.sql'],
    (dir) => {
      const secretUrl = 'postgresql://admin:s3cretpass@db.example.com:5432/ledgerdb'
      const { captured, status, stderr } = runGuardsWithPsqlStub(dir, {
        CHECK_SQL_PREVIEW_DB_URL: secretUrl,
      })
      assert.ok(captured.length > 0, `psql stub should have been invoked. stderr:\n${stderr}`)
      // Split capture: ARGV line vs PG* env lines.
      const argvLine = captured.split('\n').find(l => l.startsWith('ARGV:')) ?? ''
      assert.ok(
        !argvLine.includes('s3cretpass'),
        `password must never appear in psql argv:\n${argvLine}`,
      )
      assert.ok(
        !argvLine.includes('postgresql://'),
        `connection URI must never appear in psql argv:\n${argvLine}`,
      )
      assert.ok(
        !argvLine.includes('db.example.com'),
        `host must not appear in psql argv (use PGHOST env):\n${argvLine}`,
      )
      // PG* env must carry the full connection target.
      assert.match(captured, /PGHOST=db\.example\.com/)
      assert.match(captured, /PGPORT=5432/)
      assert.match(captured, /PGUSER=admin/)
      assert.match(captured, /PGPASSWORD=s3cretpass/)
      assert.match(captured, /PGDATABASE=ledgerdb/)
    },
  )
})

test('pg_url_to_env: DATABASE_URL migration path uses PG* env, not argv', () => {
  const { dir: stubDir, capture } = makePsqlStubDir()
  try {
    // Build a minimal fixture with the four required files.
    const migDir = path.join(stubDir, 'migrations')
    mkdirSync(migDir, { recursive: true })
    const required = [
      '20260621150714_foundation.sql',
      '20260621150815_app_core.sql',
      '20260621151024_domain_tables.sql',
      '20260621151155_api_rls_realtime.sql',
    ]
    writeFileSync(path.join(migDir, required[0]), 'create schema if not exists app;\n')
    writeFileSync(path.join(migDir, required[1]), 'create table core.company (id int);\n')
    writeFileSync(path.join(migDir, required[2]), 'create table pim.product (id int);\n')
    writeFileSync(path.join(migDir, required[3]), [
      'create or replace view api.pm_product_board as select 1;',
      'enable row level security;',
    ].join('\n'))

    const baseFile = path.join(stubDir, 'base-versions.txt')
    writeFileSync(baseFile, '20260101000000\n')

    const childEnv = {
      ...process.env,
      PATH: `${stubDir}${path.delimiter}${process.env.PATH}`,
      CHECK_SQL_MIGRATION_DIR: toBashPath(migDir),
      CHECK_SQL_BASE_VERSIONS: toBashPath(baseFile),
      CHECK_SQL_MAIN_NEWEST: '20260101000000',
      DATABASE_URL: 'postgresql://migrator:hunter2@disposable-db.test:6543/testdb',
    }
    const result = spawnSync(bashCommand, ['scripts/check-sql.sh'], {
      cwd: repoRoot,
      encoding: 'utf8',
      env: childEnv,
    })
    const captured = existsSync(capture) ? readFileSync(capture, 'utf8') : ''
    assert.ok(captured.length > 0, `psql stub should have been invoked. stderr:\n${result.stderr}`)
    const argvLine = captured.split('\n').find(l => l.startsWith('ARGV:')) ?? ''
    assert.ok(
      !argvLine.includes('hunter2'),
      `password must never appear in psql argv:\n${argvLine}`,
    )
    assert.ok(
      !argvLine.includes('postgresql://'),
      `connection URI must never appear in psql argv:\n${argvLine}`,
    )
    // PG* env carries the connection target.
    assert.match(captured, /PGHOST=disposable-db\.test/)
    assert.match(captured, /PGPORT=6543/)
    assert.match(captured, /PGUSER=migrator/)
    assert.match(captured, /PGPASSWORD=hunter2/)
    assert.match(captured, /PGDATABASE=testdb/)
  } finally {
    rmSync(stubDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})

test('pg_url_to_env: ambient PGHOST is swept before applying the URL target', () => {
  withFixture(
    ['20260401120000_a.sql', '20260401130000_b.sql'],
    (dir) => {
      const { captured } = runGuardsWithPsqlStub(dir, {
        CHECK_SQL_PREVIEW_DB_URL: 'postgresql://u:p@realhost:5432/db',
        PGHOST: 'attacker-host',
        PGPORT: '9999',
      })
      assert.ok(captured.length > 0, 'psql stub should have been invoked')
      // The URL-declared target must win — ambient PG* must not redirect.
      assert.match(captured, /PGHOST=realhost/)
      assert.match(captured, /PGPORT=5432/)
      assert.ok(!captured.includes('attacker-host'), `ambient PGHOST leaked through:\n${captured}`)
    },
  )
})

test('pg_url_to_env: stricter ambient PGSSLMODE survives when URL declares none', () => {
  withFixture(
    ['20260501120000_a.sql', '20260501130000_b.sql'],
    (dir) => {
      const { captured } = runGuardsWithPsqlStub(dir, {
        CHECK_SQL_PREVIEW_DB_URL: 'postgresql://u:p@host:5432/db',
        PGSSLMODE: 'verify-full',
      })
      assert.ok(captured.length > 0, 'psql stub should have been invoked')
      assert.match(captured, /PGSSLMODE=verify-full/)
    },
  )
})

test('pg_url_to_env: URL-declared sslmode wins over ambient', () => {
  withFixture(
    ['20260601120000_a.sql', '20260601130000_b.sql'],
    (dir) => {
      const { captured } = runGuardsWithPsqlStub(dir, {
        CHECK_SQL_PREVIEW_DB_URL: 'postgresql://u:p@host:5432/db?sslmode=require',
        PGSSLMODE: 'verify-full',
      })
      assert.ok(captured.length > 0, 'psql stub should have been invoked')
      assert.match(captured, /PGSSLMODE=require/)
    },
  )
})

test('pg_url_to_env: uppercase sslmode retains the declared TLS setting', () => {
  withFixture(['20260601120000_a.sql', '20260601130000_b.sql'], (dir) => {
    const { captured } = runGuardsWithPsqlStub(dir, {
      CHECK_SQL_PREVIEW_DB_URL: 'postgresql://u:p@host:5432/db?SSLMODE=verify-full',
    })
    assert.match(captured, /PGSSLMODE=verify-full/)
  })
})

test('pg_url_to_env: bracketed IPv6 host reaches PGHOST without brackets', () => {
  withFixture(['20260601120000_a.sql', '20260601130000_b.sql'], (dir) => {
    const { captured } = runGuardsWithPsqlStub(dir, {
      CHECK_SQL_PREVIEW_DB_URL: 'postgresql://u:p@[::1]:5432/db',
    })
    assert.match(captured, /PGHOST=::1/)
  })
})

test('pg_url_to_env: percent-encoded password is decoded', () => {
  withFixture(
    ['20260701120000_a.sql', '20260701130000_b.sql'],
    (dir) => {
      const { captured } = runGuardsWithPsqlStub(dir, {
        CHECK_SQL_PREVIEW_DB_URL: 'postgresql://user:p%40ss@host:5432/db',
      })
      assert.ok(captured.length > 0, 'psql stub should have been invoked')
      // p%40ss decodes to p@ss
      assert.match(captured, /PGPASSWORD=p@ss/)
    },
  )
})

// #3907 exact byte-bound catalog proof additions retain the runtime EOL guard.
test('3882 catalog evidence allowance accepts only exact new proof bytes', () => {
  const assets = ['scripts/proofs/3882-contract.json','scripts/proofs/3882-production.sql','scripts/proofs/3882-sandbox.sql']
  const blocks = assets.map(file => addedFileDiffText(file, readFileSync(path.join(repoRoot,file),'utf8').trimEnd().split('\n')).replace('\n--- /dev/null', '\nnew file mode 100644\n--- /dev/null'))
  withFixture(['20260801120000_fixture.sql'], dir => {
    const run = chunks => runGuards(dir,{mainNewest:'20260801100000',env:{CHECK_SQL_EOL_DIFF_FILE:toBashPath(makeMultiFileDiff(chunks))}})
    assert.equal(run(blocks).status,0)
    for (let i=0;i<blocks.length;i++) {
      const changed = [...blocks];changed[i] += '+select * from core.properties_and_characters;\n'
      assert.notEqual(run(changed).status,0,'altered proof bytes must refuse')
      const existing = [...blocks];existing[i]=existing[i].replace('new file mode 100644\n','')
      assert.notEqual(run(existing).status,0,'later edits must refuse')
    }
    assert.notEqual(run([...blocks,addedFileDiffText('apps/example/query.ts',['select * from core.properties_and_characters;'])]).status,0)
  })
})

// The removal-only sandbox correction must never become a filename-only bypass.
test('3890 exact removal transition permits its evidence but rejects changed bytes and unrelated dependencies', () => {
  const file = 'supabase/migrations/20261006203846_move_designflow_sandbox_properties_to_dflow.sql'
  const lines = readFileSync(path.join(repoRoot, file), 'utf8').trimEnd().split('\n')
  withFixture(['20260801120000_fixture.sql'], dir => {
    const transition = addedFileDiffText(file, lines).replace("\n--- /dev/null", "\nnew file mode 100644\n--- /dev/null")
    const evidence = addedFileDiffText('.agent/work/3890/4/contract.json', ['{"db_writes":["table core.properties_and_characters"]}'])
    const valid = runGuards(dir, {mainNewest:'20260801100000', env:{CHECK_SQL_EOL_DIFF_FILE:toBashPath(makeMultiFileDiff([transition,evidence]))}})
    assert.equal(valid.status, 0, valid.stderr)
    for (const chunks of [
      [addedFileDiffText(file, [...lines, 'select * from core.properties_and_characters;']), evidence],
      [transition, addedFileDiffText('apps/example/query.sql', ['select * from core.properties_and_characters;'])],
      [evidence],
    ]) {
      const refused = runGuards(dir, {mainNewest:'20260801100000', env:{CHECK_SQL_EOL_DIFF_FILE:toBashPath(makeMultiFileDiff(chunks))}})
      assert.notEqual(refused.status, 0)
    }
  })
})

// Forward reissue retains the exact-byte and complete-addition boundary.
test('3890 forward transition admits exact new bytes only, preserving retired-reference refusal', () => {
  const file = 'supabase/migrations/20261007000937_reissue_designflow_legacy_namespace_transition.sql'
  const lines = readFileSync(path.join(repoRoot, file), 'utf8').trimEnd().split('\n')
  const original = readFileSync(path.join(repoRoot, 'supabase/migrations/20261006203846_move_designflow_sandbox_properties_to_dflow.sql'), 'utf8')
  assert.equal(lines.slice(2).join('\n') + '\n', original, 'executable transition must remain unchanged')
  withFixture(['20260801120000_fixture.sql'], dir => {
    const transition = addedFileDiffText(file, lines).replace("\n--- /dev/null", "\nnew file mode 100644\n--- /dev/null")
    const evidence = addedFileDiffText('.agent/work/3890/6/contract.json', ['{"db_writes":["table core.properties_and_characters"]}'])
    const run = chunks => runGuards(dir, {mainNewest:'20260801100000', env:{CHECK_SQL_EOL_DIFF_FILE:toBashPath(makeMultiFileDiff(chunks))}})
    assert.equal(run([transition,evidence]).status, 0)
    for (const chunks of [
      [addedFileDiffText(file, [...lines, 'select * from core.properties_and_characters;']),evidence],
      [transition.replace('new file mode 100644\n',''),evidence],
      [transition.replace('--- /dev/null','--- a/'+file),evidence],
      [transition,addedFileDiffText('apps/example/query.sql',['select * from core.properties_and_characters;'])],
      [evidence],
    ]) assert.notEqual(run(chunks).status, 0)
  })
})

import { execFileSync } from 'node:child_process'
test('protected SQL source validates actual PR SQL and never executes PR helper scripts',()=>{
 const directory=mkdtempSync(path.join(process.env.TMPDIR??'/tmp','protected-sql-data-'))
 const source=path.join(directory,'source'),data=path.join(directory,'data'),marker=path.join(directory,'executed')
 const git=(root,args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
 const init=root=>{mkdirSync(root,{recursive:true});git(root,['init','-q']);git(root,['config','gc.auto','0']);git(root,['config','maintenance.auto','false']);git(root,['config','user.name','Test']);git(root,['config','user.email','test@example.invalid'])}
 try {
  init(source);cpSync(path.join(repoRoot,'scripts'),path.join(source,'scripts'),{recursive:true});git(source,['add','scripts']);git(source,['commit','-qm','trusted source']);const sourceSha=git(source,['rev-parse','HEAD'])
  init(data);mkdirSync(path.join(data,'supabase/migrations'),{recursive:true});writeFileSync(path.join(data,'supabase/migrations/20260101000000_initial.sql'),'select 1;');for(const name of ['20260621150714_foundation.sql','20260621150815_app_core.sql','20260621151024_domain_tables.sql','20260621151155_api_rls_realtime.sql'])cpSync(path.join(repoRoot,'supabase/migrations',name),path.join(data,'supabase/migrations',name));git(data,['add','.']);git(data,['commit','-qm','base']);git(data,['update-ref','refs/remotes/origin/main','HEAD'])
  mkdirSync(path.join(data,'scripts'));for(const name of ['check-expected-count-patterns.mjs','check-migration-verify-cost.mjs','historical-migration-restorations.mjs'])writeFileSync(path.join(data,'scripts',name),`require('node:fs').writeFileSync(${JSON.stringify(marker)},'executed')`)
  writeFileSync(path.join(data,'supabase/migrations/20271101000000_bad.sql'),"select (v_expected_counts ->> 'rows')::integer;\n");git(data,['add','.']);git(data,['commit','-qm','bad PR data'])
  const result=spawnSync(bashCommand,[path.join(source,'scripts/check-sql.sh'),'--data-root',data,'--head-sha',git(data,['rev-parse','HEAD']),'--source-sha',sourceSha],{cwd:data,encoding:'utf8',env:{...process.env,GITHUB_BASE_REF:'main',DATABASE_URL:''}})
  assert.notEqual(result.status,0,result.stdout+result.stderr)
  assert.match(result.stdout+result.stderr,/expected_counts text is cast directly to an integer/)
  assert.equal(existsSync(marker),false,'PR executable was run')
  writeFileSync(path.join(data,'supabase/migrations/20271101000000_bad.sql'),'select 1;\n');git(data,['add','.']);git(data,['commit','-qm','valid PR SQL'])
  const valid=spawnSync(bashCommand,[path.join(source,'scripts/check-sql.sh'),'--data-root',data,'--head-sha',git(data,['rev-parse','HEAD']),'--source-sha',sourceSha],{cwd:data,encoding:'utf8',env:{...process.env,GITHUB_BASE_REF:'main',DATABASE_URL:''}})
  assert.equal(valid.status,0,valid.stdout+valid.stderr)
  assert.equal(existsSync(marker),false,'PR executable was run for valid data')
  assert.equal(git(source,['status','--porcelain']),'','protected source was mutated')
  assert.equal(git(source,['rev-parse','HEAD']),sourceSha)
 } finally {rmSync(directory,{recursive:true,force:true,maxRetries:20,retryDelay:250})}
})

test('governed --data-root boundary refuses CHECK_SQL_RESERVED_VERSIONS override (#6800)', () => {
  const directory = mkdtempSync(path.join(process.env.TMPDIR ?? '/tmp', 'protected-sql-reserved-'))
  const source = path.join(directory, 'source')
  const data = path.join(directory, 'data')
  const reservedFile = path.join(directory, 'reserved.txt')
  const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const init = (root) => {
    mkdirSync(root, { recursive: true })
    git(root, ['init', '-q'])
    git(root, ['config', 'gc.auto', '0'])
    git(root, ['config', 'maintenance.auto', 'false'])
    git(root, ['config', 'user.name', 'Test'])
    git(root, ['config', 'user.email', 'test@example.invalid'])
  }
  try {
    init(source)
    cpSync(path.join(repoRoot, 'scripts'), path.join(source, 'scripts'), { recursive: true })
    git(source, ['add', 'scripts'])
    git(source, ['commit', '-qm', 'trusted source'])
    const sourceSha = git(source, ['rev-parse', 'HEAD'])

    init(data)
    mkdirSync(path.join(data, 'supabase/migrations'), { recursive: true })
    writeFileSync(path.join(data, 'supabase/migrations/20261201000000_main.sql'), 'create table core.a (id int);\n')
    for (const name of ['20260621150714_foundation.sql', '20260621150815_app_core.sql', '20260621151024_domain_tables.sql', '20260621151155_api_rls_realtime.sql']) {
      cpSync(path.join(repoRoot, 'supabase/migrations', name), path.join(data, 'supabase/migrations', name))
    }
    git(data, ['add', '.'])
    git(data, ['commit', '-qm', 'base'])
    git(data, ['update-ref', 'refs/remotes/origin/main', 'HEAD'])

    writeFileSync(path.join(data, 'supabase/migrations/20261101000000_backdated.sql'), 'create or replace function popsg.safe_fn() returns int language sql as $$ select 1 $$;\n')
    git(data, ['add', '.'])
    git(data, ['commit', '-qm', 'backdated PR data'])
    writeFileSync(reservedFile, '20261101000000\n')

    const result = spawnSync(
      bashCommand,
      [path.join(source, 'scripts/check-sql.sh'), '--data-root', data, '--head-sha', git(data, ['rev-parse', 'HEAD']), '--source-sha', sourceSha],
      { cwd: data, encoding: 'utf8', env: { ...process.env, GITHUB_BASE_REF: 'main', DATABASE_URL: '', CHECK_SQL_RESERVED_VERSIONS: toBashPath(reservedFile) } },
    )
    assert.equal(result.status, 2, result.stdout + result.stderr)
    assert.match(result.stderr, /Data boundary forbids test overrides/)
  } finally {
    rmSync(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  }
})
