import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const release = read(".github/workflows/deploy-supabase.yml");
const sandbox = read(".github/workflows/publish-sandbox.yml");

/** The text of one named step, up to the next step. */
function step(name) {
  const start = release.indexOf(`      - name: ${name}\n`);
  assert.notEqual(start, -1, `Missing step: ${name}`);
  const end = release.indexOf("\n      - ", start + 1);
  return release.slice(start, end === -1 ? undefined : end);
}

const cliVersion = (workflow) =>
  workflow.match(/uses: supabase\/setup-cli@.*\n\s+with:\n(?:\s+#.*\n)*\s+version: (\S+)/)?.[1];

test("releases run one at a time and no waiting release is dropped", () => {
  assert.match(release, /^concurrency:\n {2}group: deploy-supabase\n {2}cancel-in-progress: false\n {2}queue: max\n/m);
  assert.match(release, /^ {4}timeout-minutes: 20$/m);
});

test("every accepted push releases, unless main has newer functions", () => {
  assert.doesNotMatch(release, /function_changes|HEAD~1/);
  assert.match(step("Stop if main has newer functions"), /id: newer\n\s+run: bash scripts\/check-newer-function-release\.sh/);
  assert.ok(release.indexOf("id: newer") < release.indexOf("name: Deploy all edge functions"));

  for (const [name, input] of [
    ["Deploy all edge functions", "deploy_functions"],
    ["Generate TypeScript types", "generate_types"],
    ["Commit updated types", "generate_types"],
  ]) {
    const condition = step(name).match(/if: \|\n((?: {10}.*\n)+)/)?.[1].replace(/\s+/g, " ").trim();
    assert.equal(
      condition,
      "(github.event_name == 'push' && steps.newer.outputs.superseded == 'false') || " +
        `(github.event_name == 'workflow_dispatch' && inputs.${input})`,
      name,
    );
  }
});

test("both workflows use the same fixed Supabase CLI version", () => {
  assert.match(cliVersion(release) ?? "", /^\d+\.\d+\.\d+$/);
  assert.equal(cliVersion(sandbox), cliVersion(release));
});
