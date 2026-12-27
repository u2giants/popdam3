import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";
import { backgroundCallback } from "./background-callback";
import { logger } from "./common/logger";

test("a scheduled task reports rejection without returning a promise to the timer", async (t) => {
  const log = t.mock.method(logger, "error", () => {});
  const success = t.mock.fn(async () => {});
  assert.equal(backgroundCallback("Completed check", success)(), undefined);
  await setImmediate();
  assert.equal(success.mock.calls.length, 1);
  assert.equal(log.mock.calls.length, 0);

  const failed = backgroundCallback("Scheduled check", async () => {
    throw new Error("network error");
  });
  assert.equal(failed(), undefined);
  await setImmediate();
  assert.equal(log.mock.calls.length, 1);
  const [message, details] = log.mock.calls[0].arguments;
  assert.equal(message, "Scheduled check failed");
  assert.equal(details?.error, "network error");
  assert.match(String(details?.stack), /Error: network error/);
});
