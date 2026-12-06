// Contract tests for the one shared GitHub transport (issue #2342).
//
// Every assertion here is written so it can FAIL. The retry tests feed a known
// transient failure and count attempts; the no-retry tests feed a known
// SEMANTIC failure and assert exactly one attempt. A test that only ever sees a
// healthy executor proves nothing about a transport whose whole job is failure
// handling.

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  runGitHubCommand,
  ghCommandTimeoutMs,
  DEFAULT_GH_COMMAND_TIMEOUT_MS,
  MAX_GH_COMMAND_TIMEOUT_MS,
  ghJson,
  isTransientGitHubTransport,
  isMutatingCall,
  GitHubTransportError,
  spawnGitHub,
  isRateLimitExhausted,
  isReadTokenUnavailable,
  hostQuotaLatch,
  rateLimitMaxWaitMs,
  rateLimitResetDelayMs,
  realBucketResetDelayMs,
} from './github-transport.mjs'

const noWait = () => {}

function failingExecutor(stderr, { succeedOnAttempt = null, stdout = '{}' } = {}) {
  const calls = []
  return {
    calls,
    executor(_bin, args) {
      calls.push(args)
      if (succeedOnAttempt !== null && calls.length >= succeedOnAttempt) return stdout
      const error = new Error('Command failed')
      error.stderr = stderr
      throw error
    },
  }
}

// ---------------------------------------------------------------------------
// Classifier
// ---------------------------------------------------------------------------

test('transient transport markers are recognised', () => {
  for (const marker of [
    'HTTP 500: Internal Server Error',
    'HTTP 502 Bad Gateway',
    'HTTP 504',
    'connection reset by peer',
    'connection timed out',
    'net/http: TLS handshake timeout',
    'No server is currently available to service your request',
  ]) {
    assert.equal(isTransientGitHubTransport({ stderr: marker }), true, marker)
  }
})

test('404 is NOT transient — it is an answer this repository depends on believing', () => {
  // The observed production failures WERE spurious 404s. They were fixed at the
  // source (batched tree read), never by teaching the classifier to distrust a
  // true absence. If this assertion is ever flipped, every "does this ref exist"
  // read in the repo starts proving absence by timeout, which is fail-open.
  assert.equal(isTransientGitHubTransport({ stderr: 'HTTP 404: Not Found' }), false)
})

test('semantic failures are NOT transient', () => {
  for (const marker of [
    'HTTP 401: Bad credentials',
    'HTTP 403: Resource not accessible by integration',
    'HTTP 422: Validation Failed',
    'reference already exists',
    'could not resolve to a Repository',
  ]) {
    assert.equal(isTransientGitHubTransport({ stderr: marker }), false, marker)
  }
})

// ---------------------------------------------------------------------------
// Retry behaviour — proven against known-dirty input
// ---------------------------------------------------------------------------

test('a transient read failure is retried up to the attempt budget, then fails CLOSED', () => {
  const { calls, executor } = failingExecutor('HTTP 502 Bad Gateway')
  assert.throws(
    () => runGitHubCommand(['api', 'repos/o/r/git/trees/abc'], {
      executor, wait: noWait, attempts: 4, reportStderr() {},
    }),
    (error) => error instanceof GitHubTransportError && /502/.test(error.message),
  )
  assert.equal(calls.length, 4, 'all four attempts should be spent')
})

test('a transient read that recovers returns the successful body', () => {
  const { calls, executor } = failingExecutor('HTTP 503', { succeedOnAttempt: 3, stdout: '{"ok":true}' })
  const out = ghJson(['api', 'repos/o/r/contents/x'], { executor, wait: noWait, reportStderr() {} })
  assert.deepEqual(out, { ok: true })
  assert.equal(calls.length, 3)
})

test('a SEMANTIC read failure is never retried', () => {
  const { calls, executor } = failingExecutor('HTTP 404: Not Found')
  assert.throws(() => runGitHubCommand(['api', 'repos/o/r/git/ref/heads/nope'], {
    executor, wait: noWait, attempts: 4, reportStderr() {},
  }))
  assert.equal(calls.length, 1, 'a 404 answer must cost exactly one call')
})

// ---------------------------------------------------------------------------
// Primary rate-limit exhaustion — one bounded wait for the stated reset
// ---------------------------------------------------------------------------

const RATE_LIMITED = 'gh: API rate limit exceeded for installation ID 1234. (HTTP 403)'
const NOW_MS = Date.UTC(2026, 8, 11, 12, 0, 0)
const rateLimitResponse = (resetSeconds, remaining = 0, extraHeaders = '') =>
  `HTTP/2.0 200 OK\nContent-Type: application/json\nX-Ratelimit-Reset: ${resetSeconds}\n${extraHeaders}\n` +
  JSON.stringify({ resources: { core: { limit: 5000, remaining, reset: resetSeconds }, graphql: { limit: 5000, remaining: 4000, reset: resetSeconds } } })

function rateLimitedExecutor({ failures = 1, probe, stdout = '{"ok":true}', stderr = RATE_LIMITED }) {
  const calls = []
  let failed = 0
  return {
    calls,
    executor(_bin, args) {
      calls.push(args)
      if (args.join(' ') === 'api -i rate_limit') {
        if (probe instanceof Error) throw probe
        return probe
      }
      if (failed < failures) {
        failed += 1
        const error = new Error('Command failed')
        error.stderr = stderr
        throw error
      }
      return stdout
    },
  }
}

// The wait is opt-in: these tests act as a step that holds no lock and set the cap.
const OPTED_MS = 15 * 60 * 1000

test('with no opt-in, a rate-limit 403 fails fast: no wait, no probe, one call', () => {
  const saved = process.env.GITHUB_RATE_LIMIT_MAX_WAIT_SECONDS
  delete process.env.GITHUB_RATE_LIMIT_MAX_WAIT_SECONDS
  try {
    const { calls, executor } = rateLimitedExecutor({ probe: rateLimitResponse(Math.floor(NOW_MS / 1000) + 60) })
    assert.throws(() => runGitHubCommand(['api', 'repos/o/r/pulls'], { executor, wait: () => assert.fail('an unmarked (possibly lock-holding) step waited'), now: () => NOW_MS, reportStderr() {} }))
    assert.equal(calls.length, 1)
  } finally {
    if (saved !== undefined) process.env.GITHUB_RATE_LIMIT_MAX_WAIT_SECONDS = saved
  }
})

test('a rate-limit 403 waits for the stated reset, then succeeds', () => {
  const resetSeconds = Math.floor(NOW_MS / 1000) + 300
  const waits = []
  const { calls, executor } = rateLimitedExecutor({ probe: rateLimitResponse(resetSeconds) })
  const out = ghJson(['api', 'repos/o/r/pulls?state=open&per_page=100'], {
    executor, wait: (ms) => waits.push(ms), now: () => NOW_MS, maxRateLimitWaitMs: OPTED_MS, reportStderr() {},
  })
  assert.deepEqual(out, { ok: true })
  assert.deepEqual(calls.map((args) => args.join(' ')), [
    'api repos/o/r/pulls?state=open&per_page=100',
    'api -i rate_limit',
    'api repos/o/r/pulls?state=open&per_page=100',
  ])
  assert.deepEqual(waits, [301000], 'waits until the reset plus one second, exactly once')
})

test('retry-after is honoured when GitHub states one', () => {
  const waits = []
  const { executor } = rateLimitedExecutor({
    probe: rateLimitResponse(Math.floor(NOW_MS / 1000) + 3000, 0, 'Retry-After: 60\n'),
    stderr: 'HTTP 429: API rate limit exceeded',
  })
  runGitHubCommand(['api', 'repos/o/r/issues'], { executor, wait: (ms) => waits.push(ms), now: () => NOW_MS, maxRateLimitWaitMs: OPTED_MS, reportStderr() {} })
  assert.deepEqual(waits, [61000])
})

test('a different 403 still fails immediately with no wait and no probe', () => {
  for (const stderr of ['HTTP 403: Resource not accessible by integration', 'HTTP 403: Forbidden', 'You have exceeded a secondary rate limit (HTTP 403)']) {
    const { calls, executor } = rateLimitedExecutor({ failures: 5, stderr, probe: rateLimitResponse(Math.floor(NOW_MS / 1000) + 10) })
    assert.throws(
      () => runGitHubCommand(['api', 'repos/o/r/pulls/1'], { executor, wait: () => assert.fail(`${stderr} waited`), now: () => NOW_MS, maxRateLimitWaitMs: OPTED_MS, reportStderr() {} }),
      (error) => error instanceof GitHubTransportError && error.rateLimitExhausted === false,
    )
    assert.equal(calls.length, 1, `${stderr} must cost exactly one call`)
  }
})

test('a reset further away than fifteen minutes fails CLOSED without waiting', () => {
  const { calls, executor } = rateLimitedExecutor({ probe: rateLimitResponse(Math.floor(NOW_MS / 1000) + 16 * 60) })
  assert.throws(
    () => runGitHubCommand(['api', 'repos/o/r/pulls'], { executor, wait: () => assert.fail('waited past the cap'), now: () => NOW_MS, maxRateLimitWaitMs: OPTED_MS, reportStderr() {} }),
    (error) => error.rateLimitExhausted === true && /rate limit exceeded/.test(error.message),
  )
  assert.equal(calls.length, 2, 'the original call and the free rate_limit probe, nothing more')
})

test('an unreadable reset, a second exhaustion, a write, or a zero cap all fail closed', () => {
  const inWindow = rateLimitResponse(Math.floor(NOW_MS / 1000) + 60)
  const unreadable = rateLimitedExecutor({ probe: new Error('probe failed') })
  assert.throws(() => runGitHubCommand(['api', 'x'], { executor: unreadable.executor, wait: () => assert.fail('guessed a reset'), now: () => NOW_MS, maxRateLimitWaitMs: OPTED_MS, reportStderr() {} }))
  const twice = rateLimitedExecutor({ failures: 2, probe: inWindow })
  const waits = []
  assert.throws(() => runGitHubCommand(['api', 'x'], { executor: twice.executor, wait: (ms) => waits.push(ms), now: () => NOW_MS, maxRateLimitWaitMs: OPTED_MS, reportStderr() {} }))
  assert.equal(waits.length, 1, 'waits at most once per call')
  const write = rateLimitedExecutor({ probe: inWindow })
  assert.throws(() => runGitHubCommand(['api', '-X', 'POST', 'repos/o/r/git/refs'], { executor: write.executor, wait: () => assert.fail('a write waited'), now: () => NOW_MS, maxRateLimitWaitMs: OPTED_MS, reportStderr() {} }))
  assert.equal(write.calls.length, 1)
  const capped = rateLimitedExecutor({ probe: inWindow })
  assert.throws(() => runGitHubCommand(['api', 'x'], { executor: capped.executor, maxRateLimitWaitMs: 0, wait: () => assert.fail('a lock holder waited'), now: () => NOW_MS, reportStderr() {} }))
  assert.equal(capped.calls.length, 1)
})

test('a caller that asked for exactly one attempt never waits or probes on a rate-limit 403', () => {
  const { calls, executor } = rateLimitedExecutor({ probe: rateLimitResponse(Math.floor(NOW_MS / 1000) + 60) })
  assert.throws(
    () => runGitHubCommand(['api', 'repos/o/r/pulls'], { executor, attempts: 1, maxRateLimitWaitMs: OPTED_MS, wait: () => assert.fail('a one-attempt caller waited'), now: () => NOW_MS, reportStderr() {} }),
    (error) => error instanceof GitHubTransportError,
  )
  assert.equal(calls.length, 1, 'one call, no rate_limit probe, no replay')
})

test('the wait is opt-in, capped at 15 minutes, and malformed values fail fast', () => {
  assert.equal(rateLimitMaxWaitMs({}), 0, 'opt-in: an unmarked step (possibly lock-holding) never waits')
  assert.equal(rateLimitMaxWaitMs({ GITHUB_RATE_LIMIT_MAX_WAIT_SECONDS: '' }), 0)
  assert.equal(rateLimitMaxWaitMs({ GITHUB_RATE_LIMIT_MAX_WAIT_SECONDS: '0' }), 0)
  assert.equal(rateLimitMaxWaitMs({ GITHUB_RATE_LIMIT_MAX_WAIT_SECONDS: '120' }), 120000)
  assert.equal(rateLimitMaxWaitMs({ GITHUB_RATE_LIMIT_MAX_WAIT_SECONDS: '99999' }), 15 * 60 * 1000)
  assert.equal(rateLimitMaxWaitMs({ GITHUB_RATE_LIMIT_MAX_WAIT_SECONDS: 'soon' }), 0)
  assert.equal(isRateLimitExhausted({ stderr: 'API rate limit exceeded' }), false, 'no status code, no wait')
  assert.equal(rateLimitResetDelayMs('garbage', ['api', 'x'], NOW_MS), null)
})

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

test('mutating calls are detected in every shape used in this repository', () => {
  assert.equal(isMutatingCall(['api', '-X', 'POST', 'repos/o/r/git/refs']), true)
  assert.equal(isMutatingCall(['api', '--method', 'PATCH', 'repos/o/r/git/refs/x']), true)
  assert.equal(isMutatingCall(['api', '-XDELETE', 'repos/o/r/git/refs/x']), true)
  assert.equal(isMutatingCall(['api', 'repos/o/r/git/refs', '-f', 'ref=x']), true)
  assert.equal(isMutatingCall(['pr', 'merge', '123', '--squash']), true)
  assert.equal(isMutatingCall(['issue', 'comment', '5', '--body', 'x']), true)
  // Reads must NOT be misclassified — that would silently disable their retries.
  assert.equal(isMutatingCall(['api', 'repos/o/r/git/trees/abc?recursive=1']), false)
  assert.equal(isMutatingCall(['api', '-X', 'GET', 'repos/o/r/pulls']), false)
  assert.equal(isMutatingCall(['pr', 'view', '123', '--json', 'state']), false)
  assert.equal(isMutatingCall(['pr', 'list', '--state', 'open']), false)
})

test('non-api state-changing subcommands cannot pass through the read front door', () => {
  for (const args of [
    ['variable', 'set', 'KEY'], ['variable', 'update', 'KEY'], ['release', 'upload', 'v1', 'asset.zip'],
    ['cache', 'delete', '1'], ['workflow', 'enable', 'build.yml'], ['repo', 'fork', 'o/r'],
  ]) assert.equal(isMutatingCall(args), true, args.join(' '))
  for (const args of [['variable', 'get', 'KEY'], ['pr', 'view', '1'], ['issue', 'list']]) {
    assert.equal(isMutatingCall(args), false, args.join(' '))
  }
})

test('a mutating call is NOT retried even when the failure is transient', () => {
  // gh cannot distinguish "never landed" from "landed, response lost", so a
  // retried POST can create the ref twice.
  const { calls, executor } = failingExecutor('HTTP 502 Bad Gateway')
  assert.throws(() => runGitHubCommand(['api', '-X', 'POST', 'repos/o/r/git/refs', '-f', 'ref=x'], {
    executor, wait: noWait, attempts: 4, reportStderr() {},
  }))
  assert.equal(calls.length, 1, 'a write must never be replayed')
})

test('a caller that proves idempotency may opt a write into retries', () => {
  const { calls, executor } = failingExecutor('HTTP 502')
  assert.throws(() => runGitHubCommand(['api', '-X', 'PATCH', 'repos/o/r/git/refs/x'], {
    executor, wait: noWait, attempts: 3, idempotentWrite: true, reportStderr() {},
  }))
  assert.equal(calls.length, 3)
})

// ---------------------------------------------------------------------------
// Caller-preserving refusals
// ---------------------------------------------------------------------------

test('wrapError preserves each gate’s own named refusal', () => {
  class LeaseCheckError extends Error {}
  const { executor } = failingExecutor('HTTP 403: forbidden')
  assert.throws(
    () => runGitHubCommand(['api', 'repos/o/r/pulls'], {
      executor, wait: noWait, reportStderr() {},
      wrapError: (detail) => new LeaseCheckError(`GitHub read failed: ${detail}`),
    }),
    (error) => error instanceof LeaseCheckError && /GitHub read failed: HTTP 403/.test(error.message),
  )
})

test('an expected failure is not re-printed, an unexpected one is', () => {
  const printed = []
  const absent = failingExecutor('HTTP 404: Not Found')
  assert.throws(() => runGitHubCommand(['api', 'repos/o/r/git/ref/heads/x'], {
    executor: absent.executor, wait: noWait,
    expectedFailure: /HTTP 404/i, reportStderr: (t) => printed.push(t),
  }))
  assert.equal(printed.length, 0, 'an expected absence must stay quiet')

  const real = failingExecutor('HTTP 403: Bad credentials')
  assert.throws(() => runGitHubCommand(['api', 'repos/o/r/git/ref/heads/x'], {
    executor: real.executor, wait: noWait,
    expectedFailure: /HTTP 404/i, reportStderr: (t) => printed.push(t),
  }))
  assert.equal(printed.length, 1, 'a real fault must be loud')
  assert.match(printed[0], /Bad credentials/)
})

test('malformed JSON is refused by name, not swallowed', () => {
  assert.throws(
    () => ghJson(['api', 'repos/o/r/pulls'], { executor: () => 'not json', wait: noWait }),
    /invalid JSON/,
  )
})

test('spawnGitHub preserves stdin and issues a mutation exactly once', () => {
  const calls = []
  const result = spawnGitHub(['api', '-X', 'POST', 'repos/o/r/issues/1/comments', '--input', '-'], {
    input: '{"body":"one"}',
    executor: (bin, args, options) => {
      calls.push({ bin, args, options })
      return { status: 0, stdout: '{"id":1}', stderr: '' }
    },
  })
  assert.equal(result.status, 0)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].bin, 'gh')
  assert.equal(calls[0].options.input, '{"body":"one"}')
  assert.deepEqual(calls[0].options.stdio, ['pipe', 'pipe', 'pipe'])
})

test('spawnGitHub refuses reads and retry requests', () => {
  const executor = () => assert.fail('executor must not run')
  assert.throws(() => spawnGitHub(['api', 'repos/o/r'], { executor }), /for mutations/)
  assert.throws(() => spawnGitHub(['api', '-X', 'DELETE', 'repos/o/r/git/refs/x'], { executor, idempotentWrite: true }), /never replays/)
})

// ---------------------------------------------------------------------------
// #3743: rate_limit reads the wrong bucket for the Actions token
// ---------------------------------------------------------------------------

test('when rate_limit contradicts the refusal, the reset comes from a real endpoint (#3743)', () => {
  const nowS = Math.floor(NOW_MS / 1000)
  const realReset = nowS + 420
  const calls = []
  let failed = 0
  const executor = (_bin, args) => {
    calls.push(args.join(' '))
    const joined = args.join(' ')
    if (joined === 'api -i rate_limit') return rateLimitResponse(nowS + 3600, 5000)
    if (joined === 'api -i repos/o/r') {
      const error = new Error('Command failed')
      error.stdout = `HTTP/2.0 403 Forbidden\nX-Ratelimit-Limit: 1000\nX-Ratelimit-Remaining: 0\nX-Ratelimit-Reset: ${realReset}\n\n{"message":"API rate limit exceeded for installation"}`
      error.stderr = RATE_LIMITED
      throw error
    }
    if (failed < 1) { failed += 1; const e = new Error('Command failed'); e.stderr = RATE_LIMITED; throw e }
    return '{"ok":true}'
  }
  const waits = []
  const out = ghJson(['api', 'repos/o/r/pulls'], {
    executor, wait: (ms) => waits.push(ms), now: () => NOW_MS, maxRateLimitWaitMs: OPTED_MS, reportStderr() {}, repository: 'o/r', quotaLatch: null,
  })
  assert.deepEqual(out, { ok: true })
  assert.deepEqual(calls, ['api repos/o/r/pulls', 'api -i rate_limit', 'api -i repos/o/r', 'api repos/o/r/pulls'])
  assert.deepEqual(waits, [421000], 'waits for the REAL reset, not 1 second')
})

test('an unreadable real-bucket probe is never guessed (#3743)', () => {
  assert.equal(realBucketResetDelayMs(null, NOW_MS), null)
  assert.equal(realBucketResetDelayMs('garbage', NOW_MS), null)
  assert.equal(realBucketResetDelayMs('HTTP/2.0 200 OK\nX-Ratelimit-Remaining: 12\nX-Ratelimit-Reset: 1\n\n{}', NOW_MS), null, 'a bucket with quota left states no wait')
})

// Run 36487949025: a gh child that never answered held the author mutex for hours.
test('every gh child carries a wall-clock bound, and a timeout fails once without retry', () => {
  const seen = []
  const executor = (_bin, _args, options) => {
    seen.push(options)
    const error = new Error('spawnSync gh ETIMEDOUT'); error.code = 'ETIMEDOUT'; error.stderr = ''
    throw error
  }
  assert.throws(
    () => runGitHubCommand(['api', 'repos/o/r'], { executor, wait: () => {}, reportStderr: () => {}, timeoutMs: 5000 }),
    /did not answer within 5s and was killed/,
  )
  assert.equal(seen.length, 1, 'a timed-out read is not retried')
  assert.equal(seen[0].timeout, 5000)
  assert.equal(seen[0].killSignal, 'SIGKILL')
})

test('the default gh timeout applies with no option, and the env can shorten but never disable it', () => {
  let options = null
  runGitHubCommand(['api', 'repos/o/r'], { executor: (_b, _a, o) => { options = o; return '{}' } })
  assert.ok(Number.isFinite(options.timeout) && options.timeout > 0)
  assert.equal(ghCommandTimeoutMs({}), DEFAULT_GH_COMMAND_TIMEOUT_MS)
  assert.equal(ghCommandTimeoutMs({ GITHUB_COMMAND_TIMEOUT_SECONDS: '30' }), 30000)
  for (const raw of ['0', '-5', 'abc']) assert.equal(ghCommandTimeoutMs({ GITHUB_COMMAND_TIMEOUT_SECONDS: raw }), DEFAULT_GH_COMMAND_TIMEOUT_MS)
  assert.equal(ghCommandTimeoutMs({ GITHUB_COMMAND_TIMEOUT_SECONDS: '999999' }), MAX_GH_COMMAND_TIMEOUT_MS)
})

test('a timed-out read is never retried even when its stderr looks transient (review L4)', () => {
  let calls = 0
  const executor = () => { calls += 1; const e = new Error('ETIMEDOUT'); e.code = 'ETIMEDOUT'; e.stderr = 'connection timed out'; throw e }
  assert.throws(() => runGitHubCommand(['api', 'repos/o/r'], { executor, wait: () => {}, reportStderr: () => {}, timeoutMs: 1000 }), /was killed/)
  assert.equal(calls, 1)
})

// ---------------------------------------------------------------------------
// #6780: DFLOW_GITHUB_READ_TOKEN routing, budget, 404, latch, and env injection
// ---------------------------------------------------------------------------

test('DFLOW_GITHUB_READ_TOKEN routes reads via App token while writes keep GH_TOKEN (#6780)', () => {
  const seen = []
  const executor = (_bin, args, options) => {
    seen.push({ args, ghToken: options.env?.GH_TOKEN, githubToken: options.env?.GITHUB_TOKEN })
    return '{"ok":true}'
  }
  const env = { DFLOW_GITHUB_READ_TOKEN: 'app-read-tok', GH_TOKEN: 'op-tok', GITHUB_TOKEN: 'actions-tok' }
  assert.deepEqual(ghJson(['api', 'repos/o/r/pulls'], { executor, env, wait: noWait }), { ok: true })
  assert.deepEqual(ghJson(['api', '-X', 'POST', 'repos/o/r/issues/1/comments'], { executor, env, input: '{"body":"hi"}', wait: noWait }), { ok: true })
  assert.equal(seen.length, 2)
  assert.equal(seen[0].ghToken, 'app-read-tok', 'read uses DFLOW_GITHUB_READ_TOKEN as GH_TOKEN')
  assert.equal(seen[1].ghToken, 'op-tok', 'write keeps caller GH_TOKEN')
})

test('DFLOW_GITHUB_READ_TOKEN overrides GITHUB_TOKEN when GH_TOKEN is unset and restores it on fallback (#6780)', () => {
  const seen = []
  const executor = (_bin, _args, options) => {
    seen.push({ ghToken: options.env?.GH_TOKEN, githubToken: options.env?.GITHUB_TOKEN })
    if (options.env?.GH_TOKEN === 'app-read-tok') {
      const error = new Error('Command failed')
      error.stderr = 'HTTP 401: Bad credentials'
      throw error
    }
    return '{"ok":true}'
  }
  const printed = []
  const out = ghJson(['api', 'repos/o/r/pulls'], {
    executor,
    env: { DFLOW_GITHUB_READ_TOKEN: 'app-read-tok', GITHUB_TOKEN: 'actions-tok' },
    wait: noWait,
    reportStderr: (t) => printed.push(t),
  })
  assert.deepEqual(out, { ok: true })
  assert.deepEqual(seen, [
    { ghToken: 'app-read-tok', githubToken: 'actions-tok' },
    { ghToken: undefined, githubToken: 'actions-tok' },
  ])
  assert.equal(printed.length, 1)
  assert.match(printed[0], /repos\/o\/r\/pulls.*HTTP 401.*falling back to GITHUB_TOKEN/)
})

test('the configured read token still binds explicitly when it equals the default credential', () => {
  const { calls, executor } = failingExecutor('HTTP 401: Bad credentials')
  assert.throws(() => runGitHubCommand(['api', 'repos/o/r/pulls'], {
    env: { DFLOW_GITHUB_READ_TOKEN: ' same-token ', GITHUB_TOKEN: 'same-token' },
    executor: (bin, args, options) => {
      assert.equal(options.env.GH_TOKEN, 'same-token')
      return executor(bin, args)
    },
    reportStderr() {},
  }), /HTTP 401/)
  assert.equal(calls.length, 1)
})

test('read-token permissions and secondary quota refusals are surfaced without probing or switching', () => {
  for (const stderr of [
    'HTTP 403: Resource not accessible by integration',
    'HTTP 403: Forbidden',
    'HTTP 429: secondary rate limit exceeded',
  ]) {
    const { calls, executor } = failingExecutor(stderr)
    const reported = []
    assert.throws(() => runGitHubCommand(['api', 'repos/o/r/pulls'], {
      executor,
      env: { DFLOW_GITHUB_READ_TOKEN: 'app-read-tok', GH_TOKEN: 'op-tok' },
      maxRateLimitWaitMs: OPTED_MS,
      wait: () => assert.fail('permission and secondary quota refusals must fail immediately'),
      reportStderr: (detail) => reported.push(detail),
    }), (error) => error.stderr === stderr && !error.rateLimitExhausted)
    assert.deepEqual(calls, [['api', 'repos/o/r/pulls']])
    assert.deepEqual(reported, [`gh api repos/o/r/pulls\n${stderr}\n`])
  }
})

test('primary exhaustion waits and retries with the same read credential', () => {
  const resetSeconds = Math.floor(NOW_MS / 1000) + 60
  const { calls, executor } = rateLimitedExecutor({ probe: rateLimitResponse(resetSeconds) })
  const waits = []
  assert.deepEqual(ghJson(['api', 'repos/o/r/pulls'], {
    env: { DFLOW_GITHUB_READ_TOKEN: 'app-read-tok', GH_TOKEN: 'op-tok' },
    quotaLatch: null,
    executor: (bin, args, options) => {
      assert.equal(options.env.GH_TOKEN, 'app-read-tok')
      return executor(bin, args)
    },
    now: () => NOW_MS,
    maxRateLimitWaitMs: OPTED_MS,
    wait: (ms) => waits.push(ms),
    reportStderr() {},
  }), { ok: true })
  assert.equal(calls.length, 3)
  assert.deepEqual(waits, [61000])
})

test('attempts: 1 strictly spends at most one wire call even when readToken is refused (#6780)', () => {
  for (const stderr of [
    'HTTP 403: Resource not accessible by integration',
    'HTTP 401: Bad credentials',
    RATE_LIMITED,
    'HTTP 502 Bad Gateway',
  ]) {
    const calls = []
    const executor = (_bin, args, options) => {
      calls.push({ args, ghToken: options.env?.GH_TOKEN })
      const error = new Error('Command failed')
      error.stderr = stderr
      throw error
    }
    assert.throws(
      () => runGitHubCommand(['api', 'repos/o/r/pulls'], {
        executor,
        attempts: 1,
        env: { DFLOW_GITHUB_READ_TOKEN: 'app-read-tok', GH_TOKEN: 'op-tok' },
        wait: () => assert.fail('attempts: 1 must not wait'),
        reportStderr() {},
      }),
      (error) => error instanceof GitHubTransportError,
    )
    assert.equal(calls.length, 1, `attempts: 1 must spend exactly 1 call for ${stderr}`)
    assert.equal(calls[0].ghToken, 'app-read-tok')
  }
})

test('read-token fallback and transient retries share ONE total attempt budget (#6780)', () => {
  const tokens = []
  const executor = (_bin, _args, options) => {
    tokens.push(options.env?.GH_TOKEN)
    const error = new Error('Command failed')
    error.stderr = options.env?.GH_TOKEN === 'app-read-tok'
      ? 'HTTP 401: Bad credentials'
      : 'HTTP 502 Bad Gateway'
    throw error
  }
  assert.throws(
    () => runGitHubCommand(['api', 'repos/o/r/pulls'], {
      executor,
      attempts: 4,
      env: { DFLOW_GITHUB_READ_TOKEN: 'app-read-tok', GH_TOKEN: 'op-tok' },
      wait: noWait,
      reportStderr() {},
    }),
    (error) => error instanceof GitHubTransportError && /502/.test(error.message),
  )
  assert.deepEqual(tokens, ['app-read-tok', 'op-tok', 'op-tok', 'op-tok'], 'total calls across readToken + GH_TOKEN must equal attempts (4), never 2*attempts')
})

test('transient errors on readToken count against the same shared budget before fallback (#6780)', () => {
  const tokens = []
  const executor = (_bin, _args, options) => {
    tokens.push(options.env?.GH_TOKEN)
    if (tokens.length <= 2) {
      const error = new Error('Command failed')
      error.stderr = 'HTTP 502 Bad Gateway'
      throw error
    }
    if (tokens.length === 3) {
      const error = new Error('Command failed')
      error.stderr = 'HTTP 401: Bad credentials'
      throw error
    }
    return '{"ok":true}'
  }
  const out = ghJson(['api', 'repos/o/r/pulls'], {
    executor,
    attempts: 4,
    env: { DFLOW_GITHUB_READ_TOKEN: 'app-read-tok', GH_TOKEN: 'op-tok' },
    wait: noWait,
    reportStderr() {},
  })
  assert.deepEqual(out, { ok: true })
  assert.deepEqual(tokens, ['app-read-tok', 'app-read-tok', 'app-read-tok', 'op-tok'])
})

test('HTTP 404 with DFLOW_GITHUB_READ_TOKEN costs one call and stays quiet when expected (#6780)', () => {
  const calls = []
  const printed = []
  const executor = (_bin, args, options) => {
    calls.push({ args, ghToken: options.env?.GH_TOKEN })
    const error = new Error('Command failed')
    error.stderr = 'HTTP 404: Not Found'
    throw error
  }
  assert.throws(() => runGitHubCommand(['api', 'repos/o/r/git/ref/heads/missing'], {
    executor,
    attempts: 4,
    env: { DFLOW_GITHUB_READ_TOKEN: 'app-read-tok', GH_TOKEN: 'op-tok' },
    expectedFailure: /HTTP 404/i,
    wait: noWait,
    reportStderr: (t) => printed.push(t),
  }))
  assert.equal(calls.length, 1, '404 must cost exactly one call even with readToken')
  assert.equal(printed.length, 0, 'expected 404 must stay quiet')
})

test('ETIMEDOUT on readToken fails in one call and never falls back to GH_TOKEN (#6780)', () => {
  const calls = []
  const executor = (_bin, _args, options) => {
    calls.push(options.env?.GH_TOKEN)
    const error = new Error('spawnSync gh ETIMEDOUT')
    error.code = 'ETIMEDOUT'
    error.stderr = ''
    throw error
  }
  assert.throws(
    () => runGitHubCommand(['api', 'repos/o/r'], {
      executor,
      attempts: 4,
      readToken: 'app-read-tok',
      wait: noWait,
      reportStderr() {},
      timeoutMs: 2000,
    }),
    /did not answer within 2s and was killed/,
  )
  assert.deepEqual(calls, ['app-read-tok'])
})

test('quotaLatch and repository probe are preserved across readToken and GH_TOKEN fallback (#6780)', () => {
  let latchReads = 0
  const latched = {
    read() { latchReads += 1; return NOW_MS + 120_000 },
    write() { assert.fail('must not write when already latched') },
  }
  let wireCalls = 0
  assert.throws(
    () => runGitHubCommand(['api', 'repos/o/r/pulls'], {
      executor: () => { wireCalls += 1; return '{}' },
      env: { DFLOW_GITHUB_READ_TOKEN: 'app-read-tok', GH_TOKEN: 'op-tok' },
      quotaLatch: latched,
      now: () => NOW_MS,
      maxRateLimitWaitMs: 0,
      reportStderr() {},
    }),
    (error) => error.quotaLatched === true && error.rateLimitExhausted === true,
  )
  assert.equal(latchReads, 1, 'readToken attempt must consult quotaLatch')
  assert.equal(wireCalls, 0, 'latched readToken must not send a wire call')

  // The real bucket probe runs only when there is room for both it and a replay.
  const nowS = Math.floor(NOW_MS / 1000)
  const realReset = nowS + 300
  const calls = []
  let opFailed = 0
  const executor = (_bin, args, options) => {
    const joined = args.join(' ')
    calls.push({ joined, ghToken: options.env?.GH_TOKEN })
    if (options.env?.GH_TOKEN === 'app-read-tok') {
      const e = new Error('Command failed'); e.stderr = 'HTTP 401: Bad credentials'; throw e
    }
    if (joined === 'api -i rate_limit') return rateLimitResponse(nowS + 3600, 5000)
    if (joined === 'api -i repos/o/r') {
      const e = new Error('Command failed')
      e.stdout = `HTTP/2.0 403 Forbidden\nX-Ratelimit-Remaining: 0\nX-Ratelimit-Reset: ${realReset}\n\n{}`
      e.stderr = RATE_LIMITED
      throw e
    }
    if (opFailed < 1) { opFailed += 1; const e = new Error('Command failed'); e.stderr = RATE_LIMITED; throw e }
    return '{"ok":true}'
  }
  const waits = []
  const latchWrites = []
  const pullArgs = ['api', 'repos/o/r/pulls']
  const options = {
    executor,
    env: { DFLOW_GITHUB_READ_TOKEN: 'app-read-tok', GH_TOKEN: 'op-tok' },
    repository: 'o/r',
    quotaLatch: { read: () => null, write: (args, resetMs) => latchWrites.push({ args, resetMs }) },
    wait: (ms) => waits.push(ms),
    now: () => NOW_MS,
    maxRateLimitWaitMs: OPTED_MS,
    reportStderr() {},
  }
  assert.throws(() => ghJson(pullArgs, options), (error) => error.rateLimitExhausted === true)
  assert.deepEqual(calls.map(({ joined }) => joined), [
    'api repos/o/r/pulls', 'api repos/o/r/pulls', 'api -i rate_limit',
  ])
  assert.deepEqual(waits, [])
  assert.deepEqual(latchWrites, [{ args: pullArgs, resetMs: NOW_MS + 60_000 }])
  opFailed = 0
  calls.length = 0
  latchWrites.length = 0
  const out = ghJson(pullArgs, { ...options, attempts: 5 })
  assert.deepEqual(out, { ok: true })
  assert.deepEqual(calls, [
    { joined: 'api repos/o/r/pulls', ghToken: 'app-read-tok' },
    { joined: 'api repos/o/r/pulls', ghToken: 'op-tok' },
    { joined: 'api -i rate_limit', ghToken: 'op-tok' },
    { joined: 'api -i repos/o/r', ghToken: 'op-tok' },
    { joined: 'api repos/o/r/pulls', ghToken: 'op-tok' },
  ])
  assert.deepEqual(waits, [301000])
  assert.equal(latchWrites.length, 1)
})

test('hostQuotaLatch isolates GH_TOKEN, GITHUB_TOKEN, and App read token identities (#6780)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gh-latch-6780-'))
  try {
    const appLatch = hostQuotaLatch({ GITHUB_QUOTA_LATCH_DIR: dir, GH_TOKEN: 'app-tok', GITHUB_TOKEN: 'actions-tok' })
    const opLatch = hostQuotaLatch({ GITHUB_QUOTA_LATCH_DIR: dir, GH_TOKEN: 'op-tok', GITHUB_TOKEN: 'actions-tok' })
    const actionsLatch = hostQuotaLatch({ GITHUB_QUOTA_LATCH_DIR: dir, GITHUB_TOKEN: 'actions-tok' })
    appLatch.write(['api', 'repos/o/r'], NOW_MS + 60_000)
    assert.equal(appLatch.read(['api', 'repos/o/r']), NOW_MS + 60_000)
    assert.equal(opLatch.read(['api', 'repos/o/r']), null, 'GH_TOKEN latch must not be blocked by App token')
    assert.equal(actionsLatch.read(['api', 'repos/o/r']), null, 'GITHUB_TOKEN latch must not be blocked by GH_TOKEN/App token')
    assert.equal(hostQuotaLatch({ GITHUB_QUOTA_LATCH_DIR: dir, GH_TOKEN: 'app-tok', GITHUB_QUOTA_LATCH: 'off' }), null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a persisted App quota latch blocks the read unless latching is disabled', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gh-latch-read-'))
  try {
    const args = ['api', 'repos/o/r']
    const env = { PATH: dir, GITHUB_QUOTA_LATCH_DIR: dir, GH_TOKEN: 'operator', DFLOW_GITHUB_READ_TOKEN: 'app' }
    hostQuotaLatch({ ...env, GH_TOKEN: 'app' }).write(args, NOW_MS + 60_000)
    const options = { env, now: () => NOW_MS, maxRateLimitWaitMs: 0, reportStderr() {} }
    assert.throws(() => runGitHubCommand(args, options), (error) => error.quotaLatched === true)
    if (process.platform !== 'win32') {
      writeFileSync(path.join(dir, 'gh'), '#!/bin/sh\nprintf "%s" "$GH_TOKEN"\n', { mode: 0o700 })
      assert.equal(runGitHubCommand(args, {
        ...options, env: { ...env, GITHUB_QUOTA_LATCH: 'off' },
      }), 'app')
    } else {
      assert.throws(() => runGitHubCommand(args, {
        ...options, env: { ...env, GITHUB_QUOTA_LATCH: 'off' },
      }), (error) => !error.quotaLatched)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('custom executor without env/readToken ignores process.env.DFLOW_GITHUB_READ_TOKEN, and readToken: null disables env (#6780)', () => {
  const saved = process.env.DFLOW_GITHUB_READ_TOKEN
  process.env.DFLOW_GITHUB_READ_TOKEN = 'ambient-app-tok'
  try {
    let seenOptions = null
    runGitHubCommand(['api', 'repos/o/r'], {
      executor: (_b, _a, o) => { seenOptions = o; return '{}' },
    })
    assert.equal(seenOptions.env, undefined, 'custom executor without env/readToken keeps caller token binding')

    let seenDisabled = null
    runGitHubCommand(['api', 'repos/o/r'], {
      executor: (_b, _a, o) => { seenDisabled = o; return '{}' },
      env: { DFLOW_GITHUB_READ_TOKEN: 'app-tok', GH_TOKEN: 'op-tok' },
      readToken: null,
    })
    assert.equal(seenDisabled.env.GH_TOKEN, 'op-tok', 'explicit readToken: null disables DFLOW_GITHUB_READ_TOKEN')
    assert.equal(isReadTokenUnavailable({ stderr: 'HTTP 404: Not Found' }), false)
    assert.equal(isReadTokenUnavailable({ stderr: 'HTTP 403: Resource not accessible by integration' }), false)
    assert.equal(isReadTokenUnavailable({ stderr: 'HTTP 401: Bad credentials' }), true)
    assert.equal(isReadTokenUnavailable({ stderr: 'Bad credentials' }), true)
  } finally {
    if (saved === undefined) delete process.env.DFLOW_GITHUB_READ_TOKEN
    else process.env.DFLOW_GITHUB_READ_TOKEN = saved
  }
})
