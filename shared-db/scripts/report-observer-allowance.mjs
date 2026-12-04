#!/usr/bin/env node
//
// COUNTS-ONLY ALLOWANCE RECEIPT (shared-db#6772).
//
// The DesignFlow release observer spends two distinct hourly allowances: the
// operator credential's and the App read token's. After a run this prints
// `NAME used=N limit=M` for each, so the log says WHICH allowance moved. It
// never prints a token. An unusable token prints `NAME unavailable` and the
// receipt still exits 0: this step is evidence, not a gate (the workflow runs
// it with continue-on-error).
//
// GitHub is reached through scripts/lib/github-transport.mjs like every other
// read (conformance #2342) — a workflow step must not shell out to `gh api`.
// One attempt (`attempts: 1`), fail fast: a receipt must never hold a runner
// waiting out a quota window, and each `gh` call is bounded by the shared
// transport's 120s command timeout (`DEFAULT_GH_COMMAND_TIMEOUT_MS`).
//
// LIMITATION (shared-db#3743): `READ_TOKEN` is an App installation token, and
// GitHub's `rate_limit` endpoint may report a fresh per-token quota (e.g.
// 5000/5000) while GitHub actually enforces a smaller shared per-repository
// installation budget. This receipt therefore reflects only the per-token
// `rate_limit` view, not the shared per-repo installation quota.
//
// USAGE
//   node scripts/report-observer-allowance.mjs
//   env: OPERATOR_TOKEN, READ_TOKEN

import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { ghJson } from './lib/github-transport.mjs'

const RECEIPT_TOKENS = ['OPERATOR_TOKEN', 'READ_TOKEN']

export function main({ env = process.env, log = console.log, run = ghJson, exec = execFileSync } = {}) {
  for (const name of RECEIPT_TOKENS) {
    const token = env[name]
    if (typeof token !== 'string' || !token.trim()) { log(`${name} unavailable`); continue }
    // The receipt must ask AS each token — the two allowances are separate —
    // so the child authenticates with that token while the transport keeps
    // deciding retry policy. Spread process.env first, then caller env, and set
    // GH_TOKEN last so an omitted or undefined env.GH_TOKEN never drops the
    // intended token or falls back to an ambient gh CLI login.
    const executor = (file, argv, options) =>
      exec(file, argv, { ...options, env: { ...process.env, ...env, GH_TOKEN: token } })
    try {
      const { used, limit } = run(['api', 'rate_limit'], { attempts: 1, executor }).resources.core
      log(`${name} used=${used} limit=${limit}`)
    } catch {
      log(`${name} unavailable`)
    }
  }
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main()
}
