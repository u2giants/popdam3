import test from 'node:test'
import assert from 'node:assert/strict'
import { formatResults, slug } from './ci-red-job-results.mjs'

test('slugs job names and drops aggregate jobs', () => {
  assert.equal(slug('Tools offline tests'), 'tools-offline-tests')
  assert.equal(formatResults([
    { name: 'Tools offline tests', conclusion: 'failure' },
    { name: 'Queue-sensitive checks (aggregate)', conclusion: 'failure' },
    { name: 'SQL migration guards', conclusion: 'success' },
  ]), 'tools-offline-tests=failure sql-migration-guards=success')
})

test('refuses empty and aggregate-only job lists', () => {
  for (const jobs of [[], [{ name: 'aggregate', conclusion: 'success' }]]) {
    assert.throws(() => formatResults(jobs), /No non-aggregate job results/)
  }
})
