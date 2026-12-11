import test from 'node:test'
import assert from 'node:assert/strict'
import { waitOutPromotionFreeze, DEFAULT_WAIT_SECONDS } from './wait-out-promotion-freeze.mjs'

const ARGS = ['--check-promotion-freeze', '--pr', '7390']
const FROZEN = { status: 1, stdout: '', stderr: 'REFUSED: merges are paused for a production run; promotion merge freeze held by "automatic-promotion-backstop" for PR #7379\n' }
const OK = { status: 0, stdout: '{"pr":7390,"allowed":true}\n', stderr: '' }
const OTHER = { status: 1, stdout: '', stderr: 'REFUSED: something else\n' }

function harness(results) {
  let clock = 0
  const calls = [], logs = []
  return { calls, logs, opts: { run: (a) => { calls.push(a); return results.shift() }, wait: (ms) => { clock += ms }, now: () => clock, log: (l) => logs.push(l) } }
}

test('a queued PR waits out a live freeze and then passes', () => {
  const h = harness([FROZEN, FROZEN, OK])
  const r = waitOutPromotionFreeze(ARGS, { pollSeconds: 30, ...h.opts })
  assert.equal(r.status, 0)
  assert.equal(r.attempts, 3)
  assert.deepEqual(h.calls, [ARGS, ARGS, ARGS], 'every attempt is the unchanged freeze check')
  assert.match(h.logs.at(-1), /cleared on attempt 3 after waiting 60s/)
})

test('the wait lines say waiting, never REFUSED or ::error:: (shared-db#7604)', () => {
  const marked = { ...FROZEN, stderr: `::error::${FROZEN.stderr}` }
  const h = harness([marked, FROZEN, OK])
  waitOutPromotionFreeze(ARGS, { pollSeconds: 30, ...h.opts })
  for (const line of h.logs.slice(0, 2)) {
    assert.match(line, /^waiting: promotion freeze live .*merges are paused for a production run/)
    assert.doesNotMatch(line, /REFUSED|::error::/)
  }
})

test('a freeze outliving the budget still fails closed', () => {
  const h = harness(Array(10).fill(FROZEN))
  const r = waitOutPromotionFreeze(ARGS, { waitSeconds: 60, pollSeconds: 30, ...h.opts })
  assert.equal(r.status, 1)
  assert.match(h.logs.at(-1), /REFUSED: promotion freeze still live after waiting 60s/)
})

test('any other refusal fails on the first attempt', () => {
  const h = harness([OTHER, OK])
  const r = waitOutPromotionFreeze(ARGS, h.opts)
  assert.equal(r.status, 1)
  assert.equal(r.attempts, 1)
})

test('default budget covers the 30-minute freeze TTL', () => {
  assert.equal(DEFAULT_WAIT_SECONDS, 30 * 60, 'matches the freeze TTL and never exceeds the 30-minute rule')
})

test('only wraps the freeze check', () => {
  assert.throws(() => waitOutPromotionFreeze(['--acquire-merge']), /only wraps/)
})
