/** Regression tests for review findings #1974, #1863, #1535, #1504, #1463, #1447 and #1322. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { runOnRoute, setModelRoutesForTests, type CentralRouteRow } from "./ai-endpoint-route.js";
import { buildAnthropicDirectParams } from "./anthropic-direct.js";
import { BatchSchemaValidationError, RepairNotAuthorizedError, sameModelRepairCompletion, structuredBatchResult } from "./batch-result-repair.js";
import { PreSubmissionError } from "./batch-submission-error.js";
import { applyBatchTagResult, shouldUseBackupModel } from "./handlers/ai-tagging.js";
import { createStoredMetaResponse } from "./meta-model-api.js";
import type { ModelCapabilities } from "./model-capabilities.js";
import { setModelPoolForTests } from "./model-pool.js";
import { setOpenAiRoutingLoaderForTests } from "./openai-route.js";
import { centralRouteKey, chatCompletion, toStraitlyRequest } from "./openrouter.js";
import { resetDirectProviderApiKeyCacheForTests, resolveDirectProviderApiKey, setStraitlyApiKeyForTests, setStraitlyRoutingForTests } from "./provider-api-key.js";
import { pendingProviderHealthForTests, recordProviderAttempt, resetProviderHealthForTests } from "./provider-health.js";
import { centralKeyErrorMessage, setSharedPopdamKeysForTests } from "./shared-ai-config.js";
import { executeStructuredOutput, failedEndpoints, runJsonRepair, type OutputAttempt } from "./structured-output.js";
import { resetZaiCodingForTests, setZaiCodingForTests, zaiCodingAcquireKey, zaiCodingBusyAwareCompletion, zaiCodingChatCompletion } from "./zai-coding.js";

const originalFetch = globalThis.fetch;
type Call = { url: string; model?: string; auth: string | null };
let calls: Call[] = [];

/** Records provider calls; registry and catalog reads get an empty answer. */
function serve(answer: (call: Call) => Response | Promise<Response>): void {
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) as { model?: string } : {};
    const call = { url, model: body.model, auth: new Headers(init?.headers).get("authorization") };
    if (/chat\/completions|\/messages/.test(url)) calls.push(call);
    return answer(call);
  };
}
const content = (value: string) => Response.json({ choices: [{ message: { content: value } }] });
const badTool = () => Response.json({ choices: [{ message: { tool_calls: [{ function: { name: "answer", arguments: "{oops" } }] } }] });

beforeEach(() => {
  calls = [];
  setSharedPopdamKeysForTests({ openai: "oa", openrouter: "or", straitly: "st", anthropic: "an" });
  setOpenAiRoutingLoaderForTests(async () => ({ route: "direct", apiKey: "oa" }));
  setModelRoutesForTests([]);
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  setSharedPopdamKeysForTests(null);
  setOpenAiRoutingLoaderForTests(null);
  setModelRoutesForTests(null);
  setModelPoolForTests(null);
  setStraitlyRoutingForTests(null);
  setStraitlyApiKeyForTests(null);
  resetZaiCodingForTests();
  resetProviderHealthForTests();
  resetDirectProviderApiKeyCacheForTests();
});

const row = (model_id: string, provider_endpoint: string, fallback_endpoint: string | null = null): CentralRouteRow => ({ model_id, provider_endpoint, fallback_endpoint });

test("#1974: Anthropic direct gets dashed model ids; Straitly keeps the dotted id", () => {
  const request = { model: "anthropic/claude-haiku-4.5", messages: [] };
  assert.equal(buildAnthropicDirectParams(request).model, "claude-haiku-4-5");
  assert.equal(buildAnthropicDirectParams(request, "straitly").model, "claude-haiku-4.5");
});

test("#1974: Straitly gets a bare OpenAI model name, other vendors keep their prefix", () => {
  assert.equal(toStraitlyRequest({ model: "openai-direct/gpt-6-sol", messages: [] }).model, "gpt-6-sol");
  assert.equal(toStraitlyRequest({ model: "z-ai/glm-5.3-flash", messages: [] }).model, "z-ai/glm-5.3-flash");
});

test("#1974: a central OpenRouter choice is honoured with OpenRouter's key and model name", async () => {
  setModelRoutesForTests([row("gpt-6-luna", "openrouter")]);
  serve(() => content("ok"));
  await chatCompletion("", { model: "openai-direct/gpt-6-luna", messages: [] });
  assert.deepEqual(calls, [{ url: "https://openrouter.ai/api/v1/chat/completions", model: "openai/gpt-6-luna", auth: "Bearer or" }]);
  assert.deepEqual(await centralRouteKey("openai/gpt-6-luna"), { provider: "openrouter", apiKey: "or" });
});

test("#1974: a central row wins over the older OpenAI switch; without one the switch still works", async () => {
  setOpenAiRoutingLoaderForTests(async () => ({ route: "openrouter", apiKey: "oa" }));
  assert.equal(await centralRouteKey("openai/gpt-6-sol"), null);
  setModelRoutesForTests([row("gpt-6-sol", "openai-direct")]);
  serve(() => content("ok"));
  await chatCompletion("or", { model: "openai/gpt-6-sol", messages: [] });
  assert.equal(calls[0].url, "https://api.openai.com/v1/chat/completions");
});

test("#1974: a direct route needs only the direct key; hard pins stay on OpenRouter", async () => {
  setSharedPopdamKeysForTests({ anthropic: "an" });
  assert.deepEqual(await centralRouteKey("anthropic-direct/claude-haiku-5-5"), { provider: "anthropic", apiKey: "an" });
  const sonnet = "anthropic/claude-sonnet-5.6";
  const pin = { only: ["amazon-bedrock"], allow_fallbacks: false };
  assert.equal(await centralRouteKey(sonnet), null, "no central row: OpenRouter");
  setModelRoutesForTests([row("claude-sonnet-5.6", "anthropic-direct")]);
  assert.deepEqual(await centralRouteKey(sonnet), { provider: "anthropic", apiKey: "an" });
  assert.equal(await centralRouteKey(sonnet, pin), null, "a pinned call needs the OpenRouter key");
  serve(() => content("ok"));
  await chatCompletion("or", { model: "anthropic/claude-sonnet-5.6", messages: [], provider: pin });
  assert.equal(calls[0].url, "https://openrouter.ai/api/v1/chat/completions");
});

test("#1974: OpenRouter running out of credit moves to the central fallback", async () => {
  setModelRoutesForTests([row("gpt-6-luna", "openrouter", "straitly-direct")]);
  const seen: string[] = [];
  await runOnRoute("openai/gpt-6-luna", async (endpoint) => {
    seen.push(endpoint);
    if (endpoint === "openrouter") throw Object.assign(new Error("Payment required"), { status: 402 });
  });
  assert.deepEqual(seen, ["openrouter", "straitly"]);
});

test("#1971: the message names the recovery step for the reported reason", () => {
  assert.match(centralKeyErrorMessage("zai", "missing"), /Save it in the POP Admin Portal/);
  assert.match(centralKeyErrorMessage("zai", "unseal_failed"), /Set the worker's AI_KEY_ENCRYPTION_SECRET/);
  assert.match(centralKeyErrorMessage("zai", "rpc_failed"), /database connection/);
});

const glm = "z-ai/glm-5.3-flash";

test("#1863: an unticked GLM model never reaches the subscription", async () => {
  setModelPoolForTests({ openrouter: [] });
  setZaiCodingForTests("k", 4);
  serve(() => content("{}"));
  await assert.rejects(zaiCodingBusyAwareCompletion("k", { model: glm, messages: [] }), /MODEL_NOT_IN_POOL/);
  assert.deepEqual(calls, []);
});

test("#1863: a refused stored Meta create is a permanent pre-submission failure", async () => {
  setModelPoolForTests({ "meta-direct": [] });
  await assert.rejects(createStoredMetaResponse("k", { model: "meta-direct/muse-ember-1.1", messages: [] }),
    (error: unknown) => error instanceof PreSubmissionError && error.permanent === true && /MODEL_NOT_IN_POOL/.test(error.message));
});

test("#1863: a batch answer whose repair model is unticked stays recoverable", async () => {
  setModelPoolForTests({ openrouter: [`${glm}:batch`] });
  await assert.rejects(structuredBatchResult({
    apiKey: "or", model: `${glm}:batch`, result: { content: "not json" }, toolName: "answer", schema: { type: "object" }, validate: (v) => v,
  }), (error: unknown) => error instanceof RepairNotAuthorizedError && /MODEL_NOT_IN_POOL/.test(error.message));
});

test("#1322: repairing an OpenRouter batch stays on OpenRouter while Straitly routing is on", async () => {
  setStraitlyRoutingForTests("on");
  serve(() => content('{"ok":1}'));
  for (const model of [`${glm}:batch`, "openai/gpt-6-luna:batch"]) {
    const repair = sameModelRepairCompletion(model);
    await repair.completion("or", { model: repair.model, messages: [] });
  }
  assert.deepEqual(calls.map((c) => c.url), Array(2).fill("https://openrouter.ai/api/v1/chat/completions"));
});

test("#1322: a Straitly failure is reported as Straitly", async () => {
  setStraitlyRoutingForTests("on");
  serve(() => new Response("no such model", { status: 404 }));
  await assert.rejects(chatCompletion("or", { model: "qwen/test", messages: [] }), /^OpenRouterError: Straitly 404: no such model/);
});

test("#1535: a burst of waiters never exceeds the concurrency cap", async () => {
  setZaiCodingForTests("k", 2);
  let live = 0, peak = 0;
  serve(async () => {
    peak = Math.max(peak, ++live);
    await new Promise((r) => setTimeout(r, 20));
    live--;
    return content("{}");
  });
  const request = { model: glm, messages: [] };
  const keys = await Promise.all(Array.from({ length: 6 }, () => zaiCodingAcquireKey(glm)));
  assert.deepEqual(keys, Array(6).fill("k"));
  await Promise.all(keys.map((key) => zaiCodingBusyAwareCompletion(key!, request)));
  assert.equal(calls.length, 6);
  assert.equal(peak, 2);
});

test("#1535: a numeric concurrency setting is read, including 0", async () => {
  for (const [value, expected] of [[0, "0"], [4, "4"]] as const) {
    resetDirectProviderApiKeyCacheForTests();
    const { unwrapConfigText } = await import("./provider-api-key.js");
    assert.equal(await resolveDirectProviderApiKey("ZAI_CODING_CONCURRENCY", "", async () => ({ found: true, value: unwrapConfigText(value) })), expected);
    assert.equal(unwrapConfigText({ value }), expected);
  }
});

test("#1535: routing suffixes are not sent to the subscription", async () => {
  setZaiCodingForTests("k", 4);
  serve(() => content("{}"));
  await zaiCodingChatCompletion("k", { model: `${glm}:nitro`, messages: [] });
  assert.equal(calls[0].model, "glm-5.3-flash");
});

test("#1535: subscription successes and failures share one health row", () => {
  recordProviderAttempt(glm, { status: "success", providerInfo: { provider: "zai-coding" } });
  recordProviderAttempt(glm, { status: "failed", error: "down", endpoint: "zai-coding" });
  recordProviderAttempt("m", { status: "success", providerInfo: { provider: "anthropic", endpoint: "direct" } });
  const [bucket] = Object.values(pendingProviderHealthForTests());
  assert.deepEqual(bucket, { [`${glm}|zai-coding|zai-coding`]: { ok: 1, transport: 1 }, "m|anthropic|anthropic": { ok: 1 } });
});

const caps = (prefer: ModelCapabilities["prefer"]): ModelCapabilities => ({
  modelId: "qwen/test", imageInput: true, tools: prefer.includes("tool_auto"), toolChoice: true, toolChoiceModes: ["auto"],
  structuredOutputs: prefer.includes("json_schema"), jsonObject: false, prefer, source: "override", fetchedAt: "",
});
const structured = (prefer: ModelCapabilities["prefer"]) => executeStructuredOutput({
  apiKey: "or", model: "qwen/test", messages: [], schemaName: "answer", schema: { type: "object" }, capabilities: caps(prefer),
  validate: (v) => { if (v.ok !== 1) throw new Error("bad"); return v; },
});

for (const [name, prefer, bad] of [
  ["unreadable JSON", ["json_schema"], () => content("not json")],
  ["an invalid answer", ["json_schema"], () => content('{"ok":2}')],
  ["malformed tool JSON", ["tool_auto"], badTool],
] as const) {
  test(`#1504: ${name} from Straitly is retried on OpenRouter`, async () => {
    setStraitlyRoutingForTests("on");
    serve((call) => call.url.includes("straitly")
      ? bad()
      : prefer[0] === "tool_auto"
        ? Response.json({ choices: [{ message: { tool_calls: [{ function: { name: "answer", arguments: '{"ok":1}' } }] } }] })
        : content('{"ok":1}'));
    const result = await structured([...prefer]);
    assert.deepEqual(result.value, { ok: 1 });
    assert.deepEqual(calls.map((c) => new URL(c.url).host), ["api.straitly.ai", "openrouter.ai"]);
  });
}

test("#1463: malformed tool JSON on two endpoints is not two endpoint failures", async () => {
  setStraitlyRoutingForTests("on");
  serve(badTool);
  await assert.rejects(structured(["tool_auto"]), (error: unknown) => {
    const attempts = (error as { attempts: OutputAttempt[] }).attempts;
    assert.ok(attempts.length >= 2);
    assert.deepEqual(failedEndpoints(attempts), []);
    return true;
  });
});

test("#1463: an outage during repair counts as an endpoint failure", async () => {
  const result = await runJsonRepair({
    apiKey: "k", model: "m", messages: [], repairSource: "bad", validate: (v) => v, isTerminalError: () => false,
    completion: async () => { throw Object.assign(new Error("down"), { status: 503, endpoint: "openrouter" }); },
  });
  assert.deepEqual(failedEndpoints([result.attempt]), ["openrouter"]);
});

test("#1447: a file whose tags are all cleaned away is refused, and the backup may try", async () => {
  const junk = ["legal line", "barcode", "prop 65", "pantone"].map((tag) => ({ tag, category: "color", confidence: 0.9, evidence: ["seen"] }));
  const writes: string[] = [];
  const query = (table: string): unknown => new Proxy(function () {}, {
    get: (_t, prop) => {
      if (prop === "then") {
        const data = table === "assets" ? { id: "a", filename: "x.psd", file_type: "psd" } : [];
        return (resolve: (v: unknown) => void) => resolve({ data, error: null });
      }
      return () => {
        if (["insert", "update", "upsert", "delete"].includes(String(prop))) writes.push(table);
        return query(table);
      };
    },
  });
  const client = { from: query, rpc: () => query("rpc"), schema: () => client } as never;
  await assert.rejects(applyBatchTagResult("a", {
    asset_tags: junk, ai_description: "d", scene_description: "s", content_type: "other", character_ids: [],
  }, "m", client), (error: unknown) => error instanceof BatchSchemaValidationError
    && /finished tag data/.test(error.message) && shouldUseBackupModel(error.message, []) === "too_few_tags");
  assert.deepEqual(writes, []);
});
