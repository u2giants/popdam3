import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const production = read('.github/workflows/publish-frontend.yml');
const sandbox = read('.github/workflows/publish-sandbox.yml');
const fixer = read('.github/workflows/review-fixer.yml');

const pushPaths = workflow => {
  const block = workflow.match(/^    paths:\n((?:      - .*\n)+)/m);
  assert.ok(block, 'Expected a push paths list');
  return [...block[1].matchAll(/- "([^"]+)"/g)].map(match => match[1]);
};

const covers = (entries, path) => entries.some(entry =>
  entry === path || (entry.endsWith('/**') && path.startsWith(entry.slice(0, -2))));

// ── Production publishing when a shared rule changes (#2106) ──

// Follows the website's real imports, including imports of imports.
const sharedFilesUsedByWebsite = async () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const { metafile } = await build({
    absWorkingDir: root,
    entryPoints: ['src/main.tsx'],
    bundle: true,
    write: false,
    outdir: 'unused',
    metafile: true,
    format: 'esm',
    logLevel: 'error',
    alias: { '@': `${root}src` },
    loader: Object.fromEntries(
      ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico', 'woff', 'woff2', 'ttf'].map(type => [`.${type}`, 'dataurl'])),
  });
  return Object.keys(metafile.inputs)
    .filter(path => !/^(src|node_modules)\/|^<|^\(disabled\)/.test(path))
    .sort();
};

test('every shared file the website uses publishes production', async () => {
  try {
    const used = await sharedFilesUsedByWebsite();
    assert.ok(used.includes('supabase/functions/_shared/operation-policy.js'), 'The import search found no shared files');
    const missing = used.filter(path => !covers(pushPaths(production), path));
    assert.ok(missing.length === 0, `Add to on.push.paths in .github/workflows/publish-frontend.yml: ${missing.join(', ')}`);
  } catch (error) {
    // Advisory: CI warns and never blocks a merge (owner ruling, October 30, 2026).
    if (!process.env.GITHUB_ACTIONS) throw error;
    console.log(`\n::warning title=Website will not republish::${error.message.replace(/\s+/g, ' ')}`);
  }
});

// ── Sandbox publishing (#949) ──

test('every file that publishes production also publishes the sandbox', () => {
  const covered = pushPaths(sandbox);
  const missing = pushPaths(production).filter(path =>
    path !== '.github/workflows/publish-frontend.yml' &&
    !covers(covered, path));
  assert.deepEqual(missing, []);
  assert.ok(pushPaths(production).includes('scripts/verify-live-version.sh'));
});

test('the sandbox stamps, gates, publishes and proves its build in order', () => {
  assert.match(sandbox, /APP_COMMIT: sandbox-\$\{\{ steps\.meta\.outputs\.commit \}\}/);
  assert.match(sandbox, /APP_DATE: \$\{\{ steps\.meta\.outputs\.date \}\}/);
  const order = [
    'npm run lint',
    'node scripts/check-sandbox-target.mjs',
    'npm run build',
    'push: true\n',
    'popdam-frontend:sandbox\n',
    '- name: Deploy via Coolify',
    '--url "https://dam-sandbox.designflow.app/version.json"',
  ].map(text => sandbox.indexOf(text));
  assert.ok(order.every((at, i) => at > (order[i - 1] ?? 0)), `Out of order or missing: ${order}`);
});

test('the sandbox never names the production Coolify app', () => {
  assert.doesNotMatch(sandbox, /secrets\.COOLIFY_APP_UUID/);
});

const PREVIEW_URL = 'https://previewproject.supabase.co';
const PRODUCTION_REF = 'qsllyeztdwjgirsysgai';
const jwt = (ref, role = 'anon') => `eyJhbGciOiJub25lIn0.${Buffer.from(JSON.stringify({ ref, role })).toString('base64url')}.x`;
const productionKey = read('src/lib/app-mode.ts').match(/PRODUCTION_ANON_KEY = "([^"]+)"/)[1];

for (const [name, URL_, KEY, status] of [
  ['accepts a preview key for the same project', PREVIEW_URL, jwt('previewproject'), 0],
  ['accepts a preview publishable key', PREVIEW_URL, 'sb_publishable_preview', 0],
  ['refuses a private key', PREVIEW_URL, 'sb_secret_preview', 1],
  ['refuses a same-project service key', PREVIEW_URL, jwt('previewproject', 'service_role'), 1],
  ['refuses an unknown key format', PREVIEW_URL, 'unknown', 1],
  ['refuses a missing address', '', jwt('previewproject'), 1],
  ['refuses the production address', `https://${PRODUCTION_REF}.supabase.co`, jwt(PRODUCTION_REF), 1],
  ['refuses a missing key', PREVIEW_URL, '', 1],
  ['refuses the production publishable key', PREVIEW_URL, productionKey, 1],
  ['refuses a production legacy key', PREVIEW_URL, jwt(PRODUCTION_REF), 1],
]) {
  test(`sandbox target check ${name}`, () => {
    const script = fileURLToPath(new URL('../check-sandbox-target.mjs', import.meta.url));
    const run = spawnSync(process.execPath, [script], { env: { ...process.env, URL: URL_, KEY }, encoding: 'utf8' });
    assert.equal(run.status, status, run.stderr);
    if (status) assert.match(run.stderr, /Refusing the sandbox build/);
  });
}

// ── Review fixer caller (#819, #849) ──

test('the fixer runs for labeled and closed findings, and only for this repository', () => {
  const gate = fixer.match(/^    if: >-\n((?:      .*\n)+)/m)?.[1].replace(/\s+/g, ' ');
  assert.ok(gate, 'Expected a job gate');
  assert.ok(gate.includes("(github.event.action == 'labeled' && github.event.label.name == 'review-finding')"));
  assert.ok(gate.includes("(github.event.action == 'closed' && contains(github.event.issue.labels.*.name, 'review-finding'))"));
  assert.ok(gate.includes('github.event.pull_request.head.repo.full_name == github.repository'));
  assert.ok(!gate.includes('head.repo.fork'));
});

test('the fixer honours explicit inputs and keeps its trigger set', () => {
  assert.match(fixer, /^      issue: \$\{\{ inputs\.issue \|\| github\.event\.issue\.number \}\}$/m);
  assert.match(fixer, /^      runner_labels: \$\{\{ inputs\.runner_labels \|\| /m);
  const triggers = [...fixer.split(/^permissions:/m)[0].split(/^on:\n/m)[1].matchAll(/^  (\w+):/gm)].map(m => m[1]);
  assert.deepEqual(triggers, ['pull_request_target', 'issues', 'schedule', 'workflow_dispatch', 'workflow_call']);
});

// ── Missing-file report (#849) ──

test('the missing-file report shows PDF and .ai records with both error channels', () => {
  const sql = read('scripts/list-missing-pdfs.sql');
  assert.doesNotMatch(sql, /file_type\s*=/);
  assert.doesNotMatch(sql, /coalesce\(s\./);
  assert.match(sql, /select [^;]*a\.file_type,[^;]*s\.extraction_error, s\.indra_rescan_error/);
  assert.match(sql, /coalesce\(a\.is_deleted, false\) = false/);
  assert.match(sql, /order by a\.file_type, a\.relative_path;/);
});

test('looking up the latest Supabase CLI is authenticated, so the shared runner is not rate limited', () => {
  for (const workflow of [sandbox, read('.github/workflows/deploy-supabase.yml')]) {
    assert.match(workflow, /version: latest\n(?: +#.*\n)* +github-token: \$\{\{ github\.token \}\}/);
  }
});
