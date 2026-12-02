// Issue #6798: reservation order is not merge order. Guard B must let a reserved,
// object-disjoint migration land after a later-reserved one merged first, and
// must keep refusing every other backdated shape.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { decideInversion } from './guard-b-reserved-inversion.mjs'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const A = ['20261222090100_fix_a.sql', 'create or replace function popsg.folder_view() returns int language sql as $$ select 1 $$;\n']
const B = ['20261222090200_fix_b.sql', 'create or replace function plm.other_thing() returns int language sql as $$ select 2 $$;\n']
const BASE = ['20261201000000_base.sql', 'create table core.base_t (id int);\n']

// Simulate the queue: `main` holds `mainFiles`; the queued PR adds `added`.
function queueRun({ mainFiles, added, reserved }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'guardb-6798-'))
  try {
    for (const [name, sql] of [...mainFiles, ...added]) writeFileSync(path.join(dir, name), sql)
    const baseFile = path.join(dir, 'base-versions.txt')
    writeFileSync(baseFile, mainFiles.map(([n]) => n.slice(0, 14)).join('\n') + '\n')
    const resFile = path.join(dir, 'reserved.txt')
    writeFileSync(resFile, reserved.join('\n') + '\n')
    const r = spawnSync('bash', ['scripts/check-sql.sh'], {
      cwd: repoRoot,
      encoding: 'utf8',
      env: { ...process.env, CHECK_SQL_MIGRATIONS_ONLY: '1', CHECK_SQL_MIGRATION_DIR: dir, CHECK_SQL_BASE_VERSIONS: baseFile, CHECK_SQL_RESERVED_VERSIONS: resFile },
    })
    return { status: r.status, out: r.stdout + r.stderr }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('inversion: A reserves, B reserves, B merges first, A still lands (two queued PRs both land)', () => {
  const reserved = [A[0].slice(0, 14), B[0].slice(0, 14)]
  const bFirst = queueRun({ mainFiles: [BASE], added: [B], reserved })
  assert.equal(bFirst.status, 0, bFirst.out)
  const aSecond = queueRun({ mainFiles: [BASE, B], added: [A], reserved })
  assert.equal(aSecond.status, 0, aSecond.out)
  assert.match(aSecond.out, /reserved inversion \(#6798\): 20261222090100_fix_a\.sql accepted/)
})

test('an unreserved (hand-picked) backdated version is still refused', () => {
  const r = queueRun({ mainFiles: [BASE, B], added: [A], reserved: [B[0].slice(0, 14)] })
  assert.equal(r.status, 1, r.out)
  assert.match(r.out, /backdated migration\(s\) detected/)
  assert.match(r.out, /no live refs\/db-claims reservation/)
})

test('a reserved version is refused when a newer main migration writes the same object', () => {
  const B2 = ['20261222090200_fix_b.sql', 'create or replace function popsg.folder_view() returns int language sql as $$ select 3 $$;\n']
  const r = queueRun({ mainFiles: [BASE, B2], added: [A], reserved: [A[0].slice(0, 14), B2[0].slice(0, 14)] })
  assert.equal(r.status, 1, r.out)
  assert.match(r.out, /also writes function popsg\.folder_view/)
})

test('decideInversion fails closed on no detected objects and unreadable newer files', () => {
  assert.equal(decideInversion({ version: '1', sql: 'select 1;', reserved: true, newer: [] }).ok, false)
  assert.equal(decideInversion({ version: '1', sql: A[1], reserved: true, newer: [{ name: 'x', sql: undefined }] }).ok, false)
  assert.equal(decideInversion({ version: '1', sql: A[1], reserved: true, newer: [{ name: 'x', sql: B[1] }] }).ok, true)
})

test('decideInversion refuses mixed DDL+DML in either added or newer migrations (#6800)', () => {
  const alterY = 'alter table core.y add column z text;\n'
  for (const [label, dmlSql] of [
    ['INSERT', 'create table core.x (id int); insert into core.y (id) values (1);\n'],
    ['UPDATE', 'create table core.x (id int); update core.y set a = 1;\n'],
    ['DELETE', 'create table core.x (id int); delete from core.y;\n'],
    ['MERGE', 'create table core.x (id int); merge into core.y t using core.z s on t.id = s.id when not matched then insert (id) values (s.id);\n'],
    ['COPY', 'create table core.x (id int); copy core.y from stdin;\n'],
    ['TRUNCATE', 'create table core.x (id int); truncate table core.y;\n'],
    ['DO-block DML', 'create table core.x (id int); do $$ begin if true then update core.y set a = 1; end if; end $$;\n'],
    ['CTE UPDATE', 'create table core.x (id int); with s as (select 1 as id) update core.y set a = s.id from s;\n'],
    ['UPDATE inside CTE', 'create table core.x (id int); with u as (update core.y set a = 1 returning id) select * from u;\n'],
    ['DO-block dynamic EXECUTE', "create table core.x (id int); do $$ begin execute 'insert into core.y values (1)'; end $$;\n"],
  ]) {
    const mineMixed = decideInversion({ version: '1', sql: dmlSql, reserved: true, newer: [{ name: '2_alter.sql', sql: alterY }] })
    assert.equal(mineMixed.ok, false, `added mixed DDL+${label} must refuse`)
    assert.match(mineMixed.reason, /DML|EXECUTE/)

    const newerMixed = decideInversion({ version: '1', sql: alterY, reserved: true, newer: [{ name: '2_mixed.sql', sql: dmlSql }] })
    assert.equal(newerMixed.ok, false, `newer mixed DDL+${label} must refuse`)
    assert.match(newerMixed.reason, /DML|EXECUTE/)
  }

  // Non-DML clauses mentioning DML keywords (function bodies, triggers, policies, grants) must NOT false-positive.
  const fnWithDmlBody = 'create or replace function popsg.write_item() returns void language sql as $$ insert into popsg.item values (1); delete from popsg.item; $$;\n'
  const triggerAndPolicy = [
    'create policy p_ins on popsg.t for insert to authenticated with check (true);',
    'create policy p_upd on popsg.t for update to authenticated using (true) with check (true);',
    'create trigger tr_audit after insert or update or delete or truncate on popsg.t for each row execute function popsg.audit();',
    'grant select, insert, update, delete, truncate on table popsg.t to authenticated;',
  ].join('\n')
  assert.equal(decideInversion({ version: '1', sql: fnWithDmlBody, reserved: true, newer: [{ name: '2_b.sql', sql: B[1] }] }).ok, true)
  assert.equal(decideInversion({ version: '1', sql: triggerAndPolicy, reserved: true, newer: [{ name: '2_b.sql', sql: B[1] }] }).ok, true)
})

test('decideInversion refuses single-quoted DO bodies in either migration', () => {
  const ddl = 'create table core.x (id int); '
  for (const block of [
    "do 'begin insert into core.y values (1); end;';",
    "do language plpgsql 'begin execute ''select 1''; end;';",
    "do language 'plpgsql' 'begin null; end;';",
    "do E'begin create schema s; end;';",
  ]) {
    const added = decideInversion({ version: '1', sql: ddl + block, reserved: true, newer: [] })
    assert.equal(added.ok, false, block)
    assert.match(added.reason, /single-quoted DO body/)

    const newer = decideInversion({ version: '1', sql: B[1], reserved: true, newer: [{ name: '2_mixed.sql', sql: ddl + block }] })
    assert.equal(newer.ok, false, block)
    assert.match(newer.reason, /single-quoted DO body/)
  }

  const comment = "comment on table core.x is 'Example: do ''begin null; end;'';';"
  assert.equal(decideInversion({ version: '1', sql: ddl + comment, reserved: true, newer: [] }).ok, true)
})

test('decideInversion refuses schema, type/domain, sequence, and extension cross-object dependencies (#6800)', () => {
  const createSchema = 'create schema if not exists s;\n'
  const tableInS = 'create table s.t (id int);\n'
  assert.equal(decideInversion({ version: '1', sql: createSchema, reserved: true, newer: [{ name: '2_t.sql', sql: tableInS }] }).ok, false)
  assert.equal(decideInversion({ version: '1', sql: tableInS, reserved: true, newer: [{ name: '2_s.sql', sql: createSchema }] }).ok, false)

  const createType = "create type core.mood as enum ('ok', 'bad');\n"
  const createDomain = 'create domain core.pos_int as int check (value > 0);\n'
  const tableWithType = 'create table core.events (m core.mood);\n'
  assert.equal(decideInversion({ version: '1', sql: createType, reserved: true, newer: [{ name: '2_t.sql', sql: tableWithType }] }).ok, false)
  assert.equal(decideInversion({ version: '1', sql: tableWithType, reserved: true, newer: [{ name: '2_ty.sql', sql: createType }] }).ok, false)
  assert.equal(decideInversion({ version: '1', sql: createDomain, reserved: true, newer: [{ name: '2_t.sql', sql: tableWithType }] }).ok, false)

  const createSeq = 'create sequence core.ord_seq;\n'
  const createExt = 'create table core.x (id int); create extension if not exists vector;\n'
  const alterDefaultPrivs = 'alter default privileges in schema s grant select on tables to authenticated;\n'
  const grantAllInSchema = 'grant select on all tables in schema s to authenticated;\n'
  for (const sql of [createSeq, createExt, alterDefaultPrivs, grantAllInSchema]) {
    assert.equal(decideInversion({ version: '1', sql, reserved: true, newer: [{ name: '2_t.sql', sql: tableInS }] }).ok, false)
    assert.equal(decideInversion({ version: '1', sql: tableInS, reserved: true, newer: [{ name: '2_dep.sql', sql }] }).ok, false)
  }

  // End-to-end through check-sql.sh: queued mixed DDL+DML and schema creation are refused despite reservation.
  const mixedFile = ['20261222090100_mixed.sql', 'create table core.x (id int); insert into core.y (id) values (1);\n']
  const schemaFile = ['20261222090100_schema.sql', 'create schema s;\n']
  const newerAlter = ['20261222090200_alter_y.sql', 'alter table core.y add column z text;\n']
  const newerTableInS = ['20261222090200_table_s.sql', 'create table s.t (id int);\n']
  const rMixed = queueRun({ mainFiles: [BASE, newerAlter], added: [mixedFile], reserved: [mixedFile[0].slice(0, 14), newerAlter[0].slice(0, 14)] })
  assert.equal(rMixed.status, 1, rMixed.out)
  assert.match(rMixed.out, /backdated migration\(s\) detected/)
  const rSchema = queueRun({ mainFiles: [BASE, newerTableInS], added: [schemaFile], reserved: [schemaFile[0].slice(0, 14), newerTableInS[0].slice(0, 14)] })
  assert.equal(rSchema.status, 1, rSchema.out)
  assert.match(rSchema.out, /backdated migration\(s\) detected/)
})
