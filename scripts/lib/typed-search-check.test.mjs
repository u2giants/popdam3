import { test } from "node:test";
import { strict as assert } from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { typedSearchCheck } from "./typed-search-check.mjs";

const good = (query = "frame") => ({ query, status: 200, ms: 900 });
const serverError = (status, query = "canvas") => ({ query, status, ms: 1200 });
const noAnswer = (query = "print") => ({ query, error: "fetch failed for secret-query-text", ms: 10000 });

test("three good searches pass", () => {
  const result = typedSearchCheck([good("frame"), good("canvas"), good("print")]);
  assert.deepEqual(result, { ok: true, detail: "0 of 3 searches failed" });
});

test("one 503 with two good searches passes", () => {
  const result = typedSearchCheck([serverError(503), good("canvas"), good("print")]);
  assert.equal(result.ok, true);
  assert.equal(result.detail, "1 of 3 searches failed (HTTP 503)");
});

test("three 5xx answers fail", () => {
  const result = typedSearchCheck([serverError(503), serverError(503, "canvas"), serverError(500, "print")]);
  assert.equal(result.ok, false);
  assert.equal(result.detail, "3 of 3 searches failed (HTTP 503, HTTP 503, HTTP 500)");
});

test("three searches with no answer fail", () => {
  const result = typedSearchCheck([noAnswer("frame"), noAnswer("canvas"), noAnswer("print")]);
  assert.equal(result.ok, false);
  assert.equal(result.detail, "3 of 3 searches failed (no answer, no answer, no answer)");
});

test("mixed 5xx and no answer fail", () => {
  const result = typedSearchCheck([serverError(503), noAnswer("canvas"), serverError(502, "print")]);
  assert.equal(result.ok, false);
  assert.equal(result.detail, "3 of 3 searches failed (HTTP 503, no answer, HTTP 502)");
});

test("three slow searches that answer 200 pass", () => {
  const slow = (query) => ({ query, status: 200, ms: 29000 });
  const result = typedSearchCheck([slow("frame"), slow("canvas"), slow("print")]);
  assert.equal(result.ok, true);
  assert.equal(result.detail, "0 of 3 searches failed");
});

test("two 5xx plus one 401 pass, because 4xx never counts as down", () => {
  const unauthorized = { query: "print", status: 401, ms: 300 };
  const result = typedSearchCheck([serverError(503), serverError(503, "canvas"), unauthorized]);
  assert.equal(result.ok, true);
  assert.equal(result.detail, "2 of 3 searches failed (HTTP 503, HTTP 503)");
});

test("an empty array fails, because there is no evidence search works", () => {
  const result = typedSearchCheck([]);
  assert.equal(result.ok, false);
  assert.equal(typeof result.detail, "string");
  assert.ok(result.detail.length > 0);
});

test("detail never contains query text or raw error text", () => {
  const cases = [
    [serverError(503, "secret-query-one"), noAnswer("secret-query-two"), serverError(500, "secret-query-three")],
    [noAnswer("secret-query-four"), noAnswer("secret-query-five"), noAnswer("secret-query-six")],
  ];
  for (const warmups of cases) {
    const { detail } = typedSearchCheck(warmups);
    assert.doesNotMatch(detail, /secret-query/);
    assert.doesNotMatch(detail, /fetch failed/);
  }
});

test("production canary fails with a typed search entry when dam-search-ai answers 503, and not when it answers 200", () => {
  const dir = mkdtempSync(join(tmpdir(), "typed-search-canary-"));
  try {
    const stubPath = join(dir, "stub-fetch.mjs");
    // Answers every request locally, so nothing leaves this machine.
    writeFileSync(stubPath, `
      const status = Number(process.env.STUB_SEARCH_STATUS);
      globalThis.fetch = async (input) => {
        const target = String(input?.url ?? input);
        if (target.includes("/functions/v1/dam-search-ai")) {
          return new Response("{}", { status });
        }
        return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
      };
    `);
    const canary = fileURLToPath(new URL("../production-canary.mjs", import.meta.url));
    const runCanary = (searchStatus, name) => {
      const reportPath = join(dir, `${name}.json`);
      const run = spawnSync(process.execPath, ["--import", pathToFileURL(stubPath).href, canary], {
        env: {
          ...process.env,
          SUPABASE_URL: "https://qsllyeztdwjgirsysgai.supabase.co",
          SUPABASE_SERVICE_ROLE_KEY: "test-not-a-real-key",
          CANARY_REPORT_PATH: reportPath,
          STUB_SEARCH_STATUS: String(searchStatus),
        },
        encoding: "utf8",
        timeout: 60_000,
      });
      assert.ok(existsSync(reportPath), `canary wrote no report: ${run.error?.message ?? run.stderr}`);
      return JSON.parse(readFileSync(reportPath, "utf8"));
    };

    const failing = runCanary(503, "down");
    assert.ok(
      failing.failures.some((failure) => failure.startsWith("typed search:")),
      `expected a typed search failure, got ${JSON.stringify(failing.failures)}`,
    );

    const passing = runCanary(200, "up");
    assert.equal(
      passing.failures.some((failure) => failure.startsWith("typed search:")),
      false,
      `expected no typed search failure, got ${JSON.stringify(passing.failures)}`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
