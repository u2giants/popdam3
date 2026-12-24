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

const metaCfg: PdfAiVisionConfig = { ...base, aiTaskModels: { pdf_extraction: "meta-direct/sample", pdf_extraction_fallback: "z-ai/glm-5.3-flash" },
  modelPool: { "meta-direct": ["meta-direct/sample"], openrouter: ["z-ai/glm-5.3-flash"] } };

test("meta-direct goes through the server route with the selected model, also from the sample setting", async () => {
  const asked: string[] = [];
  const directPdfVision = async (_page: Buffer, model: string) => { asked.push(model); return "server text"; };
  await withFetch(ok, async (calls) => {
    assert.equal(await callPdfAiVision(page, metaCfg, { ...deps, directPdfVision }), "server text");
    const sampleOnly = { ...metaCfg, aiTaskModels: {}, pdf_extraction: { ai_vision_model_id: "meta-direct/sample" } };
    assert.equal(await callPdfAiVision(page, sampleOnly, { ...deps, directPdfVision }), "server text");
    assert.deepEqual(asked, ["meta-direct/sample", "meta-direct/sample"]);
    assert.deepEqual(calls, []);
  });
});

test("a page the server refuses, or no server route, never reaches the fallback provider", async () => {
  await withFetch(ok, async (calls) => {
    await assert.rejects(callPdfAiVision(page, metaCfg, deps), /no lease/);
    for (const status of [401, 403, 409, 503]) {
      const directPdfVision = async () => { throw Object.assign(new Error("refused"), { status }); };
      await assert.rejects(callPdfAiVision(page, metaCfg, { ...deps, directPdfVision }), /refused/);
    }
    assert.deepEqual(calls, []);
  });
});

test("a Meta outage behind the server route still uses the fallback", async () => {
  await withFetch(ok, async (calls) => {
    const directPdfVision = async () => { throw Object.assign(new Error("provider failed"), { status: 502 }); };
    assert.equal(await callPdfAiVision(page, metaCfg, { ...deps, directPdfVision }), "page text");
    assert.deepEqual(calls.map((c) => c.model), ["z-ai/glm-5.3-flash"]);
  });
});

test("a refused or blank primary never triggers a paid fallback", async () => {
  await withFetch(ok, async (calls) => {
    // The heartbeat keeps an unpooled primary's id and sends the pool beside it.
    const unpooled = { ...metaCfg, aiTaskModels: { ...metaCfg.aiTaskModels, pdf_extraction: "qwen/unpooled" } };
    await assert.rejects(callPdfAiVision(page, unpooled, deps), /MODEL_NOT_IN_POOL/);
    const blank = { ...metaCfg, aiTaskModels: { ...metaCfg.aiTaskModels, pdf_extraction: "" } };
    await assert.rejects(callPdfAiVision(page, blank, deps), /no pdf_extraction model/);
    assert.deepEqual(calls, []);
  });
});

test("a cut-off or empty OpenRouter reply is replaced by the fallback", async () => {
  const original = globalThis.fetch;
  try {
    for (const choice of [{ finish_reason: "length", message: { content: "partial" } }, { finish_reason: "stop", message: { content: " " } }]) {
      const models: string[] = [];
      globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
        models.push(JSON.parse(String(init?.body)).model);
        return new Response(JSON.stringify({ choices: [models.length === 1 ? choice : ok.choices[0]] }));
      }) as typeof fetch;
      const cfg = { ...base, aiTaskModels: { pdf_extraction: "z-ai/glm-5.3-flash", pdf_extraction_fallback: "qwen/backup" } };
      assert.equal(await callPdfAiVision(page, cfg, deps), "page text");
      assert.deepEqual(models, ["z-ai/glm-5.3-flash", "qwen/backup"]);
    }
  } finally { globalThis.fetch = original; }
});

test("a Claude refusal with partial text is not a transcription", async () => {
  await withFetch({ stop_reason: "refusal", content: [{ type: "text", text: "partial" }] }, async () => {
    const cfg = { ...base, anthropicApiKey: "k", aiTaskModels: { pdf_extraction: "anthropic-direct/claude-sonnet-5-5" } };
    await assert.rejects(callPdfAiVision(page, cfg, deps), /refused/);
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
