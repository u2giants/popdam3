import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ROUTE, isCreditExhaustedError, modelFamily, resolveRoute, runOnRoute, setModelRoutesForTests } from "./ai-endpoint-route.js";

test("no central route: direct first, then Straitly", () => {
  assert.deepEqual(resolveRoute("openai/gpt-6-luna:exacto", []), DEFAULT_ROUTE);
});

test("central route rows are matched on the bare model id", () => {
  const rows = [{ model_id: "claude-haiku-5-5", provider_endpoint: "straitly-direct", fallback_endpoint: "anthropic-direct" }];
  assert.deepEqual(resolveRoute("anthropic-direct/claude-haiku-5-5", rows), { primary: "straitly", fallback: "direct" });
  assert.deepEqual(resolveRoute("gpt-6-luna", [{ model_id: "gpt-6-luna", provider_endpoint: "openai-direct", fallback_endpoint: null }]), { primary: "direct", fallback: null });
  // Rows from before fallback_endpoint existed keep the default fallback.
  assert.deepEqual(resolveRoute("gpt-6-luna", [{ model_id: "gpt-6-luna", provider_endpoint: "openai-direct" }]), DEFAULT_ROUTE);
});

test("model family", () => {
  assert.equal(modelFamily("openai/gpt-6-luna"), "openai");
  assert.equal(modelFamily("gpt-6-luna"), "openai");
  assert.equal(modelFamily("anthropic-direct/claude-haiku-5-5"), "anthropic");
  assert.equal(modelFamily("z-ai/glm-5"), null);
});

test("credit exhaustion is recognised; other errors are not", () => {
  assert.ok(isCreditExhaustedError({ message: "OpenRouter 429: {\"error\":{\"code\":\"insufficient_quota\"}}" }));
  assert.ok(isCreditExhaustedError(new Error("400 Your credit balance is too low to access the Anthropic API")));
  assert.ok(isCreditExhaustedError("You exceeded your current quota"));
  assert.ok(isCreditExhaustedError({ message: "OpenRouter 400: {\"error\":{\"code\":\"billing_hard_limit_reached\"}}" }));
  assert.ok(isCreditExhaustedError(new Error("400 Billing hard limit has been reached")));
  assert.ok(!isCreditExhaustedError(new Error("429 rate limited")));
});

test("runOnRoute falls back only on credit exhaustion", async () => {
  setModelRoutesForTests([]);
  const seen: string[] = [];
  const result = await runOnRoute("openai/gpt-6-luna", async (endpoint) => {
    seen.push(endpoint);
    if (endpoint === "direct") throw new Error("insufficient_quota");
    return "ok";
  });
  assert.equal(result, "ok");
  assert.deepEqual(seen, ["direct", "straitly"]);

  const other: string[] = [];
  await assert.rejects(runOnRoute("openai/gpt-6-luna", async (endpoint) => { other.push(endpoint); throw new Error("boom"); }), /boom/);
  assert.deepEqual(other, ["direct"]);
  setModelRoutesForTests(null);
});
