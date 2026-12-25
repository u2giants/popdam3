import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";

const script = readFileSync(
  fileURLToPath(new URL("../scripts/check-newer-function-release.sh", import.meta.url)),
  "utf8",
).replace(/\r\n/g, "\n");

function git(cwd, ...args) {
  return execFileSync(
    "git",
    ["-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "core.autocrlf=false", ...args],
    { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
}

function commit(repo, file, text) {
  mkdirSync(dirname(join(repo, file)), { recursive: true });
  writeFileSync(join(repo, file), text);
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", `${file} ${text}`);
}

/** Clones main as the workflow does, lets main move on, then runs the check. */
function scenario(t, { event = "push", later = [] } = {}) {
  const root = mkdtempSync(join(tmpdir(), "function-release-"));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const main = join(root, "main");
  const run = join(root, "run");
  mkdirSync(main);
  git(main, "init", "-q", "-b", "main");
  commit(main, "supabase/functions/a/index.ts", "one");
  commit(main, "supabase/functions/a/index.ts", "two");
  git(root, "clone", "-q", "--depth", "1", "--branch", "main", pathToFileURL(main).href, run);
  for (const [file, text] of later) commit(main, file, text);

  const output = join(root, "output");
  writeFileSync(output, "");
  const result = spawnSync("bash", ["-s"], {
    cwd: run,
    input: script,
    encoding: "utf8",
    env: { ...process.env, GITHUB_EVENT_NAME: event, GITHUB_OUTPUT: output.replaceAll("\\", "/") },
  });
  return { main, run, result, output: readFileSync(output, "utf8").trim() };
}

const newerFunction = [["supabase/functions/a/index.ts", "three"]];

test("the newest commit is released", (t) => {
  const { result, output } = scenario(t);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(output, "superseded=false");
});

test("a newer function change ends the older run with a notice", (t) => {
  const { result, output } = scenario(t, { later: [...newerFunction, ["README.md", "x"]] });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(output, "superseded=true");
  assert.match(result.stdout, /^::notice::/m);
});

test("a newer unrelated change does not stop the release", (t) => {
  const { result, output } = scenario(t, { later: [["src/integrations/supabase/types.ts", "x"]] });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(output, "superseded=false");
});

test("a manual run may release older code, so a rollback works", (t) => {
  const { result, output } = scenario(t, { event: "workflow_dispatch", later: newerFunction });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(output, "superseded=false");
});

test("an unreachable main fails the run instead of guessing", (t) => {
  const { run } = scenario(t);
  git(run, "remote", "set-url", "origin", pathToFileURL(join(run, "missing")).href);
  const result = spawnSync("bash", ["-s"], {
    cwd: run,
    input: script,
    encoding: "utf8",
    env: { ...process.env, GITHUB_EVENT_NAME: "push", GITHUB_OUTPUT: "unused-output" },
  });
  assert.notEqual(result.status, 0);
});

test("the types commit still rebases and pushes after the check", (t) => {
  const { main, run, result } = scenario(t, { later: [["README.md", "x"]] });
  assert.equal(result.status, 0, result.stderr);
  git(main, "config", "receive.denyCurrentBranch", "ignore");
  commit(run, "src/integrations/supabase/types.ts", "generated");
  git(run, "pull", "-q", "--rebase");
  git(run, "push", "-q");
  assert.equal(git(main, "log", "--format=%s", "-2", "main"), "src/integrations/supabase/types.ts generated\nREADME.md x");
});
