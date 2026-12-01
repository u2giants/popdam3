// ONE tree read per ref, then blobs by SHA (issue #2342).
//
// Every collision and lease gate used to resolve file content with a per-file
// Contents call. This reader fetches one complete recursive tree per ref and
// then fetches file content by blob SHA, cached across refs.
//
// A GitHub 404 remains a semantic answer, never a retry signal. Path absence is
// derived from the complete tree. A truncated or malformed tree is refused so
// missing entries can never become a false clear.

import { runGitHubCommand, ghJson } from './github-transport.mjs'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import path from 'node:path'

// Issue popcre/ai-devops#2685: every gate run re-read the same trees and blobs.
// A recursive tree read by COMMIT SHA and a blob by blob SHA never change, so
// they are kept on disk across runs. A branch name such as `main` is never
// cached. Blob text is re-hashed against its SHA before it is trusted, so a
// damaged cache file is refetched rather than believed. Set
// SHARED_DB_GITHUB_TREE_CACHE=off to bypass, or _DIR to relocate.
const FULL_SHA = /^[0-9a-f]{40}$/
const REPO_SEGMENT = /^[A-Za-z0-9._-]+$/
const CACHE_KINDS = new Set(['trees', 'blobs'])

export class TreeReadError extends Error {}

function parseRepoSlug(repo, makeError = (detail) => new TreeReadError(detail)) {
  if (typeof repo !== 'string' || !repo || repo.includes('\\') || repo.includes('\u0000') || repo.includes('..')) {
    throw makeError(`Invalid repository slug: ${String(repo)}`)
  }
  const parts = repo.split('/')
  if (parts.length !== 2) {
    throw makeError(`Invalid repository slug: ${repo}`)
  }
  const [owner, name] = parts
  if (!REPO_SEGMENT.test(owner) || !REPO_SEGMENT.test(name) || owner === '.' || name === '.') {
    throw makeError(`Invalid repository slug: ${repo}`)
  }
  return { owner, name, cacheKey: `${owner}_${name}` }
}

function validateRef(ref, makeError = (detail) => new TreeReadError(detail)) {
  if (
    typeof ref !== 'string' ||
    !ref ||
    ref === '.' ||
    ref.includes('..') ||
    ref.includes('\\') ||
    ref.startsWith('/') ||
    ref.endsWith('/') ||
    ref.includes('//') ||
    /[\u0000-\u001f\u007f\s:?*[~^]/.test(ref)
  ) {
    throw makeError(`Invalid git ref: ${String(ref)}`)
  }
  return ref
}

export function cacheFilePath(dir, kind, repo, sha) {
  if (typeof dir !== 'string' || !dir || dir.includes('\u0000')) {
    throw new TreeReadError('Invalid tree cache directory')
  }
  if (!CACHE_KINDS.has(kind)) {
    throw new TreeReadError(`Invalid cache kind: ${String(kind)}`)
  }
  const { cacheKey } = parseRepoSlug(repo)
  if (typeof sha !== 'string' || !FULL_SHA.test(sha)) {
    throw new TreeReadError(`Invalid immutable SHA for cache: ${String(sha)}`)
  }
  const root = path.resolve(dir)
  const target = path.resolve(root, kind, cacheKey, sha)
  const expected = path.join(kind, cacheKey, sha)
  const rel = path.relative(root, target)
  if (!rel || rel !== expected || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new TreeReadError(`Cache path escaped root: ${rel}`)
  }
  return target
}

export function defaultTreeCacheDir(env = process.env) {
  if (String(env.SHARED_DB_GITHUB_TREE_CACHE || '').toLowerCase() === 'off') return null
  if (env.SHARED_DB_GITHUB_TREE_CACHE_DIR) return env.SHARED_DB_GITHUB_TREE_CACHE_DIR
  let who = 'user'
  try { who = String(userInfo().uid >= 0 ? userInfo().uid : userInfo().username) } catch { /* keep default */ }
  return path.join(tmpdir(), `shared-db-github-tree-cache-${who}`)
}

export function gitBlobSha(text) {
  const body = Buffer.from(text, 'utf8')
  return createHash('sha1').update(`blob ${body.length}\u0000`).update(body).digest('hex')
}

function diskCache(dir) {
  if (!dir) return null
  const read = (kind, repo, sha) => {
    const target = cacheFilePath(dir, kind, repo, sha)
    try { return readFileSync(target, 'utf8') } catch { return null }
  }
  const write = (kind, repo, sha, text) => {
    const target = cacheFilePath(dir, kind, repo, sha)
    try {
      mkdirSync(path.dirname(target), { recursive: true })
      const temp = `${target}.${process.pid}.tmp`
      writeFileSync(temp, text)
      renameSync(temp, target)
    } catch { /* a cache that cannot be written only costs a refetch */ }
  }
  return { read, write }
}

/**
 * @param {object} [io]
 * @param {(args: string[]) => any}    [io.json]  ghJson-shaped
 * @param {(args: string[]) => string} [io.raw]   runGitHubCommand-shaped
 * @param {(detail: string) => Error}  [io.wrapError] keep the caller's own refusal
 * @param {string|null}                [io.cacheDir]  override disk cache directory
 */
export function createTreeReader({ json, raw, wrapError, cacheDir } = {}) {
  // Injected transports (tests) get no disk cache unless they ask for one.
  const disk = diskCache(cacheDir !== undefined ? cacheDir : (json || raw ? null : defaultTreeCacheDir()))
  const fail = (detail) => (wrapError ? wrapError(detail) : new TreeReadError(detail))
  const readJson = json ?? ((args) => ghJson(args, { wrapError: (detail) => fail(detail) }))
  const readRaw = raw ?? ((args) => runGitHubCommand(args, { wrapError: (detail) => fail(detail) }))

  // A visible delimiter keeps this JavaScript module readable to reviewers and
  // text guards; literal NUL bytes make Git classify it as binary.
  const trees = new Map() // `${repo}\u0000${ref}` -> Map(path -> sha)
  const blobs = new Map() // `${repo}\u0000${sha}` -> text
  const calls = { trees: 0, blobs: 0 }

  function treeAtRef(repo, ref) {
    parseRepoSlug(repo, fail)
    validateRef(ref, fail)
    const key = `${repo}\u0000${ref}`
    const cached = trees.get(key)
    if (cached) return cached
    const sticky = disk && FULL_SHA.test(ref)
    if (sticky) {
      const saved = disk.read('trees', repo, ref)
      if (saved) {
        try {
          const entries = JSON.parse(saved)
          if (
            Array.isArray(entries) &&
            entries.every((e) => Array.isArray(e) && e.length === 2 && typeof e[0] === 'string' && typeof e[1] === 'string' && FULL_SHA.test(e[1]))
          ) {
            const map = new Map(entries)
            trees.set(key, map)
            return map
          }
        } catch { /* unreadable cache file: refetch */ }
      }
    }
    calls.trees += 1
    const body = readJson(['api', `repos/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`])
    if (body?.truncated === true) {
      throw fail(
        `GitHub truncated the recursive tree for ${repo}@${ref}. A truncated tree makes present ` +
        'files look absent, which would be a silent false clear; refusing instead.',
      )
    }
    if (!Array.isArray(body?.tree)) throw fail(`GitHub returned no tree for ${repo}@${ref}`)
    const map = new Map()
    for (const entry of body.tree) {
      if (entry?.type === 'blob' && entry.path && entry.sha) map.set(entry.path, entry.sha)
    }
    trees.set(key, map)
    if (sticky) disk.write('trees', repo, ref, JSON.stringify([...map]))
    return map
  }

  return {
    /** Path -> blob SHA for the whole ref. One network call per (repo, ref). */
    treeAtRef,

    /** True when the path is tracked at that ref. Costs nothing after the tree read. */
    hasPathAtRef: (repo, filePath, ref) => treeAtRef(repo, ref).has(filePath),

    /** Every tracked path at the ref, sorted. */
    pathsAtRef: (repo, ref) => [...treeAtRef(repo, ref).keys()].sort(),

    /**
     * Raw file text at a ref, or null when the ref does not track that path.
     * Null is an answer read off the tree, never an interpreted 404.
     */
    readFileAtRef(repo, filePath, ref) {
      const sha = treeAtRef(repo, ref).get(filePath)
      if (!sha) return null
      if (!FULL_SHA.test(sha)) {
        throw fail(`GitHub returned invalid blob SHA for ${repo}@${ref}:${filePath}: ${String(sha)}`)
      }
      const key = `${repo}\u0000${sha}`
      if (blobs.has(key)) return blobs.get(key)
      const saved = disk && disk.read('blobs', repo, sha)
      if (saved !== null && saved !== undefined && gitBlobSha(saved) === sha) {
        blobs.set(key, saved)
        return saved
      }
      calls.blobs += 1
      const text = readRaw([
        'api',
        '-H',
        'Accept: application/vnd.github.raw',
        `repos/${repo}/git/blobs/${sha}`,
      ])
      blobs.set(key, text)
      if (disk && gitBlobSha(text) === sha) disk.write('blobs', repo, sha, text)
      return text
    },

    /** Test-visible call counts; requirement 4 is measured rather than asserted-about. */
    callCounts: () => ({ ...calls }),
  }
}
