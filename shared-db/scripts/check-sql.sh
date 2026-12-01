#!/usr/bin/env bash
set -euo pipefail

root_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source_dir="$root_dir"
if [[ "$#" -gt 0 ]]; then
  [[ "$#" = 6 && "$1" = --data-root && "$3" = --head-sha && "$5" = --source-sha ]] || { echo 'Explicit data root/head/source identity required' >&2; exit 2; }
  root_dir="$(node "$source_dir/scripts/lib/agent-evidence-paths.mjs" --data-root "$2" --head-sha "$4" --source-root "$source_dir" --source-sha "$6")"
  # Guard seams cannot override a security-bound actual PR data inventory.
  for boundary_var in CHECK_SQL_MIGRATION_DIR CHECK_SQL_MAIN_NEWEST CHECK_SQL_MIGRATIONS_ONLY CHECK_SQL_EOL_DIFF_FILE CHECK_SQL_PLPGSQL_LINT_FILES CHECK_SQL_RESERVED_VERSIONS; do
    [[ -z "${!boundary_var:-}" ]] || { echo 'Data boundary forbids test overrides' >&2; exit 2; }
  done
  cd "$root_dir"
fi
# CHECK_SQL_MIGRATION_DIR / CHECK_SQL_MAIN_NEWEST / CHECK_SQL_MIGRATIONS_ONLY are
# test seams only, used by scripts/check-sql.test.mjs to drive the migration
# guards against a throwaway fixture directory. CI and a developer's plain
# `bash scripts/check-sql.sh` set none of them and behave exactly as before.
migration_dir="${CHECK_SQL_MIGRATION_DIR:-$root_dir/supabase/migrations}"

# Issue #1684 Phase 1: reject every new runtime or migration dependency on the
# EOL mixed table. The diff makes existing historical references the exact
# grandfathered set. Only the two reviewed #1684 transition migrations are
# allowlisted: reversible EOL staging and the final explicit separation/drop.
# The final migration's filename MUST be kept in sync with the reserved
# version for issue #1684 -- an independent review of PR #1712 found this
# allowlist referencing the migration's OLD, superseded filename
# (20260827224649_separate_property_and_character.sql) instead of its current
# reserved version (20260829004145_separate_property_and_character.sql), and
# a separate parser bug (see the `header` regex below) was masking the
# resulting guard failure by misattributing a deleted test file's removed
# references to the wrong migration file.
check_eol_combined_table_references() {
  local diff_file="${CHECK_SQL_EOL_DIFF_FILE:-}"
  local remove_diff=0
  if [[ -z "$diff_file" ]]; then
    # Fixture-driven migration-guard tests have no meaningful repository diff.
    [[ -n "${CHECK_SQL_MIGRATION_DIR:-}" ]] && return 0
    # Issue #3280 governed review (grok-4.6): on a merge_group run the checkout
    # action is handed the queue group commit SHA, so no origin/<base> remote
    # tracking ref is created even at fetch-depth: 0. Guard B below already
    # fetches the base branch explicitly in that case; this guard must do the
    # same or it hard-fails on every queue run. It still fails CLOSED (return 2)
    # when the base genuinely cannot be resolved -- it is never skipped.
    local eol_base_ref="${GITHUB_BASE_REF:-main}"
    local eol_base="origin/${eol_base_ref}"
    if ! git -C "$root_dir" rev-parse --verify --quiet "$eol_base" >/dev/null; then
      if git -C "$root_dir" fetch --quiet --no-tags origin "$eol_base_ref" >/dev/null 2>&1         && git -C "$root_dir" rev-parse --verify --quiet FETCH_HEAD >/dev/null 2>&1; then
        eol_base="FETCH_HEAD"
      else
        echo "ERROR: issue #1684 EOL guard cannot resolve base $eol_base, and an" >&2
        echo "explicit fetch of origin/${eol_base_ref} did not produce one." >&2
        return 2
      fi
    fi
    diff_file="$(mktemp)"
    remove_diff=1
    git -C "$root_dir" diff --unified=0 --no-ext-diff "$eol_base" -- . > "$diff_file"
  fi

  node - "$diff_file" <<'NODE'
const fs = require('node:fs')
const diff = fs.readFileSync(process.argv[2], 'utf8')
// #3907: these exact new assets only inspect catalog metadata for the
// already-reviewed legacy dflow catalog. This is a byte-bound addition,
// never an exemption for arbitrary proofs, runtime references, or later edits.
const proofHashes = {
  'scripts/proofs/3882-contract.json': '22ee55499288d95abf3b1e01314232f514a1011725085cdfe6a053f5b1c01419',
  'scripts/proofs/3882-production.sql': '59b2c915cf2a8d0e9d0687c8a988accc03fc9b2a9b20dd579a055db86f4c2dbd',
  'scripts/proofs/3882-sandbox.sql': 'e76702725e5c283b0da7f95cd4da96b8b7df764db756f68d385bf6775788c90d',
}
const exactProofAdditions = new Set()
for (const block of diff.split(/(?=^diff --git )/m)) {
  const filename = block.match(/^diff --git a\/.+ b\/(.+)$/m)?.[1]
  if (!proofHashes[filename] || !/^new file mode /m.test(block)) continue
  const content = block.split(/\r?\n/).filter(line => line.startsWith('+') && !line.startsWith('+++')).map(line => line.slice(1)).join('\n') + '\n'
  if (require('node:crypto').createHash('sha256').update(content).digest('hex') === proofHashes[filename]) exactProofAdditions.add(filename)
}
const allowed = new Set([
  'supabase/migrations/20260827222039_eol_core_properties_and_characters.sql',
  'supabase/migrations/20260829004145_separate_property_and_character.sql',
])
// #3890 removes the misplaced sandbox relation; it introduces no runtime
// dependency. Accept only the exact reviewed transition bytes, plus its
// exact non-runtime contract/catalog evidence. No other path is exempted.
const sandboxTransitions = new Map([
  ['supabase/migrations/20261006203846_move_designflow_sandbox_properties_to_dflow.sql', '08fdfbfd6a5a10ace41265d87d06df9fb13d0f2ddb20fbfd0e1a5fb55e714584'],
  ['supabase/migrations/20261007000937_reissue_designflow_legacy_namespace_transition.sql', 'bf59f9fd5b81458ae61d0214799ec1809e3d1220e7b2cdc4e2c0fd967f827a8d'],
])
const sandboxEvidence = new Set([
  '.agent/work/3890/1/contract.json', '.agent/work/3890/2/contract.json',
  '.agent/work/3890/4/contract.json', '.agent/work/3890/4/completion.json',
  '.agent/work/3890/6/contract.json', '.agent/work/3890/6/completion.json',
  '.agent/work/3890/9/contract.json', '.agent/work/3890/9/completion.json',
  '.github/live-proofs/3890.sql',
  'scripts/production-verification-sidecars/20261006203846.json',
  'scripts/production-verification-sidecars/20261007000937.json',
])
for (const [sandboxTransition, transitionHash] of sandboxTransitions) {
  const transitionChunk = diff.split(/(?=^diff --git )/m).find(chunk => chunk.startsWith(`diff --git a/${sandboxTransition} b/${sandboxTransition}\n`))
  if (transitionChunk) {
    const completeAddition = /^new file mode 100644$/m.test(transitionChunk) && /^--- \/dev\/null$/m.test(transitionChunk)
    const bytes = transitionChunk.split(/\r?\n/).filter(line => line.startsWith('+') && !line.startsWith('+++')).map(line => line.slice(1)).join('\n') + '\n'
    const hash = require('node:crypto').createHash('sha256').update(bytes).digest('hex')
    if (completeAddition && hash === transitionHash) {
      allowed.add(sandboxTransition)
      for (const file of sandboxEvidence) allowed.add(file)
    }
  }
}
const deltas = new Map()
const maintenanceAllowed = new Set([
  'api.db_data_admin_licensor_property_tree',
  'plm.sync_wb_canonical_relationship_edges',
])
const maintenance = new Map()
const validationFailures = []
let current = ''
function referenceCount(text) {
  const withoutOtherSchemas = text.replace(/(?:"dflow(?:_prod)?"|dflow(?:_prod)?)\s*\.\s*(?:"properties_and_characters"|properties_and_characters)/gi, '')
  return (withoutOtherSchemas.match(/(?<![A-Za-z0-9_])"?properties_and_characters"?(?![A-Za-z0-9_])/gi) || []).length
}
for (const line of diff.split(/\r?\n/)) {
  // Match the `diff --git a/<path> b/<path>` header, not `+++ b/<path>`. A
  // deleted file's hunk header is `+++ /dev/null`, which never matches
  // `+++ b/...` -- `current` was left pointing at whatever file came before
  // it in the diff, so every removed line from the deleted file was
  // misattributed to that unrelated file. On PR #1712 the deleted test file
  // supabase/tests/core_properties_and_characters_eol.sql (65 removed
  // reference lines) sorted directly after the final migration file, so its
  // removals were counted AGAINST the migration's own net-new references,
  // masking the exact allowlist-mismatch failure this guard exists to catch.
  // `diff --git` is present for every file (added, deleted, or modified) and
  // always carries the real path, so it cannot be fooled by /dev/null.
  const header = line.match(/^diff --git a\/.+ b\/(.+)$/)
  if (header) {
    current = header[1]
    maintenance.set(current, { declared: new Set(), completed: new Set(), active: null, tag: null })
    continue
  }
  if (allowed.has(current) || exactProofAdditions.has(current) || current === 'scripts/check-sql.sh') continue
  if (current.endsWith('.md')) continue
  if (current.startsWith('supabase/tests/') || /\.test\.[cm]?js$/.test(current)) continue
  if (line.startsWith('+') && !line.startsWith('+++')) {
    const text = line.slice(1)
    const state = maintenance.get(current)
    const declaration = text.match(/^\s*--\s*maintains-eol-dependency:\s*function\s+([a-z0-9_.]+)\s*$/i)
    if (declaration) {
      const name = declaration[1].toLowerCase()
      if (!maintenanceAllowed.has(name)) validationFailures.push(`${current}: unknown EOL dependency maintenance declaration ${name}`)
      else state.declared.add(name)
      continue
    }
    const functionStart = text.match(/\bcreate\s+or\s+replace\s+function\s+(api\.db_data_admin_licensor_property_tree|plm\.sync_wb_canonical_relationship_edges)\b/i)
    if (functionStart) {
      const name = functionStart[1].toLowerCase()
      if (!state.declared.has(name)) validationFailures.push(`${current}: ${name} maintenance is missing its exact declaration`)
      else state.active = name
    }
    const wasTagged = state.tag !== null
    if (state.active && !state.tag) {
      const tag = text.match(/\bas\s+(\$[A-Za-z0-9_]*\$)/i)
      if (tag) state.tag = tag[1]
    }
    if (!state.active) deltas.set(current, (deltas.get(current) || 0) + referenceCount(text))
    if (state.active && wasTagged && text.includes(state.tag)) {
      state.completed.add(state.active)
      state.active = null
      state.tag = null
    }
  }
  if (line.startsWith('-') && !line.startsWith('---'))
    deltas.set(current, (deltas.get(current) || 0) - referenceCount(line.slice(1)))
}
for (const [file, state] of maintenance) {
  if (state.active) validationFailures.push(`${file}: maintained EOL function body did not close`)
  for (const name of state.declared) if (!state.completed.has(name)) validationFailures.push(`${file}: declared maintenance for ${name} did not contain its complete function body`)
}
const failures = [...deltas].filter(([, delta]) => delta > 0)
if (failures.length || validationFailures.length) {
  console.error('ERROR: net-new runtime or migration references to core.properties_and_characters are forbidden by issue #1684:')
  for (const [file, delta] of failures) console.error(`  ${file}: reference count increased by ${delta}`)
  for (const failure of validationFailures) console.error(`  ${failure}`)
  console.error(`Only the exact issue #1684 transition migrations are allowlisted: ${[...allowed].join(', ')}`)
  console.error(`Replacement bodies may maintain only these existing dependencies with an exact -- maintains-eol-dependency declaration: ${[...maintenanceAllowed].join(', ')}`)
  process.exit(1)
}
console.log('Issue #1684 EOL reference guard passed: no new dependency was introduced.')
NODE
  local result=$?
  [[ "$remove_diff" -eq 0 ]] || rm -f "$diff_file"
  return "$result"
}

# No two migrations may share a version (the leading 14-digit timestamp).
# Supabase's ledger `supabase_migrations.schema_migrations` keys on the version
# ALONE, not the filename, so a duplicate is silently skipped on first apply and
# then aborts every later `db push` with a `schema_migrations_pkey` unique
# violation. This has now happened twice (versions 20260722220000 and
# 20260728160000); AGENTS.md section 4 rule 5 asked a human to run this check by
# hand, which is exactly why it was missed. Enforce it here instead.
# Enumerate the migration filenames ONCE and reuse the list everywhere below.
# `find -exec basename {} \;` spawns one process per file; at 437 migrations
# that is 437 process creations per pass, which on Git Bash for Windows takes
# over a minute for a single guard. Guard B2 needs the same list, so doing it
# this way twice made a slow check unusable. `sed` strips the directory in one
# process and is portable in a way `find -printf` is not.
migration_names_file="$(mktemp)"
find "$migration_dir" -maxdepth 1 -name '*.sql' | sed 's#.*/##' | sort > "$migration_names_file"

duplicate_versions="$(cut -c1-14 "$migration_names_file" | sort | uniq -d)"

if [[ -n "$duplicate_versions" ]]; then
  echo "ERROR: duplicate migration version(s) detected:" >&2
  while IFS= read -r version; do
    echo "  version $version is claimed by:" >&2
    find "$migration_dir" -maxdepth 1 -name "${version}*.sql" -exec basename {} \; >&2
  done <<< "$duplicate_versions"
  echo >&2
  echo "Supabase keys its migration ledger on the 14-digit version alone, not the" >&2
  echo "filename. Re-timestamp the NOT-YET-APPLIED file so it sorts after the" >&2
  echo "winner, keeping dependent migrations in order. If its content has already" >&2
  echo "landed via a later re-issue, delete the superseded file instead --" >&2
  echo "re-timestamping it would re-apply stale DDL over the newer fixes." >&2
  rm -f "$migration_names_file"
  exit 1
fi

# Note on the two historical collisions named above: there is deliberately NO
# allowlist grandfathering them. Both are resolved on disk -- the losing file was
# deleted once its DDL had been re-issued under a later version
# (20260728174500_clickup_incremental_task_import_reissue.sql, itself corrected
# by 20260728181500), while the winner keeps the version its ledger row belongs
# to. Each version is now claimed by exactly one file, so the check above passes
# with nothing exempted. If either version ever collides again, that is a real
# regression and must fail loudly.

# --- Guard B: a new migration may not be backdated behind the base branch -----
# Legal for Supabase, dangerous here, and the actual CAUSE of the 20260728160000
# collision: that migration was authored on a branch cut BEFORE another session's
# migration landed on main, so its version sat behind main's newest and nothing
# ever compared the two. Several AI sessions work in parallel in this repo, so a
# version that is in the past relative to the base branch is the warning sign.
#
# Resolving "the base branch's newest version" needs the base ref. If it cannot
# be resolved (shallow clone, detached checkout, no network, a fixture directory)
# this guard SKIPS with a loud warning rather than failing -- a false positive
# here would block every pull request, which is worse than the bug it prevents.
main_newest_version="${CHECK_SQL_MAIN_NEWEST:-}"
base_versions_file=""
guard_b_source="injected CHECK_SQL_MAIN_NEWEST"

# CHECK_SQL_BASE_VERSIONS is a test seam, like the others above: a file holding
# the base branch's versions, one per line. It exists because Guard B2 needs to
# know which versions a branch ADDS, and CHECK_SQL_MAIN_NEWEST alone conveys a
# maximum but not a set. CI and a plain `bash scripts/check-sql.sh` set none of
# these and resolve the base branch from git exactly as before.
if [[ -n "${CHECK_SQL_BASE_VERSIONS:-}" && -f "${CHECK_SQL_BASE_VERSIONS}" ]]; then
  base_versions_file="$(mktemp)"
  grep -oE '^[0-9]{14}' "${CHECK_SQL_BASE_VERSIONS}" | sort -u > "$base_versions_file" || true
  [[ -n "$main_newest_version" ]] || main_newest_version="$(tail -n 1 "$base_versions_file")"
  guard_b_source="injected CHECK_SQL_BASE_VERSIONS"
fi

if [[ -z "$main_newest_version" ]]; then
  base_ref="${GITHUB_BASE_REF:-main}"
  base_rev=""
  if command -v git >/dev/null 2>&1 && git -C "$root_dir" rev-parse --git-dir >/dev/null 2>&1; then
    for candidate in "origin/$base_ref" "refs/remotes/origin/$base_ref" "$base_ref"; do
      if git -C "$root_dir" rev-parse --verify --quiet "$candidate" >/dev/null 2>&1; then
        base_rev="$candidate"
        break
      fi
    done
    if [[ -z "$base_rev" ]] \
      && git -C "$root_dir" fetch --quiet --no-tags origin "$base_ref" >/dev/null 2>&1 \
      && git -C "$root_dir" rev-parse --verify --quiet FETCH_HEAD >/dev/null 2>&1; then
      base_rev="FETCH_HEAD"
    fi
  fi

  if [[ -n "$base_rev" ]]; then
    base_versions_file="$(mktemp)"
    git -C "$root_dir" ls-tree -r --name-only "$base_rev" -- supabase/migrations \
      | sed 's#.*/##' \
      | grep -E '^[0-9]{14}.*\.sql$' \
      | cut -c1-14 \
      | sort -u > "$base_versions_file" || true
    main_newest_version="$(tail -n 1 "$base_versions_file")"
    guard_b_source="git:$base_rev"
  fi
fi

if [[ -z "$main_newest_version" ]]; then
  echo "WARNING: Guard B (backdated migration) SKIPPED -- could not determine the" >&2
  echo "newest migration version on the base branch (base ref unavailable: no git" >&2
  echo "repository, no origin/${GITHUB_BASE_REF:-main}, or no network to fetch it)." >&2
  echo "Duplicate-version checking still ran. If this appears in CI, give the" >&2
  echo "checkout access to the base branch (actions/checkout fetch-depth: 0)." >&2
else
  backdated=""
  while IFS= read -r name; do
    version="${name:0:14}"
    [[ "$version" =~ ^[0-9]{14}$ ]] || continue
    # Only versions this branch ADDS matter. Anything already on the base branch
    # is history and is allowed to sort wherever it already sorts.
    if [[ -n "$base_versions_file" ]] && grep -qx "$version" "$base_versions_file"; then
      continue
    fi
    if [[ "$version" < "$main_newest_version" ]]; then
      if node "$source_dir/scripts/historical-migration-restorations.mjs" --allows-backdated "supabase/migrations/$name"; then
        echo "Guard B historical restoration: exact governed version $version is allowed to sort before main."
        continue
      fi
      # #6798: reservation order is not merge order. A reserved version that was
      # overtaken in the queue is accepted only when no newer main migration
      # writes any object it writes; see scripts/guard-b-reserved-inversion.mjs.
      if [[ -n "$base_versions_file" && -s "$base_versions_file" ]]; then
        newer_versions_file="$(mktemp)"
        awk -v v="$version" '$0 > v' "$base_versions_file" > "$newer_versions_file"
        if node "$source_dir/scripts/guard-b-reserved-inversion.mjs" "$migration_dir/$name" "$migration_dir" "$newer_versions_file"; then
          rm -f "$newer_versions_file"
          continue
        fi
        rm -f "$newer_versions_file"
      fi
      backdated+="  $name"$'\n'
    fi
  done < "$migration_names_file"

  if [[ -n "$backdated" ]]; then
    echo "ERROR: backdated migration(s) detected." >&2
    echo "The newest migration version already on the base branch is $main_newest_version," >&2
    echo "but this branch adds migration(s) that sort BEFORE it:" >&2
    printf '%s' "$backdated" >&2
    echo >&2
    echo "HOW TO FIX: rename each file above to a NEW 14-digit timestamp later than" >&2
    echo "$main_newest_version (use the current UTC time), keeping the rest of the filename." >&2
    echo "It is a pure rename -- the SQL does not change." >&2
    echo >&2
    echo "WHY THIS IS BLOCKED: a version behind the base branch means this branch was" >&2
    echo "cut before another session's migration landed, so the two were never" >&2
    echo "compared. That is exactly how version 20260728160000 collided on 2026-07-28" >&2
    echo "and how an entire ClickUp migration was silently skipped in preview AND" >&2
    echo "production. Even without a collision, applying older DDL after newer DDL can" >&2
    echo "\`create or replace\` a corrected object back to its stale body." >&2
    rm -f "$base_versions_file" "$migration_names_file"
    exit 1
  fi
  echo "Guard B: no migration sorts before the base branch's newest version $main_newest_version (source: $guard_b_source)."
fi

# --- Guard B2: a new migration may not be backdated behind a LIVE LEDGER ------
# ISSUE #651. Guard B compares this branch only against the BASE BRANCH, and that
# is a real blind spot: `main` is not what the databases have actually run.
#
# Measured 2026-08-12 against the live environments:
#   preview    (rjyboqwcdzcocqgmsyel): 430 applied, newest 20260812211000
#   production (qsllyeztdwjgirsysgai): 426 applied, newest 20260812020000
#   repository:                        437 migration files
#
# So a branch can add a version that sorts after main's newest and STILL be
# behind what preview has already applied. Supabase's ledger keys on the version
# alone, so such a migration either applies out of order after newer DDL (a
# `create or replace` can restore a corrected object to its stale body) or, if
# the version is already in the ledger, is SILENTLY SKIPPED while the push
# reports success.
#
# ⚠️ PREVIEW IS NOT A SUPERSET OF PRODUCTION, and any check written here must
# handle that rather than assuming one environment is ahead. Verified: versions
# 20260810140000 and 20260810180000 are applied on PRODUCTION but not on
# PREVIEW. Each ledger is therefore evaluated INDEPENDENTLY, against its own
# newest version — never against a merged or assumed-ahead view.
#
# ⚠️ SCOPED TO VERSIONS THIS BRANCH ADDS, exactly like Guard B, and this is not
# a softening. Seven files already on `main` (20260810140000, 20260810180000,
# 20260810190000, 20260810190100, 20260811050000, 20260811060000, 20260811070000)
# are pending in preview and ALL of them sort below preview's newest. Checking
# every local file instead of only the added ones would fail this guard on `main`
# itself from the first run, and a guard that is red on an untouched branch is a
# guard everybody switches off.
check_ledger() {
  ledger_name="$1"
  ledger_file="$2"

  ledger_versions="$(mktemp)"
  grep -oE '^[0-9]{14}' "$ledger_file" | sort -u > "$ledger_versions" || true

  # A ledger file that parses to NOTHING must never read as "nothing is applied".
  # That is the false-clear shape this repository keeps being bitten by: an empty
  # read would make every version look new and pass the guard silently.
  if [[ ! -s "$ledger_versions" ]]; then
    echo "ERROR: the $ledger_name ledger at $ledger_file contains no 14-digit versions." >&2
    echo "Refusing to treat an unreadable ledger as an empty one -- that would clear" >&2
    echo "every migration this branch adds. Check the query and the file." >&2
    rm -f "$ledger_versions"
    return 1
  fi

  ledger_newest="$(tail -n 1 "$ledger_versions")"
  ledger_count="$(wc -l < "$ledger_versions" | tr -d ' ')"

  already_applied=""
  behind_ledger=""
  while IFS= read -r added_version; do
    [[ -n "$added_version" ]] || continue
    if grep -qx "$added_version" "$ledger_versions"; then
      already_applied+="  $added_version"$'\n'
    elif [[ "$added_version" < "$ledger_newest" ]]; then
      behind_ledger+="  $added_version"$'\n'
    fi
  done < "$added_versions_file"

  rm -f "$ledger_versions"

  if [[ -n "$already_applied" ]]; then
    echo "ERROR: this branch adds migration(s) whose version is ALREADY APPLIED in $ledger_name:" >&2
    printf '%s' "$already_applied" >&2
    echo >&2
    echo "$ledger_name has $ledger_count applied version(s), newest $ledger_newest." >&2
    echo "A version already in the ledger is SILENTLY SKIPPED on the next push while" >&2
    echo "the push reports success -- the file never runs and nothing says so." >&2
    echo "HOW TO FIX: rename the file to a NEW 14-digit timestamp later than $ledger_newest." >&2
    return 1
  fi

  if [[ -n "$behind_ledger" ]]; then
    echo "ERROR: this branch adds migration(s) that sort BEFORE what $ledger_name has already applied:" >&2
    printf '%s' "$behind_ledger" >&2
    echo >&2
    echo "$ledger_name has $ledger_count applied version(s), newest $ledger_newest." >&2
    echo "Passing Guard B is not enough: the base branch is not what the databases have" >&2
    echo "actually run. Applying older DDL after newer DDL can \`create or replace\` a" >&2
    echo "corrected object back to its stale body." >&2
    echo "HOW TO FIX: rename each file above to a NEW 14-digit timestamp later than" >&2
    echo "$ledger_newest (use the current UTC time). It is a pure rename -- the SQL" >&2
    echo "does not change." >&2
    return 1
  fi

  echo "Guard B2: no added migration is behind or duplicated in $ledger_name (${ledger_count} applied, newest $ledger_newest)."
  return 0
}

# Percent-decode a single URI component (user, password, dbname) per RFC 3986:
# '+' is literal in userinfo/path (only %XX sequences are decoded).
_pct_decode() {
  local s="$1"
  # Decode %XX sequences only; fail-closed on malformed ones.
  local out="" i=0 len=${#s}
  while (( i < len )); do
    local c="${s:i:1}"
    if [[ "$c" == "%" ]]; then
      local hex="${s:i+1:2}"
      if [[ "$hex" =~ ^[0-9A-Fa-f]{2}$ ]]; then
        if [[ "$hex" == "00" ]]; then
          echo "ERROR: NUL byte (percent-encoded %00) is refused in URI components" >&2
          return 1
        fi
        printf -v c "\\x$hex"
        (( i += 2 ))
      else
        echo "ERROR: malformed percent-encoding in URI component" >&2
        return 1
      fi
    fi
    out+="$c"
    (( i += 1 ))
  done
  printf '%s' "$out"
}

# Parse a PostgreSQL URI into PG* environment variables — the URI is NEVER
# placed in process argv (2026-10-02 leak class; same PG* transport as
# tools/runSql after PR #3938). ALL ambient PG* values are swept first so
# they cannot override the declared target. PGSSLMODE is the one exception:
# a stricter ambient value survives when the URI declares none (never the
# other way around — the sweep must not downgrade TLS). Fails closed on
# shapes we cannot safely represent.
pg_url_to_env() {
  local url="$1"
  # Save ambient PGSSLMODE before the sweep (PR #3938 pattern: a stricter
  # operator-exported PGSSLMODE survives when the URL declares none).
  local ambient_sslmode="${PGSSLMODE:-}"
  # Sweep ALL ambient libpq PG* vars — including PGHOSTADDR (host bypass),
  # PGOPTIONS (server GUC injection), PGSERVICE/PGSERVICEFILE (alternate
  # target), PGPASSFILE (alternate credential source). They must never
  # override the declared target (muse review 2026-10-06, H2). Use an
  # explicit list to avoid over-matching non-libpq vars like PAGER (L10).
  local _pg_var
  for _pg_var in PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD \
    PGPASSFILE PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PGAPPNAME \
    PGSSLMODE PGSSLCERT PGSSLKEY PGSSLROOTCERT PGSSLCRL PGSSLPASSWORD \
    PGSSLCERTMODE PGSSLMINPROTOCOLVERSION PGSSLMAXPROTOCOLVERSION \
    PGCONNECT_TIMEOUT PGTARGETSESSIONATTRS PGCHANNELBINDING \
    PGLOADBALANCEHOSTS PGGSSENCMODE PGSSLNEGOTIATION PGREQUIREAUTH \
    PGCLIENTENCODING PGKRBSRVNAME PGREALM PGGSSLIB; do
    unset "$_pg_var"
  done
  # Strip fragment (not representable in PG*).
  url="${url%%#*}"
  # Strip query string; recover sslmode if present.
  local query=""
  if [[ "$url" == *\?* ]]; then
    query="${url#*\?}"
    url="${url%%\?*}"
  fi
  # postgres(ql)://user:pass@host:port/dbname (host may be empty for unix sockets)
  # BASH_REMATCH groups: 4=user 6=pass 7=host 9=port 11=dbname
  local re='^(postgres(ql)?://)?(([^:/@]*)(:([^@/]*))?@)?([[][^]]+[]]|[^:/@]*)(:([0-9]+))?(/(.*))?$'
  if [[ ! "$url" =~ $re ]]; then
    echo "ERROR: not a PostgreSQL URI: $(printf '%s' "$url" | sed 's|[^/]*@|[redacted]@|')" >&2
    return 1
  fi
  local user pass host port dbname
  user="$(_pct_decode "${BASH_REMATCH[4]}")" || return 1
  pass="$(_pct_decode "${BASH_REMATCH[6]}")" || return 1
  host="${BASH_REMATCH[7]}"
  port="${BASH_REMATCH[9]}"
  dbname="$(_pct_decode "${BASH_REMATCH[11]}")" || return 1
  # Strip IPv6 brackets for PGHOST (libpq wants bare form in PGHOST).
  host="${host#\[}"
  host="${host%\]}"
  PGHOST="$host"
  [[ -n "$port" ]] && PGPORT="$port"
  [[ -n "$user" ]] && PGUSER="$user"
  [[ -n "$pass" ]] && PGPASSWORD="$pass"
  [[ -n "$dbname" ]] && PGDATABASE="$dbname"
  # Query string: recover sslmode; refuse params that redirect the target
  # or change server semantics (muse review 2026-10-06, M4/M6).
  local url_declares_sslmode=0
  if [[ -n "$query" ]]; then
    local kv k v
    local old_ifs="$IFS"
    IFS='&'
    # Use read -a to avoid globbing (muse review M5).
    local -a _params
    read -ra _params <<< "$query"
    IFS="$old_ifs"
    for kv in "${_params[@]}"; do
      [[ -z "$kv" ]] && continue
      k="$(_pct_decode "${kv%%=*}")" || return 1
      v="$(_pct_decode "${kv#*=}")" || return 1
      case "${k,,}" in
        sslmode)
          url_declares_sslmode=1
          # Refuse weak TLS modes (muse review 2026-10-06 #2): disable/allow
          # can end in cleartext; prefer silently falls back under MITM.
          case "$v" in
            disable|allow|prefer)
              echo "ERROR: sslmode=$v is rejected (it can send credentials in cleartext)" >&2
              return 1
              ;;
            require|verify-ca|verify-full)
              PGSSLMODE="$v"
              ;;
            *)
              echo "ERROR: unrecognized sslmode='$v' (accepted: require, verify-ca, verify-full)" >&2
              return 1
              ;;
          esac
          ;;
        ssl)
          # Legacy boolean alias (muse review M6): map true→require, refuse false.
          url_declares_sslmode=1
          if [[ "$v" == "true" || "$v" == "1" ]]; then
            PGSSLMODE="require"
          else
            echo "ERROR: ssl=false/0 is rejected (would disable encryption)" >&2
            return 1
          fi
          ;;
        host|hostaddr|port|options|target_session_attrs|load_balance_hosts|user|password|dbname|service|passfile|sslcert|sslkey|sslrootcert|sslcrl|sslpassword|requiressl|gssencmode|krbsrvname|channel_binding|sslnegotiation|sslcertmode|require_auth)
          echo "ERROR: PostgreSQL URI query parameter '$k' can redirect the target, change credentials, or alter TLS; refusing it" >&2
          return 1
          ;;
        # Other query params (application_name, connect_timeout, etc.) are
        # accepted and ignored — they do not redirect the target.
      esac
    done
  fi
  # TLS floor: URL-declared sslmode wins (with weak modes refused above);
  # otherwise ambient survives only if stricter than 'require'. When neither
  # URL nor ambient says anything, leave PGSSLMODE unset — libpq's default
  # 'prefer' works against both TLS and plaintext servers, which is what the
  # disposable-DB local-rehearsal flow needs (muse review 2026-10-06 #1).
  if [[ "$url_declares_sslmode" -eq 0 && -n "$ambient_sslmode" ]]; then
    case "$ambient_sslmode" in
      verify-full|verify-ca|require) PGSSLMODE="$ambient_sslmode" ;;
    esac
  fi
  export PGHOST ${PGPORT:+PGPORT} ${PGUSER:+PGUSER} ${PGPASSWORD:+PGPASSWORD} ${PGDATABASE:+PGDATABASE} PGSSLMODE
  return 0
}

# Resolve a ledger to a file, either from a pre-fetched path or by querying the
# database directly. Prints the path on stdout; empty means "not configured".
resolve_ledger_file() {
  ledger_path="$1"
  ledger_url="$2"

  if [[ -n "$ledger_path" ]]; then
    if [[ ! -f "$ledger_path" ]]; then
      echo "MISSING:$ledger_path"
      return 0
    fi
    echo "$ledger_path"
    return 0
  fi

  if [[ -n "$ledger_url" ]]; then
    if ! command -v psql >/dev/null 2>&1; then
      echo "NOPSQL:"
      return 0
    fi
    # PG* env transport — the URL is NEVER passed in argv (2026-10-02 leak
    # class; matches tools/runSql PG* approach after PR #3938).
    if ! pg_url_to_env "$ledger_url"; then
      echo "QUERYFAILED:"
      return 0
    fi
    out="$(mktemp)"
    # Read-only. `ON_ERROR_STOP` so a failed query is an empty file AND a
    # non-zero status, never a silently truncated ledger.
    if psql --set ON_ERROR_STOP=1 -At \
      -c 'select version from supabase_migrations.schema_migrations order by version' \
      > "$out"; then
      echo "$out"
    else
      rm -f "$out"
      echo "QUERYFAILED:"
    fi
    return 0
  fi

  echo ""
}

# The versions this branch ADDS -- the same scoping Guard B uses.
added_versions_file="$(mktemp)"
guard_b2_scope_known=0
if [[ -n "$base_versions_file" && -s "$base_versions_file" ]]; then
  guard_b2_scope_known=1
  # `comm` on two sorted lists, not a `grep` per file: at 437 migrations the
  # per-file form is 437 subprocesses for a set difference the shell can get in
  # one. Both inputs are already sorted and de-duplicated.
  local_versions_file="$(mktemp)"
  cut -c1-14 "$migration_names_file" | grep -E '^[0-9]{14}$' | sort -u > "$local_versions_file"
  comm -23 "$local_versions_file" "$base_versions_file" > "$added_versions_file"
  rm -f "$local_versions_file"
fi

guard_b2_failed=0
guard_b2_ran=0
for ledger_name in preview production; do
  if [[ "$ledger_name" == "preview" ]]; then
    ledger_path="${CHECK_SQL_PREVIEW_LEDGER:-}"
    ledger_url="${CHECK_SQL_PREVIEW_DB_URL:-}"
  else
    ledger_path="${CHECK_SQL_PRODUCTION_LEDGER:-}"
    ledger_url="${CHECK_SQL_PRODUCTION_DB_URL:-}"
  fi

  resolved="$(resolve_ledger_file "$ledger_path" "$ledger_url")"

  case "$resolved" in
    '')
      continue
      ;;
    MISSING:*)
      echo "ERROR: the $ledger_name ledger file ${resolved#MISSING:} does not exist." >&2
      echo "It was named explicitly, so this is a wiring fault, not an absence." >&2
      guard_b2_failed=1
      continue
      ;;
    NOPSQL:)
      echo "ERROR: a $ledger_name database URL was given but psql is not installed." >&2
      guard_b2_failed=1
      continue
      ;;
    QUERYFAILED:)
      echo "ERROR: could not read the $ledger_name ledger from its database URL." >&2
      echo "Refusing to continue as though the ledger were empty." >&2
      guard_b2_failed=1
      continue
      ;;
  esac

  if [[ "$guard_b2_scope_known" -eq 0 ]]; then
    echo "ERROR: a $ledger_name ledger was configured, but the set of versions this" >&2
    echo "branch ADDS could not be determined (the base ref was unavailable, so Guard B" >&2
    echo "skipped too). Checking every local file instead would fail on main itself." >&2
    echo "Give the checkout access to the base branch (actions/checkout fetch-depth: 0)." >&2
    guard_b2_failed=1
    continue
  fi

  guard_b2_ran=1
  check_ledger "$ledger_name" "$resolved" || guard_b2_failed=1
  [[ "$resolved" == "$ledger_path" ]] || rm -f "$resolved"
done

if [[ "$guard_b2_ran" -eq 0 && "$guard_b2_failed" -eq 0 ]]; then
  # LOUD, because this guard silently doing nothing is precisely the #651 defect.
  # Set CHECK_SQL_REQUIRE_LEDGER=1 wherever credentials ARE available (CI) to
  # turn this warning into a hard failure.
  echo "WARNING: Guard B2 (backdated against a LIVE LEDGER) did not run -- no ledger" >&2
  echo "source configured. Guard B only compared this branch against the base branch," >&2
  echo "which is NOT what the databases have actually applied (issue #651)." >&2
  echo "Configure one of:" >&2
  echo "  CHECK_SQL_PREVIEW_DB_URL / CHECK_SQL_PRODUCTION_DB_URL   (queried directly)" >&2
  echo "  CHECK_SQL_PREVIEW_LEDGER / CHECK_SQL_PRODUCTION_LEDGER   (file of versions)" >&2
  if [[ -n "${CHECK_SQL_REQUIRE_LEDGER:-}" ]]; then
    echo "CHECK_SQL_REQUIRE_LEDGER is set, so this is an ERROR rather than a warning." >&2
    guard_b2_failed=1
  fi
fi

node "$source_dir/scripts/check-expected-count-patterns.mjs" "$migration_dir" "$added_versions_file"
node "$source_dir/scripts/check-migration-verify-cost.mjs" "$migration_dir" "$added_versions_file"

# --- Guard C: promote-by deadline headers must be well formed (#5937) -------
# A migration may declare `-- promote-by: <UTC timestamp>` and the automatic
# promotion selector then orders eligible candidates by earliest deadline. The
# selector warns and ignores a malformed header so it can never block a
# promotion at runtime; THIS guard refuses the malformed header at PR time, so
# a mistyped deadline can never silently lose its priority.
promote_by_bad=""
while IFS= read -r name; do
  [[ "$name" == *.sql ]] || continue
  file="$migration_dir/$name"
  while IFS= read -r line || [[ -n "$line" ]]; do
    header_lc="${line,,}"
    [[ "$header_lc" =~ ^--[[:space:]]*promote-by: ]] || continue
    value="${line#*:}"
    value="${value#"${value%%[![:space:]]*}"}"
    value="${value%"${value##*[![:space:]]}"}"
    if ! [[ "$value" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:?[0-9]{2})$ ]]; then
      promote_by_bad+="  $name: $line"$'\n'
    fi
  done < "$file"
done < "$migration_names_file"

if [[ -n "$promote_by_bad" ]]; then
  echo "ERROR: malformed promote-by deadline header(s) detected:" >&2
  echo "$promote_by_bad" >&2
  echo "A deadline must be a UTC ISO timestamp with a timezone, e.g." >&2
  echo "  -- promote-by: 2026-11-07T03:00:00Z" >&2
  echo "(issue #5937: the automatic promotion selector orders eligible" >&2
  echo "candidates by earliest deadline; a malformed header is ignored and" >&2
  echo "the migration silently loses its priority)." >&2
  exit 1
fi

# --- PL/pgSQL lint (advisory) ---------------------------------------------------
# #6574 follow-up: flag the two PL/pgSQL mistakes that forced the 2026-11-17
# reissues (loop body using the VALUES alias instead of the loop record; a
# name[] = text[] comparison without ::name[]). Scoped to migrations this branch
# ADDS, which are not in production yet. ADVISORY ONLY: the owner's lean-checks
# ruling (2026-10-30) lets only production-data-damage or secret-leak checks
# block, and a broken migration aborts atomically. It surfaces as a GitHub
# warning annotation. CHECK_SQL_PLPGSQL_LINT_FILES is a test seam (space list).
plpgsql_lint_files=()
if [[ -n "${CHECK_SQL_PLPGSQL_LINT_FILES:-}" ]]; then
  read -r -a plpgsql_lint_files <<< "$CHECK_SQL_PLPGSQL_LINT_FILES"
elif [[ "$guard_b2_scope_known" -eq 1 ]]; then
  while IFS= read -r version; do
    [[ -n "$version" ]] || continue
    for f in "$migration_dir/$version"*.sql; do [[ -f "$f" ]] && plpgsql_lint_files+=("$f"); done
  done < "$added_versions_file"
fi
if [[ "${#plpgsql_lint_files[@]}" -gt 0 ]]; then
  if plpgsql_findings="$(node "$source_dir/scripts/lint-plpgsql-migrations.mjs" "${plpgsql_lint_files[@]}")"; then
    echo "PL/pgSQL lint: ${#plpgsql_lint_files[@]} added migration(s) clean."
  else
    while IFS= read -r finding; do
      [[ -n "$finding" ]] || continue
      lint_file="${finding%%:*}"; rest="${finding#*:}"; lint_line="${rest%%:*}"; lint_msg="${rest#*: }"
      echo "::warning file=${lint_file#"$root_dir"/},line=${lint_line},title=PL/pgSQL lint (advisory)::${lint_msg}"
    done <<< "$plpgsql_findings"
    echo "PL/pgSQL lint: findings above are ADVISORY (lean-checks ruling); fix them before merge -- this migration will fail on replay." >&2
  fi
fi
rm -f "$added_versions_file" "$migration_names_file"

if [[ "$guard_b2_failed" -ne 0 ]]; then
  rm -f "$base_versions_file"
  exit 1
fi

rm -f "$base_versions_file"

if [[ -n "${CHECK_SQL_MIGRATIONS_ONLY:-}" ]]; then
  check_eol_combined_table_references
  echo "Migration guards passed (CHECK_SQL_MIGRATIONS_ONLY set; content checks skipped)."
  exit 0
fi

check_eol_combined_table_references

required_files=(
  "20260621150714_foundation.sql"
  "20260621150815_app_core.sql"
  "20260621151024_domain_tables.sql"
  "20260621151155_api_rls_realtime.sql"
)

for file in "${required_files[@]}"; do
  test -f "$migration_dir/$file"
done

grep -qF "create schema if not exists app" "$migration_dir/20260621150714_foundation.sql"
grep -qF "create table core.company" "$migration_dir/20260621150815_app_core.sql"
grep -qF "create table pim.product" "$migration_dir/20260621151024_domain_tables.sql"
grep -qF "create or replace view api.pm_product_board" "$migration_dir/20260621151155_api_rls_realtime.sql"
grep -qF "enable row level security" "$migration_dir/20260621151155_api_rls_realtime.sql"

if [[ -n "${DATABASE_URL:-}" ]]; then
  command -v psql >/dev/null
  # PG* env transport — the URL is NEVER passed in argv (2026-10-02 leak class;
  # matches tools/runSql PG* approach after PR #3938).
  if ! pg_url_to_env "$DATABASE_URL"; then
    echo "ERROR: DATABASE_URL could not be parsed into PG* environment variables." >&2
    exit 1
  fi
  for file in "${required_files[@]}"; do
    psql --set ON_ERROR_STOP=1 --single-transaction --file "$migration_dir/$file"
  done
else
  echo "Static checks passed. Set DATABASE_URL to run migrations against a disposable database."
fi
