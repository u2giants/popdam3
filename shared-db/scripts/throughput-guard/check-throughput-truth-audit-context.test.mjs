import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { discover, run, readCatalogues, dispositionFileName, DISPOSITION_DIR, DISPOSITION_SCHEMA_VERSION, HISTORICAL_AUDIT } from '../check-throughput-truth-audit.mjs';

function fixture(source, reason = 'Reviewed against the exact enclosing source context.') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-context-'));
  for (const dir of ['scripts', '.github/workflows', DISPOSITION_DIR]) fs.mkdirSync(path.join(root, dir), { recursive: true });
  const file = path.join(root, 'scripts/x.py');
  fs.writeFileSync(file, source);
  const sites = discover(root).map((row) => ({ ...row, disposition: 'excluded', reason }));
  const catalogue = path.join(root, DISPOSITION_DIR, dispositionFileName('scripts/x.py'));
  fs.writeFileSync(catalogue, JSON.stringify({ schema_version: DISPOSITION_SCHEMA_VERSION, source: 'scripts/x.py', sites }));
  return { root, file, catalogue, sites };
}

test('identical call lines cannot exchange enclosing functions and retain review', () => {
  const f = fixture('def first():\n    print("NOT_DERIVABLE")\ndef second():\n    print("NOT_DERIVABLE")\n');
  fs.writeFileSync(f.file, 'def second():\n    print("NOT_DERIVABLE")\ndef first():\n    print("NOT_DERIVABLE")\n');
  assert.throws(() => run(f.root), /semantic inventory drift/);
});

test('whitespace-only reviewed reason refuses', () => {
  const f = fixture('print("NOT_DERIVABLE")', ' \t\n'.repeat(20));
  assert.throws(() => run(f.root), /no substantive semantically bound disposition/);
});

test('blank lines remain diagnostic rather than identity', () => {
  const f = fixture('def first():\n    print("NOT_DERIVABLE")\n');
  fs.writeFileSync(f.file, '\n\ndef first():\n\n    print("NOT_DERIVABLE")\n\n');
  assert.match(run(f.root), /truth audit OK/);
});

test('duplicate indistinguishable source contexts refuse instead of ordinal review assignment', () => {
  const duplicate = 'def duplicate():\n    before()\n    before_again()\n    print("NOT_DERIVABLE")\n    after()\n    after_again()\n';
  assert.throws(() => fixture(duplicate + duplicate), /ambiguous.*identit/);
});

test('malicious source encodings and excluded roots refuse', () => {
  for (const source of ['scripts/%2e%2e/x.py', 'scripts\\..\\x.py', 'scripts/a~b.py', 'scripts/../x.py', 'docs/x.py', 'scripts/\u0000x.py']) {
    assert.throws(() => dispositionFileName(source), /unsafe|outside/);
  }
});

/** Historical identities are the pre-context keys the immutable cutover audit records.
 *  Post-migration rows carry that key in `legacy_semantic_key`; older retirement
 *  archives still store it directly in `semantic_key`. */
function historicalIdentity(row) {
  return row.legacy_semantic_key ?? row.semantic_key;
}

function assertHistoricalDispositions(historical, current, retired) {
  assert.equal(new Set(retired.map(historicalIdentity)).size, retired.length, 'retired identity keys must be unique');
  const historicalByKey = new Map(historical.map((row) => [row.semantic_key, row]));
  for (const row of retired) {
    const original = historicalByKey.get(historicalIdentity(row));
    assert.ok(original, `retired identity was not in the historical audit: ${historicalIdentity(row)}`);
    for (const field of ['line_sha256', 'disposition', 'reason']) assert.equal(row[field], original[field], `retired identity changed its historical ${field}`);
  }
  const retiredByKey = new Map(retired.map((row) => [historicalIdentity(row), row]));
  for (const original of historical) {
    const matches = current.filter((row) => historicalIdentity(row) === original.semantic_key);
    assert.ok(matches.length <= 1, `duplicate current historical identity: ${original.semantic_key}`);
    const retirement = retiredByKey.get(original.semantic_key);
    if (matches.length && retirement) assert.equal(retirement.state, 'pending', `live identity cannot already be retired: ${original.semantic_key}`);
    if (!matches.length && retirement) assert.equal(retirement.state, 'retired', `missing identity needs a completed retirement: ${original.semantic_key}`);
    const matched = matches[0] ?? retirement;
    assert.ok(matched, `historical identity disappeared without a retirement record: ${original.semantic_key}`);
    for (const field of ['line_sha256', 'disposition', 'reason']) assert.equal(matched[field], original[field], `${original.semantic_key}: ${field}`);
  }
}

test('context migration preserves every historical identity hash verdict and reason, including explicit retirements', () => {
  const root = path.resolve(import.meta.dirname, '../..');
  const historicalBytes = fs.readFileSync(path.join(root, HISTORICAL_AUDIT));
  assert.equal(createHash('sha256').update(historicalBytes).digest('hex'), '0bee7c5e3777ba2f921c5b191b5ca14badeb5efca75db37c8875fc6bab91aa43', 'the historical cutover record must not be edited or pruned');
  const historical = JSON.parse(historicalBytes).sites;
  const current = [...readCatalogues(root).values()].flatMap(({ sites }) => sites);
  const archive = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/throughput-retired-identity-sites.json'), 'utf8'));
  assert.equal(archive.schema_version, 1);
  assert.equal(archive.retired_by_pr, 3521);
  const authorityRetirements = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/throughput-retired-identity-sites-3369.json'), 'utf8'));
  assert.equal(authorityRetirements.schema_version, 1);
  assert.equal(authorityRetirements.retired_by_pr, 3369);
  const historicalMgRetirements = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/throughput-retired-identity-sites-3605.json'), 'utf8'));
  assert.equal(historicalMgRetirements.schema_version, 1);
  assert.equal(historicalMgRetirements.retired_by_issue, 3605);
  // #3874: the claim-first session identity resolver and admission module were deleted with the role.
  const orchestratorRetirements = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/throughput-retired-identity-sites-3874.json'), 'utf8'));
  assert.equal(orchestratorRetirements.schema_version, 1);
  assert.equal(orchestratorRetirements.retired_by_issue, 3874);
  // #4348: orchestrator-role strike renames and rewording retired further call sites.
  const strikeRetirements = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/throughput-retired-identity-sites-4348.json'), 'utf8'));
  assert.equal(strikeRetirements.schema_version, 1);
  assert.equal(strikeRetirements.retired_by_issue, 4348);
  // #4348 reconciliation: preserve the retired marker-era reaper comment identity.
  const reconciliationRetirements = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/throughput-retired-identity-sites-4348-reconciliation.json'), 'utf8'));
  assert.equal(reconciliationRetirements.schema_version, 1);
  assert.equal(reconciliationRetirements.retired_by_issue, 4348);
  // #4524: the retired orchestrator skill's claim-first requirement loop was deleted with the skill.
  const stageFRetirements = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/throughput-retired-identity-sites-2074.json'), 'utf8'));
  assert.equal(stageFRetirements.retired_by_issue, 2074);
  const skillDriftRetirements = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/throughput-retired-identity-sites-4524.json'), 'utf8'));
  assert.equal(skillDriftRetirements.schema_version, 1);
  assert.equal(skillDriftRetirements.retired_by_issue, 4524);
  const leanCoreRetirements = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/throughput-retired-identity-sites-2172.json'), 'utf8'));
  assert.equal(leanCoreRetirements.retired_by_issue, 2172);
  // #5899: correcting the universal-CRLF docstring removes its historical phrase.
  const lineEndingRetirements = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/throughput-retired-identity-sites-5899.json'), 'utf8'));
  assert.equal(lineEndingRetirements.schema_version, 1);
  assert.equal(lineEndingRetirements.retired_by_issue, 5899);
  // #5932: the diagnose_catalog_coverage payload line gained the pure_data verdict.
  const pureDataRetirements = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/throughput-retired-identity-sites-5932.json'), 'utf8'));
  assert.equal(pureDataRetirements.schema_version, 1);
  assert.equal(pureDataRetirements.retired_by_issue, 5932);
  // #7597: two workflow files folded into others to cut the workflow folder below 35 files.
  const workflowFoldRetirements = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/throughput-retired-identity-sites-7597.json'), 'utf8'));
  assert.equal(workflowFoldRetirements.schema_version, 1);
  assert.equal(workflowFoldRetirements.retired_by_issue, 7597);
  assertHistoricalDispositions(historical, current, [...workflowFoldRetirements.sites, ...lineEndingRetirements.sites, ...pureDataRetirements.sites, ...leanCoreRetirements.sites, ...archive.sites, ...authorityRetirements.sites, ...historicalMgRetirements.sites, ...orchestratorRetirements.sites, ...strikeRetirements.sites, ...reconciliationRetirements.sites, ...skillDriftRetirements.sites, ...stageFRetirements.sites]);
});

test('historical identity retirement refuses unexplained loss and changed verdicts', () => {
  const row = { semantic_key: 'scripts/x.py:hash:1', line_sha256: 'hash', disposition: 'excluded', reason: 'reviewed reason' };
  assert.throws(() => assertHistoricalDispositions([row], [], []), /disappeared without a retirement record/);
  assert.throws(() => assertHistoricalDispositions([row], [], [{ ...row, state: 'retired', reason: 'new reason' }]), /changed its historical reason/);
  assert.throws(() => assertHistoricalDispositions([row], [], [{ ...row, state: 'pending' }]), /needs a completed retirement/);
  assert.throws(() => assertHistoricalDispositions([row], [row], [{ ...row, state: 'retired' }]), /live identity cannot already be retired/);
  assert.throws(() => assertHistoricalDispositions([row], [], [row, row]), /keys must be unique/);
});

test('separate YAML jobs distinguish identical snippets without ordinal identity', () => {
  const f = fixture('print("NOT_DERIVABLE")');
  const file = path.join(f.root, '.github/workflows/x.yml');
  fs.writeFileSync(file, 'jobs:\n  first:\n    steps:\n      - run: |\n          before\n          before_again\n          echo NOT_DERIVABLE\n          after\n          after_again\n  second:\n    steps:\n      - run: |\n          before\n          before_again\n          echo NOT_DERIVABLE\n          after\n          after_again\n');
  const rows = discover(f.root).filter(({ source }) => source.endsWith('x.yml'));
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].semantic_key, rows[1].semantic_key);
});
