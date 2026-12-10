import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLease, leaseStillActive, parseLeaseSeconds, receiptMatches } from './maintenance-controller';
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
test('an unexpired or unreadable lease blocks a second one', () => {
  assert.equal(leaseStillActive(JSON.stringify({ expires_at: 2_000 }), 1_000), true);
  assert.equal(leaseStillActive(JSON.stringify({ expires_at: 1_000 }), 1_000), false);
  assert.equal(leaseStillActive('{', 1_000), true);
});
test('only a zero-work receipt for this nonce counts', () => {
  const ok = { nonce, host: 'EDGE-ALIEN', idle: true, active_jobs: 0, in_flight: 0 };
  assert.equal(receiptMatches(JSON.stringify(ok), nonce), true);
  assert.equal(receiptMatches(JSON.stringify({ ...ok, nonce: 'c'.repeat(32) }), nonce), false);
  assert.equal(receiptMatches(JSON.stringify({ ...ok, active_jobs: 1 }), nonce), false);
  assert.equal(receiptMatches('nope', nonce), false);
});
