import test from 'node:test'
import assert from 'node:assert/strict'
import { main } from './report-observer-allowance.mjs'

test('receipt names each allowance with counts and never prints a token', () => {
  const seen = []
  const execCalls = []
  const exec = (file, argv, options) => {
    execCalls.push({ file, argv, env: options.env })
    return JSON.stringify({ resources: { core: { used: 7, limit: 5000 } } })
  }
  const run = (args, opts) => {
    seen.push({ args, attempts: opts.attempts, hasExecutor: typeof opts.executor === 'function' })
    return JSON.parse(opts.executor('gh', args, { encoding: 'utf8' }))
  }
  const lines = []
  const code = main({
    env: { OPERATOR_TOKEN: 'op-secret-value', READ_TOKEN: 'rd-secret-value' },
    log: (line) => lines.push(line),
    run,
    exec,
  })
  assert.equal(code, 0)
  assert.deepEqual(lines, ['OPERATOR_TOKEN used=7 limit=5000', 'READ_TOKEN used=7 limit=5000'])
  assert.ok(lines.every((line) => !line.includes('secret')))
  assert.deepEqual(seen.map((call) => call.args), [['api', 'rate_limit'], ['api', 'rate_limit']])
  assert.ok(seen.every((call) => call.attempts === 1 && call.hasExecutor))
  assert.deepEqual(
    execCalls.map((call) => ({ file: call.file, argv: call.argv, ghToken: call.env.GH_TOKEN })),
    [
      { file: 'gh', argv: ['api', 'rate_limit'], ghToken: 'op-secret-value' },
      { file: 'gh', argv: ['api', 'rate_limit'], ghToken: 'rd-secret-value' },
    ],
  )
})

test('executor sets per-name GH_TOKEN even when env omits GH_TOKEN or sets it to undefined', () => {
  const priorAmbientToken = process.env.GH_TOKEN
  process.env.GH_TOKEN = 'ambient-cli-secret-token'
  try {
    for (const extraEnv of [{}, { GH_TOKEN: undefined }]) {
      const childEnvs = []
      const exec = (_file, _argv, options) => {
        childEnvs.push(options.env)
        return JSON.stringify({ resources: { core: { used: 3, limit: 5000 } } })
      }
      const lines = []
      const code = main({
        env: { OPERATOR_TOKEN: 'op-secret-value', READ_TOKEN: 'rd-secret-value', ...extraEnv },
        log: (line) => lines.push(line),
        exec,
      })
      assert.equal(code, 0)
      assert.deepEqual(lines, ['OPERATOR_TOKEN used=3 limit=5000', 'READ_TOKEN used=3 limit=5000'])
      assert.ok(lines.every((line) => !line.includes('secret')))
      assert.equal(childEnvs.length, 2)
      assert.equal(childEnvs[0].GH_TOKEN, 'op-secret-value')
      assert.equal(childEnvs[1].GH_TOKEN, 'rd-secret-value')
      assert.ok(childEnvs.every((childEnv) => childEnv.GH_TOKEN !== undefined && childEnv.GH_TOKEN !== 'ambient-cli-secret-token'))
      assert.ok(childEnvs.every((childEnv) => childEnv.PATH === process.env.PATH))
    }
  } finally {
    if (priorAmbientToken === undefined) delete process.env.GH_TOKEN
    else process.env.GH_TOKEN = priorAmbientToken
  }
})

test('a missing or refused token prints unavailable and the receipt still exits 0', () => {
  const run = () => { throw Error('GitHub command failed: HTTP 401') }
  const lines = []
  const code = main({ env: { READ_TOKEN: 'rd-secret-value' }, log: (line) => lines.push(line), run })
  assert.equal(code, 0)
  assert.deepEqual(lines, ['OPERATOR_TOKEN unavailable', 'READ_TOKEN unavailable'])
  assert.ok(lines.every((line) => !line.includes('secret')))
})

test('a malformed body prints unavailable rather than a broken receipt line', () => {
  const run = () => ({})
  const lines = []
  const code = main({ env: { OPERATOR_TOKEN: 'op', READ_TOKEN: 'rd' }, log: (line) => lines.push(line), run })
  assert.equal(code, 0)
  assert.deepEqual(lines, ['OPERATOR_TOKEN unavailable', 'READ_TOKEN unavailable'])
})
