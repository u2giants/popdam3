import assert from "node:assert/strict";
import test from "node:test";
import { zaiCodingTunedCapForTests, isZaiLimitError, resetZaiCodingForTests, zaiCodingKeyIfAvailable, setZaiCodingForTests, zaiCodingChatCompletion, ZAI_CODING_URL } from "./zai-coding.js";

function stub(status: number, body: unknown) {
  const original = globalThis.fetch;
  const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
  globalThis.fetch = async (input, init) => {
    sent.push({ url: String(input), body: JSON.parse(String(init?.body)) });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  };
  return { sent, restore: () => { globalThis.fetch = original; } };
}

test("sends bare model to the coding endpoint and ignores reasoning_content", async () => {
  resetZaiCodingForTests();
  const s = stub(200, { choices: [{ message: { content: '{"a":1}', reasoning_content: "thinking..." } }] });
  try {
    const r = await zaiCodingChatCompletion("k", { model: "z-ai/glm-5.3-flash", messages: [], provider: { ignore: ["x"] } } as never);
    assert.equal(r.content, '{"a":1}');
    assert.equal(r.providerInfo?.provider, "zai-coding");
    assert.equal(s.sent[0].url, ZAI_CODING_URL);
    assert.equal(s.sent[0].body.model, "glm-5.3-flash");
    assert.equal(s.sent[0].body.provider, undefined);
  } finally { s.restore(); }
});

test("a quota error cools the subscription down so calls go to OpenRouter", async () => {
  resetZaiCodingForTests();
  setZaiCodingForTests("k", 4);
  const s = stub(429, { error: { code: "1302", message: "rate limit" } });
  try {
    assert.equal(await zaiCodingKeyIfAvailable("z-ai/glm-5.3-flash"), "k");
    await assert.rejects(zaiCodingChatCompletion("k", { model: "z-ai/glm-5.3-flash", messages: [] } as never));
    assert.equal(await zaiCodingKeyIfAvailable("z-ai/glm-5.3-flash"), null);
  } finally { s.restore(); resetZaiCodingForTests(); }
});

test("limit classification", async () => {
  assert.equal(isZaiLimitError(429, ""), true);
  assert.equal(isZaiLimitError(403, "quota exceeded"), true);
  assert.equal(isZaiLimitError(400, "image error 1210"), false);
  setZaiCodingForTests("k", 4);
  assert.equal(await zaiCodingKeyIfAvailable("qwen/x"), null);
  resetZaiCodingForTests();
});

test("rate limit lowers the tuned cap; waiting finds a slot once cooldown ends", async () => {
  resetZaiCodingForTests();
  setZaiCodingForTests("k", 6);
  assert.equal(await zaiCodingKeyIfAvailable("z-ai/glm-5.3-flash"), "k");
  assert.equal(zaiCodingTunedCapForTests(), 6);
  const s = stub(429, { error: { code: "1302" } });
  try { await assert.rejects(zaiCodingChatCompletion("k", { model: "z-ai/glm-5.3-flash", messages: [] } as never)); }
  finally { s.restore(); }
  assert.equal(zaiCodingTunedCapForTests(), 5);
  assert.equal(await zaiCodingKeyIfAvailable("z-ai/glm-5.3-flash"), null);
  resetZaiCodingForTests();
});

test("every structured GLM feature uses the subscription first, OpenRouter after a failure", async () => {
  const { executeStructuredOutput } = await import("./structured-output.js");
  const caps = { modelId: "z-ai/glm-5.3-flash", imageInput: false, tools: true, toolChoice: true, toolChoiceModes: ["auto"], structuredOutputs: true, jsonObject: true, prefer: ["json_schema"], source: "override", fetchedAt: "" } as never;
  const base = { apiKey: "or", model: "z-ai/glm-5.3-flash", messages: [{ role: "user", content: "hi" }], schemaName: "t", schema: { type: "object" }, capabilities: caps, validate: (v: Record<string, unknown>) => v, zaiFirst: true, openRouterFirst: true } as never;
  resetZaiCodingForTests();
  setZaiCodingForTests("k", 4);
  let s = stub(200, { choices: [{ message: { content: '{"a":1}' } }] });
  try {
    const r = await executeStructuredOutput(base);
    assert.deepEqual(r.value, { a: 1 });
    assert.equal(s.sent[0].url, ZAI_CODING_URL);
  } finally { s.restore(); }
  s = stub(500, "down");
  try {
    await executeStructuredOutput(base).catch(() => undefined);
    assert.equal(s.sent[0].url, ZAI_CODING_URL);
    assert.ok(s.sent.some(x => x.url !== ZAI_CODING_URL), "fell back to OpenRouter");
  } finally { s.restore(); resetZaiCodingForTests(); }
});
