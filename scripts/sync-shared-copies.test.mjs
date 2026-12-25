import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { COPIES, findProblems, renderCopy, rulesModule } from "./sync-shared-copies.mjs";

const copy = { from: "original.js", to: "copy.js" };
const original = "export const a = 1;\n";
const good = { "original.js": original, "copy.js": renderCopy(copy, original) };
const problems = (files) => findProblems([copy], (path) => files[path] ?? null);

test("a matching copy passes, whatever its line endings", () => {
  assert.deepEqual(problems(good), []);
  assert.deepEqual(problems({ ...good, "copy.js": good["copy.js"].replaceAll("\n", "\r\n") }), []);
});

test("a copy changed by one character fails", () => {
  assert.deepEqual(problems({ ...good, "copy.js": good["copy.js"].replace("1", "2") }), ["copy.js: differs from original.js"]);
});

test("a missing copy fails", () => {
  assert.deepEqual(problems({ "original.js": original }), ["copy.js: the copy is missing"]);
});

test("a missing original fails", () => {
  assert.deepEqual(problems({ "copy.js": good["copy.js"] }), ["original.js: the original is missing"]);
});

const inRepo = (path) => new URL(`../${path}`, import.meta.url);

test("every committed copy matches its original", () => {
  const read = (path) => (existsSync(inRepo(path)) ? readFileSync(inRepo(path), "utf8") : null);
  assert.deepEqual(findProblems(COPIES, read), [], "Edit the original, then run: node scripts/sync-shared-copies.mjs");
});

test("every file in the worker's vendor folder is a generated copy", () => {
  const listed = COPIES.filter(({ to }) => to.startsWith("apps/worker/vendor/")).map(({ to }) => to.split("/").at(-1));
  assert.deepEqual(readdirSync(inRepo("apps/worker/vendor")).sort(), listed.sort());
});

const rulesText = readFileSync(inRepo("supabase/functions/_shared/path-rules.json"), "utf8");

test("path rules refuse an empty section", () => {
  assert.ok(rulesModule(rulesText));
  const { about: _about, folders, junkFiles, ...rest } = JSON.parse(rulesText);
  const sections = [
    ...Object.keys(folders).map((key) => ["folders", key]),
    ...Object.keys(junkFiles).map((key) => ["junkFiles", key]),
    ...Object.keys(rest).map((key) => [key]),
  ];
  assert.equal(sections.length, 8);
  for (const path of sections) {
    for (const broken of [undefined, [], [""], ""]) {
      const rules = JSON.parse(rulesText);
      (path.length === 2 ? rules[path[0]] : rules)[path.at(-1)] = broken;
      assert.throws(() => rulesModule(JSON.stringify(rules)), /missing or empty/, `${path.join(".")}: ${JSON.stringify(broken)}`);
    }
  }
});

test("a folder name in capitals is refused, because it would never match", () => {
  const rules = JSON.parse(rulesText);
  rules.folders.serverOnly.push("Synthetic");
  assert.throws(() => rulesModule(JSON.stringify(rules)), /must be lower case/);
});
