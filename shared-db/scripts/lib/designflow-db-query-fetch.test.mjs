import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchReadOnlyQuery } from './designflow-db-query-fetch.mjs';

const noSleep = async () => {};
const dropped = () => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });

test('retries a dropped connection and returns the later response', async () => {
  let calls = 0;
  const fetchImpl = async () => { if (++calls < 3) throw dropped(); return { status: 200, ok: true }; };
  const r = await fetchReadOnlyQuery('u', {}, { fetchImpl, sleep: noSleep });
  assert.equal(r.status, 200); assert.equal(calls, 3);
});

test('gives up after bounded attempts with the network cause', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; throw dropped(); };
  await assert.rejects(fetchReadOnlyQuery('u', {}, { fetchImpl, sleep: noSleep }), /fetch failed \(ECONNRESET\) after 4 attempts/);
  assert.equal(calls, 4);
});

test('retries 503 but never retries a refusal', async () => {
  let calls = 0;
  const seq = [503, 401];
  const r = await fetchReadOnlyQuery('u', {}, { fetchImpl: async () => ({ status: seq[calls++] }), sleep: noSleep });
  assert.equal(r.status, 401); assert.equal(calls, 2);
});
