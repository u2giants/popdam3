import { setModelRoutesForTests } from "./ai-endpoint-route.js";
setModelRoutesForTests([]);
import test from "node:test";
import assert from "node:assert/strict";
import { classifyOpenRouterError, flushOpenRouterCallLog, recordOpenRouterCall, recordOpenRouterSchema, withOpenRouterTask } from "./openrouter-call-log.js";
import { OpenRouterError, chatCompletion } from "./openrouter.js";
import { logger } from "./logger.js";
import { setOpenAiRoutingLoaderForTests } from "./openai-route.js";
import { setStraitlyApiKeyForTests } from "./provider-api-key.js";

test("openrouter-call tally aggregates by task, model and host with latency percentiles", () => {
  const t = Date.now() + 10 * 60_000;
  flushOpenRouterCallLog(t - 30_000, true);
  for (const ms of [100, 200, 300, 400]) recordOpenRouterCall({ task: "tag_asset", model: "m", host: "HostA", ok: true, latencyMs: ms }, t - 1);
  recordOpenRouterCall({ task: "tag_asset", model: "m", host: null, ok: false, latencyMs: 50, httpStatus: 429, errorClass: "http_429" }, t - 1);
  recordOpenRouterSchema({ task: "tag_asset", model: "m", host: "HostA", ok: false }, t - 1);
  const calls = flushOpenRouterCallLog(t, true)!;
  const a = calls.find((c) => c.host === "HostA")!;
  assert.equal(a.ok, 4); assert.equal(a.schema_failed, 1); assert.equal(a.p50_latency_ms, 200); assert.equal(a.p95_latency_ms, 400);
  assert.deepEqual(a.error_class, {});
  assert.deepEqual(a.schema_error_class, { schema_invalid: 1 });
  const u = calls.find((c) => c.host === "unknown")!;
  assert.equal(u.failed, 1); assert.deepEqual(u.error_class, { http_429: 1 }); assert.deepEqual(u.http_status, { "429": 1 });
});

test("classifies errors", () => {
  assert.equal(classifyOpenRouterError(new OpenRouterError(503, "x")), "http_5xx");
  assert.equal(classifyOpenRouterError(Object.assign(new Error("t"), { name: "TimeoutError" })), "timeout");
  assert.equal(classifyOpenRouterError(new Error("Malformed tool call JSON: x")), "invalid_json");
  assert.equal(classifyOpenRouterError(new Error("OpenRouter returned no choices")), "empty");
  assert.equal(classifyOpenRouterError(new TypeError("fetch failed")), "network");
  assert.equal(classifyOpenRouterError(new SyntaxError("Invalid response")), "invalid_json");
  assert.equal(classifyOpenRouterError(new Error("JSON mode was not configured")), "other");
});

test("flushes the final call during idle time and reports the measured window", (t) => {
  flushOpenRouterCallLog(Date.now(), true);
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date("2026-11-30T20:00:00Z") });
  const write = t.mock.method(logger, "info", () => {});
  recordOpenRouterCall({ task: "tag", model: "m", host: "openrouter", ok: true, latencyMs: 5 });
  t.mock.timers.tick(59_999);
  assert.equal(flushOpenRouterCallLog(), null);
  assert.equal(write.mock.callCount(), 0);
  t.mock.timers.tick(1);
  assert.equal(write.mock.callCount(), 1);
  assert.equal(write.mock.calls[0].arguments[1]?.window_s, 60);
  assert.equal(write.mock.calls[0].arguments[1]?.window_start, "2026-11-30T20:00:00.000Z");
  assert.equal(write.mock.calls[0].arguments[1]?.window_end, "2026-11-30T20:01:00.000Z");

  recordOpenRouterCall({ task: "tag", model: "m", ok: true, latencyMs: 5 });
  flushOpenRouterCallLog(Date.now() + 75_000);
  assert.equal(write.mock.calls[1].arguments[1]?.window_s, 75);
});

test("chat outcomes attribute direct endpoints, preserve HTTP response status, and report recovered rate limits", async (t) => {
  flushOpenRouterCallLog(Date.now(), true);
  const routes: string[] = [];
  const responses = [
    new Response("rate limited", { status: 429, headers: { "retry-after": "1" } }),
    Response.json({ choices: [{ message: { content: [{ type: "text", text: "hello" }] } }] }),
    new Response("invalid request", { status: 400 }),
    Response.json({ choices: [] }),
    Response.json({ choices: [{ message: { content: "   " } }] }),
  ];
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  t.mock.method(globalThis, "fetch", async (url: string) => {
    routes.push(url);
    const response = responses.shift();
    assert.ok(response, "unexpected request");
    return response;
  });
  setOpenAiRoutingLoaderForTests(async () => ({ route: "direct", apiKey: "test" }));
  setStraitlyApiKeyForTests("test");
  t.after(() => {
    setOpenAiRoutingLoaderForTests(null);
    setStraitlyApiKeyForTests(null);
  });
  const call = (model: string) => withOpenRouterTask("tag", () => chatCompletion("test", { model, messages: [] }));
  const openAiCall = call("openai/gpt-6-sol");
  await new Promise<void>((resolve) => setImmediate(resolve));
  t.mock.timers.tick(1_000);
  assert.ok(Array.isArray((await openAiCall).content));
  const model = "deepseek/deepseek-v4.1-flash-1017";
  await assert.rejects(call(model), /400/);
  await assert.rejects(call(model), /no choices/);
  await call(model);

  assert.deepEqual(routes.map((url) => new URL(url).hostname), [
    "api.openai.com", "api.openai.com", "api.straitly.ai", "api.straitly.ai", "api.straitly.ai",
  ]);
  const calls = flushOpenRouterCallLog(Date.now(), true)!;
  const openai = calls.find((entry) => entry.host === "openai-direct")!;
  assert.equal(openai.task, "tag");
  assert.equal(openai.ok, 1);
  assert.equal(openai.p95_latency_ms, 0);
  assert.deepEqual(openai.retry_error_class, { http_429: 1 });
  const straitly = calls.find((entry) => entry.host === "straitly")!;
  assert.equal(straitly.failed, 3);
  assert.deepEqual(straitly.http_status, { "200": 2, "400": 1 });
  assert.deepEqual(straitly.error_class, { http_4xx: 1, empty: 2 });
});
