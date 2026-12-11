import test from "node:test";
import assert from "node:assert/strict";
import { callPdfAiVision, type PdfAiVisionConfig } from "./pdf-ai-vision.js";

const page = Buffer.from("fixture");
const deps = { loadAnthropicSdk: () => null, metaDirectUnavailableMessage: "no lease" };
const base: PdfAiVisionConfig = { models: [], pdf_extraction: null, googleApiKey: "", anthropicApiKey: "",
  openRouterApiKey: "fixture-router-key", openAiApiKey: "fixture-openai-key",
  aiTaskModels: { pdf_extraction: "openai/gpt-6-sol:exacto" } };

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
    assert.deepEqual(calls, [{ url: "https://api.openai.com/v1/chat/completions", model: "gpt-6-sol" }]);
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
    const pooled = { ...base, modelPool: { openrouter: ["openai/gpt-6-sol:exacto"] } };
    assert.equal(await callPdfAiVision(page, pooled, deps), "page text");
    assert.equal(calls.length, 1);
  });
});

test("anthropic-direct route sends the bare Claude model name to api.anthropic.com", async () => {
  await withFetch({ content: [{ type: "text", text: " claude text " }] }, async (calls) => {
    const cfg = { ...base, anthropicApiKey: "fixture-anthropic-key", aiTaskModels: { pdf_extraction: "anthropic-direct/claude-sonnet-5-5" } };
    assert.equal(await callPdfAiVision(page, cfg, deps), "claude text");
    assert.deepEqual(calls, [{ url: "https://api.anthropic.com/v1/messages", model: "claude-sonnet-5-5" }]);
  });
});

test("fallback runs once when the primary PDF model fails", async () => {
  const original = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (url: RequestInfo | URL) => {
    urls.push(String(url));
    if (String(url).includes("openrouter")) return new Response("down", { status: 503 });
    return new Response(JSON.stringify({ content: [{ type: "text", text: "backup text" }] }), { status: 200 });
  }) as typeof fetch;
  try {
    const cfg = { ...base, anthropicApiKey: "k", aiTaskModels: { pdf_extraction: "z-ai/glm-5.3-flash", pdf_extraction_fallback: "anthropic-direct/claude-sonnet-5-5" } };
    assert.equal(await callPdfAiVision(page, cfg, deps), "backup text");
    assert.equal(urls.length, 2);
  } finally { globalThis.fetch = original; }
});

test("an unpooled fallback is refused, never substituted", async () => {
  await withFetch(ok, async () => {
    const cfg = { ...base, aiTaskModels: { pdf_extraction: "z-ai/glm-5.3-flash", pdf_extraction_fallback: "anthropic-direct/claude-sonnet-5-5" },
      modelPool: { openrouter: ["z-ai/glm-5.3-flash"] } };
    globalThis.fetch = (async () => new Response("down", { status: 503 })) as typeof fetch;
    await assert.rejects(callPdfAiVision(page, cfg, deps), /pool/i);
  });
});

test("meta-direct route uses metaApiKey when directPdfVision is absent", async () => {
  await withFetch({
    status: "completed",
    output: [{ type: "message", content: [{ type: "output_text", text: " meta page text " }] }],
  }, async (calls) => {
    const cfg: PdfAiVisionConfig = {
      ...base,
      metaApiKey: "fixture-meta-key",
      aiTaskModels: { pdf_extraction: "meta-direct/sample-meta-model" },
      modelPool: { "meta-direct": ["meta-direct/sample-meta-model"] },
    };
    assert.equal(await callPdfAiVision(page, cfg, deps), "meta page text");
    assert.deepEqual(calls, [{ url: "https://api.meta.ai/v1/responses", model: "sample-meta-model" }]);
  });
});

test("meta-direct falls back to pdf_extraction.ai_vision_model_id when pdf_extraction task key is unset", async () => {
  await withFetch({
    status: "completed",
    output: [{ type: "message", content: [{ type: "output_text", text: "sample vision text" }] }],
  }, async (calls) => {
    const cfg: PdfAiVisionConfig = {
      models: [],
      pdf_extraction: { ai_vision_model_id: "meta-direct/sample-meta-model" },
      googleApiKey: "",
      anthropicApiKey: "",
      metaApiKey: "fixture-meta-key",
      aiTaskModels: {},
      modelPool: { "meta-direct": ["meta-direct/sample-meta-model"] },
    };
    assert.equal(await callPdfAiVision(page, cfg, deps), "sample vision text");
    assert.deepEqual(calls, [{ url: "https://api.meta.ai/v1/responses", model: "sample-meta-model" }]);
  });
});

test("meta-direct without directPdfVision or metaApiKey fails closed before OpenRouter", async () => {
  await withFetch(ok, async (calls) => {
    const cfg: PdfAiVisionConfig = {
      ...base,
      aiTaskModels: { pdf_extraction: "meta-direct/sample-meta-model" },
    };
    await assert.rejects(callPdfAiVision(page, cfg, deps), /no lease/);
    assert.deepEqual(calls, []);
  });
});

test("Luna and Haiku always go to Straitly with the Straitly key", async () => {
  await withFetch(ok, async (calls) => {
    for (const model of ["openai/gpt-6-luna:exacto", "anthropic-direct/claude-haiku-5-5"]) {
      assert.equal(await callPdfAiVision(page, { ...base, straitlyApiKey: "fixture-straitly-key", aiTaskModels: { pdf_extraction: model } }, deps), "page text");
    }
    assert.deepEqual(calls, [
      { url: "https://api.straitly.ai/v1/chat/completions", model: "gpt-6-luna" },
      { url: "https://api.straitly.ai/v1/chat/completions", model: "claude-haiku-5-5" },
    ]);
  });
  await assert.rejects(callPdfAiVision(page, { ...base, aiTaskModels: { pdf_extraction: "openai/gpt-6-luna" } }, deps), /STRAITLY_API_KEY/);
});
