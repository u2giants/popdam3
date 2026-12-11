#!/usr/bin/env node
// Bounded wait for a live promotion merge freeze (merge-queue freeze checks).
//
// WHY. `--check-promotion-freeze` refused once and the queued group was
// ejected. A freeze lives at most PROMOTION_FREEZE_TTL_MINUTES (30), so a PR
// queued during a production run was dropped and had to be re-queued by hand
// (PR #7390 ejected three times on 2026-12-02). The queue should wait the
// freeze out, like acquire-merge-lane-waiting.mjs waits out lane contention.
//
// SAFETY. The freeze is never bypassed or shortened. Every attempt is a fresh
// run of the unchanged `--check-promotion-freeze` CLI; only the refusal
// "merges are paused for a production run" is retried. Any other refusal
// fails on the first attempt. Past --wait-seconds it fails closed as before.
//
// Usage: wait-out-promotion-freeze.mjs [--wait-seconds N] [--poll-seconds N] -- --check-promotion-freeze --pr N
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

export const FROZEN = /merges are paused for a production run/
// Standing rule: no automated wait over 30 minutes. The backstop freeze TTL is
// 30, but production qualification takes it over with up to 45 (#7394); a group
// still frozen after 30 minutes fails closed and is re-queued, as before.
export const DEFAULT_WAIT_SECONDS = 30 * 60

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

export function runCli(args) {
  const script = join(dirname(fileURLToPath(import.meta.url)), 'manage-migration-coordination.mjs')
  const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? String(r.error ?? '') }
}

export function waitOutPromotionFreeze(args, { waitSeconds = DEFAULT_WAIT_SECONDS, pollSeconds = 30, run = runCli, wait = sleep, now = () => Date.now(), log = (line) => process.stderr.write(`${line}\n`) } = {}) {
  if (args[0] !== '--check-promotion-freeze') throw new Error('wait-out-promotion-freeze only wraps --check-promotion-freeze')
  const start = now(), deadline = start + waitSeconds * 1000
  for (let attempt = 1; ; attempt++) {
    const result = run(args)
    const elapsed = Math.round((now() - start) / 1000)
    if (result.status === 0) {
      if (attempt > 1) log(`promotion freeze cleared on attempt ${attempt} after waiting ${elapsed}s`)
      return { ...result, attempts: attempt, waitedSeconds: elapsed }
    }
    const frozen = result.stderr.split('\n').find((line) => FROZEN.test(line))
    if (!frozen) return { ...result, attempts: attempt, waitedSeconds: elapsed }
    if (now() + pollSeconds * 1000 > deadline) {
      log(`REFUSED: promotion freeze still live after waiting ${elapsed}s (budget ${waitSeconds}s, ${attempt} attempts); ${frozen.trim()}`)
      return { ...result, attempts: attempt, waitedSeconds: elapsed }
    }
    // Advisory wait, not a refusal (shared-db#7604): drop the CLI's "::error::REFUSED:" prefix.
    const reason = frozen.trim().replace(/^(::error::)?\s*REFUSED:\s*/, '')
    log(`waiting: promotion freeze live (attempt ${attempt}, waited ${elapsed}s of ${waitSeconds}s); retrying in ${pollSeconds}s; ${reason}`)
    wait(pollSeconds * 1000)
  }
}

function main(argv) {
  const sep = argv.indexOf('--')
  if (sep < 0) { process.stderr.write('usage: wait-out-promotion-freeze.mjs [--wait-seconds N] [--poll-seconds N] -- --check-promotion-freeze --pr N\n'); return 2 }
  const own = argv.slice(0, sep), opts = {}
  for (let i = 0; i < own.length; i += 2) {
    const value = Number(own[i + 1])
    if (!Number.isInteger(value) || value < 0) { process.stderr.write(`invalid value for ${own[i]}\n`); return 2 }
    if (own[i] === '--wait-seconds') opts.waitSeconds = value
    else if (own[i] === '--poll-seconds') opts.pollSeconds = Math.max(1, value)
    else { process.stderr.write(`unknown option ${own[i]}\n`); return 2 }
  }
  let result
  try { result = waitOutPromotionFreeze(argv.slice(sep + 1), opts) } catch (error) { process.stderr.write(`${error.message}\n`); return 2 }
  process.stdout.write(result.stdout)
  process.stderr.write(result.stderr)
  return result.status
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main(process.argv.slice(2))
