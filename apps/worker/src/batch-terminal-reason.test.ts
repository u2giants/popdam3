import assert from "node:assert/strict";
import test from "node:test";
import { providerBatchTerminalReason } from "./batch-provider.js";

test("terminal batch reason preserves the known-safe submission diagnostic (#1952)", () => {
  assert.equal(
    providerBatchTerminalReason({ status: "failed", error: { message: "Failed to submit batch to provider." } }),
    "Provider batch failed: Failed to submit batch to provider.",
  );
});

test("terminal batch reason stays bare without a message", () => {
  assert.equal(providerBatchTerminalReason({ status: "expired", error: null }), "Provider batch expired");
  assert.equal(providerBatchTerminalReason({ status: "cancelled", error: { code: 5 } }), "Provider batch cancelled");
});

test("terminal batch reason drops provider errors that can echo credentials and request content", () => {
  for (const message of [
    "Invalid API key sk-example",
    "Could not decode data:image/jpeg;base64,AQID",
    'Invalid prompt "private request text"',
    "See https://x.example/a?k=1",
    "Failed to submit batch to provider. Invalid API key sk-example",
  ]) {
    assert.equal(providerBatchTerminalReason({ status: "failed", error: message }), "Provider batch failed");
    assert.equal(providerBatchTerminalReason({ status: "failed", error: { message } }), "Provider batch failed");
  }
});
