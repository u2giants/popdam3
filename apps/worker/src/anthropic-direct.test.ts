import { setSharedPopdamKeysForTests } from "./shared-ai-config.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { anthropicDirectChatCompletion, buildAnthropicDirectParams, isAnthropicDirectModel } from "./anthropic-direct.js";
import { config } from "./config.js";
import { setModelPoolForTests } from "./model-pool.js";
import { callTagAssetModel } from "./handlers/ai-tagging-shared.js";

test("anthropic-direct request maps system, base64 image and named tool", () => {
  const params = buildAnthropicDirectParams({
    model: "anthropic-direct/claude-sonnet-5-5",
    messages: [
      { role: "system", content: "SYS" },
      { role: "user", content: [{ type: "image_url", image_url: { url: "data:image/png;base64,QUJD" } }, { type: "text", text: "go" }] },
    ],
    tools: [{ type: "function", function: { name: "tag_asset", description: "d", parameters: { type: "object" } } }],
    tool_choice: { type: "function", function: { name: "tag_asset" } },
    max_tokens: 4000,
  });
  assert.equal(params.model, "claude-sonnet-5-5");
  assert.equal(params.system, "SYS");
  assert.deepEqual(params.tool_choice, { type: "tool", name: "tag_asset" });
  const content = params.messages[0].content as Array<{ type: string; source?: { type: string; media_type: string; data: string } }>;
  assert.deepEqual(content[0].source, { type: "base64", media_type: "image/png", data: "QUJD" });
  assert.ok(isAnthropicDirectModel("anthropic-direct/claude-sonnet-5-5"));
  assert.ok(!isAnthropicDirectModel("anthropic/claude-sonnet-5-5"));
});

test("the batch marker is not part of the model name sent to either endpoint", () => {
  const request = { model: "anthropic-direct/claude-haiku-5-5:batch", messages: [{ role: "user" as const, content: "x" }] };
  assert.equal(buildAnthropicDirectParams(request).model, "claude-haiku-5-5");
  assert.equal(buildAnthropicDirectParams(request, "straitly").model, "claude-haiku-5-5");
});

test("json-only request tells Claude to answer with JSON", () => {
  const params = buildAnthropicDirectParams({ model: "anthropic-direct/claude-sonnet-5-5", messages: [{ role: "user", content: "x" }], response_format: { type: "json_object" } });
  assert.match(String(params.system), /single JSON object/);
});

test("an anthropic-direct model not in the Model Pool is refused before any call", async () => {
  setModelPoolForTests({ "anthropic-direct": ["anthropic-direct/claude-sonnet-5-5"] });
  try {
    await assert.rejects(anthropicDirectChatCompletion("k", { model: "anthropic-direct/claude-opus-5-5", messages: [] }), /MODEL_NOT_IN_POOL/);
    await assert.rejects(callTagAssetModel("", "anthropic-direct/claude-opus-5-5", [{ role: "user", content: "x" }], 1000), /MODEL_NOT_IN_POOL/);
  } finally {
    setModelPoolForTests(null);
  }
});

for (const failure of [
  {
    name: "refusal",
    response: () => Response.json({ stop_reason: "refusal" }),
    error: /Anthropic model refused/,
  },
  {
    name: "HTTP 401",
    response: () => Response.json({ type: "error", error: { type: "authentication_error", message: "Invalid key" } }, { status: 401 }),
    error: /401/,
  },
]) {
  test(`an Anthropic ${failure.name} stops the tagging ladder after one call`, async (t) => {
    const model = "anthropic-direct/claude-sonnet-5-5";
    setModelPoolForTests({ "anthropic-direct": [model] });
    setSharedPopdamKeysForTests({ anthropic: "test-key" });
    t.after(() => {
      setSharedPopdamKeysForTests(null);
      setModelPoolForTests(null);
    });

    const completion = t.mock.fn(failure.response);
    t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) =>
      String(input).includes("api.anthropic.com/v1/messages")
        ? completion()
        : Response.json({}));

    await assert.rejects(callTagAssetModel("", model, [{ role: "user", content: "x" }], 1000), failure.error);
    assert.equal(completion.mock.callCount(), 1);
  });
}
