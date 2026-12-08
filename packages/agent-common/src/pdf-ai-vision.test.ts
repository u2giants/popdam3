import test from "node:test";
import assert from "node:assert/strict";
import { callPdfAiVision, type PdfAiVisionConfig } from "./pdf-ai-vision.js";

const page = Buffer.from("fixture");
const deps = { loadAnthropicSdk: () => null, metaDirectUnavailableMessage: "no lease" };
const base: PdfAiVisionConfig = { models: [], pdf_extraction: null, googleApiKey: "", anthropicApiKey: "",
  openRouterApiKey: "fixture-router-key", openAiApiKey: "fixture-openai-key",
  aiTaskModels: { pdf_extraction: "openai/gpt-6-luna:exacto" } };

async function withFetch(reply: unknown, run: (calls: Array<{ url: string; model: string }>) => Promise<void>) {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; model: string }> = [];
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), model: JSON.parse(String(init?.body)).model });
    return new Response(JSON.stringify(reply), { status: 200 });
  }) as typeof fetch;
  try { await run(calls); } finally { globalThis.fetch = original; }
}
const ok = { choices: [{ message: { content: " page text " } }] };

test("direct route sends the bare OpenAI model name to api.openai.com", async () => {
  await withFetch(ok, async (calls) => {
    assert.equal(await callPdfAiVision(page, base, deps), "page text");
    assert.deepEqual(calls, [{ url: "https://api.openai.com/v1/chat/completions", model: "gpt-6-luna" }]);
  });
});

test("openrouter route sends OpenAI models to OpenRouter", async () => {
  await withFetch(ok, async (calls) => {
    await callPdfAiVision(page, { ...base, openAiRoute: "openrouter" }, deps);
    assert.match(calls[0].url, /openrouter\.ai/);
  });
});

test("direct route without a key fails loudly and makes no call", async () => {
  await withFetch(ok, async (calls) => {
    await assert.rejects(callPdfAiVision(page, { ...base, openAiApiKey: "" }, deps), /OPENAI_API_KEY/);
    assert.equal(calls.length, 0);
  });
});

test("an OpenAI refusal fails loudly", async () => {
  await withFetch({ choices: [{ message: { content: "", refusal: "no" } }] }, async () => {
    await assert.rejects(callPdfAiVision(page, base, deps), /refused/);
  });
});

test("a malformed OpenAI reply fails loudly", async () => {
  await withFetch({ choices: [] }, async () => {
    await assert.rejects(callPdfAiVision(page, base, deps), /malformed/);
  });
});

test("a catalog model without vision fails before any call", async () => {
  await withFetch(ok, async (calls) => {
    const config = { ...base, aiTaskModels: { pdf_extraction: "openai/gpt-text" },
      models: [{ id: "openai/gpt-text", provider: "openai", apiModel: "gpt-text", capabilities: ["text"] }] };
    await assert.rejects(callPdfAiVision(page, config, deps), /does not support vision/);
    assert.equal(calls.length, 0);
  });
});

test("an empty OpenAI model name fails before any call", async () => {
  await withFetch(ok, async (calls) => {
    await assert.rejects(callPdfAiVision(page, { ...base, aiTaskModels: { pdf_extraction: "openai/" } }, deps), /no OpenAI model name/);
    assert.equal(calls.length, 0);
  });
});

test("Model Pool: an unpooled PDF model is refused before any network call", async () => {
  await withFetch(ok, async (calls) => {
    await assert.rejects(
      callPdfAiVision(page, { ...base, modelPool: { openrouter: ["z-ai/glm-5.3-flash"] } }, deps),
      /MODEL_NOT_IN_POOL/,
    );
    await assert.rejects(callPdfAiVision(page, { ...base, modelPool: null }, deps), /MODEL_NOT_IN_POOL/);
    assert.deepEqual(calls, []);
  });
});

test("Model Pool: a pooled PDF model still runs", async () => {
  await withFetch(ok, async (calls) => {
    const pooled = { ...base, modelPool: { openrouter: ["openai/gpt-6-luna:exacto"] } };
    assert.equal(await callPdfAiVision(page, pooled, deps), "page text");
    assert.equal(calls.length, 1);
  });
});
