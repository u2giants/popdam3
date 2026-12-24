import { setModelRoutesForTests } from "./ai-endpoint-route.js";
import test from "node:test";
import assert from "node:assert/strict";
import { executeStructuredOutput, isStrictCompatibleSchema } from "./structured-output.js";
import type { ModelCapabilities } from "./model-capabilities.js";
import { resetOpenRouterLimitForTests } from "./openrouter.js";
import { setStraitlyApiKeyForTests, setStraitlyRoutingForTests } from "./provider-api-key.js";
import { flushOpenRouterCallLog } from "./openrouter-call-log.js";
import { setProviderRegistryForTests, setObservationReporterForTests, resetProviderRegistryForTests } from "./provider-registry.js";
import { setZaiCodingOnlyForTests } from "./zai-coding.js";
setZaiCodingOnlyForTests(false);

const capabilities: ModelCapabilities = { modelId: "test/model", imageInput: true, tools: true, toolChoice: true, toolChoiceModes: ["required"], structuredOutputs: true, jsonObject: true, prefer: [], source: "live", fetchedAt: new Date().toISOString() };
const schema = { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] };
const validate = (value: Record<string, unknown>) => { if (typeof value.answer !== "string") throw new Error("answer required"); return value.answer; };
function response(message: Record<string, unknown>, status = 200) { return new Response(JSON.stringify(status === 200 ? { choices: [{ message }], usage: { total_tokens: 1 } } : message), { status, headers: { "content-type": "application/json" } }); }

test("strict schema is used only when every property is required", () => {
  assert.equal(isStrictCompatibleSchema(schema), true);
  assert.equal(isStrictCompatibleSchema({ ...schema, properties: { ...schema.properties, optional: { type: "string" } } }), false);
});

// These tests count requests; the central route read is not one of them.
setModelRoutesForTests([]);

test("executor continues after invalid schema output and succeeds with JSON object", async () => {
  const original = globalThis.fetch; const seen: { model: string }[] = [];
  globalThis.fetch = async (_url, init) => { seen.push(JSON.parse(String(init?.body))); return seen.length === 1 ? response({ content: "{}" }) : response({ content: '{"answer":"ok"}' }); };
  try {
    const result = await executeStructuredOutput({ apiKey: "key", model: "anthropic/test-model:exacto", messages: [{ role: "user", content: "test" }], schemaName: "answer", schema, validate, capabilities });
    assert.deepEqual(seen.map(body => body.model), ["anthropic/test-model", "anthropic/test-model"]);
    assert.equal(result.value, "ok"); assert.deepEqual(result.attempts.map((a) => a.method), ["json_schema", "json_object"]);
  } finally { globalThis.fetch = original; }
});

test("executor stops immediately on authentication failure", async () => {
  const original = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; return response({ error: "invalid API key" }, 401); };
  try {
    await assert.rejects(() => executeStructuredOutput({ apiKey: "bad", model: "anthropic/test-model", messages: [], schemaName: "answer", schema, validate, capabilities }), /OpenRouter 401/);
    assert.equal(calls, 1);
  } finally { globalThis.fetch = original; }
});

test("tools-only executor does not make an unsupported JSON repair call", async () => {
  const original = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; return response({ content: "not structured" }); };
  try {
    await assert.rejects(() => executeStructuredOutput({
      apiKey: "key", model: "anthropic/test-model", messages: [], schemaName: "answer", schema, validate,
      capabilities: { ...capabilities, structuredOutputs: false, jsonObject: false, toolChoiceModes: ["required"] },
    }), /Structured output failed/);
    assert.equal(calls, 1);
  } finally { globalThis.fetch = original; }
});

test("JSON object fallback and repair carry the complete contract without changing the model or timeout", async () => {
  const seen: import("./openrouter.js").ChatCompletionRequest[] = [];
  const result = await executeStructuredOutput({
    apiKey: "key", model: "meta-direct/muse-spark-1.3-contributor", messages: [], schemaName: "answer", schema, validate,
    capabilities: { ...capabilities, tools: false, structuredOutputs: false }, timeoutMs: 1234,
    completion: async (_key, request, timeout) => {
      seen.push(request);
      assert.equal(request.model, "meta-direct/muse-spark-1.3-contributor");
      assert.equal(timeout, 1234);
      assert.match(String(request.messages.at(-1)?.content), /"answer"/);
      assert.match(String(request.messages.at(-1)?.content), /"required"/);
      return { content: seen.length === 1 ? "{}" : '{"answer":"corrected"}' };
    },
  });
  assert.equal(result.value, "corrected");
  assert.equal(result.repairCount, 1);
  assert.equal(seen.length, 2);
});

test("invalid output from one host retries the same method on another host", async () => {
  const requests: Array<{ method: string; ignore?: string[] }> = [];
  const result = await executeStructuredOutput({
    apiKey: "key", model: "z-ai/glm-5.3-flash", messages: [{ role: "user", content: "test" }], schemaName: "answer", schema, validate, capabilities,
    completion: async (_key, request) => {
      const method = request.response_format?.type ?? "tool";
      requests.push({ method, ignore: request.provider?.ignore });
      const bad = !request.provider?.ignore?.includes("Bad Host");
      return { content: bad ? "{}" : '{"answer":"ok"}', providerInfo: { provider: bad ? "Bad Host" : "Good Host" } } as never;
    },
  });
  assert.equal(result.value, "ok");
  assert.deepEqual(requests, [{ method: "json_schema", ignore: undefined }, { method: "json_schema", ignore: ["Bad Host"] }]);
});

test("two invalid hosts advance to the next output method", async () => {
  const methods: string[] = [];
  await executeStructuredOutput({
    apiKey: "key", model: "test/model", messages: [], schemaName: "answer", schema, validate, capabilities,
    completion: async (_key, request) => {
      methods.push(request.response_format?.type ?? "tool");
      return { content: methods.length < 3 ? "{}" : '{"answer":"ok"}', providerInfo: { provider: String(methods.length) } } as never;
    },
  });
  assert.deepEqual(methods, ["json_schema", "json_schema", "json_object"]);
});

test("a host is skipped only once and the ladder stops starting steps after its budget", async () => {
  let calls = 0;
  await assert.rejects(executeStructuredOutput({
    apiKey: "key", model: "z-ai/glm-5.3-flash", messages: [{ role: "user", content: "test" }], schemaName: "answer", schema, validate, capabilities, budgetMs: 0,
    completion: async () => { calls++; await new Promise((r) => setTimeout(r, 5)); return { content: "{}", providerInfo: { provider: "Bad Host" } } as never; },
  }));
  assert.equal(calls, 1);
});

test("an ignore-only provider keeps cheapest routing", async () => {
  const { chatCompletion } = await import("./openrouter.js");
  const original = globalThis.fetch; let body: Record<string, unknown> = {};
  globalThis.fetch = async (_url, init) => { body = JSON.parse(String(init?.body)); return response({ content: "{}" }); };
  try {
    await chatCompletion("key", { model: "anthropic/test-model", messages: [{ role: "user", content: "x" }], provider: { ignore: ["Bad Host"] } });
    const provider = body.provider as Record<string, unknown>;
    assert.equal(provider.sort, "price"); assert.deepEqual(provider.ignore, ["Bad Host"]);
  } finally { globalThis.fetch = original; }
});

test("hard provider pin (allow_fallbacks: false) on z-ai model never falls through to Straitly on transport, limit, or validation failure", async () => {
  resetOpenRouterLimitForTests();
  setStraitlyApiKeyForTests("st-key");
  setStraitlyRoutingForTests("share:48");
  const original = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = async (u) => {
    urls.push(String(u));
    return new Response(JSON.stringify({ error: { message: "No endpoints found" } }), { status: 404 });
  };
  try {
    await assert.rejects(
      executeStructuredOutput({
        apiKey: "or-key",
        model: "z-ai/glm-5.3-flash",
        messages: [{ role: "user", content: "test" }],
        schemaName: "answer",
        schema,
        validate,
        capabilities,
        openRouterFirst: true, zaiFirst: false,
        provider: { only: ["relace/fp4"], allow_fallbacks: false },
      }),
      /Structured output failed/,
    );
    assert.ok(urls.length > 0);
    assert.ok(urls.every((u) => u.includes("openrouter.ai")), `expected only openrouter.ai calls, got ${JSON.stringify(urls)}`);
  } finally {
    globalThis.fetch = original;
    resetOpenRouterLimitForTests();
    setStraitlyApiKeyForTests(null);
    setStraitlyRoutingForTests(null);
  }
});

test("removing the Straitly skip hint preserves OpenRouter routing options", async (t) => {
  const { chatCompletion } = await import("./openrouter.js");
  setProviderRegistryForTests({});
  t.after(resetProviderRegistryForTests);
  const requests = t.mock.method(globalThis, "fetch", async (_url: string, _init: RequestInit) => response({ content: "{}" }));
  async function sentProvider(provider?: import("./openrouter.js").ChatCompletionRequest["provider"]) {
    await chatCompletion("key", { model: "anthropic/test-model", messages: [], provider });
    const [url, init] = requests.mock.calls.at(-1)!.arguments;
    assert.equal(new URL(String(url)).hostname, "openrouter.ai");
    return JSON.parse(String(init?.body)).provider;
  }
  const defaults = await sentProvider();
  assert.equal(defaults.sort, "price");
  assert.deepEqual(await sentProvider({ ignore: ["Straitly"] }), defaults);
  assert.deepEqual(await sentProvider({ ignore: ["Bad Host", "Straitly"] }), { ...defaults, ignore: ["Bad Host"] });
  const pinned = await sentProvider({ ignore: ["Straitly"], allow_fallbacks: false });
  assert.equal(pinned.allow_fallbacks, false);
  assert.equal(pinned.ignore, undefined);
});

test("openRouterFirst fails over to Straitly on 403 key limit and skips OpenRouter on the next call", async () => {
  resetOpenRouterLimitForTests();
  setStraitlyApiKeyForTests("st-key");
  setStraitlyRoutingForTests("share:48");
  const original = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = async (u) => {
    const url = String(u);
    urls.push(url);
    if (url.includes("openrouter.ai")) {
      return new Response(JSON.stringify({ error: { message: "Key limit exceeded (daily limit)." } }), { status: 403 });
    }
    return response({ content: '{"answer":"ok"}' });
  };
  try {
    const first = await executeStructuredOutput({
      apiKey: "or-key", model: "z-ai/glm-5.3-flash", messages: [{ role: "user", content: "test" }],
      schemaName: "answer", schema, validate, capabilities, openRouterFirst: true, zaiFirst: false,
    });
    assert.equal(first.value, "ok");
    assert.deepEqual(urls, [
      "https://openrouter.ai/api/v1/chat/completions",
      "https://api.straitly.ai/v1/chat/completions",
    ]);

    const second = await executeStructuredOutput({
      apiKey: "or-key", model: "z-ai/glm-5.3-flash", messages: [{ role: "user", content: "test" }],
      schemaName: "answer", schema, validate, capabilities, openRouterFirst: true, zaiFirst: false,
    });
    assert.equal(second.value, "ok");
    assert.deepEqual(urls, [
      "https://openrouter.ai/api/v1/chat/completions",
      "https://api.straitly.ai/v1/chat/completions",
      "https://api.straitly.ai/v1/chat/completions",
    ]);

    // A non-limit 403 still fails loudly.
    resetOpenRouterLimitForTests();
    urls.length = 0;
    globalThis.fetch = async (u) => {
      urls.push(String(u));
      return new Response(JSON.stringify({ error: { message: "Invalid API key" } }), { status: 403 });
    };
    await assert.rejects(
      executeStructuredOutput({
        apiKey: "or-key", model: "z-ai/glm-5.3-flash", messages: [{ role: "user", content: "test" }],
        schemaName: "answer", schema, validate, capabilities, openRouterFirst: true, zaiFirst: false,
      }),
      /OpenRouter 403:.*Invalid API key/,
    );
    assert.deepEqual(urls, ["https://openrouter.ai/api/v1/chat/completions"]);
  } finally {
    globalThis.fetch = original;
    resetOpenRouterLimitForTests();
    setStraitlyApiKeyForTests(null);
    setStraitlyRoutingForTests(null);
  }
});

test("structured transport and repair report separate parse and validation tallies", async (t) => {
  flushOpenRouterCallLog(Date.now(), true);
  setProviderRegistryForTests({});
  setObservationReporterForTests(() => {});
  t.after(resetProviderRegistryForTests);
  const messages = [
    { content: "" },
    { content: "{}" },
    { content: '{"answer":"repaired"}' },
  ];
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    const message = messages.shift();
    assert.ok(message, "unexpected request");
    return response(message);
  });
  const options = { apiKey: "test", model: "anthropic/test-model", messages: [], schemaName: "proof", schema, validate,
    capabilities: { ...capabilities, tools: false, structuredOutputs: true } };
  const result = await executeStructuredOutput(options);
  assert.equal(result.value, "repaired");
  assert.equal(fetch.mock.callCount(), 3);

  const calls = flushOpenRouterCallLog(Date.now(), true)!;
  const proof = calls.find((entry) => entry.task === "proof")!;
  assert.equal(proof.host, "openrouter");
  assert.equal(proof.failed, 1);
  assert.deepEqual(proof.error_class, { empty: 1 });
  assert.deepEqual(proof.schema_error_class, { invalid_json: 1, schema_invalid: 1 });
  const repair = calls.find((entry) => entry.task === "json_repair")!;
  assert.equal(repair.ok, 1);
  assert.equal(repair.schema_ok, 1);

  await executeStructuredOutput({
    ...options, completion: async () => ({ content: '{"answer":"external"}' }),
  });
  assert.deepEqual(flushOpenRouterCallLog(Date.now(), true), []);
});

test("a non-limit z.ai-first failure starts a cooldown so the next call skips z.ai", async () => {
  const { setZaiCodingForTests, resetZaiCodingForTests, ZAI_CODING_URL } = await import("./zai-coding.js");
  const { resetZaiFirstCooldownForTests, zaiFirstCoolingDown } = await import("./structured-output.js");
  const original = globalThis.fetch; const urls: string[] = [];
  setZaiCodingForTests("zai-key"); resetZaiFirstCooldownForTests();
  globalThis.fetch = async (url) => { urls.push(String(url)); return String(url) === ZAI_CODING_URL ? response({ error: "boom" }, 500) : response({ content: '{"answer":"ok"}' }); };
  try {
    const opts = { apiKey: "or-key", model: "z-ai/glm-5.3-flash", messages: [{ role: "user" as const, content: "test" }], schemaName: "answer", schema, validate, capabilities, openRouterFirst: true };
    assert.equal((await executeStructuredOutput(opts)).value, "ok");
    const zaiCalls = urls.filter((u) => u === ZAI_CODING_URL).length;
    assert.ok(zaiCalls >= 1); assert.equal(zaiFirstCoolingDown(), true);
    assert.equal((await executeStructuredOutput(opts)).value, "ok");
    assert.equal(urls.filter((u) => u === ZAI_CODING_URL).length, zaiCalls);
  } finally { globalThis.fetch = original; resetZaiCodingForTests(); setZaiCodingOnlyForTests(false); resetZaiFirstCooldownForTests(); }
});

test("Invalid Straitly output, rate limits, outages and timeouts leave a same-method OpenRouter attempt", async (t) => {
  setProviderRegistryForTests({});
  setStraitlyApiKeyForTests("st-key");
  setStraitlyRoutingForTests("share:48");
  t.after(() => {
    resetProviderRegistryForTests();
    setStraitlyApiKeyForTests(null);
    setStraitlyRoutingForTests(null);
  });
  for (const failure of ["invalid output", 429, 503, "timeout"]) {
    const hosts: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      hosts.push(new URL(url).hostname);
      if (hosts.length === 1) {
        if (failure === "invalid output") return response({ content: "{}" });
        if (failure === "timeout") {
          await new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason)));
        }
        return response({}, Number(failure));
      }
      return response({ content: '{"answer":"ok"}' });
    });
    const result = await executeStructuredOutput({ apiKey: "key", model: "z-ai/glm-5.3-flash", zaiFirst: false,
      messages: [], schemaName: "answer", schema, validate, capabilities, timeoutMs: 5000, budgetMs: 500 });
    assert.equal(result.value, "ok");
    assert.deepEqual(hosts, ["api.straitly.ai", "openrouter.ai"]);
    if (failure === "invalid output") {
      assert.equal(result.attempts[0].providerInfo?.provider, "straitly");
      assert.equal(result.attempts[0].validation, "failed");
    }
    assert.equal(result.attempts[0].method, result.outputMode);
    t.mock.restoreAll();
  }
});

test("an unlabelled transport failure advances to the next output method", async () => {
  let calls = 0;
  const result = await executeStructuredOutput({ apiKey: "key", model: "test/model", messages: [],
    schemaName: "answer", schema, validate, capabilities, completion: async () => {
      if (++calls === 1) throw new Error("fetch failed");
      return { content: '{"answer":"ok"}' };
    } });
  assert.notEqual(result.attempts[0].method, result.outputMode);
});
