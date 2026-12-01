// One tree read per ref, blobs by SHA — proven against known-dirty input (#2342).
//
// Requirement 4 of issue #2342 asks for a test that fails if a gate makes more
// than one Contents call per ref. These tests assert the stronger property the
// implementation actually provides: ZERO Contents calls, exactly one tree read
// per ref however many paths are asked for, and one blob read per distinct blob
// SHA however many refs mention it. The static half of the rule — that no file
// under scripts/ may build a Contents URL at all — is enforced by
// check-github-transport-conformance.mjs and proven in its sibling test.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createTreeReader, TreeReadError } from './github-tree.mjs'

const SHA_A = 'a'.repeat(40)
const SHA_B = 'b'.repeat(40)

/** A fake GitHub that records every endpoint it is asked for. */
function fakeGitHub({ trees, blobs = {}, truncated = false }) {
  const endpoints = []
  return {
    endpoints,
    json: (args) => {
      const endpoint = args[args.length - 1]
      endpoints.push(endpoint)
      const rawRef = /git\/trees\/([^?]+)/.exec(endpoint)?.[1]
      const ref = rawRef === undefined ? undefined : decodeURIComponent(rawRef)
      if (!(ref in trees)) throw new Error(`HTTP 404: no tree for ${ref}`)
      return {
        truncated,
        tree: trees[ref].map(([path, sha]) => ({ path, sha, type: 'blob' })),
      }
    },
    raw: (args) => {
      const endpoint = args[args.length - 1]
      endpoints.push(endpoint)
      const sha = /git\/blobs\/(.+)$/.exec(endpoint)[1]
      if (!(sha in blobs)) throw new Error(`HTTP 404: no blob ${sha}`)
      return blobs[sha]
    },
  }
}

test('many paths at one ref cost ONE tree read and no Contents call', () => {
  const io = fakeGitHub({
    trees: { head: [['supabase/migrations/1_a.sql', SHA_A], ['supabase/migrations/2_b.sql', SHA_B]] },
    blobs: { [SHA_A]: 'select 1;', [SHA_B]: 'select 2;' },
  })
  const reader = createTreeReader(io)

  assert.equal(reader.readFileAtRef('o/r', 'supabase/migrations/1_a.sql', 'head'), 'select 1;')
  assert.equal(reader.readFileAtRef('o/r', 'supabase/migrations/2_b.sql', 'head'), 'select 2;')
  assert.ok(reader.hasPathAtRef('o/r', 'supabase/migrations/1_a.sql', 'head'))

  assert.equal(reader.callCounts().trees, 1, 'one recursive tree read per ref, not one per file')
  assert.equal(io.endpoints.filter((e) => e.includes('/contents/')).length, 0,
    'requirement 4: no Contents call is made at all')
})

test('a blob identical across refs is fetched ONCE, however many refs name it', () => {
  const io = fakeGitHub({
    trees: {
      'head-1': [['supabase/migrations/1_a.sql', SHA_A]],
      'head-2': [['supabase/migrations/1_a.sql', SHA_A]],
      'head-3': [['supabase/migrations/1_a.sql', SHA_A]],
    },
    blobs: { [SHA_A]: 'select 1;' },
  })
  const reader = createTreeReader(io)
  for (const ref of ['head-1', 'head-2', 'head-3']) {
    assert.equal(reader.readFileAtRef('o/r', 'supabase/migrations/1_a.sql', ref), 'select 1;')
  }
  assert.equal(reader.callCounts().trees, 3, 'one tree per distinct ref')
  assert.equal(reader.callCounts().blobs, 1, 'the old per-ref Contents URL fetched this three times')
})

test('absence is read off the tree, never interpreted from a 404', () => {
  const io = fakeGitHub({ trees: { head: [['kept.sql', SHA_A]] }, blobs: { [SHA_A]: 'x' } })
  const reader = createTreeReader(io)
  assert.equal(reader.readFileAtRef('o/r', 'gone.sql', 'head'), null)
  assert.equal(reader.callCounts().blobs, 0, 'an absent path must cost no network call at all')
  assert.ok(!reader.hasPathAtRef('o/r', 'gone.sql', 'head'))
})

test('a TRUNCATED tree is refused, never read as "those files are absent"', () => {
  // The known-dirty case. GitHub truncates above ~100k entries and says so; a
  // truncated tree would make present files look absent, which in a gate whose
  // job is to refuse is a silent FALSE CLEAR — the one outcome worse than a
  // spurious refusal.
  const io = fakeGitHub({ trees: { head: [['a.sql', SHA_A]] }, truncated: true })
  const reader = createTreeReader(io)
  assert.throws(() => reader.readFileAtRef('o/r', 'a.sql', 'head'), (error) => {
    assert.ok(error instanceof TreeReadError)
    assert.match(error.message, /truncated/i)
    assert.match(error.message, /false clear/i)
    return true
  })
})

test('a malformed tree body is refused rather than read as an empty ref', () => {
  const reader = createTreeReader({ json: () => ({ tree: 'not-an-array' }), raw: () => '' })
  assert.throws(() => reader.pathsAtRef('o/r', 'head'), /no tree for o\/r@head/)
})

test('the caller keeps its own named refusal', () => {
  class GateRefusal extends Error {}
  const reader = createTreeReader({
    json: () => ({ truncated: true, tree: [] }),
    raw: () => '',
    wrapError: (detail) => new GateRefusal(detail),
  })
  assert.throws(() => reader.pathsAtRef('o/r', 'head'), GateRefusal)
})

test('pathsAtRef lists every blob path, sorted, from the single read', () => {
  const io = fakeGitHub({ trees: { head: [['b.sql', SHA_B], ['a.sql', SHA_A]] } })
  const reader = createTreeReader(io)
  assert.deepEqual(reader.pathsAtRef('o/r', 'head'), ['a.sql', 'b.sql'])
  assert.deepEqual(reader.pathsAtRef('o/r', 'head'), ['a.sql', 'b.sql'])
  assert.equal(reader.callCounts().trees, 1, 'the tree is cached per ref')
})

test('immutable trees and blobs are reused from disk across readers (ai-devops#2685)', async () => {
  const { mkdtempSync, rmSync, writeFileSync, readdirSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { gitBlobSha } = await import('./github-tree.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'tree-cache-'))
  try {
    const text = 'create table t();\n'
    const sha = gitBlobSha(text)
    const make = () => fakeGitHub({ trees: { [SHA_A]: [['m/1.sql', sha]], main: [['m/1.sql', sha]] }, blobs: { [sha]: text } })
    const first = make()
    const r1 = createTreeReader({ json: first.json, raw: first.raw, cacheDir: dir })
    assert.equal(r1.readFileAtRef('o/r', 'm/1.sql', SHA_A), text)
    assert.equal(r1.readFileAtRef('o/r', 'm/1.sql', 'main'), text)
    const second = make()
    const r2 = createTreeReader({ json: second.json, raw: second.raw, cacheDir: dir })
    assert.equal(r2.readFileAtRef('o/r', 'm/1.sql', SHA_A), text)
    assert.deepEqual(second.endpoints, [], 'a commit-SHA tree and a blob are never refetched')
    r2.pathsAtRef('o/r', 'main')
    assert.equal(second.endpoints.length, 1, 'a branch name is always read live')
    // A fresh reader calling readFileAtRef on a branch also reads the tree live.
    const updatedText = 'create table t_live();\n'
    const updatedSha = gitBlobSha(updatedText)
    const live = fakeGitHub({ trees: { main: [['m/1.sql', updatedSha]] }, blobs: { [updatedSha]: updatedText } })
    const rLive = createTreeReader({ json: live.json, raw: live.raw, cacheDir: dir })
    assert.equal(rLive.readFileAtRef('o/r', 'm/1.sql', 'main'), updatedText)
    assert.equal(live.endpoints.filter((e) => e.includes('/git/trees/')).length, 1,
      'readFileAtRef on a branch is always read live across readers')
    // A damaged blob file is refetched, never believed.
    writeFileSync(join(dir, 'blobs', 'o_r', sha), 'tampered')
    const third = make()
    const r3 = createTreeReader({ json: third.json, raw: third.raw, cacheDir: dir })
    assert.equal(r3.readFileAtRef('o/r', 'm/1.sql', SHA_A), text)
    assert.equal(third.endpoints.filter((e) => e.includes('/git/blobs/')).length, 1)
    assert.deepEqual(readdirSync(join(dir, 'trees', 'o_r')), [SHA_A])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('cache path derivation and reader reject hostile path-traversal inputs (#6817)', async () => {
  const { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join, resolve } = await import('node:path')
  const { cacheFilePath } = await import('./github-tree.mjs')
  const parentDir = mkdtempSync(join(tmpdir(), 'tree-cache-hostile-'))
  const dir = join(parentDir, 'cache')
  const sentinelPath = join(parentDir, 'sentinel.txt')
  writeFileSync(sentinelPath, 'untouched')
  try {
    assert.equal(cacheFilePath(dir, 'trees', 'o/r', SHA_A), join(resolve(dir), 'trees', 'o_r', SHA_A))
    assert.equal(cacheFilePath(dir, 'blobs', 'popcre/.github', SHA_B), join(resolve(dir), 'blobs', 'popcre_.github', SHA_B))

    const hostileRepos = ['..', '.', '../evil', 'o/..', 'o/.', './r', 'o/../evil', 'o/r/extra', '/o/r', 'o/r/', 'o\\r', 'o/r\\evil', '']
    for (const repo of hostileRepos) {
      assert.throws(() => cacheFilePath(dir, 'trees', repo, SHA_A), TreeReadError, `repo: ${repo}`)
    }

    const hostileShas = ['main', 'feature/branch', '../../sentinel.txt', '../sentinel.txt', '/etc/passwd', 'a/b', 'a\\b', '..', '.', SHA_A.toUpperCase(), 'not-a-sha', '']
    for (const sha of hostileShas) {
      assert.throws(() => cacheFilePath(dir, 'trees', 'o/r', sha), TreeReadError, `sha for trees: ${sha}`)
      assert.throws(() => cacheFilePath(dir, 'blobs', 'o/r', sha), TreeReadError, `sha for blobs: ${sha}`)
    }

    assert.throws(() => cacheFilePath(dir, '../etc', 'o/r', SHA_A), TreeReadError)

    const { gitBlobSha } = await import('./github-tree.mjs')
    const validText = 'select 1;'
    const validSha = gitBlobSha(validText)
    const io = fakeGitHub({
      trees: {
        [SHA_A]: [['m/1.sql', '../../sentinel.txt']],
        [SHA_B]: [['m/1.sql', '/etc/passwd']],
        'feature/branch': [['m/1.sql', validSha]],
      },
      blobs: { [validSha]: validText },
    })
    const reader = createTreeReader({ json: io.json, raw: io.raw, cacheDir: dir })

    for (const repo of hostileRepos) {
      assert.throws(() => reader.pathsAtRef(repo, SHA_A), TreeReadError)
      assert.throws(() => reader.readFileAtRef(repo, 'm/1.sql', SHA_A), TreeReadError)
    }

    for (const ref of ['..', '.', '../main', '../../sentinel.txt', '/etc/passwd', 'a\\b', 'main//dev', '']) {
      assert.throws(() => reader.pathsAtRef('o/r', ref), TreeReadError)
      assert.throws(() => reader.readFileAtRef('o/r', 'm/1.sql', ref), TreeReadError)
    }

    // Hostile blob SHAs from a remote tree payload are rejected before any disk/blob access.
    assert.throws(() => reader.readFileAtRef('o/r', 'm/1.sql', SHA_A), TreeReadError)
    assert.throws(() => reader.readFileAtRef('o/r', 'm/1.sql', SHA_B), TreeReadError)

    // A valid branch ref containing `/` works live without persisting a tree file.
    assert.equal(reader.readFileAtRef('o/r', 'm/1.sql', 'feature/branch'), validText)
    assert.deepEqual(readdirSync(join(dir, 'blobs', 'o_r')), [validSha])
    assert.deepEqual(readdirSync(join(dir, 'trees', 'o_r')).sort(), [SHA_A, SHA_B])
    assert.deepEqual(readdirSync(parentDir).sort(), ['cache', 'sentinel.txt'])
    assert.equal(readFileSync(sentinelPath, 'utf8'), 'untouched')
  } finally {
    rmSync(parentDir, { recursive: true, force: true })
  }
})

test('injected transports get no disk cache by default', () => {
  const gh = fakeGitHub({ trees: { [SHA_A]: [['x', SHA_B]] }, blobs: { [SHA_B]: 'x' } })
  createTreeReader({ json: gh.json, raw: gh.raw }).readFileAtRef('o/r', 'x', SHA_A)
  const again = fakeGitHub({ trees: { [SHA_A]: [['x', SHA_B]] }, blobs: { [SHA_B]: 'x' } })
  createTreeReader({ json: again.json, raw: again.raw }).readFileAtRef('o/r', 'x', SHA_A)
  assert.equal(again.endpoints.length, 2)
})
