import assert from "node:assert/strict";
import test, { mock } from "node:test";
let shared: typeof import("./logger.js");

test.before(async () => {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = "warn";
  try {
    shared = await import("./logger.js");
  } finally {
    if (previous === undefined) delete process.env.LOG_LEVEL;
    else process.env.LOG_LEVEL = previous;
  }
});

test("LOG_LEVEL=warn filters info", (t) => {
  const output = t.mock.method(console, "log", () => undefined);
  shared.logger.info("hidden");
  shared.logger.warn("visible");
  assert.equal(output.mock.callCount(), 1);
  assert.deepEqual(shared.getLogTail().map(line => JSON.parse(line).msg), ["visible"]);
});

test("unset level defaults to info on win32 and debug elsewhere", () => {
  assert.equal(shared.resolveMinLevel({}, "win32"), 20);
  assert.equal(shared.resolveMinLevel({}, "linux"), 10);
});

test("ring buffer keeps the newest 200 lines", () => {
  const consoleMock = mock.method(console, "error", () => undefined);
  try {
    for (let i = 0; i < 210; i++) shared.logger.error(`logger-test-${i}`);
    const lines = shared.getLogTail(1000);
    assert.equal(lines.length, 200);
    assert.match(lines[0], /logger-test-10/);
    assert.match(lines.at(-1) ?? "", /logger-test-209/);
  } finally {
    consoleMock.mock.restore();
  }
});

test("getLogTail(50) returns the newest 50", () => {
  const consoleMock = mock.method(console, "error", () => undefined);
  try {
    for (let i = 0; i < 60; i++) shared.logger.error(`logger-tail-test-${i}`);
    const lines = shared.getLogTail(50);
    assert.equal(lines.length, 50);
    assert.match(lines[0], /logger-tail-test-10/);
    assert.match(lines.at(-1) ?? "", /logger-tail-test-59/);
  } finally {
    consoleMock.mock.restore();
  }
});
