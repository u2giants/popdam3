import assert from "node:assert/strict";
import test from "node:test";

process.env.POPDAM_SERVER_URL ??= "http://localhost";
const { readBridgeSettings } = await import("./config.js");
const { nasFileActivity, setNasFileActivity } = await import("./handlers/saved-by-nas.js");

test("valid bridge settings retain prior values, including delegated zero and fractional watchdog", () => {
  const { settings, problems } = readBridgeSettings({ THUMB_CONCURRENCY: " 32 ", INGEST_BATCH_SIZE: "2000", HEARTBEAT_WATCHDOG_MINUTES: "10.5" });
  assert.deepEqual(settings, { thumbConcurrency: 32, ingestBatchSize: 2000, heartbeatWatchdogMinutes: 10.5 });
  assert.deepEqual(problems, []);
  assert.deepEqual(readBridgeSettings({ THUMB_CONCURRENCY: "0", INGEST_BATCH_SIZE: "0", HEARTBEAT_WATCHDOG_MINUTES: "20" }), {
    settings: { thumbConcurrency: 0, ingestBatchSize: 0, heartbeatWatchdogMinutes: 20 }, problems: [],
  });
});

test("invalid settings fall back and never disclose the input", () => {
  const { settings, problems } = readBridgeSettings({ THUMB_CONCURRENCY: "33", INGEST_BATCH_SIZE: "1e9", HEARTBEAT_WATCHDOG_MINUTES: "9.9" });
  assert.deepEqual(settings, { thumbConcurrency: 0, ingestBatchSize: 0, heartbeatWatchdogMinutes: 10 });
  assert.deepEqual(problems, ["HEARTBEAT_WATCHDOG_MINUTES must be a finite number of at least 10 minutes; using its default", "THUMB_CONCURRENCY must be an integer between 0 and 32; using its default", "INGEST_BATCH_SIZE must be an integer between 0 and 2000; using its default"]);
  for (const raw of ["bad", "Infinity", "-3"]) {
    const result = readBridgeSettings({ HEARTBEAT_WATCHDOG_MINUTES: raw });
    assert.equal(result.settings.heartbeatWatchdogMinutes, 10);
    assert.deepEqual(result.problems, ["HEARTBEAT_WATCHDOG_MINUTES must be a finite number of at least 10 minutes; using its default"]);
  }
  assert.deepEqual(readBridgeSettings({ HEARTBEAT_WATCHDOG_MINUTES: " " }).problems, []);
});

test("heartbeat file activity takes precedence over the startup fallback", () => {
  const fallback = { url: "local", token: "local-token" };
  setNasFileActivity({ url: " server ", token: " server-token " });
  try { assert.deepEqual(nasFileActivity(fallback), { url: "server", token: "server-token" }); }
  finally { setNasFileActivity(null); }
  assert.deepEqual(nasFileActivity(fallback), fallback);
});
