#!/usr/bin/env node
/**
 * Fails when a tracked test file is run by nothing (issue #2056).
 *
 * scripts/test-runners.json lists every runner. For each one this checks that
 * its workflow really starts it and that its source file really contains each
 * pattern, so the list cannot claim coverage that does not exist. A test file
 * must match a runner's pattern or be an exception with a reason.
 *
 * Usage: node scripts/check-test-runners.mjs
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { posix, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const REGISTRY = "scripts/test-runners.json";

const TEST_FILE = /(\.(test|spec)\.[cm]?[jt]sx?|\.vitest\.ts|(^|\/)test-[^/]*\.(mjs|py|sh)|(^|\/)test_[^/]*\.py|_test\.py)$/;

export function isTestFile(path) {
  // shared-db/ is a read-only copy; popcre/shared-db runs its tests.
  return !path.startsWith("shared-db/") && TEST_FILE.test(path);
}

/** Returns the problems found; an empty list means every test file has a runner. */
export function checkTestRunners({ registry, files, readText }) {
  const problems = [];
  const testFiles = files.filter(isTestFile);
  const covered = new Set();

  for (const runner of registry.runners) {
    if (!(readText(runner.workflow) ?? "").includes(runner.run)) {
      problems.push(`${runner.name}: ${runner.workflow} does not run "${runner.run}"`);
    }
    const source = readText(runner.source) ?? "";
    for (const pattern of runner.patterns) {
      if (!source.includes(pattern)) {
        problems.push(`${runner.name}: ${runner.source} does not contain the pattern ${pattern}`);
      }
      // An unquoted ** in an npm script is expanded by sh, where it means one folder.
      const glob = posix.join(runner.cwd ?? "", runner.shellGlob ? pattern.replaceAll("**", "*") : pattern);
      const matches = testFiles.filter((file) => posix.matchesGlob(file, glob));
      if (matches.length === 0) problems.push(`${runner.name}: no test file matches ${pattern}`);
      for (const file of matches) covered.add(file);
    }
  }

  for (const { file, reason } of registry.exceptions) {
    if (!reason?.trim()) problems.push(`exception without a reason: ${file}`);
    if (!testFiles.includes(file)) problems.push(`exception for a file that does not exist: ${file}`);
    else if (covered.has(file)) problems.push(`exception for a file that a runner already runs: ${file}`);
    covered.add(file);
  }

  for (const file of testFiles) {
    if (!covered.has(file)) problems.push(`no runner runs ${file}`);
  }
  return { problems, testFiles };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const registry = JSON.parse(readFileSync(resolve(ROOT, REGISTRY), "utf8"));
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\0")
    .filter((file) => file && existsSync(resolve(ROOT, file)));
  const readText = (path) => {
    const file = resolve(ROOT, path);
    return existsSync(file) ? readFileSync(file, "utf8") : null;
  };
  const { problems, testFiles } = checkTestRunners({ registry, files, readText });
  if (problems.length > 0) {
    console.error(`${problems.join("\n")}\n\nAdd the test to a runner's pattern, or to the exceptions in ${REGISTRY} with a reason.`);
    process.exit(1);
  }
  console.log(`All ${testFiles.length} test files have a runner (${registry.runners.length} runners, ${registry.exceptions.length} exceptions).`);
}
