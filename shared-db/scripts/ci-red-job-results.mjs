#!/usr/bin/env node
// Prints "slug=conclusion slug=conclusion ..." for one workflow run's jobs,
// skipping aggregate jobs (they only repeat other jobs' failures). Used by
// .github/workflows/ci-red-owner.yml. Reads through the shared transport.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ghJson } from './lib/github-transport.mjs'

export function slug(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
}

export function formatResults(jobs) {
  const results = jobs
    .filter((job) => !/aggregate/i.test(String(job?.name ?? '')))
    .map((job) => `${slug(job.name)}=${job.conclusion ?? ''}`)
    .join(' ')
  if (!results) throw new Error('No non-aggregate job results to report')
  return results
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [repo, runId] = process.argv.slice(2)
  if (!repo || !/^\d+$/.test(String(runId))) { console.error('usage: ci-red-job-results.mjs <owner/repo> <run-id>'); process.exit(2) }
  const jobs = []
  for (let page = 1; page <= 20; page++) {
    const body = ghJson(['api', `repos/${repo}/actions/runs/${runId}/jobs?per_page=100&page=${page}`])
    jobs.push(...(body.jobs ?? []))
    if ((body.jobs ?? []).length < 100) break
  }
  process.stdout.write(formatResults(jobs))
}
