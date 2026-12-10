import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildLease, changeLease, parseLeaseSeconds, receiptMatches } from './maintenance-controller';
import { inspectMaintenanceLease } from './maintenance-lease';
const nonce = 'b'.repeat(32);
test('issued lease is accepted by the agent and pauses until expiry', () => {
  const lease = buildLease(1_000, 180, 'edge-alien', nonce);
  assert.deepEqual(lease, { nonce, host: 'EDGE-ALIEN', expires_at: 181_000 });
  assert.deepEqual(inspectMaintenanceLease(JSON.stringify(lease), 1_000, 0, 0, false), { pause: true, nonce, idle: true });
  assert.deepEqual(inspectMaintenanceLease(JSON.stringify(lease), 181_000, 0, 0, false), { pause: false });
  const longest = buildLease(1_000, 290, 'EDGE-ALIEN', nonce);
  assert.equal(inspectMaintenanceLease(JSON.stringify(longest), 1_000, 0, 0, false).pause, true);
});
test('duration, host and nonce are bounded', () => {
  assert.equal(parseLeaseSeconds(undefined), 180);
  for (const bad of ['59', '291', '1.5', 'x', '']) assert.throws(() => parseLeaseSeconds(bad));
  assert.throws(() => buildLease(0, 180, 'EDGE-DEV4', nonce));
  assert.throws(() => buildLease(0, 180, 'EDGE-ALIEN', 'A'.repeat(32)));
});
test('only a zero-work receipt for this nonce counts', () => {
  const ok = { nonce, host: 'EDGE-ALIEN', idle: true, active_jobs: 0, in_flight: 0 };
  assert.equal(receiptMatches(JSON.stringify(ok), nonce), true);
  assert.equal(receiptMatches(JSON.stringify({ ...ok, nonce: 'c'.repeat(32) }), nonce), false);
  assert.equal(receiptMatches(JSON.stringify({ ...ok, active_jobs: 1 }), nonce), false);
  assert.equal(receiptMatches('nope', nonce), false);
});

const windowsOnly = { skip: process.platform !== 'win32' && 'Requires Windows ACLs and mutexes' };

test('a pre-existing control directory with inherited permissions is left alone', windowsOnly, async (t) => {
  const parent = mkdtempSync(path.join(tmpdir(), 'popdam-lease-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const root = path.join(parent, 'control');
  mkdirSync(root);
  const request = path.join(root, 'maintenance-request.json');
  writeFileSync(request, 'pre-existing file');

  const lease = buildLease(Date.now(), 180, 'EDGE-ALIEN', nonce);
  await assert.rejects(changeLease(root, lease, 'issue'), /Untrusted owner|protected ACL/);
  assert.deepEqual(readdirSync(root), ['maintenance-request.json']);
  assert.equal(readFileSync(request, 'utf8'), 'pre-existing file');
});

test('simultaneous controllers publish only one lease', windowsOnly, async (t) => {
  const parent = mkdtempSync(path.join(tmpdir(), 'popdam-lease-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const root = path.join(parent, 'control');
  const leases = [
    buildLease(Date.now(), 180, 'EDGE-ALIEN', nonce),
    buildLease(Date.now(), 180, 'EDGE-ALIEN', 'c'.repeat(32)),
  ];
  const results = await Promise.allSettled(leases.map((lease) => changeLease(root, lease, 'issue')));
  const winner = results.findIndex((result) => result.status === 'fulfilled');
  assert.notEqual(winner, -1, results.map((result) => result.status === 'rejected' ? String(result.reason) : '').join('\n'));
  const loser = results[1 - winner];
  assert.equal(loser.status, 'rejected');
  assert.match(String(loser.reason), /maintenance lease is already active/);
  assert.deepEqual(JSON.parse(readFileSync(path.join(root, 'maintenance-request.json'), 'utf8')), leases[winner]);
});

test('an expired controller cannot remove a replacement lease', windowsOnly, async (t) => {
  const parent = mkdtempSync(path.join(tmpdir(), 'popdam-lease-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const root = path.join(parent, 'control');
  const expired = buildLease(Date.now() - 61_000, 60, 'EDGE-ALIEN', nonce);
  const replacement = buildLease(Date.now(), 180, 'EDGE-ALIEN', 'c'.repeat(32));
  await changeLease(root, expired, 'issue');
  await Promise.all([changeLease(root, replacement, 'issue'), changeLease(root, expired, 'remove')]);
  await changeLease(root, expired, 'remove');
  assert.deepEqual(JSON.parse(readFileSync(path.join(root, 'maintenance-request.json'), 'utf8')), replacement);
});
