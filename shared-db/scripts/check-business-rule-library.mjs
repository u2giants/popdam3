#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const library = path.join(root, 'docs', 'business-rules');
const allowedStatuses = new Set(['Settled', 'Proposed', 'Historical', 'Unknown']);
const failures = [];

function fail(message) {
  failures.push(message);
}

for (const name of fs.readdirSync(library).filter((name) => name.endsWith('.md'))) {
  const file = path.join(library, name);
  const text = fs.readFileSync(file, 'utf8');
  const isTopic = name !== 'README.md' && name !== 'application-map.md' && !name.startsWith('audit-inventory-');
  if (isTopic) {
    const status = text.match(/^\*\*Status:\*\* (.+)$/m)?.[1]?.trim();
    if (!allowedStatuses.has(status)) fail(`${name}: status must be exactly Settled, Proposed, Historical, or Unknown`);
    if (status === 'Proposed' && /(?:companywide rule|owns the business rules)/i.test(text)) {
      fail(`${name}: Proposed topic claims to be a companywide rule`);
    }
  }

  for (const match of text.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
    const target = match[1].split('#')[0];
    if (!target || /^(https?:|mailto:)/.test(target)) continue;
    const resolved = path.resolve(path.dirname(file), target);
    if (!fs.existsSync(resolved)) fail(`${name}: broken local link ${match[1]}`);
  }
}

const legacyChecks = [
  ['docs/merch-group-taxonomy-architecture.md', '**Status:** implementation and historical evidence, not business authority'],
  ['docs/style-guides-characters-and-royalties.md', '**Status:** Historical.'],
  ['docs/core-master-data-consolidation-aim.md', '**Business authority moved 2026-08-18:**'],
];

for (const [relative, marker] of legacyChecks) {
  const text = fs.readFileSync(path.join(root, relative), 'utf8');
  if (!text.includes(marker)) fail(`${relative}: missing legacy-authority guard`);
}

const forbiddenLegacyClaims = [
  ['docs/merch-group-taxonomy-architecture.md', /Read this before touching/i],
  ['docs/style-guides-characters-and-royalties.md', /supplies business authority|remains the authority/i],
  ['docs/core-master-data-consolidation-aim.md', /\*\*Status:\*\* SETTLED/i],
];

for (const [relative, pattern] of forbiddenLegacyClaims) {
  const text = fs.readFileSync(path.join(root, relative), 'utf8');
  if (pattern.test(text)) fail(`${relative}: still contains a competing authority claim`);
}

const agents = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
if (!agents.includes('docs/business-rules/application-map.md')) {
  fail('AGENTS.md: missing companywide business-rule map');
}

if (failures.length) {
  console.error('Business-rule library check failed:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

// Advisory findability report (non-blocking; never changes exit status):
// broken heading anchors and Settled topics/sections absent from application-map.md.
const advisories = [];
function* headings(markdown) {
  const counts = new Map();
  for (const match of markdown.matchAll(/^#{1,6}\s+(.+?)\s*#*$/gm)) {
    const base = match[1]
      .toLowerCase()
      .replace(/`([^`]*)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/ /g, '-');
    if (!base) continue;
    const seen = counts.get(base) || 0;
    counts.set(base, seen + 1);
    yield { match, slug: seen === 0 ? base : `${base}-${seen}` };
  }
}

const anchorCache = new Map();
function getAnchors(filePath) {
  if (!anchorCache.has(filePath)) {
    anchorCache.set(filePath, new Set(Array.from(headings(fs.readFileSync(filePath, 'utf8')), h => h.slug)));
  }
  return anchorCache.get(filePath);
}

const appMapPath = path.join(library, 'application-map.md');
const appMapText = fs.existsSync(appMapPath) ? fs.readFileSync(appMapPath, 'utf8') : '';
const ignoredHeadings = new Set(['sources', 'history', 'notes', 'references', 'overview', 'open questions']);

for (const name of fs.readdirSync(library).filter((n) => n.endsWith('.md'))) {
  const file = path.join(library, name);
  const body = fs.readFileSync(file, 'utf8');
  for (const match of body.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
    const raw = match[1];
    if (/^(https?:|mailto:)/.test(raw) || !raw.includes('#')) continue;
    const [target, fragment] = raw.split('#', 2);
    if (!fragment) continue;
    const resolved = target ? path.resolve(path.dirname(file), target) : file;
    if (!fs.existsSync(resolved) || !resolved.endsWith('.md')) continue;
    const anchors = getAnchors(resolved);
    if (!anchors.has(decodeURIComponent(fragment).toLowerCase())) {
      advisories.push(`${name}: broken heading anchor ${raw}`);
    }
  }
  const isTopic = name !== 'README.md' && name !== 'application-map.md' && !name.startsWith('audit-inventory-');
  if (isTopic) {
    const status = body.match(/^\*\*Status:\*\* (.+)$/m)?.[1]?.trim();
    if (status === 'Settled' && appMapText && !appMapText.includes(name)) {
      advisories.push(`${name}: Settled topic not linked from application-map.md`);
    } else if (appMapText) {
      const sections = [...headings(body)].filter(h => /^##\s/.test(h.match[0]));
      for (const [i, { match, slug }] of sections.entries()) {
        const title = match[1].trim().toLowerCase();
        if (ignoredHeadings.has(title) || /^(unknowns?|proposed|historical|superseded|open questions?)\b/.test(title)) continue;
        const section = body.slice(match.index, sections[i + 1]?.match.index);
        const ruleStatus = section.match(/^\*\*(?:Status:(?:\*\*)?\s*)?(Settled|Proposed|Historical|Unknown)\b/m)?.[1];
        if ((ruleStatus ?? status) !== 'Settled' && !/^settled\b/.test(title)) continue;
        if (!appMapText.toLowerCase().includes(`${name.toLowerCase()}#${slug}`)) {
          advisories.push(`${name}#${slug}: Settled section not explicitly linked from application-map.md`);
        }
      }
    }
  }
}

if (advisories.length) {
  console.log(`Advisory findability report (${advisories.length}, non-blocking):`);
  for (const note of advisories) console.log(`- [advisory] ${note}`);
} else {
  console.log('Advisory findability report: 0 broken anchors, 0 unmapped settled topics.');
}

console.log('Business-rule library check passed.');
