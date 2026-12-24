import assert from "node:assert/strict";
import test from "node:test";
import { checkTestRunners, isTestFile } from "./check-test-runners.mjs";

const texts = {
  "ci.yml": "run: npm run test:node",
  "package.json": 'node --test "tests/*.test.mjs"',
  "worker.json": "tsx --test src/**/*.test.ts",
};
const runner = { name: "node", workflow: "ci.yml", run: "npm run test:node", source: "package.json", patterns: ["tests/*.test.mjs"] };
const check = ({ runners = [runner], exceptions = [], files = ["tests/a.test.mjs"] } = {}) =>
  checkTestRunners({ registry: { runners, exceptions }, files, readText: (path) => texts[path] ?? null }).problems;

test("accepts a file that a runner's pattern covers", () => {
  assert.deepEqual(check(), []);
});

test("reports a test file that nothing runs", () => {
  assert.deepEqual(check({ files: ["tests/a.test.mjs", "tests/deeper/b.test.mjs", "src/app.ts"] }), ["no runner runs tests/deeper/b.test.mjs"]);
});

test("accepts an exception only with a reason", () => {
  const files = ["tests/a.test.mjs", "scripts/test-b.py"];
  assert.deepEqual(check({ files, exceptions: [{ file: "scripts/test-b.py", reason: "needs a graphics card" }] }), []);
  assert.deepEqual(check({ files, exceptions: [{ file: "scripts/test-b.py", reason: " " }] }), ["exception without a reason: scripts/test-b.py"]);
});

test("rejects an exception for a deleted or already covered file", () => {
  assert.deepEqual(check({ exceptions: [{ file: "tests/gone.test.mjs", reason: "old" }] }), ["exception for a file that does not exist: tests/gone.test.mjs"]);
  assert.deepEqual(check({ exceptions: [{ file: "tests/a.test.mjs", reason: "old" }] }), ["exception for a file that a runner already runs: tests/a.test.mjs"]);
});

test("rejects coverage that the workflow or the source file does not back up", () => {
  assert.deepEqual(check({ runners: [{ ...runner, run: "npm run other" }] }), ['node: ci.yml does not run "npm run other"']);
  assert.deepEqual(check({ runners: [{ ...runner, patterns: ["tests/a.*.mjs"] }] }), ["node: package.json does not contain the pattern tests/a.*.mjs"]);
  assert.deepEqual(check({ files: [] }), ["node: no test file matches tests/*.test.mjs"]);
});

test("a shell-expanded ** covers one folder only", () => {
  const files = ["apps/w/src/one/a.test.ts", "apps/w/src/one/two/b.test.ts"];
  const shell = { ...runner, cwd: "apps/w", source: "worker.json", patterns: ["src/**/*.test.ts"], shellGlob: true };
  assert.deepEqual(check({ files, runners: [shell] }), ["no runner runs apps/w/src/one/two/b.test.ts"]);
  assert.deepEqual(check({ files, runners: [{ ...shell, shellGlob: false }] }), []);
});

test("recognizes this repository's test file names", () => {
  for (const file of ["a/b.test.ts", "b.spec.tsx", "c.vitest.ts", "scripts/test-d.mjs", "scripts/test-e.py", "test_f.py", "scripts/test-g.sh"]) {
    assert.ok(isTestFile(file), file);
  }
  for (const file of ["shared-db/tests/a.test.mjs", "src/latest-news.py", "src/contest_a.py", "docs/a.test.md"]) {
    assert.ok(!isTestFile(file), file);
  }
});
