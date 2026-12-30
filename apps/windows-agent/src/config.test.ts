import assert from "node:assert/strict";
import test from "node:test";
import { config, readWindowsSettings } from "./config";

test("valid Windows settings retain prior values", () => {
  const { settings, problems } = readWindowsSettings({ RENDER_CONCURRENCY: " 32 ", POLL_INTERVAL_MS: "300000" });
  assert.deepEqual(settings, { renderConcurrency: 32, pollIntervalMs: 300000 });
  assert.deepEqual(problems, []);
  assert.deepEqual(readWindowsSettings({ RENDER_CONCURRENCY: "1", POLL_INTERVAL_MS: "1" }).problems, []);
});

test("invalid and blank Windows settings use defaults", () => {
  assert.deepEqual(readWindowsSettings({}), { settings: { renderConcurrency: 6, pollIntervalMs: 3000 }, problems: [] });
  assert.deepEqual(readWindowsSettings({ RENDER_CONCURRENCY: " ", POLL_INTERVAL_MS: "" }).problems, []);
  const { settings, problems } = readWindowsSettings({ RENDER_CONCURRENCY: "33", POLL_INTERVAL_MS: "1e9" });
  assert.deepEqual(settings, { renderConcurrency: 6, pollIntervalMs: 3000 });
  assert.deepEqual(problems, ["RENDER_CONCURRENCY must be an integer between 1 and 32; using its default", "POLL_INTERVAL_MS must be an integer between 1 and 300000; using its default"]);
  for (const raw of ["0", "-1", "1.5", "10abc"]) {
    assert.equal(readWindowsSettings({ RENDER_CONCURRENCY: raw }).settings.renderConcurrency, 6);
  }
});

test("tool paths retain raw values and are read on demand", () => {
  const old = process.env.GS_PATH;
  try {
    process.env.GS_PATH = "  first  ";
    assert.equal(config.ghostscriptPath, "  first  ");
    process.env.GS_PATH = "second";
    assert.equal(config.ghostscriptPath, "second");
  } finally {
    if (old === undefined) delete process.env.GS_PATH;
    else process.env.GS_PATH = old;
  }
});
