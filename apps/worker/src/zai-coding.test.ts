import assert from "node:assert/strict";
import test from "node:test";
import { zaiCodingTunedCapForTests, isZaiLimitError, resetZaiCodingForTests, zaiCodingKeyIfAvailable, setZaiCodingForTests, zaiCodingChatCompletion, ZaiCodingError, ZAI_CODING_URL } from "./zai-coding.js";
import { OpenRouterError } from "./openrouter.js";
import { setSharedPopdamKeysForTests } from "./shared-ai-config.js";

test("callTagAssetModel reports droppedTags from the accepted answer, not a rejected earlier one (#1650)", async () => {
  const { callTagAssetModel } = await import("./handlers/ai-tagging-shared.js");
  const { setZaiCodingOnlyForTests } = await import("./zai-coding.js");
  // The z.ai subscription answer is rejected; the OpenRouter answer is kept.
  resetZaiCodingForTests();
  setZaiCodingForTests("k", 4);
  setZaiCodingOnlyForTests(false);
  const tag = (name: string) => ({ tag: name, category: "color", confidence: 0.9, evidence: ["seen"] });
  const base = { ai_description: "d", scene_description: "s", content_type: "other" };
  // Repair drops the duplicate "RED", leaving 2 tags, so this answer fails.
  const rejected = { ...base, asset_tags: [tag("red"), tag("blue"), tag("RED")] };
  const accepted = { ...base, asset_tags: [tag("red"), tag("blue"), tag("green"), tag("yellow")] };
  const original = globalThis.fetch;
  const urls: string[] = [];
  const answer = (body: unknown) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(body) } }] }), { status: 200 });
  globalThis.fetch = async (input) => {
    const url = String(input);
    urls.push(url);
    if (url === ZAI_CODING_URL) return answer(rejected);
    if (url.includes("/models")) return new Response(JSON.stringify({ data: [{ id: "z-ai/glm-5.3-flash", architecture: { input_modalities: ["text", "image"] }, supported_parameters: ["response_format"] }] }), { status: 200 });
    return answer(accepted);
  };
  try {
    const result = await callTagAssetModel("or-key", "z-ai/glm-5.3-flash", [{ role: "user", content: "hi" }], 5000);
    assert.equal(urls[0], ZAI_CODING_URL);
    assert.equal((result.tagData.asset_tags as unknown[]).length, 4);
    assert.deepEqual(result.droppedTags, []);
  } finally { globalThis.fetch = original; resetZaiCodingForTests(); }
});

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
  assert.equal(zaiCodingTunedCapForTests(), 4);
  assert.equal(await zaiCodingKeyIfAvailable("z-ai/glm-5.3-flash"), null);
  resetZaiCodingForTests();
});

test("a missing central Z.ai key fails tagging and structured output before any provider request", async () => {
  const { callTagAssetModel } = await import("./handlers/ai-tagging-shared.js");
  const { executeStructuredOutput } = await import("./structured-output.js");
  const model = "z-ai/glm-5.3-flash";
  const messages = [{ role: "user" as const, content: "hi" }];
  const capabilities = { modelId: model, jsonObject: true, prefer: ["json_object"] } as never;
  const missingKey = {
    message: /CENTRAL_AI_KEY_UNAVAILABLE: ZAI_CODING_API_KEY .*no key is saved/,
    status: "missing",
  };
  resetZaiCodingForTests();
  setZaiCodingForTests(null, 4);
  setSharedPopdamKeysForTests({});
  const original = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = async (input) => {
    urls.push(String(input));
    throw new Error("unexpected request");
  };
  try {
    await assert.rejects(callTagAssetModel("or-key", model, messages, 5000), missingKey);
    await assert.rejects(executeStructuredOutput({
      apiKey: "or-key", model, messages, schemaName: "answer",
      schema: { type: "object" }, capabilities, validate: (value) => value,
    }), missingKey);
    assert.deepEqual(urls, []);

    setZaiCodingForTests(null, 0);
    assert.equal(await zaiCodingAcquireKey(model), null);
  } finally {
    globalThis.fetch = original;
    setSharedPopdamKeysForTests(null);
    resetZaiCodingForTests();
  }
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

const req = { model: "z-ai/glm-5.3-flash", messages: [] } as never;

test("a burst of 6 simultaneous 1302s lowers the cap once, floored at 3", async () => {
  resetZaiCodingForTests();
  setZaiCodingForTests("k", 6);
  await zaiCodingKeyIfAvailable("z-ai/glm-5.3-flash");
  const s = stub(429, { error: { code: "1302" } });
  try { await Promise.allSettled(Array.from({ length: 6 }, () => zaiCodingChatCompletion("k", req))); }
  finally { s.restore(); }
  assert.equal(zaiCodingTunedCapForTests(), 4);
  // a second burst 31 s later lowers again but not below 3
  resetZaiCodingForTests(); setZaiCodingForTests("k", 3);
  await zaiCodingKeyIfAvailable("z-ai/glm-5.3-flash");
  const s2 = stub(429, { error: { code: "1302" } });
  try { await Promise.allSettled(Array.from({ length: 6 }, () => zaiCodingChatCompletion("k", req))); }
  finally { s2.restore(); }
  assert.equal(zaiCodingTunedCapForTests(), 3);
  resetZaiCodingForTests();
});

test("recovers to base in 2-minute steps, then probes above base every 10 minutes", async () => {
  resetZaiCodingForTests();
  setZaiCodingForTests("k", 6);
  await zaiCodingKeyIfAvailable("z-ai/glm-5.3-flash");
  const s = stub(429, { error: { code: "1302" } });
  try { await Promise.allSettled(Array.from({ length: 6 }, () => zaiCodingChatCompletion("k", req))); }
  finally { s.restore(); }
  assert.equal(zaiCodingTunedCapForTests(), 4);
  const t0 = Date.now();
  await zaiCodingKeyIfAvailable("z-ai/glm-5.3-flash", t0 + 60_000);
  assert.equal(zaiCodingTunedCapForTests(), 4);
  await zaiCodingKeyIfAvailable("z-ai/glm-5.3-flash", t0 + 121_000);
  assert.equal(zaiCodingTunedCapForTests(), 5);
  await zaiCodingKeyIfAvailable("z-ai/glm-5.3-flash", t0 + 242_000);
  assert.equal(zaiCodingTunedCapForTests(), 6);
  await zaiCodingKeyIfAvailable("z-ai/glm-5.3-flash", t0 + 363_000);
  assert.equal(zaiCodingTunedCapForTests(), 6, "above base waits the slow probe");
  await zaiCodingKeyIfAvailable("z-ai/glm-5.3-flash", t0 + 843_000);
  assert.equal(zaiCodingTunedCapForTests(), 7);
  resetZaiCodingForTests();
});

test("subscription-only: chatCompletion for z-ai never calls OpenRouter", async () => {
  const { chatCompletion } = await import("./openrouter.js");
  const { setZaiCodingOnlyForTests } = await import("./zai-coding.js");
  resetZaiCodingForTests();
  setZaiCodingForTests("k", 4);
  setZaiCodingOnlyForTests(true);
  const s = stub(200, { choices: [{ message: { content: '{"ok":true}' } }] });
  try {
    const r = await chatCompletion("openrouter-key", { model: "z-ai/glm-5.3-flash", messages: [{ role: "user", content: "hi" }] } as never);
    assert.equal(r.providerInfo?.provider, "zai-coding");
    assert.ok(s.sent.every(c => c.url === ZAI_CODING_URL));
  } finally { s.restore(); resetZaiCodingForTests(); }
});

test("zaiCodingChatCompletion raises ZaiCodingError with z.ai prefix (not OpenRouter)", async () => {
  resetZaiCodingForTests();
  const s = stub(400, { contentFilter: [{ level: 2, role: "user" }], error: { code: "1301", message: "unsafe" } });
  try {
    await assert.rejects(
      zaiCodingChatCompletion("k", { model: "z-ai/glm-5.3-flash", messages: [] } as never),
      (err: unknown) => err instanceof ZaiCodingError && err instanceof OpenRouterError && /^z\.ai coding 400:/.test(err.message),
    );
  } finally { s.restore(); resetZaiCodingForTests(); }
});

test("callTagAssetModel in ZAI_CODING_ONLY mode calls z.ai once on 1301 contentFilter without OpenRouter fallback", async () => {
  const { callTagAssetModel } = await import("./handlers/ai-tagging-shared.js");
  const { setZaiCodingOnlyForTests } = await import("./zai-coding.js");
  resetZaiCodingForTests();
  setZaiCodingForTests("k", 4);
  setZaiCodingOnlyForTests(true);
  const s = stub(400, { contentFilter: [{ level: 2, role: "user" }], error: { code: "1301", message: "System detected potentially unsafe or sensitive content" } });
  try {
    await assert.rejects(
      callTagAssetModel("or-key", "z-ai/glm-5.3-flash", [{ role: "user", content: "hi" }], 5000),
      /z\.ai coding 400:.*1301/,
    );
    assert.equal(s.sent.length, 1);
    assert.equal(s.sent[0].url, ZAI_CODING_URL);
  } finally { s.restore(); resetZaiCodingForTests(); }
});

test("callTagAssetModel sends a 1301 contentFilter refusal on to OpenRouter (owner ruling 2026-11-30)", async () => {
  const { callTagAssetModel } = await import("./handlers/ai-tagging-shared.js");
  const { setZaiCodingOnlyForTests } = await import("./zai-coding.js");
  resetZaiCodingForTests();
  setZaiCodingForTests("k", 4);
  setZaiCodingOnlyForTests(false);
  const s = stub(400, { contentFilter: [{ level: 2, role: "user" }], error: { code: "1301", message: "System detected potentially unsafe or sensitive content" } });
  try {
    await assert.rejects(callTagAssetModel("or-key", "z-ai/glm-5.3-flash", [{ role: "user", content: "hi" }], 5000));
    assert.equal(s.sent[0].url, ZAI_CODING_URL);
    assert.ok(s.sent.some(r => r.url !== ZAI_CODING_URL), "an OpenRouter attempt follows the z.ai refusal");
  } finally { s.restore(); resetZaiCodingForTests(); }
});

// Owner ruling 2026-12-01: busy => wait for GLM; out of credit or a GLM problem => OpenRouter.
import { isZaiBusyError, zaiCodingAcquireKey, zaiCodingBusyAwareCompletion, zaiCodingUnavailable } from "./zai-coding.js";

test("busy vs out-of-credit classification", () => {
  assert.equal(isZaiBusyError(429, '{"error":{"code":"1302"}}'), true);
  assert.equal(isZaiBusyError(429, "Too many requests"), true);
  assert.equal(isZaiBusyError(429, '{"error":{"code":"1113","message":"Insufficient balance"}}'), false);
  assert.equal(isZaiBusyError(429, '{"error":{"code":"1308","message":"usage limit"}}'), false);
  assert.equal(isZaiBusyError(500, "server error"), false);
});

test("a busy subscription is waited for and retried on GLM, never sent to OpenRouter", async () => {
  resetZaiCodingForTests();
  setZaiCodingForTests("k", 6);
  const original = globalThis.fetch;
  const urls: string[] = [];
  let n = 0;
  globalThis.fetch = async (input) => {
    urls.push(String(input));
    n++;
    return n === 1
      ? new Response(JSON.stringify({ error: { code: "1302", message: "Rate limit reached for requests" } }), { status: 429 })
      : new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }] }), { status: 200 });
  };
  try {
    const r = await zaiCodingBusyAwareCompletion("k", { model: "z-ai/glm-5.3-flash", messages: [] } as never, 5_000, 30_000);
    assert.equal(r.providerInfo?.provider, "zai-coding");
    assert.equal(urls.length, 2);
    assert.ok(urls.every(u => u === ZAI_CODING_URL), "only the subscription endpoint is called");
    assert.equal(zaiCodingUnavailable(), false);
  } finally { globalThis.fetch = original; resetZaiCodingForTests(); }
});

test("out of credit sends calls to OpenRouter", async () => {
  resetZaiCodingForTests();
  setZaiCodingForTests("k", 6);
  const s = stub(429, { error: { code: "1113", message: "Insufficient balance or no resource package" } });
  try {
    await assert.rejects(zaiCodingBusyAwareCompletion("k", { model: "z-ai/glm-5.3-flash", messages: [] } as never, 5_000, 30_000));
    assert.equal(s.sent.length, 1, "no retry on the subscription");
    assert.equal(zaiCodingUnavailable(), true);
    assert.equal(await zaiCodingAcquireKey("z-ai/glm-5.3-flash", 1_000), null);
  } finally { s.restore(); resetZaiCodingForTests(); }
});

test("a GLM server error sends calls to OpenRouter", async () => {
  resetZaiCodingForTests();
  setZaiCodingForTests("k", 6);
  const s = stub(503, "unavailable");
  try {
    await assert.rejects(zaiCodingBusyAwareCompletion("k", { model: "z-ai/glm-5.3-flash", messages: [] } as never, 5_000, 30_000));
    assert.equal(await zaiCodingAcquireKey("z-ai/glm-5.3-flash", 1_000), null);
  } finally { s.restore(); resetZaiCodingForTests(); }
});

test("all slots busy: waits for a free slot instead of returning null", async () => {
  resetZaiCodingForTests();
  setZaiCodingForTests("k", 6);
  const s = stub(429, { error: { code: "1302" } });
  try { await assert.rejects(zaiCodingChatCompletion("k", { model: "z-ai/glm-5.3-flash", messages: [] } as never)); }
  finally { s.restore(); }
  assert.equal(await zaiCodingKeyIfAvailable("z-ai/glm-5.3-flash"), null, "in the short busy pause");
  assert.equal(await zaiCodingAcquireKey("z-ai/glm-5.3-flash", 30_000, 200), "k", "acquire waits it out");
  resetZaiCodingForTests();
});

test("a request timeout counts as busy: retried on the subscription, not OpenRouter", async () => {
  resetZaiCodingForTests();
  setZaiCodingForTests("k", 6);
  const original = globalThis.fetch;
  let n = 0;
  globalThis.fetch = async () => {
    n++;
    if (n === 1) throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    return new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }] }), { status: 200 });
  };
  try {
    const r = await zaiCodingBusyAwareCompletion("k", { model: "z-ai/glm-5.3-flash", messages: [] } as never, 5_000, 30_000);
    assert.equal(r.providerInfo?.provider, "zai-coding");
    assert.equal(n, 2);
    assert.equal(zaiCodingUnavailable(), false);
  } finally { globalThis.fetch = original; resetZaiCodingForTests(); }
});

test("timeouts that keep happening past maxWaitMs stop retrying and throw (review #1648)", async () => {
  resetZaiCodingForTests();
  setZaiCodingForTests("k", 6);
  const original = globalThis.fetch;
  let n = 0;
  globalThis.fetch = async () => {
    n++;
    await new Promise(r => setTimeout(r, 20));
    throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
  };
  try {
    await assert.rejects(
      zaiCodingBusyAwareCompletion("k", { model: "z-ai/glm-5.3-flash", messages: [] } as never, 5_000, 100),
      (e: Error) => e.name === "TimeoutError",
    );
    assert.ok(n < 50, `stopped after ${n} tries`);
  } finally { globalThis.fetch = original; resetZaiCodingForTests(); }
});

// #1595: content-filter host-exclusion retry loop in callTagAssetModel.
async function runFilterLoop(hosts: Array<string | null>, provider?: Record<string, unknown>) {
  const { callTagAssetModel } = await import("./handlers/ai-tagging-shared.js");
  resetZaiCodingForTests();
  setZaiCodingForTests(null, 0); // subscription off: these tests cover the OpenRouter route (#1955)
  const original = globalThis.fetch;
  const ignores: unknown[] = [];
  let i = 0;
  const tag = (name: string) => ({ tag: name, category: "color", confidence: 0.9, evidence: ["seen"] });
  const good = { ai_description: "d", scene_description: "s", content_type: "other", asset_tags: [tag("red"), tag("blue"), tag("green"), tag("yellow")] };
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("/models")) return new Response(JSON.stringify({ data: [{ id: "z-ai/glm-5.3-flash", architecture: { input_modalities: ["text", "image"] }, supported_parameters: ["response_format"] }] }), { status: 200 });
    if (!url.includes("/chat/completions")) return new Response("{}", { status: 404 });
    ignores.push((JSON.parse(String(init?.body)).provider ?? {}).ignore);
    const host = i < hosts.length ? hosts[i] : undefined;
    i++;
    if (host === undefined) return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(good) } }] }), { status: 200 });
    const error: Record<string, unknown> = { code: 400, message: "content_filter: unsafe or sensitive content" };
    if (host) error.metadata = { provider_name: host, raw: "refused" };
    return new Response(JSON.stringify({ error }), { status: 400 });
  };
  try {
    const result = await callTagAssetModel("or-key", "z-ai/glm-5.3-flash", [{ role: "user", content: "hi" }], 5000, 4000, provider as never)
      .then(r => ({ ok: true as const, r }), (e: unknown) => ({ ok: false as const, e }));
    return { result, ignores, calls: i };
  } finally { globalThis.fetch = original; resetZaiCodingForTests(); }
}

test("content-filter refusal retries on another host, excluding the refuser (error.metadata.provider_name)", async () => {
  const { result, ignores } = await runFilterLoop(["HostA"]);
  assert.equal(result.ok, true, `${JSON.stringify(ignores)} ${result.ok ? "" : String((result.e as Error)?.message ?? result.e)}`);
  assert.deepEqual(ignores.at(-1), ["HostA"]);
});

test("refused hosts accumulate alongside caller provider.ignore", async () => {
  const { result, ignores } = await runFilterLoop(["HostA", "HostB"], { ignore: ["Caller"] });
  assert.equal(result.ok, true);
  assert.deepEqual(ignores.at(-1), ["Caller", "HostA", "HostB"]);
});

test("content-filter loop stops on a repeated host", async () => {
  const { result, calls } = await runFilterLoop(["HostA", "HostA"]);
  assert.equal(result.ok, false);
  assert.equal(calls, 2, "one exclusion retry, then stop");
});

test("content-filter loop stops when the refusing host is unknown", async () => {
  const { result, ignores } = await runFilterLoop([null]);
  assert.equal(result.ok, false);
  assert.ok(ignores.every(x => x === undefined), "no host-exclusion retry was sent");
});

test("content-filter loop never retries under a hard provider pin", async () => {
  const { result, ignores, calls } = await runFilterLoop(["HostA"], { only: ["HostA"], allow_fallbacks: false });
  assert.equal(result.ok, false);
  assert.equal(calls, 1);
  assert.ok(ignores.every(x => x === undefined));
});

test("content-filter loop stops after MAX_CONTENT_FILTER_HOSTS (8) refused hosts", async () => {
  const hosts = Array.from({ length: 12 }, (_, k) => `Host${k}`);
  const { result, ignores } = await runFilterLoop(hosts);
  assert.equal(result.ok, false);
  assert.equal((ignores.at(-1) as string[]).length, 8);
  assert.ok(!ignores.some(x => Array.isArray(x) && x.includes("Host8")));
});

// #1538 / #1576: subscription-only calls are bounded and fail fast on permanent conditions.
test("subscription-only call fails at once with no key or zero concurrency", async () => {
  const { zaiCodingOnlyCompletion } = await import("./zai-coding.js");
  const req = { model: "z-ai/glm-5.3-flash", messages: [] } as never;
  for (const [key, cap] of [["", 4], ["k", 0]] as const) {
    resetZaiCodingForTests();
    setZaiCodingForTests(key, cap);
    const s = stub(200, {});
    const started = Date.now();
    try {
      await assert.rejects(zaiCodingOnlyCompletion(req, 5_000, 60_000), /not configured|disabled/);
      assert.ok(Date.now() - started < 1_000, "no slot wait");
      assert.equal(s.sent.length, 0);
    } finally { s.restore(); resetZaiCodingForTests(); }
  }
});

test("subscription-only call stops at its overall wait budget, not 6 x the slot wait", async () => {
  const { zaiCodingOnlyCompletion } = await import("./zai-coding.js");
  resetZaiCodingForTests();
  setZaiCodingForTests("k", 4);
  const s = stub(429, { error: { code: "1302" } });
  const started = Date.now();
  try {
    await assert.rejects(zaiCodingOnlyCompletion({ model: "z-ai/glm-5.3-flash", messages: [] } as never, 5_000, 300), /429/);
    assert.ok(Date.now() - started < 3_000, `took ${Date.now() - started} ms`);
    assert.equal(s.sent.length, 1, "busy cooldown outlasts the budget, so no second try");
  } finally { s.restore(); resetZaiCodingForTests(); }
});

test("retired ZAI_CODING_ONLY flag is ignored even with whitespace", async () => {
  const { zaiCodingOnly } = await import("./zai-coding.js");
  resetZaiCodingForTests();
  const prev = process.env.ZAI_CODING_ONLY;
  process.env.ZAI_CODING_ONLY = " on ";
  try { assert.equal(await zaiCodingOnly(), false); }
  finally { if (prev === undefined) delete process.env.ZAI_CODING_ONLY; else process.env.ZAI_CODING_ONLY = prev; resetZaiCodingForTests(); }
});
