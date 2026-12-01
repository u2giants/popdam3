import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERIFICATION_DIR = fileURLToPath(new URL('.', import.meta.url));
const LICENSED_FILENAME_RE = /\b[A-Z0-9]{8,12}_[A-Z0-9 _-]+\.(pdf|psd|ai|tif|png)\b/;
const SCANNED_EXT_RE = /\.(json|md|txt)$/;

function findLicensedFilenames(rootDir) {
  const findings = [];

  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.private') continue;
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && SCANNED_EXT_RE.test(entry.name)) {
        const relPath = relative(rootDir, fullPath).replaceAll('\\', '/');
        const lines = readFileSync(fullPath, 'utf8').split(/\r?\n/);
        for (let i = 0; i < lines.length; i += 1) {
          if (LICENSED_FILENAME_RE.test(lines[i])) {
            findings.push(`verification/${relPath}:${i + 1}`);
          }
        }
      }
    }
  }

  walk(rootDir);
  return findings;
}

test('verification/ contains no POP SKU-style licensed filenames', () => {
  const findings = findLicensedFilenames(VERIFICATION_DIR);
  assert.deepEqual(
    findings,
    [],
    `Found licensed filename(s) in verification/:\n${findings.join('\n')}`
  );
});

test('licensed filename guard detects SKU-style names and ignores synthetic names', () => {
  assert.equal(LICENSED_FILENAME_RE.test('ABC1234567_LICENSING SHEET.pdf'), true);
  assert.equal(LICENSED_FILENAME_RE.test('469-toytest-checkout-art-a.psd'), false);
  assert.equal(LICENSED_FILENAME_RE.test('[licensed filename redacted]'), false);
});
