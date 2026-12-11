import assert from "node:assert/strict";
import test from "node:test";
import { providerBatchTerminalReason } from "./batch-provider.js";

test("terminal batch reason carries the batch record's error.message (#1952)", () => {
  assert.equal(
    providerBatchTerminalReason({ status: "failed", error: { message: "Failed to submit batch to provider." } }),
    "Provider batch failed: Failed to submit batch to provider.",
  );
});

test("terminal batch reason stays bare without a message", () => {
  assert.equal(providerBatchTerminalReason({ status: "expired", error: null }), "Provider batch expired");
  assert.equal(providerBatchTerminalReason({ status: "cancelled", error: { code: 5 } }), "Provider batch cancelled");
});

test("terminal batch reason strips URLs and is bounded", () => {
  const reason = providerBatchTerminalReason({ status: "failed", error: `see https://x.example/a?k=1 ${"y".repeat(1000)}` });
  assert.ok(!reason.includes("https://"));
  assert.ok(reason.includes("[url]"));
  assert.ok(reason.length <= "Provider batch failed: ".length + 300);
});
