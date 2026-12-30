import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import path from "node:path";
const configPath = path.join(__dirname, "config.ts");
const guidePath = path.join(__dirname, "../../../docs/configuration.md");

const source = readFileSync(configPath, "utf8");
const guide = readFileSync(guidePath, "utf8");
const section = guide.split(/^## /m).find(part => part.startsWith("Windows Agent (`apps/windows-agent`) runtime"));
assert.ok(section, "Missing configuration section");

const expected = new Set([
  ...Array.from(source.matchAll(/\b(?:required|optional|intSetting)\(\s*["']([A-Z_][A-Z0-9_]*)["']/g), match => match[1]),
  ...Array.from(source.matchAll(/\b(?:process\.)?env\.([A-Z_][A-Z0-9_]*)\b/g), match => match[1]),
]);
function checkRows(text: string) {
  const rows = Array.from(text.matchAll(/^\|\s*\x60([A-Z_][A-Z0-9_]*)\x60\s*\|/gm), match => match[1]);
  assert.equal(rows.length, new Set(rows).size, "Duplicate setting rows");
  assert.deepEqual(new Set(rows), expected, "Configuration guide settings differ from source");
}
test("configuration guide lists every runtime setting exactly once", () => checkRows(section));
test("removing a setting row is detected", () => {
  const changed = section.replace(/^\|\s*\x60[A-Z_][A-Z0-9_]*\x60\s*\|[^\r\n]*/m, "");
  assert.notEqual(changed, section);
  assert.throws(() => checkRows(changed));
});
