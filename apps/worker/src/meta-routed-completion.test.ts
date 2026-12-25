import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { REASONING_TOKEN_RESERVE } from "./meta-model-api.js";
import { answeringModel, isTerminalMetaRouteError, metaRoutedCompletion, resetMetaRefusalForTests } from "./meta-refusal.js";
import { setModelPoolForTests } from "./model-pool.js";
import { isStraitlyModel, OpenRouterError } from "./openrouter.js";
import { setProviderRegistryForTests } from "./provider-registry.js";
import { setSharedPopdamKeysForTests } from "./shared-ai-config.js";

const MODEL = "meta-direct/muse-ember-1.1";
const TWIN = "meta/muse-ember-1.1";
const request = { model: MODEL, messages: [{ role: "user" as const, content: "Sort this item" }], max_tokens: 200 };

const realFetch = globalThis.fetch;
type Call = { url: string; key: string; body: Record<string, unknown> };
let calls: Call[] = [];

/** `meta` answers by key: an HTTP status to refuse with, or nothing for a normal answer. */
function stub(meta: Record<string, { status: number; body?: string }>, openRouter = 200): void {
  globalThis.fetch = (async (input: unknown, init?: { headers?: Record<string, string>; body?: string }) => {
    const url = String(input);
    const key = String(init?.headers?.Authorization ?? "").replace("Bearer ", "");
    calls.push({ url, key, body: JSON.parse(init?.body ?? "{}") });
    if (url.startsWith("https://api.meta.ai/")) {
      const refusal = meta[key];
      if (refusal) return new Response(refusal.body ?? '{"error":{"code":"billing_not_configured"}}', { status: refusal.status });
      return Response.json({ id: "m", model: "muse-ember-1.1", status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "meta" }] }] });
    }
    if (openRouter !== 200) return new Response('{"error":{"message":"no host"}}', { status: openRouter });
    return Response.json({ id: "o", model: TWIN, provider: "Google", choices: [{ message: { content: "openrouter" }, finish_reason: "stop" }] });
  }) as typeof fetch;
}
// The lookup of which host answered (/generation) is not a model call.
const route = () => calls.filter(c => !c.url.includes("/generation")).map(c => c.url.startsWith("https://api.meta.ai/") ? c.key : new URL(c.url).host);

beforeEach(() => {
  calls = [];
  resetMetaRefusalForTests();
  setProviderRegistryForTests({});
  setSharedPopdamKeysForTests({ meta: "first", "meta-backup": "second", openrouter: "router" });
  setModelPoolForTests({ openrouter: [TWIN], "meta-direct": [MODEL] });
});
afterEach(() => {
  globalThis.fetch = realFetch;
  setProviderRegistryForTests(null);
  setSharedPopdamKeysForTests(null);
  setModelPoolForTests(null);
});

test("Meta answers: nothing else is called and the assigned model is recorded", async () => {
  stub({});
  const result = await metaRoutedCompletion("", request);
  assert.equal(result.content, "meta");
  assert.deepEqual(route(), ["first"]);
  assert.equal(answeringModel(MODEL, result.providerInfo), MODEL);
});

test("each account refusal moves on: first key, second key, then OpenRouter on hosts that keep no text", async () => {
  for (const status of [401, 402, 403, 429]) {
    calls = [];
    resetMetaRefusalForTests();
    stub({ first: { status }, second: { status } });
    const result = await metaRoutedCompletion("", request);
    assert.equal(result.content, "openrouter");
    assert.deepEqual(route(), ["first", "second", "openrouter.ai"]);
    const sent = calls[2];
    assert.equal(sent.key, "router");
    assert.equal(sent.body.model, TWIN);
    const provider = sent.body.provider as Record<string, unknown>;
    assert.equal(provider.zdr, true);
    assert.equal(provider.data_collection, "deny");
    assert.equal(sent.body.max_tokens, 200 + REASONING_TOKEN_RESERVE);
    assert.equal(answeringModel(MODEL, result.providerInfo), TWIN);
  }
});

test("a refused key is not asked again at once", async () => {
  stub({ first: { status: 402 }, second: { status: 402 } });
  await metaRoutedCompletion("", request);
  calls = [];
  await metaRoutedCompletion("", request);
  assert.deepEqual(route(), ["openrouter.ai"]);
});

test("a refused request, not a refused account, goes nowhere else", async () => {
  stub({ first: { status: 403, body: '{"error":{"code":"content_policy_violation"}}' } });
  await assert.rejects(metaRoutedCompletion("", request), /content_policy/);
  assert.deepEqual(route(), ["first"]);
});

test("without approval for OpenRouter the refusal is reported, so the caller's backup takes over", async () => {
  setModelPoolForTests({ "meta-direct": [MODEL] });
  stub({ first: { status: 402 }, second: { status: 402 } });
  await assert.rejects(metaRoutedCompletion("", request), error => isTerminalMetaRouteError(error));
  assert.deepEqual(route(), ["first", "second"]);
});

test("OpenRouter refusing the account ends the route and never goes to Straitly", async () => {
  stub({ first: { status: 402 }, second: { status: 402 } }, 403);
  await assert.rejects(metaRoutedCompletion("", request), error => error instanceof OpenRouterError && isTerminalMetaRouteError(error));
  assert.deepEqual(route(), ["first", "second", "openrouter.ai"]);
  assert.equal(isStraitlyModel(TWIN), false);
  assert.equal(isStraitlyModel("meta-llama/llama-4"), true);
});
