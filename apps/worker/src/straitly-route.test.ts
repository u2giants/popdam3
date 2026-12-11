import test from "node:test";
import assert from "node:assert/strict";
import { isStraitlyForcedModel, straitlyModelId } from "./straitly-route.js";

test("Luna and Haiku models are forced to Straitly; others are not", () => {
  for (const m of ["openai/gpt-6-luna", "openai-direct/gpt-6-luna", "gpt-5.6-luna", "anthropic-direct/claude-haiku-5-5", "anthropic/claude-haiku-4.5", "claude-haiku-5-5", "anthropic/claude-3.5-haiku"]) assert.ok(isStraitlyForcedModel(m), m);
  for (const m of ["openai/gpt-6-sol", "z-ai/glm-5.3", "anthropic/claude-sonnet-5-5", "lunatic/x"]) assert.ok(!isStraitlyForcedModel(m), m);
});

test("Straitly model id drops the provider prefix and variant", () => {
  assert.equal(straitlyModelId("openai/gpt-6-luna:exacto"), "gpt-6-luna");
  assert.equal(straitlyModelId("anthropic-direct/claude-haiku-5-5"), "claude-haiku-5-5");
  assert.equal(straitlyModelId("gpt-5.6-luna"), "gpt-5.6-luna");
});
