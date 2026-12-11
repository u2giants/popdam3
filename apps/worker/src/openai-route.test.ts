import { setSharedPopdamKeysForTests } from "./shared-ai-config.js";
import { setModelRoutesForTests } from "./ai-endpoint-route.js";
setModelRoutesForTests([]);
import { setStraitlyApiKeyForTests, setStraitlyRoutingForTests } from "./provider-api-key.js";
import assert from "node:assert/strict";
import test from "node:test";
import { chatCompletion } from "./openrouter.js";
import { isOpenAiDirectModel, isOpenAiModel, openAiDirectModelId, parseOpenAiRoute, setOpenAiRoutingLoaderForTests } from "./openai-route.js";

function capture(reply: Record<string, unknown>) {
  const calls: Array<{ url: string; auth: string; body: Record<string, unknown> }> = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    calls.push({ url: String(input), auth: headers.get("authorization") ?? "", body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify(reply), { status: 200 });
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}
const ok = { id: "x", model: "m", choices: [{ message: { content: "hi" } }] };

test("route defaults to direct; only 'openrouter' switches", () => {
  assert.equal(parseOpenAiRoute(undefined), "direct");
  assert.equal(parseOpenAiRoute("direct"), "direct");
  assert.equal(parseOpenAiRoute("openrouter"), "openrouter");
  assert.equal(parseOpenAiRoute({ value: "OpenRouter" }), "openrouter");
});

test("openai models go to api.openai.com by default", async () => {
  setSharedPopdamKeysForTests({ openai: "sk-direct" });
  setOpenAiRoutingLoaderForTests(async () => ({ route: "direct", apiKey: "sk-direct" }));
  const f = capture(ok);
  try {
    const r = await chatCompletion("or-key", { model: "openai/gpt-6-sol", messages: [{ role: "user", content: "x" }], max_tokens: 50, provider: { only: ["a"] } });
    assert.equal(r.content, "hi");
    assert.equal(f.calls[0].url, "https://api.openai.com/v1/chat/completions");
    assert.equal(f.calls[0].auth, "Bearer sk-direct");
    assert.equal(f.calls[0].body.model, "gpt-6-sol");
    assert.equal(f.calls[0].body.max_completion_tokens, 50);
    assert.equal("max_tokens" in f.calls[0].body, false);
    assert.equal("provider" in f.calls[0].body, false);
    assert.equal(f.calls.length, 1);
  } finally { f.restore(); setOpenAiRoutingLoaderForTests(null); setSharedPopdamKeysForTests(null); }
});

test("a Central Admin OpenRouter route overrides the legacy switch", async () => {
  setModelRoutesForTests([{ model_id: "gpt-6-sol", provider_endpoint: "openrouter" }]);
  setSharedPopdamKeysForTests({ openrouter: "or-key", openai: "sk-direct" });
  setOpenAiRoutingLoaderForTests(async () => ({ route: "direct", apiKey: "sk-direct" }));
  const f = capture(ok);
  try {
    await chatCompletion("or-key", { model: "openai/gpt-6-sol", messages: [{ role: "user", content: "x" }] });
    assert.equal(f.calls[0].url, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(f.calls[0].auth, "Bearer or-key");
    assert.equal(f.calls[0].body.model, "openai/gpt-6-sol");
    // No registry rules: the shared rule sorts the full provider list by price (popcre/shared-db#7499).
    assert.deepEqual(f.calls[0].body.provider, { sort: "price", require_parameters: true });
  } finally { f.restore(); setModelRoutesForTests([]); setOpenAiRoutingLoaderForTests(null); setSharedPopdamKeysForTests(null); }
});

test("non-openai models never consult the switch and go to Straitly", async () => {
  setOpenAiRoutingLoaderForTests(async () => { throw new Error("must not be read"); });
  setStraitlyApiKeyForTests("st-key");
  const f = capture(ok);
  try {
    await chatCompletion("or-key", { model: "z-ai/glm-5.3-flash", messages: [{ role: "user", content: "x" }], provider: { only: ["x"] } });
    assert.equal(f.calls[0].url, "https://api.straitly.ai/v1/chat/completions");
    assert.equal(f.calls[0].auth, "Bearer st-key");
    assert.equal(f.calls[0].body.model, "z-ai/glm-5.3-flash");
    assert.equal(f.calls[0].body.provider, undefined);
  } finally { f.restore(); setOpenAiRoutingLoaderForTests(null); setSharedPopdamKeysForTests(null); setStraitlyApiKeyForTests(null); }
});

test("a Central Admin OpenRouter route applies to non-Haiku Claude models", async () => {
  setModelRoutesForTests([{ model_id: "claude-sonnet-5-5", provider_endpoint: "openrouter" }]);
  setSharedPopdamKeysForTests({ openrouter: "or-key" });
  const f = capture(ok);
  try {
    await chatCompletion("or-key", { model: "anthropic/claude-sonnet-5-5", messages: [{ role: "user", content: "x" }] });
    assert.equal(f.calls[0].url, "https://openrouter.ai/api/v1/chat/completions");
  } finally { f.restore(); setModelRoutesForTests([]); setSharedPopdamKeysForTests(null); }
});

test("Straitly without a key fails instead of silently using OpenRouter", async () => {
  setStraitlyApiKeyForTests("");
  const f = capture(ok);
  try {
    await assert.rejects(chatCompletion("or-key", { model: "z-ai/glm-5.3-flash", messages: [{ role: "user", content: "x" }] }), /STRAITLY_API_KEY/);
    assert.equal(f.calls.length, 0);
  } finally { f.restore(); setStraitlyApiKeyForTests(null); }
});

test("direct mode without a key fails instead of silently using OpenRouter", async () => {
  setSharedPopdamKeysForTests({});
  const f = capture(ok);
  try {
    await assert.rejects(chatCompletion("or-key", { model: "openai/gpt-6-sol", messages: [{ role: "user", content: "x" }] }), /OPENAI_API_KEY/);
    assert.equal(f.calls.length, 0);
  } finally { f.restore(); setOpenAiRoutingLoaderForTests(null); setSharedPopdamKeysForTests(null); }
});

test("unsupported parameter is dropped once and retried", async () => {
  setSharedPopdamKeysForTests({ openai: "k" });
  setOpenAiRoutingLoaderForTests(async () => ({ route: "direct", apiKey: "k" }));
  const original = globalThis.fetch; const bodies: Record<string, unknown>[] = [];
  globalThis.fetch = async (_i, init) => {
    bodies.push(JSON.parse(String(init?.body)));
    return bodies.length === 1
      ? new Response(JSON.stringify({ error: { message: "Unsupported value: 'temperature' does not support 0 with this model." } }), { status: 400 })
      : new Response(JSON.stringify(ok), { status: 200 });
  };
  try {
    await chatCompletion("or", { model: "openai/gpt-6-sol", messages: [{ role: "user", content: "x" }], temperature: 0 });
    assert.equal(bodies.length, 2);
    assert.equal("temperature" in bodies[1], false);
  } finally { globalThis.fetch = original; setOpenAiRoutingLoaderForTests(null); setSharedPopdamKeysForTests(null); }
});

test("unsupported functional parameter fails loudly instead of being dropped", async () => {
  setSharedPopdamKeysForTests({ openai: "k" });
  setOpenAiRoutingLoaderForTests(async () => ({ route: "direct", apiKey: "k" }));
  const original = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({ error: { message: "Unsupported parameter: 'response_format' is not supported with this model." } }), { status: 400 });
  };
  try {
    await assert.rejects(chatCompletion("or", { model: "openai/gpt-6-sol", messages: [{ role: "user", content: "x" }], response_format: { type: "json_object" } } as never));
    assert.equal(calls, 1);
  } finally { globalThis.fetch = original; setOpenAiRoutingLoaderForTests(null); setSharedPopdamKeysForTests(null); }
});

test("a server that rejects every droppable parameter stops after a bounded number of calls", async () => {
  setSharedPopdamKeysForTests({ openai: "k" });
  setOpenAiRoutingLoaderForTests(async () => ({ route: "direct", apiKey: "k" }));
  const original = globalThis.fetch; let calls = 0;
  const params = ["temperature", "top_p", "presence_penalty", "frequency_penalty", "seed", "stop"];
  globalThis.fetch = async (_i, init) => {
    calls++;
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    const next = params.find((p) => p in body) ?? "temperature";
    return new Response(JSON.stringify({ error: { message: `Unsupported parameter: '${next}'` } }), { status: 400 });
  };
  try {
    await assert.rejects(chatCompletion("or", { model: "openai/gpt-6-sol", messages: [{ role: "user", content: "x" }],
      temperature: 0, top_p: 1, presence_penalty: 0, frequency_penalty: 0, seed: 1, stop: ["x"] } as never));
    assert.equal(calls, params.length + 1);
  } finally { globalThis.fetch = original; setOpenAiRoutingLoaderForTests(null); setSharedPopdamKeysForTests(null); }
});

test("share:N fills Straitly up to N in flight and overflows to OpenRouter", async () => {
  setStraitlyApiKeyForTests("st-key");
  setStraitlyRoutingForTests("share:1");
  const urls: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    urls.push(String(input));
    if (urls.length === 1) await gate;
    return new Response(JSON.stringify(ok), { status: 200 });
  };
  const req = { model: "z-ai/glm-5.3-flash", messages: [{ role: "user" as const, content: "x" }] };
  try {
    const first = chatCompletion("or-key", req);
    await new Promise((r) => setTimeout(r, 5));
    await chatCompletion("or-key", req);
    release();
    await first;
    await chatCompletion("or-key", req);
    assert.deepEqual(urls.filter((u) => u.endsWith("/chat/completions")), [
      "https://api.straitly.ai/v1/chat/completions",
      "https://openrouter.ai/api/v1/chat/completions",
      "https://api.straitly.ai/v1/chat/completions",
    ]);
  } finally { globalThis.fetch = original; setStraitlyApiKeyForTests(null); setStraitlyRoutingForTests(null); }
});

test("openai-direct/ models always go directly to api.openai.com even when switch is openrouter", async () => {
  assert.equal(isOpenAiDirectModel("openai-direct/gpt-5"), true);
  assert.equal(isOpenAiModel("openai-direct/gpt-5"), true);
  assert.equal(openAiDirectModelId("openai-direct/gpt-5"), "gpt-5");

  setSharedPopdamKeysForTests({ openai: "sk-direct" });
  setOpenAiRoutingLoaderForTests(async () => ({ route: "openrouter", apiKey: "sk-direct" }));
  const f = capture(ok);
  try {
    await chatCompletion("or-key", { model: "openai-direct/gpt-5", messages: [{ role: "user", content: "x" }] });
    assert.equal(f.calls[0].url, "https://api.openai.com/v1/chat/completions");
    assert.equal(f.calls[0].auth, "Bearer sk-direct");
    assert.equal(f.calls[0].body.model, "gpt-5");
  } finally { f.restore(); setOpenAiRoutingLoaderForTests(null); setSharedPopdamKeysForTests(null); }
});

test("Luna and Haiku follow a central straitly-direct route, even with Straitly routing off", async () => {
  setModelRoutesForTests([
    { model_id: "gpt-6-luna", provider_endpoint: "straitly-direct", fallback_endpoint: null },
    { model_id: "claude-haiku-4.5", provider_endpoint: "straitly-direct", fallback_endpoint: null },
  ]);
  setSharedPopdamKeysForTests({ openai: "sk-direct" });
  setOpenAiRoutingLoaderForTests(async () => ({ route: "direct", apiKey: "sk-direct" }));
  setStraitlyApiKeyForTests("st-key");
  setStraitlyRoutingForTests("off");
  const f = capture(ok);
  try {
    for (const model of ["openai/gpt-6-luna", "openai-direct/gpt-6-luna:exacto", "anthropic/claude-haiku-4.5"]) {
      await chatCompletion("or-key", { model, messages: [{ role: "user", content: "x" }], provider: { ignore: ["straitly"] } });
    }
    assert.deepEqual(f.calls.map((c) => c.url), Array(3).fill("https://api.straitly.ai/v1/chat/completions"));
    assert.deepEqual(f.calls.map((c) => c.body.model), ["gpt-6-luna", "gpt-6-luna", "claude-haiku-4.5"]);
    assert.ok(f.calls.every((c) => c.auth === "Bearer st-key" && !("provider" in c.body)));
  } finally { f.restore(); setModelRoutesForTests([]); setOpenAiRoutingLoaderForTests(null); setSharedPopdamKeysForTests(null); setStraitlyApiKeyForTests(null); setStraitlyRoutingForTests(null); }
});

test("Luna goes to OpenAI direct first and to Straitly only when the OpenAI quota is exhausted (#1969)", async () => {
  setSharedPopdamKeysForTests({ openai: "sk-direct" });
  setOpenAiRoutingLoaderForTests(async () => ({ route: "direct", apiKey: "sk-direct" }));
  setStraitlyApiKeyForTests("st-key");
  const calls: string[] = [];
  const original = globalThis.fetch;
  let quotaLeft = true;
  globalThis.fetch = async (input) => {
    calls.push(String(input));
    if (String(input).includes("api.openai.com") && !quotaLeft) {
      return new Response(JSON.stringify({ error: { code: "insufficient_quota", message: "You exceeded your current quota" } }), { status: 429 });
    }
    return new Response(JSON.stringify(ok), { status: 200 });
  };
  try {
    await chatCompletion("or-key", { model: "openai/gpt-6-luna", messages: [{ role: "user", content: "x" }] });
    assert.deepEqual(calls, ["https://api.openai.com/v1/chat/completions"]);
    quotaLeft = false;
    calls.length = 0;
    const r = await chatCompletion("or-key", { model: "openai/gpt-6-luna", messages: [{ role: "user", content: "x" }] });
    assert.equal(r.content, "hi");
    assert.deepEqual(calls, ["https://api.openai.com/v1/chat/completions", "https://api.straitly.ai/v1/chat/completions"]);
  } finally { globalThis.fetch = original; setOpenAiRoutingLoaderForTests(null); setSharedPopdamKeysForTests(null); setStraitlyApiKeyForTests(null); }
});
