import { OpenRouterError } from "./openrouter.js";
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { addCount, annotateRegistryWithHealth14d, classifyAttempt, healthKey, hourOf, mergeBuckets, recordProviderAttempt, summarizeProviderHealth14d, pendingProviderHealthForTests, resetProviderHealthForTests, RETAIN_HOURS } from "./provider-health.js";

describe("provider health", () => {
  beforeEach(() => resetProviderHealthForTests());
  it("classifies attempts", () => {
    assert.equal(classifyAttempt({ status: "success" }), "ok");
    assert.equal(classifyAttempt({ status: "failed", validation: "failed" }), "invalid");
    assert.equal(classifyAttempt({ status: "failed", parse: "failed" }), "parse");
    assert.equal(classifyAttempt({ status: "failed", error: "The operation was aborted due to timeout" }), "timeout");
    assert.equal(classifyAttempt({ status: "failed", error: "OpenRouter 503" }), "transport");
  });
  it("records endpoint and upstream provider", () => {
    const now = new Date("2026-11-27T20:10:00Z");
    recordProviderAttempt("z-ai/glm-5.3-flash", { status: "success", providerInfo: { provider: "straitly" } }, now);
    recordProviderAttempt("z-ai/glm-5.3-flash", { status: "failed", validation: "failed", providerInfo: { provider: "DeepInfra" } }, now);
    recordProviderAttempt("z-ai/glm-5.3-flash", { status: "failed", endpoint: "straitly", error: "timeout" }, now);
    const b = pendingProviderHealthForTests()["2026-11-27T20"];
    assert.deepEqual(b["z-ai/glm-5.3-flash|straitly|straitly"], { ok: 1 });
    assert.deepEqual(b["z-ai/glm-5.3-flash|openrouter|DeepInfra"], { invalid: 1 });
    assert.deepEqual(b["z-ai/glm-5.3-flash|straitly|unknown"], { timeout: 1 });
  });
  it("merges and drops hours past retention", () => {
    const now = new Date("2026-11-27T20:00:00Z");
    const old = hourOf(new Date(now.getTime() - (RETAIN_HOURS + 2) * 3_600_000));
    const base: Record<string, Record<string, Record<string, number>>> = {}; addCount(base, old, healthKey("m", "e", "p"), "ok"); addCount(base, "2026-11-27T19", "k", "ok", 2);
    const add: Record<string, Record<string, Record<string, number>>> = {}; addCount(add, "2026-11-27T19", "k", "ok", 3);
    const out = mergeBuckets(base, add, now);
    assert.equal(out[old], undefined);
    assert.equal(out["2026-11-27T19"].k.ok, 5);
  });
  it("annotates registry rows with 14-day OpenRouter failure counts", () => {
    const now = new Date("2026-11-29T20:00:00Z");
    const buckets: Record<string, Record<string, Record<string, number>>> = {};
    addCount(buckets, "2026-11-29T18", healthKey("z-ai/glm-5.3-flash", "openrouter", "Wafer"), "ok", 9);
    addCount(buckets, "2026-11-29T19", healthKey("z-ai/glm-5.3-flash", "openrouter", "Wafer"), "invalid", 1);
    addCount(buckets, "2026-11-29T19", healthKey("z-ai/glm-5.3-flash", "openrouter", "Pareto Inference"), "invalid", 3);
    const summary = summarizeProviderHealth14d(buckets, "z-ai/glm-5.3-flash", now);
    assert.equal(summary.length, 2);
    const annotated = annotateRegistryWithHealth14d(
      [
        { model_id: "z-ai/glm-5.3-flash", provider_slug: "wafer/us" },
        { model_id: "z-ai/glm-5.3-flash", provider_slug: "pareto-inference/nvfp4" },
      ],
      buckets,
      now,
    );
    assert.equal(annotated[0].health_14d.calls, 10);
    assert.equal(annotated[0].health_14d.failures, 1);
    assert.equal(annotated[0].health_14d.failure_rate, 0.1);
    assert.equal(annotated[1].health_14d.calls, 3);
    assert.equal(annotated[1].health_14d.failures, 3);
  });
});

import { executeStructuredOutput } from "./structured-output.js";
describe("invalid answers keep their host", () => {
  beforeEach(() => resetProviderHealthForTests());
  it("records the serving host on a validation failure", async () => {
    const caps = { modelId: "m", imageInput: true, tools: false, toolChoice: false, toolChoiceModes: [], structuredOutputs: true, jsonObject: false, prefer: ["json_schema"], source: "override", fetchedAt: "" } as never;
    await executeStructuredOutput({ apiKey: "k", model: "m", messages: [], schemaName: "s", schema: { type: "object" }, capabilities: caps, timeoutMs: 1000,
      completion: async () => ({ content: "{\"a\":1}", providerInfo: { provider: "Wafer" } }) as never,
      isTerminalError: () => true,
      validate: () => { throw new Error("bad"); } } as never).catch(() => undefined);
    const hour = Object.values(pendingProviderHealthForTests())[0];
    assert.ok(hour["m|openrouter|Wafer"]?.invalid);
  });
});

describe("bad answer with no host retries on the other provider", () => {
  it("adds straitly to ignore and retries once", async () => {
    const caps = { modelId: "m", imageInput: true, tools: false, toolChoice: false, toolChoiceModes: [], structuredOutputs: true, jsonObject: false, prefer: ["json_schema"], source: "override", fetchedAt: "" } as never;
    const seen: unknown[] = [];
    let n = 0;
    const out = await executeStructuredOutput({ apiKey: "k", model: "m", messages: [], schemaName: "s", schema: { type: "object" }, capabilities: caps, timeoutMs: 1000,
      completion: async (_k: string, req: { provider?: { ignore?: string[] } }) => { seen.push(req.provider?.ignore ?? []); return { content: JSON.stringify({ ok: ++n }) }; },
      validate: (v: { ok: number }) => { if (v.ok === 1) throw new Error("bad"); return v; }, otherProviderRetry: true } as never);
    assert.deepEqual(seen, [[], ["straitly"]]);
    assert.equal((out.value as { ok: number }).ok, 2);
  });
});

describe("openRouterFirst", () => {
  const caps = { modelId: "m", imageInput: true, tools: false, toolChoice: false, toolChoiceModes: [], structuredOutputs: true, jsonObject: false, prefer: ["json_schema"], source: "override", fetchedAt: "" } as never;
  it("starts on OpenRouter and falls back to Straitly once on an endpoint error", async () => {
    const seen: unknown[] = [];
    const out = await executeStructuredOutput({ apiKey: "k", model: "z-ai/glm", messages: [], schemaName: "s", schema: { type: "object" }, capabilities: caps, timeoutMs: 1000, openRouterFirst: true,
      isTerminalError: () => true, zaiFirst: false,
      completion: async (_k: string, req: { provider?: { ignore?: string[] } }) => { seen.push([...(req.provider?.ignore ?? [])]); if (seen.length === 1) throw Object.assign(new OpenRouterError(503, "upstream down"), { endpoint: "openrouter" }); return { content: "{\"ok\":1}" }; },
      validate: (v: unknown) => v } as never);
    assert.deepEqual(seen, [["straitly"], []]);
    assert.ok(out.value);
  });
});
