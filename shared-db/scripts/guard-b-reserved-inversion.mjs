#!/usr/bin/env node
//
// GUARD B RESERVED-INVERSION EXEMPTION (issue #6798, hardened #6800).
//
// THE DEFECT. `--reserve-version --future-minutes N` hands out a version above
// main's newest, but reservation order is not merge order: A reserves, B
// reserves a later version, B merges first, and Guard B in check-sql.sh then
// refuses A as "backdated" at queue time. Every renumber can be overtaken the
// same way while queued (#6777, #6789, #6794 on 2026-11-18/19).
//
// THE GUARD'S INTENT, KEPT. Guard B exists so older DDL never lands after newer
// DDL that touches the same object (a stale `create or replace` restoring a
// corrected body) and so a version is never hand-picked behind main. The apply
// lanes apply bounded, named version sets below a ledger head, so version
// order alone is safe ONLY when the overtaken and added migrations are
// restricted to modelled DDL whose object keys are disjoint and cannot hide
// DML or cross-object dependencies.
//
// THE RULE. An added migration whose version sorts below main's newest is
// accepted ONLY when ALL of these hold, otherwise Guard B refuses as before:
//   1. its version holds a live `refs/db-claims/<version>` reservation (it was
//      allocated by the atomic tool, not picked by hand);
//   2. neither the added migration nor any newer main migration contains
//      migration-time DML (`INSERT`/`UPDATE`/`DELETE`/`MERGE`/`COPY`/
//      `TRUNCATE`) or dynamic `EXECUTE` outside function/procedure bodies,
//      since `dispatchObjectKeys` models only DDL classes and misses table
//      data writes;
//   3. neither the added migration nor any newer main migration creates,
//      alters, or drops schemas, types/domains, sequences, extensions, or
//      schema-wide privileges (`ALTER DEFAULT PRIVILEGES`, `ON ALL ... IN
//      SCHEMA`), since key equality cannot prove cross-object independence
//      (e.g. `schema s` vs `table s.t`, or `type` vs column/function use);
//   4. the added SQL yields at least one object under `dispatchObjectKeys`
//      (zero detected objects cannot prove anything, so it fails closed);
//   5. every newer main migration is readable on disk (fails closed) and shares
//      no `dispatchObjectKeys` `<kind> <target>` entry with the added SQL.
//
// Usage: node scripts/guard-b-reserved-inversion.mjs <added-file> <migration-dir> <newer-versions-file>
// Exit 0 = exempt, 1 = refuse (reason on stderr). Never exits 0 on doubt.
//
// Test seam: CHECK_SQL_RESERVED_VERSIONS names a file of reserved versions, one
// per line, instead of asking `origin` for refs/db-claims/<version>.

import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { dispatchObjectKeys, extractOperations, normalizeSql } from './check-pr-object-collisions.mjs'

export function isReserved(version, { env = process.env, cwd = process.cwd(), lsRemote } = {}) {
  if (env.CHECK_SQL_RESERVED_VERSIONS) {
    if (!existsSync(env.CHECK_SQL_RESERVED_VERSIONS)) return false
    return readFileSync(env.CHECK_SQL_RESERVED_VERSIONS, 'utf8').split(/\r?\n/).some((line) => line.trim() === version)
  }
  const ref = `refs/db-claims/${version}`
  const read = lsRemote ?? (() => execFileSync('git', ['-C', cwd, 'ls-remote', 'origin', ref], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
  try {
    return read(ref).split(/\r?\n/).some((line) => line.trim().endsWith(`\t${ref}`) || line.trim().endsWith(` ${ref}`))
  } catch {
    return false
  }
}

/**
 * Strip comments, non-DO dollar-quoted bodies (e.g. function bodies), and
 * single-quoted string literals so migration-time statements in top-level SQL
 * and top-level DO blocks remain visible without false positives from prose or
 * stored routine definitions. Refuse single-quoted DO bodies before stripping
 * them because their executable SQL would otherwise be hidden.
 */
function stripNonExecutableBodies(sql) {
  const doHeader = /(?:^|;)\s*do\b(?:\s+language\s+(?:[a-z_][a-z0-9_$]*|"(?:[^"]|"")*"|'(?:[^']|'')*'))?\s*$/i
  return normalizeSql(sql)
    .replace(/\$([A-Za-z_]\w*|)\$([\s\S]*?)\$\1\$|\b[eE]'(?:\\[\s\S]|[^'\\]|'')*'|(?:\b[uU]&)?'(?:[^']|'')*'/g,
      (_literal, _tag, body, offset, source) => {
        if (!doHeader.test(source.slice(0, offset))) return ' '
        if (body === undefined) throw new Error('single-quoted DO body is not supported')
        return body
      })
    .replace(/'(?:[^']|'')*'/g, ' ')
}

function findUnsupportedShape(sql) {
  const text = stripNonExecutableBodies(sql)
  for (const rawStatement of text.split(';')) {
    const statement = rawStatement.trim()
    if (!statement) continue
    if (/\binsert\s+into\b/i.test(statement)) return 'contains DML (INSERT) that dispatch keys do not model'
    if (/\bdelete\s+from\b/i.test(statement)) return 'contains DML (DELETE) that dispatch keys do not model'
    if (/\bmerge\s+into\b/i.test(statement)) return 'contains DML (MERGE) that dispatch keys do not model'
    if (/(?:^|\b(?:begin|then|else|loop))\s*update\b/i.test(statement) ||
        (/\bwith\b/i.test(statement) && /(?:\)\s*|\bas\b\s*(?:(?:not\s+)?materialized\s*)?\(\s*)update\b/i.test(statement))) {
      return 'contains DML (UPDATE) that dispatch keys do not model'
    }
    if (/(?:^|\b(?:begin|then|else|loop))\s*copy\b/i.test(statement)) return 'contains DML (COPY) that dispatch keys do not model'
    if (/(?:^|\b(?:begin|then|else|loop))\s*truncate\b/i.test(statement)) return 'contains DML (TRUNCATE) that dispatch keys do not model'
    if (/(?:^|\b(?:begin|then|else|loop))\s*execute\b(?!\s+(?:function|procedure)\b)/i.test(statement)) {
      return 'contains dynamic EXECUTE SQL that dispatch keys do not model'
    }
  }
  if (/\b(?:create|alter|drop)\s+schema\b/i.test(text)) {
    return 'contains schema DDL that can have cross-object dependencies'
  }
  if (/\b(?:create|alter|drop)\s+(?:type|domain)\b/i.test(text)) {
    return 'contains type/domain DDL that can have cross-object dependencies'
  }
  if (/\b(?:create|alter|drop)\s+(?:temp\s+|temporary\s+)?sequence\b/i.test(text)) {
    return 'contains sequence DDL that can have cross-object dependencies'
  }
  if (/\b(?:create|alter|drop)\s+extension\b/i.test(text)) {
    return 'contains extension DDL that can have cross-object dependencies'
  }
  if (/\balter\s+default\s+privileges\b/i.test(text) || /\b(?:grant|revoke)\b[^;]*?\son\s+all\s+(?:tables|sequences|functions|procedures|routines)\s+in\s+schema\b/i.test(text)) {
    return 'contains schema-wide privilege DDL that can have cross-object dependencies'
  }
  const ops = extractOperations(sql)
  if (ops.some((op) => op.kind === 'schema' && (op.action === 'write' || op.action === 'drop' || op.action === 'alter'))) {
    return 'contains schema DDL that can have cross-object dependencies'
  }
  if (ops.some((op) => op.kind === 'type' && op.action !== 'comment')) {
    return 'contains type/domain DDL that can have cross-object dependencies'
  }
  if (ops.some((op) => op.kind === 'sequence' && (op.action === 'write' || op.action === 'drop'))) {
    return 'contains sequence DDL that can have cross-object dependencies'
  }
  return null
}

/**
 * Pure decision. `newer` is [{ name, sql }] for every main migration whose version
 * sorts above `version`; `undefined` sql means it could not be read.
 * @returns {{ok: boolean, reason: string}}
 */
export function decideInversion({ version, sql, reserved, newer }) {
  if (!reserved) return { ok: false, reason: `version ${version} holds no live refs/db-claims reservation` }
  let mine
  try {
    const mineGuard = findUnsupportedShape(sql)
    if (mineGuard) return { ok: false, reason: `${version} ${mineGuard}; disjointness cannot be proven` }
    mine = dispatchObjectKeys(sql)
  } catch (error) {
    return { ok: false, reason: `${version} could not be safely parsed: ${error.message}` }
  }
  if (mine.length === 0) return { ok: false, reason: `no objects detected in ${version}; disjointness cannot be proven` }
  const set = new Set(mine)
  for (const entry of newer) {
    if (entry.sql === undefined) return { ok: false, reason: `newer main migration ${entry.name} could not be read` }
    let overlap
    try {
      const newerGuard = findUnsupportedShape(entry.sql)
      if (newerGuard) return { ok: false, reason: `newer main migration ${entry.name} ${newerGuard}` }
      overlap = dispatchObjectKeys(entry.sql).filter((key) => set.has(key))
    } catch (error) {
      return { ok: false, reason: `newer main migration ${entry.name} could not be safely parsed: ${error.message}` }
    }
    if (overlap.length) return { ok: false, reason: `newer main migration ${entry.name} also writes ${overlap.join(', ')}` }
  }
  return { ok: true, reason: `reserved ${version}; objects (${mine.join(', ')}) untouched by the ${newer.length} newer main migration(s)` }
}

function main([file, dir, newerFile]) {
  const version = path.basename(file).slice(0, 14)
  const names = readdirSync(dir).filter((name) => name.endsWith('.sql'))
  const newerVersions = readFileSync(newerFile, 'utf8').split(/\r?\n/).map((v) => v.trim()).filter((v) => /^\d{14}$/.test(v))
  const newer = newerVersions.map((v) => {
    const name = names.find((n) => n.startsWith(`${v}_`))
    return { name: name ?? v, sql: name ? readFileSync(path.join(dir, name), 'utf8') : undefined }
  })
  const result = decideInversion({
    version,
    sql: readFileSync(file, 'utf8'),
    reserved: isReserved(version, { cwd: dir }),
    newer,
  })
  if (result.ok) {
    console.log(`Guard B reserved inversion (#6798): ${path.basename(file)} accepted -- ${result.reason}.`)
    return 0
  }
  console.error(`Guard B reserved inversion (#6798) not applicable to ${path.basename(file)}: ${result.reason}.`)
  return 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    console.error(`Guard B reserved inversion (#6798) failed closed: ${error.message}`)
    process.exitCode = 1
  }
}
