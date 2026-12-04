import assert from "node:assert/strict";
import test from "node:test";
import { buildOpenRouterBatchPayload, chatCompletion, collectProviderInfo, getOpenRouterBatch, isContentFilterError, isOpenRouterLimited, isOpenRouterLimitError, isTerminalOpenRouterError, isToolChoiceCompatibilityError, OpenRouterError, resetOpenRouterLimitForTests, submitOpenRouterBatch, withExactoRouting } from "./openrouter.js";
import { AmbiguousBatchSubmissionError, DefinitiveBatchRejectionError } from "./batch-submission-error.js";
import { setOpenRouterRoutingForTests, setStraitlyApiKeyForTests, setStraitlyRoutingForTests } from "./provider-api-key.js";
import { flushOpenRouterCallLog, withOpenRouterTask } from "./openrouter-call-log.js";
import { resetProviderRegistryForTests, setProviderRegistryForTests } from "./provider-registry.js";
import { setZaiCodingOnlyForTests } from "./zai-coding.js";
setZaiCodingOnlyForTests(false);
setOpenRouterRoutingForTests("exacto");

test("appends :exacto to a bare model slug", () => {
  assert.equal(withExactoRouting("qwen/qwen3-vl-32b-instruct"), "qwen/qwen3-vl-32b-instruct:exacto");
  assert.equal(withExactoRouting("deepseek/deepseek-v4-pro"), "deepseek/deepseek-v4-pro:exacto");
});

test("leaves a model that already carries an explicit variant untouched", () => {
  assert.equal(withExactoRouting("minimax/minimax-m3:exacto"), "minimax/minimax-m3:exacto");
  assert.equal(withExactoRouting("qwen/qwen3-vl-32b-instruct:nitro"), "qwen/qwen3-vl-32b-instruct:nitro");
  assert.equal(withExactoRouting("some/model:free"), "some/model:free");
});

test("trims surrounding whitespace and no-ops on empty input", () => {
  assert.equal(withExactoRouting("  deepseek/deepseek-v4-flash  "), "deepseek/deepseek-v4-flash:exacto");
  assert.equal(withExactoRouting(""), "");
  assert.equal(withExactoRouting("   "), "");
});

test("tool choice compatibility fallback accepts provider 400 and 404 errors", () => {
  assert.equal(isToolChoiceCompatibilityError(400, 'only "auto" is supported for tool_choice'), true);
  assert.equal(isToolChoiceCompatibilityError(404, "unsupported tool_choice"), true);
  assert.equal(isToolChoiceCompatibilityError(400, "invalid image"), false);
  assert.equal(isToolChoiceCompatibilityError(422, "unsupported tool_choice"), false);
});

test("stateless submit performs one POST and returns without polling", async () => {
  const original = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = async (input) => {
    calls.push(String(input));
    return new Response(JSON.stringify({ id: "batch-1", status: "pending" }), { status: 200 });
  };
  try {
    const result = await submitOpenRouterBatch("key", [{ customId: "asset-1", request: { model: "google/gemini:batch", messages: [] } }]);
    assert.equal(result.id, "batch-1");
    assert.deepEqual(calls, ["https://openrouter.ai/api/beta/batches"]);
  } finally { globalThis.fetch = original; }
});

test("OpenRouter batch distinguishes definitive validation/HTTP errors from ambiguous transport", async () => {
  const dataUriRequest = {
    model: "google/gemini:batch",
    messages: [{ role: "user" as const, content: [{ type: "image_url" as const, image_url: { url: "data:image/jpeg;base64,AA==" } }] }],
  };
  await assert.rejects(
    submitOpenRouterBatch("key", [{ customId: "asset", request: dataUriRequest }]),
    (error: unknown) => error instanceof Error && !(error instanceof AmbiguousBatchSubmissionError) && /public http\(s\)/.test(error.message),
  );

  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 400, message: "private prompt" } }), { status: 400 });
    await assert.rejects(
      submitOpenRouterBatch("key", [{ customId: "asset", request: { model: "google/gemini:batch", messages: [] } }]),
      (error: unknown) => error instanceof DefinitiveBatchRejectionError && error.status === 400 && !/private prompt/.test(String(error)),
    );
    for (const respond of [
      () => new Response("invalid request", { status: 400 }),
      () => new Response(JSON.stringify({ error: { code: 502, message: "upstream" } }), { status: 502 }),
    ]) {
      globalThis.fetch = async () => respond();
      await assert.rejects(
        submitOpenRouterBatch("key", [{ customId: "asset", request: { model: "google/gemini:batch", messages: [] } }]),
        AmbiguousBatchSubmissionError,
      );
    }
    globalThis.fetch = async () => { throw new TypeError("connection reset after write"); };
    await assert.rejects(
      submitOpenRouterBatch("key", [{ customId: "asset", request: { model: "google/gemini:batch", messages: [] } }]),
      AmbiguousBatchSubmissionError,
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("stateless get reads only the supplied saved batch", async () => {
  const original = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = async (input) => {
    calls.push(String(input));
    return new Response(JSON.stringify({ id: "batch-saved", status: "completed", results: [] }), { status: 200 });
  };
  try {
    assert.equal((await getOpenRouterBatch("key", "batch-saved")).id, "batch-saved");
    assert.deepEqual(calls, ["https://openrouter.ai/api/beta/batches/batch-saved"]);
  } finally { globalThis.fetch = original; }
});

test("batch builder enforces the 100 request provider limit", () => {
  const item = { customId: "asset", request: { model: "google/gemini:batch", messages: [] } };
  assert.throws(() => buildOpenRouterBatchPayload(Array.from({ length: 101 }, (_, index) => ({ ...item, customId: `asset-${index}` }))));
});

test("batch builder accepts public image URLs and rejects data URIs before submission", () => {
  const request = {
    model: "google/gemini:batch",
    messages: [{ role: "user" as const, content: [{ type: "image_url" as const, image_url: { url: "https://cdn.example.test/asset.jpg" } }] }],
  };
  const payload = buildOpenRouterBatchPayload([{ customId: "asset", request }]);
  assert.deepEqual(payload.requests[0].body.messages, request.messages);

  const dataUriRequest = {
    ...request,
    messages: [{ role: "user" as const, content: [{ type: "image_url" as const, image_url: { url: "data:image/jpeg;base64,AA==" } }] }],
  };
  assert.throws(
    () => buildOpenRouterBatchPayload([{ customId: "asset", request: dataUriRequest }]),
    /public http\(s\).*data URIs are not supported/,
  );
});

test("synchronous callers cannot use batch-only models", async () => {
  await assert.rejects(() => chatCompletion("key", {
    model: "google/gemini-3.7-flash:batch",
    messages: [{ role: "user", content: "blocked" }],
  }), /durable asynchronous Batch API path/);
});

test("an OpenRouter status read cut off mid-body stays a transient poll failure", async () => {
  const { getOpenRouterBatch } = await import("./openrouter.js");
  const { isTransientProviderPollError } = await import("./handlers/ai-tagging-batch-state.js");
  const original = globalThis.fetch;
  try {
    for (const respond of [
      async () => new Response(new ReadableStream({ pull(controller) { controller.error(new TypeError("terminated")); } }), { status: 200 }),
      async () => new Response("<html>", { status: 200 }),
      async () => { throw new TypeError("fetch failed"); },
    ]) {
      globalThis.fetch = respond as typeof fetch;
      await assert.rejects(getOpenRouterBatch("key", "batch_saved"), (error: unknown) => isTransientProviderPollError(error));
    }
  } finally {
    globalThis.fetch = original;
  }
});

test("a created batch whose ID is not a non-empty string stays on the ambiguous path", async () => {
  const original = globalThis.fetch;
  try {
    for (const id of [123, { value: "x" }, "", "   "]) {
      globalThis.fetch = async () => new Response(JSON.stringify({ id, status: "validating" }), { status: 200 });
      await assert.rejects(
        submitOpenRouterBatch("key", [{ customId: "asset", request: { model: "google/gemini:batch", messages: [] } }]),
        AmbiguousBatchSubmissionError,
        JSON.stringify(id),
      );
    }
  } finally {
    globalThis.fetch = original;
  }
});

test("known provider and endpoint metadata avoid a second generation lookup", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => {
      calls++;
      return new Response(JSON.stringify({ id: "gen-test", choices: [{ message: { content: "ok" } }] }), {
        headers: { "x-openrouter-provider": "test-provider", "x-openrouter-endpoint": "ep-1" },
      });
    };
    const result = await chatCompletion("key", { model: "anthropic/test-model", messages: [] });
    assert.equal(result.content, "ok");
    assert.equal(result.providerInfo?.provider, "test-provider");
    assert.equal(result.providerInfo?.endpoint, "ep-1");
    assert.equal(calls, 1);
  } finally { globalThis.fetch = original; }
});

test("provider-only response still looks up the endpoint", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async (input) => {
      calls++;
      if (String(input).startsWith("https://openrouter.ai/api/v1/generation?")) {
        return new Response(JSON.stringify({ data: { endpoint_name: "ep-1", upstream_id: "u-1" } }));
      }
      return new Response(JSON.stringify({ id: "gen-test", choices: [{ message: { content: "ok" } }] }), {
        headers: { "x-openrouter-provider": "test-provider" },
      });
    };
    const result = await chatCompletion("key", { model: "anthropic/test-model", messages: [] });
    assert.equal(result.content, "ok");
    assert.equal(result.providerInfo?.provider, "test-provider");
    assert.equal(result.providerInfo?.endpoint, "ep-1");
    assert.equal(result.providerInfo?.upstreamId, "u-1");
    assert.equal(calls, 2);
  } finally { globalThis.fetch = original; }
});

test("classifies OpenRouter 402 and key/credit-limit 403s, but not bad-key 403s", () => {
  assert.equal(isOpenRouterLimitError(402, "Payment required"), true);
  assert.equal(isOpenRouterLimitError(403, '{"error":{"message":"Key limit exceeded (daily limit)."}}'), true);
  assert.equal(isOpenRouterLimitError(403, "Insufficient credits"), true);
  assert.equal(isOpenRouterLimitError(403, '{"error":{"message":"Invalid API key"}}'), false);
  assert.equal(isOpenRouterLimitError(403, "Forbidden"), false);
  assert.equal(isOpenRouterLimitError(401, "Key limit exceeded"), false);
});

test("OpenRouter 402/403 key-limit fails over to Straitly and remembers cooldown; other 403 fails loudly", async () => {
  resetOpenRouterLimitForTests();
  setStraitlyApiKeyForTests("st-key");
  setStraitlyRoutingForTests("share:0");
  const original = globalThis.fetch;
  const urls: string[] = [];
  try {
    globalThis.fetch = async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("openrouter.ai")) {
        return new Response(JSON.stringify({ error: { message: "Key limit exceeded (daily limit).", code: 403 } }), { status: 403 });
      }
      return new Response(JSON.stringify({ id: "st-1", choices: [{ message: { content: "from-straitly" } }] }), { status: 200 });
    };
    const first = await chatCompletion("or-key", { model: "z-ai/glm-5.3-flash", messages: [{ role: "user", content: "hi" }] });
    assert.equal(first.content, "from-straitly");
    assert.equal(first.providerInfo?.provider, "straitly");
    assert.equal(isOpenRouterLimited(), true);
    assert.deepEqual(urls, [
      "https://openrouter.ai/api/v1/chat/completions",
      "https://api.straitly.ai/v1/chat/completions",
    ]);

    // Subsequent calls go straight to Straitly while the cooldown is active.
    const second = await chatCompletion("or-key", { model: "z-ai/glm-5.3-flash", messages: [{ role: "user", content: "hi" }] });
    assert.equal(second.content, "from-straitly");
    assert.deepEqual(urls, [
      "https://openrouter.ai/api/v1/chat/completions",
      "https://api.straitly.ai/v1/chat/completions",
      "https://api.straitly.ai/v1/chat/completions",
    ]);

    // HTTP 402 also fails over to Straitly.
    resetOpenRouterLimitForTests();
    urls.length = 0;
    globalThis.fetch = async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("openrouter.ai")) return new Response("Payment required", { status: 402 });
      return new Response(JSON.stringify({ id: "st-2", choices: [{ message: { content: "ok-402" } }] }), { status: 200 });
    };
    const paid = await chatCompletion("or-key", { model: "z-ai/glm-5.3-flash", messages: [{ role: "user", content: "hi" }] });
    assert.equal(paid.content, "ok-402");
    assert.equal(isOpenRouterLimited(), true);

    // A non-limit 403 (e.g. bad key) still fails loudly without calling Straitly.
    resetOpenRouterLimitForTests();
    urls.length = 0;
    globalThis.fetch = async (input) => {
      urls.push(String(input));
      return new Response(JSON.stringify({ error: { message: "Invalid API key" } }), { status: 403 });
    };
    await assert.rejects(
      chatCompletion("or-key", { model: "z-ai/glm-5.3-flash", messages: [{ role: "user", content: "hi" }] }),
      /OpenRouter 403:.*Invalid API key/,
    );
    assert.equal(isOpenRouterLimited(), false);
    assert.deepEqual(urls, ["https://openrouter.ai/api/v1/chat/completions"]);
  } finally {
    globalThis.fetch = original;
    resetOpenRouterLimitForTests();
    setStraitlyApiKeyForTests(null);
    setStraitlyRoutingForTests(null);
  }
});

test("classifies z.ai 1301 contentFilter responses as terminal", () => {
  const zaiFilterBody = JSON.stringify({
    contentFilter: [{ level: 2, role: "user" }],
    error: { code: "1301", message: "System detected potentially unsafe or sensitive content in input or generation." },
  });
  const err = new OpenRouterError(400, zaiFilterBody);
  assert.equal(isContentFilterError(err), true);
  assert.equal(isTerminalOpenRouterError(err), true);
  assert.equal(isContentFilterError(`Structured output failed: json_object: z.ai coding 400: ${zaiFilterBody}`), true);

  const plain400 = new OpenRouterError(400, JSON.stringify({ error: { code: "1210", message: "bad image" } }));
  assert.equal(isContentFilterError(plain400), false);
  assert.equal(isTerminalOpenRouterError(plain400), false);
});

test("blank STRAITLY_API_KEY failure records host 'straitly' in call log", async (t) => {
  flushOpenRouterCallLog(Date.now(), true);
  resetOpenRouterLimitForTests();
  setStraitlyApiKeyForTests("");
  setStraitlyRoutingForTests(null);
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("fetch must not be called when STRAITLY_API_KEY is blank");
  });
  t.after(() => {
    setStraitlyApiKeyForTests(null);
    setStraitlyRoutingForTests(null);
    resetOpenRouterLimitForTests();
    flushOpenRouterCallLog(Date.now(), true);
  });

  await assert.rejects(
    withOpenRouterTask("tag_asset", () =>
      chatCompletion("or-key", { model: "z-ai/glm-5.3-flash", messages: [{ role: "user", content: "hi" }] }),
    ),
    (error: unknown) =>
      error instanceof OpenRouterError &&
      error.status === 401 &&
      /STRAITLY_API_KEY is not configured/.test(error.message) &&
      (error as { endpoint?: string }).endpoint === "straitly",
  );

  const calls = flushOpenRouterCallLog(Date.now(), true)!;
  assert.equal(calls.length, 1);
  assert.equal(calls[0].task, "tag_asset");
  assert.equal(calls[0].host, "straitly");
  assert.equal(calls[0].failed, 1);
  assert.deepEqual(calls[0].http_status, { "401": 1 });
  assert.deepEqual(calls[0].error_class, { http_4xx: 1 });
});

test("OpenRouter to Straitly failover clears ignored provider list from Straitly tally row", async (t) => {
  flushOpenRouterCallLog(Date.now(), true);
  resetOpenRouterLimitForTests();
  setProviderRegistryForTests({});
  setStraitlyApiKeyForTests("st-key");
  setStraitlyRoutingForTests("share:0");
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes("openrouter.ai")) {
      return new Response(JSON.stringify({ error: { message: "Key limit exceeded (daily limit).", code: 403 } }), { status: 403 });
    }
    return new Response(JSON.stringify({ id: "st-1", choices: [{ message: { content: "from-straitly" } }] }), { status: 200 });
  });
  t.after(() => {
    resetProviderRegistryForTests();
    resetOpenRouterLimitForTests();
    setStraitlyApiKeyForTests(null);
    setStraitlyRoutingForTests(null);
    flushOpenRouterCallLog(Date.now(), true);
  });

  const result = await withOpenRouterTask("tag_asset", () =>
    chatCompletion("or-key", {
      model: "z-ai/glm-5.3-flash",
      messages: [{ role: "user", content: "hi" }],
      provider: { ignore: ["bad-provider"] },
    }),
  );
  assert.equal(result.content, "from-straitly");

  const calls = flushOpenRouterCallLog(Date.now(), true)!;
  const straitlyRow = calls.find((c) => c.host === "straitly");
  assert.ok(straitlyRow, `expected straitly tally row in ${JSON.stringify(calls)}`);
  assert.equal(straitlyRow.ok, 1);
  assert.equal("ignored" in straitlyRow, false);
});

test("#1677: error.metadata.provider_name becomes refusedProvider, not the attribution provider", () => {
  const info = collectProviderInfo(new Headers(), {
    error: { code: 400, message: "content_filter", metadata: { provider_name: "Inception" } },
    openrouter_metadata: { attempts: [{ provider: "inception", status: 400 }] },
  });
  assert.equal(info.refusedProvider, "Inception");
  assert.equal(info.provider, "inception");
  const bare = collectProviderInfo(new Headers(), { error: { code: 400, metadata: { provider_name: "Wafer" } } });
  assert.equal(bare.refusedProvider, "Wafer");
  assert.equal(bare.provider, null);
  assert.equal(collectProviderInfo(new Headers(), { error: { code: 400 } }).refusedProvider, null);
});
