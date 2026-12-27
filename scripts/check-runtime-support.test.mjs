import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  collectRepoRuntimes,
  evaluateRuntimeSupport,
  ISSUE_MARKER,
  ISSUE_TITLE,
  parseMajorCycle,
  reconcileRuntimeSupportIssue,
  runCheck,
} from "./check-runtime-support.mjs";

const REPO_ROOT = fileURLToPath(new URL("../", import.meta.url));
const SCRIPT_PATH = fileURLToPath(new URL("./check-runtime-support.mjs", import.meta.url));

const BASE_SCHEDULES = {
  nodejs: [
    { cycle: "26", eol: "2029-04-30" },
    { cycle: "24", eol: "2028-04-30" },
    { cycle: "22", eol: false },
    { cycle: "20", eol: "2026-04-30" },
    { cycle: "18", eol: true },
  ],
  electron: [
    { cycle: "45", eol: "2027-04-27" },
    { cycle: "44", eol: "2027-02-23" }, // 60 days from 2026-12-25
    { cycle: "43", eol: "2027-01-05" }, // 11 days from 2026-12-25
    { cycle: "42", eol: "2026-12-25" }, // 0 days from 2026-12-25
    { cycle: "31", eol: "2025-01-14" },
  ],
};

function makeFakeFetch(handlers) {
  return async (url) => {
    const key = String(url).endsWith("/electron.json") ? "electron" : "nodejs";
    const handler = handlers[key] ?? handlers.default;
    return handler(url);
  };
}

function makeMockGithub(initialIssues = []) {
  const issues = initialIssues.map((i) => ({ ...i }));
  const calls = { create: [], update: [], comment: [] };
  let nextNumber = 100;
  const github = {
    paginate: async () => [...issues],
    rest: {
      issues: {
        create: async (args) => {
          calls.create.push(args);
          const created = {
            number: nextNumber++, title: args.title, body: args.body, state: "open",
            user: { login: "github-actions[bot]" },
          };
          issues.push(created);
          return { data: created };
        },
        update: async (args) => {
          calls.update.push(args);
          const found = issues.find((i) => i.number === args.issue_number);
          if (found) Object.assign(found, args);
          return { data: found };
        },
        createComment: async (args) => {
          calls.comment.push(args);
          return { data: {} };
        },
      },
    },
  };
  return { github, calls, issues };
}

test("parseMajorCycle handles workflows, npm ranges, Docker tags, and rejects invalid input", () => {
  assert.equal(parseMajorCycle("'24'"), "24");
  assert.equal(parseMajorCycle('"24" # Must match publish-popdam-helper.yml'), "24");
  assert.equal(parseMajorCycle("^45.8.2"), "45");
  assert.equal(parseMajorCycle("26.13.1-bookworm-slim"), "26");
  assert.equal(parseMajorCycle("24.24.0"), "24");
  assert.equal(parseMajorCycle("v22.1.0"), "22");
  assert.equal(parseMajorCycle("latest"), null);
  assert.equal(parseMajorCycle(""), null);
});

test("supported runtimes produce zero findings (including eol=false and 61-day boundary)", () => {
  const report = evaluateRuntimeSupport({
    today: "2026-12-25",
    warnDays: 60,
    schedules: {
      ...BASE_SCHEDULES,
      electron: [...BASE_SCHEDULES.electron, { cycle: "46", eol: "2027-02-24" }], // 61 days
    },
    runtimes: [
      { product: "nodejs", cycle: "24", raw: "24", source: "ci.yml:1" },
      { product: "nodejs", cycle: "22", raw: "22", source: "ci.yml:2" },
      { product: "electron", cycle: "45", raw: "^45.8.2", source: "apps/popdam-helper/package.json" },
      { product: "electron", cycle: "46", raw: "^46.0.0", source: "future/package.json" },
    ],
  });

  assert.equal(report.status, "ok");
  assert.equal(report.findings.length, 0);
  assert.ok(report.results.every((r) => r.status === "supported"));
});

test("nearly-ended runtimes are flagged (11 days and exact 60-day boundary)", () => {
  const report = evaluateRuntimeSupport({
    today: "2026-12-25",
    warnDays: 60,
    schedules: BASE_SCHEDULES,
    runtimes: [
      { product: "electron", cycle: "43", raw: "43", source: "a" },
      { product: "electron", cycle: "44", raw: "44", source: "b" },
    ],
  });

  assert.equal(report.status, "ok");
  assert.equal(report.findings.length, 2);
  const byCycle = Object.fromEntries(report.findings.map((f) => [f.cycle, f]));
  assert.equal(byCycle["43"].status, "nearly-ended");
  assert.equal(byCycle["43"].daysRemaining, 11);
  assert.equal(byCycle["44"].status, "nearly-ended");
  assert.equal(byCycle["44"].daysRemaining, 60);
});

test("ended runtimes are flagged (past date, exact 0-day boundary, and eol=true)", () => {
  const report = evaluateRuntimeSupport({
    today: "2026-12-25",
    warnDays: 60,
    schedules: BASE_SCHEDULES,
    runtimes: [
      { product: "nodejs", cycle: "20", raw: "20", source: "old.yml:1" },
      { product: "nodejs", cycle: "18", raw: "18", source: "ancient.yml:1" },
      { product: "electron", cycle: "42", raw: "42", source: "boundary/package.json" },
      { product: "electron", cycle: "31", raw: "31", source: "legacy/package.json" },
    ],
  });

  assert.equal(report.status, "ok");
  assert.equal(report.findings.length, 4);
  assert.ok(report.findings.every((f) => f.status === "ended"));
});

test("unreachable and malformed endoflife.date responses return warning-only report", async () => {
  const cases = [
    ["network rejection", () => Promise.reject(new Error("timeout"))],
    ["HTTP 503", async () => ({ ok: false, status: 503 })],
    ["invalid JSON", async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("bad json"); } })],
    ["unexpected object format", async () => ({ ok: true, status: 200, json: async () => ({ error: "new format" }) })],
    ["missing eol field", async () => ({ ok: true, status: 200, json: async () => [{ cycle: "24" }] })],
  ];

  for (const [label, handler] of cases) {
    const report = await runCheck({
      rootDir: REPO_ROOT,
      today: "2026-12-25",
      fetchImpl: makeFakeFetch({ default: handler }),
    });
    assert.equal(report.status, "unreachable", label);
    assert.equal(report.findings.length, 0, label);
    assert.ok(report.warnings.length > 0, label);
  }
});

test("CLI exits 0 with warning when endoflife.date cannot be reached", () => {
  const result = spawnSync(process.execPath, [SCRIPT_PATH, "--today", "2026-12-25"], {
    encoding: "utf8",
    env: { ...process.env, HTTP_PROXY: "http://127.0.0.1:1", HTTPS_PROXY: "http://127.0.0.1:1" },
  });
  // Whether the runner blocks or allows the call, the advisory CLI must exit 0.
  assert.equal(result.status, 0, result.stderr);
});

test("collectRepoRuntimes parses fixture repo and ignores @types/node", () => {
  const dir = mkdtempSync(join(tmpdir(), "runtime-check-"));
  try {
    mkdirSync(join(dir, ".github/workflows"), { recursive: true });
    mkdirSync(join(dir, "apps/helper"), { recursive: true });
    mkdirSync(join(dir, "apps/agent"), { recursive: true });
    writeFileSync(
      join(dir, ".github/workflows/ci.yml"),
      [
        "jobs:",
        "  a:",
        "    steps:",
        "      - with:",
        "          node-version: '24'",
        "      - with:",
        "          node-version: ${{ matrix.node }}",
        "      - with:",
        "          node-version-file: apps/agent/.node-version",
      ].join("\n"),
    );
    writeFileSync(join(dir, "apps/agent/.node-version"), "24.24.0\n");
    writeFileSync(join(dir, "Dockerfile"), "FROM node:26.13.1-bookworm-slim AS build\n");
    writeFileSync(
      join(dir, "apps/helper/package.json"),
      JSON.stringify({ devDependencies: { electron: "^45.8.2", "@types/node": "^20.14.0" } }),
    );
    const { runtimes, parseErrors } = collectRepoRuntimes(dir);
    assert.equal(parseErrors.length, 0);
    const pairs = runtimes.map((r) => `${r.product}:${r.cycle}`).sort();
    assert.deepEqual(pairs, ["electron:45", "nodejs:24", "nodejs:24", "nodejs:26"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("collectRepoRuntimes reads the real repository with no parse errors and no Node 20", () => {
  const { runtimes, parseErrors } = collectRepoRuntimes(REPO_ROOT);
  assert.deepEqual(parseErrors, []);
  assert.ok(runtimes.some((r) => r.product === "nodejs"), "expected at least one nodejs entry");
  assert.ok(runtimes.some((r) => r.product === "electron"), "expected at least one electron entry");
  assert.equal(
    runtimes.some((r) => r.product === "nodejs" && r.cycle === "20"),
    false,
    "expected no Node 20 runtime left in repository",
  );
});

test("reconcileRuntimeSupportIssue creates, updates, closes, and skips on unreachable", async () => {
  const findingsReport = evaluateRuntimeSupport({
    today: "2026-12-25",
    warnDays: 60,
    schedules: BASE_SCHEDULES,
    runtimes: [{ product: "electron", cycle: "43", raw: "43", source: "apps/popdam-helper/package.json" }],
  });

  // 1. Ignore copied alerts and bot issues with only a matching title.
  const mock1 = makeMockGithub([
    { number: 1, user: { login: "contributor" }, title: ISSUE_TITLE, body: ISSUE_MARKER },
    { number: 2, user: { login: "github-actions[bot]" }, title: ISSUE_TITLE, body: null },
  ]);
  const created = await reconcileRuntimeSupportIssue({
    report: findingsReport,
    github: mock1.github,
    owner: "u2giants",
    repo: "popdam3",
    runUrl: "https://example.invalid/run/1",
  });
  assert.equal(created.action, "created");
  assert.equal(mock1.calls.create.length, 1);
  assert.equal(mock1.calls.create[0].title, ISSUE_TITLE);
  assert.ok(mock1.calls.create[0].body.includes(ISSUE_MARKER));

  // 2. Updates existing issue instead of creating a duplicate.
  const updated = await reconcileRuntimeSupportIssue({
    report: findingsReport,
    github: mock1.github,
    owner: "u2giants",
    repo: "popdam3",
    runUrl: "https://example.invalid/run/2",
  });
  assert.equal(updated.action, "updated");
  assert.equal(mock1.calls.update[0].issue_number, created.issueNumber);
  assert.equal(mock1.calls.create.length, 1);
  assert.equal(mock1.calls.update.length, 1);

  // 3. Does not touch any issue when endoflife.date is unreachable.
  const skipped = await reconcileRuntimeSupportIssue({
    report: { status: "unreachable", findings: [], results: [], warnings: ["down"] },
    github: mock1.github,
    owner: "u2giants",
    repo: "popdam3",
  });
  assert.equal(skipped.action, "skipped-unreachable");
  assert.equal(mock1.calls.create.length, 1);
  assert.equal(mock1.calls.update.length, 1);
  assert.equal(mock1.calls.comment.length, 0);

  // 4. Closes existing issue once findings are cleared.
  const cleanReport = { status: "ok", checkedAt: "2026-12-26", warnDays: 60, results: [], findings: [], warnings: [] };
  const closed = await reconcileRuntimeSupportIssue({
    report: cleanReport,
    github: mock1.github,
    owner: "u2giants",
    repo: "popdam3",
  });
  assert.equal(closed.action, "closed");
  assert.equal(mock1.calls.update.at(-1).issue_number, created.issueNumber);
  assert.equal(mock1.calls.comment.length, 1);
  assert.equal(mock1.calls.update.at(-1).state, "closed");
});
