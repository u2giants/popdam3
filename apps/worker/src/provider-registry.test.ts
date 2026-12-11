import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  applyMaxTokensCap,
  batchRepairProvider,
  buildSafeObservationDetail,
  classifyObservationOutcome,
  ensureBase64ImageMessages,
  extractProviderSlug,
  getProviderRegistryDirective,
  getProviderRegistryRules,
  isHardProviderPin,
  mergeProviderWithRegistry,
  reportProviderObservation,
  resetProviderRegistryForTests,
  resolveProviderRegistryDirective,
  setObservationReporterForTests,
  setProviderEndpointsForTests,
  setProviderRegistryForTests,
  setProviderRegistryLoaderForTests,
  type AiProviderRegistryRow,
  type ProviderObservationInput,
} from "./provider-registry.js";
import { executeStructuredOutput } from "./structured-output.js";
import { chatCompletion, resetOpenRouterLimitForTests } from "./openrouter.js";
import { setStraitlyApiKeyForTests, setStraitlyRoutingForTests } from "./provider-api-key.js";
import { setZaiCodingForTests, resetZaiCodingForTests } from "./zai-coding.js";
import { callTagAssetModel } from "./handlers/ai-tagging-shared.js";
import type { ModelCapabilities } from "./model-capabilities.js";

const BASE_CAPS: ModelCapabilities = {
  modelId: "z-ai/glm-5.3-flash",
  imageInput: true,
  tools: true,
  toolChoice: true,
  toolChoiceModes: ["required"],
  structuredOutputs: true,
  jsonObject: true,
  prefer: [],
  source: "override",
  fetchedAt: new Date().toISOString(),
};

describe("provider registry resolution", () => {
  beforeEach(() => {
    resetProviderRegistryForTests();
    resetOpenRouterLimitForTests();
    resetZaiCodingForTests();
    setStraitlyApiKeyForTests(null);
    setStraitlyRoutingForTests("off");
  });

  it("matches *, exact task_scope, expands family/* wildcards, and lets block beat prefer", () => {
    const rows: AiProviderRegistryRow[] = [
      { model_id: "z-ai/glm-5.3-flash", provider_slug: "relace/fp4", task_scope: "vision_tagging", status: "block", request_tips: {} },
      { model_id: "z-ai/glm-5.3-flash", provider_slug: "sail-research/*", task_scope: "vision_tagging", status: "block", request_tips: {} },
      { model_id: "z-ai/glm-5.3-flash", provider_slug: "pareto-inference/nvfp4", task_scope: "structured_vision_tagging", status: "block", request_tips: {} },
      { model_id: "z-ai/glm-5.3-flash", provider_slug: "wafer/us", task_scope: "vision_tagging", status: "prefer", request_tips: { no_strict_schema: true, max_tokens_cap: 3500 } },
      { model_id: "z-ai/glm-5.3-flash", provider_slug: "wafer/us", task_scope: "*", status: "allow", request_tips: { image_as_base64: true } },
      // Block on wildcard overrides prefer on wafer/nvfp4
      { model_id: "z-ai/glm-5.3-flash", provider_slug: "wafer/nvfp4", task_scope: "*", status: "prefer", request_tips: {} },
      { model_id: "z-ai/glm-5.3-flash", provider_slug: "wafer/nvfp4", task_scope: "vision_tagging", status: "block", request_tips: {} },
      // Unrelated text scope is ignored for vision calls
      { model_id: "z-ai/glm-5.3-flash", provider_slug: "deepinfra/fp4", task_scope: "text", status: "block", request_tips: {} },
    ];
    const endpoints = ["relace/fp4", "sail-research/us", "sail-research/fp4", "pareto-inference/nvfp4", "wafer/us", "wafer/nvfp4", "deepinfra/fp4"];
    // No price snapshot yet: the validated list is not used; sort the full list by price.
    const directive = resolveProviderRegistryDirective(rows, ["vision_tagging", "structured_vision_tagging"], endpoints);
    assert.deepEqual(directive.ignore, ["relace/fp4", "sail-research/us", "sail-research/fp4", "pareto-inference/nvfp4", "wafer/nvfp4"]);
    assert.deepEqual(directive.order, []);
    assert.equal(directive.sort, "price");
    // Fresh snapshot: the validated (legacy prefer) tag goes into order.
    const fresh = rows.map((r) => ({ ...r, price_checked_at: new Date().toISOString() }));
    const freshDirective = resolveProviderRegistryDirective(fresh, ["vision_tagging", "structured_vision_tagging"], endpoints);
    assert.deepEqual(freshDirective.order, ["wafer/us"]);
    assert.equal(freshDirective.sort, undefined);
    assert.deepEqual(directive.requestTips, { no_strict_schema: true, max_tokens_cap: 3500, image_as_base64: true });
  });

  it("falls back to bare family slug when wildcard endpoints are unavailable and still overrides family/* prefer", () => {
    const rows: AiProviderRegistryRow[] = [
      { model_id: "z-ai/glm-5.3-flash", provider_slug: "sail-research/*", task_scope: "vision_tagging", status: "block" },
      { model_id: "z-ai/glm-5.3-flash", provider_slug: "sail-research/us", task_scope: "vision_tagging", status: "prefer", request_tips: { no_strict_schema: true } },
    ];
    const directive = resolveProviderRegistryDirective(rows, ["vision_tagging"], []);
    assert.deepEqual(directive.ignore, ["sail-research"]);
    assert.deepEqual(directive.order, []);
    assert.deepEqual(directive.requestTips, {});
  });

  it("caches rules, deduplicates concurrent reads, keeps last good copy on error, and distinguishes a failed initial read", async () => {
    let calls = 0;
    let shouldFail = false;
    setProviderRegistryLoaderForTests(async () => {
      calls++;
      if (shouldFail) throw new Error("db timeout");
      return [{ model_id: "z-ai/glm-5.3-flash", provider_slug: "relace/fp4", task_scope: "vision_tagging", status: "block" }];
    });

    // Concurrent calls trigger a single read
    const [a, b] = await Promise.all([
      getProviderRegistryRules("z-ai/glm-5.3-flash:exacto", 1_000_000),
      getProviderRegistryRules("z-ai/glm-5.3-flash", 1_000_000),
    ]);
    assert.equal(calls, 1);
    assert.equal(a.loaded, true);
    assert.equal(a.rows.length, 1);
    assert.equal(b.rows.length, 1);

    // Within 60s TTL: cache hit
    const c = await getProviderRegistryRules("z-ai/glm-5.3-flash", 1_030_000);
    assert.equal(c.rows.length, 1);
    assert.equal(calls, 1);

    // After TTL expires and loader fails: keeps last good copy
    shouldFail = true;
    const d = await getProviderRegistryRules("z-ai/glm-5.3-flash", 1_100_000);
    assert.equal(calls, 2);
    assert.equal(d.loaded, true);
    assert.equal(d.rows.length, 1);

    // A failed initial read must be distinguishable from a valid empty snapshot
    const e = await getProviderRegistryRules("other/model", 1_100_000);
    assert.equal(e.loaded, false);
    assert.deepEqual(e.rows, []);
  });

  it("retries a failed first registry read once before deferring", async () => {
    let calls = 0;
    setProviderRegistryLoaderForTests(async () => {
      calls++;
      if (calls === 1) throw new Error("transient");
      return [];
    });
    const r = await getProviderRegistryRules("retry/model", 2_000_000);
    assert.equal(calls, 2);
    assert.equal(r.loaded, true);
  });

  it("keeps a saved hard pin on the apply-phase repair after submission", () => {
    assert.deepEqual(batchRepairProvider("openrouter", undefined, "anthropic, amazon-bedrock"), {
      only: ["anthropic", "amazon-bedrock"], allow_fallbacks: false,
    });
    const submit = { only: ["anthropic"], allow_fallbacks: false, ignore: ["x"] };
    assert.equal(batchRepairProvider("openrouter", submit, "anthropic"), submit);
    assert.equal(batchRepairProvider("openrouter", undefined, null), undefined);
    assert.equal(batchRepairProvider("google-gemini", undefined, "anthropic"), undefined);
  });

  it("drops malformed slugs and unknown statuses before applying rules or tips", () => {
    const common = { model_id: "z-ai/glm-5.3-flash", task_scope: "vision_tagging" };
    const invalidStatus = "unsupported" as AiProviderRegistryRow["status"];
    const directive = resolveProviderRegistryDirective([
      { ...common, provider_slug: "../x", status: "block" },
      { ...common, provider_slug: "sail research/*", status: "prefer" },
      { ...common, provider_slug: "wafer/us", status: invalidStatus, request_tips: { image_as_base64: true } },
      { ...common, provider_slug: "relace/fp4", status: "block" },
    ], ["vision_tagging"]);
    assert.deepEqual(directive.ignore, ["relace/fp4"]);
    assert.deepEqual(directive.order, []);
    assert.deepEqual(directive.requestTips, {});
  });

  it("defers an OpenRouter completion before its first valid registry read", async () => {
    setProviderRegistryLoaderForTests(async () => { throw new Error("registry unreachable"); });
    let sent = false;
    const original = globalThis.fetch;
    globalThis.fetch = async () => {
      sent = true;
      throw new Error("unexpected network call");
    };
    try {
      await assert.rejects(
        chatCompletion("test", { model: "z-ai/glm-5.3-flash", messages: [{ role: "user", content: "test" }] }),
        { status: 503, message: /provider rules are temporarily unavailable/ },
      );
      assert.equal(sent, false);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("merges registry block and prefer with caller provider and preserves blocks alongside pins", () => {
    const checked = new Date().toISOString();
    const directive = resolveProviderRegistryDirective(
      [
        { model_id: "z-ai/glm-5.3-flash", provider_slug: "relace/fp4", task_scope: "*", status: "block", price_checked_at: checked },
        { model_id: "z-ai/glm-5.3-flash", provider_slug: "wafer/us", task_scope: "*", status: "prefer", price_checked_at: checked },
      ],
      ["vision_tagging"],
    );
    assert.deepEqual(mergeProviderWithRegistry(undefined, directive), {
      order: ["wafer/us"],
      allow_fallbacks: true,
      ignore: ["relace/fp4"],
    });
    // Caller hard pin still keeps registry blocks in ignore
    assert.deepEqual(mergeProviderWithRegistry({ only: ["deepinfra/fp4"], allow_fallbacks: false }, directive), {
      only: ["deepinfra/fp4"],
      allow_fallbacks: false,
      ignore: ["relace/fp4"],
    });
  });

  it("applies request_tips: max_tokens_cap, image_as_base64, and no_strict_schema", async () => {
    assert.equal(applyMaxTokensCap(4000, { max_tokens_cap: 2500 }), 2500);
    assert.equal(applyMaxTokensCap(1200, { max_tokens_cap: 2500 }), 1200);

    const msgs = await ensureBase64ImageMessages(
      [{ role: "user", content: [{ type: "image_url", image_url: { url: "https://cdn.example.test/thumb.png" } }, { type: "text", text: "tag" }] }],
      async () => "data:image/png;base64,QUJD",
    );
    assert.deepEqual(msgs[0].content, [{ type: "image_url", image_url: { url: "data:image/png;base64,QUJD" } }, { type: "text", text: "tag" }]);

    setProviderRegistryForTests({
      "z-ai/glm-5.3-flash": [
        { model_id: "z-ai/glm-5.3-flash", provider_slug: "relace/fp4", task_scope: "vision_tagging", status: "block" },
        { model_id: "z-ai/glm-5.3-flash", provider_slug: "sail-research/*", task_scope: "vision_tagging", status: "block" },
        { model_id: "z-ai/glm-5.3-flash", provider_slug: "pareto-inference/nvfp4", task_scope: "structured_vision_tagging", status: "block" },
        { model_id: "z-ai/glm-5.3-flash", provider_slug: "wafer/us", task_scope: "vision_tagging", status: "validated", request_tips: { no_strict_schema: true, max_tokens_cap: 2048 }, price_prompt: "0.0000003", price_completion: "0.0000012", price_checked_at: new Date().toISOString() },
      ],
    });
    setProviderEndpointsForTests({
      "z-ai/glm-5.3-flash": ["relace/fp4", "sail-research/us", "sail-research/fp4", "pareto-inference/nvfp4", "wafer/us"],
    });

    const observations: ProviderObservationInput[] = [];
    setObservationReporterForTests((obs) => { observations.push(obs); });

    setZaiCodingForTests(null, 0); // subscription off: this test covers the OpenRouter route (#1955)
    const seenBodies: Array<Record<string, unknown>> = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (_url, init) => {
      seenBodies.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({
        id: "gen-1",
        choices: [{ message: { content: '{"answer":"ok"}' } }],
        openrouter_metadata: {
          endpoints: { available: [{ selected: true, provider_name: "Wafer", tag: "wafer/us" }] },
        },
      }), { status: 200, headers: { "content-type": "application/json" } });
    };

    try {
      const result = await executeStructuredOutput({
        apiKey: "or-key",
        model: "z-ai/glm-5.3-flash",
        messages: [{ role: "user", content: "describe" }],
        schemaName: "answer",
        schema: { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] },
        validate: (v) => String(v.answer),
        capabilities: BASE_CAPS,
        maxTokens: 4000,
        taskScopes: ["vision_tagging", "structured_vision_tagging"],
      });
      assert.equal(result.value, "ok");
      assert.equal(seenBodies.length, 1);
      const sent = seenBodies[0];
      assert.equal(sent.model, "z-ai/glm-5.3-flash");
      assert.equal(sent.max_tokens, 2048);
      assert.equal((sent.response_format as { json_schema: { strict: boolean } }).json_schema.strict, false);
      assert.deepEqual(sent.provider, {
        order: ["wafer/us"],
        allow_fallbacks: true,
        require_parameters: true,
        ignore: ["relace/fp4", "sail-research/us", "sail-research/fp4", "pareto-inference/nvfp4"],
      });
      // Reported ONCE (not doubled by chatCompletion) with exact endpoint tag
      assert.equal(observations.length, 1);
      assert.equal(observations[0].providerSlug, "wafer/us");
      assert.equal(observations[0].taskScope, "structured_vision_tagging");
      assert.equal(observations[0].outcome, "ok");
    } finally {
      resetZaiCodingForTests();
      globalThis.fetch = originalFetch;
    }
  });

  it("extracts exact tags safely, ignores model IDs and non-OpenRouter gateways, and keeps detail technical-only", async () => {
    assert.equal(extractProviderSlug({ provider: "Wafer", tag: "wafer/us" }), "wafer/us");
    assert.equal(extractProviderSlug({ provider: "Wafer", endpoint: "z-ai/glm-5.3-flash", model: "z-ai/glm-5.3-flash" }, "z-ai/glm-5.3-flash"), "wafer");
    assert.equal(extractProviderSlug({ provider: "Wafer", endpoint: "z-ai/glm-5.3-flash-20260826" }, "z-ai/glm-5.3-flash"), "wafer");
    assert.equal(extractProviderSlug({ provider: "Pareto Inference" }), "pareto-inference");

    // Verify collectProviderInfo never copies selectedEndpoint.model into endpoint
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify({
      id: "gen-snap",
      choices: [{ message: { content: "ok" } }],
      openrouter_metadata: {
        endpoints: { available: [{ selected: true, provider_name: "Wafer", model: "z-ai/glm-5.3-flash-20260826" }] },
      },
    }), { status: 200, headers: { "content-type": "application/json" } });
    try {
      const res = await chatCompletion("or-key", { model: "anthropic/z-ai-snap-test", messages: [{ role: "user", content: "hi" }] });
      assert.equal(res.providerInfo?.endpoint, null);
      assert.equal(extractProviderSlug(res.providerInfo, "z-ai/glm-5.3-flash"), "wafer");
    } finally {
      globalThis.fetch = originalFetch;
    }
    assert.equal(extractProviderSlug({ provider: "straitly" }), null);
    assert.equal(extractProviderSlug({ provider: "zai-coding" }), null);
    assert.equal(classifyObservationOutcome({ ok: false, stage: "validation" }), "schema_invalid");
    assert.equal(classifyObservationOutcome({ ok: false, httpStatus: 404, errorMessage: "Filter by Image Support removed relace/fp4" }), "no_image_support");
    assert.equal(classifyObservationOutcome({ ok: false, httpStatus: 503 }), "http_error");
    assert.equal(classifyObservationOutcome({ ok: false, errorMessage: "The operation was aborted due to timeout" }), "timeout");
    const detail = buildSafeObservationDetail({ method: "json_schema", stage: "validation", httpStatus: 200, latencyMs: 42 });
    assert.equal(detail, "method=json_schema stage=validation http=200 ms=42");

    // Non-OpenRouter observation is dropped
    const seen: ProviderObservationInput[] = [];
    setObservationReporterForTests((obs) => { seen.push(obs); });
    reportProviderObservation({ modelId: "z-ai/glm-5.3-flash", providerSlug: "straitly", outcome: "ok" });
    assert.equal(seen.length, 0);
  });

  it("hard pin (allow_fallbacks: false) never falls through to Straitly or z.ai coding plan", async () => {
    assert.equal(isHardProviderPin({ only: ["relace/fp4"], allow_fallbacks: false }), true);
    assert.equal(isHardProviderPin({ order: ["wafer/us"], allow_fallbacks: false }), true);
    assert.equal(isHardProviderPin({ order: ["wafer/us"], allow_fallbacks: true }), false);

    setStraitlyApiKeyForTests("st-key");
    setStraitlyRoutingForTests("share:48");
    setZaiCodingForTests("zai-key", 6);
    setProviderRegistryForTests({ "z-ai/glm-5.3-flash": [] });

    const originalFetch = globalThis.fetch;
    const urls: string[] = [];
    globalThis.fetch = async (url) => {
      urls.push(String(url));
      return new Response(JSON.stringify({ error: { message: "Key limit exceeded (daily limit)." } }), { status: 403 });
    };
    try {
      await assert.rejects(
        () => callTagAssetModel(
          "or-key",
          "z-ai/glm-5.3-flash",
          [{ role: "user", content: "tag" }],
          5000,
          4000,
          { only: ["wafer/us"], allow_fallbacks: false },
        ),
        /OpenRouter 403/,
      );
      assert.deepEqual(
        urls.filter((u) => u.includes("/chat/completions")),
        ["https://openrouter.ai/api/v1/chat/completions"],
      );

      // Direct chatCompletion with hard pin also skips Straitly
      urls.length = 0;
      await assert.rejects(
        () => chatCompletion("or-key", {
          model: "z-ai/glm-5.3-flash",
          messages: [{ role: "user", content: "hi" }],
          provider: { order: ["wafer/us"], allow_fallbacks: false },
        }),
        /OpenRouter 403/,
      );
      assert.deepEqual(
        urls.filter((u) => u.includes("/chat/completions")),
        ["https://openrouter.ai/api/v1/chat/completions"],
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

interface RegistryVectorCase {
  name: string;
  model: string;
  task_scopes: string[];
  endpoint_tags: string[];
  rules: AiProviderRegistryRow[];
  caller_provider: { order?: string[]; only?: string[]; allow_fallbacks?: boolean } | null;
  expect: { ignore: string[]; order: string[]; allow_fallbacks: boolean | null; tips: Record<string, unknown>; sort: string | null };
}

describe("shared registry test vectors v2 (popcre/shared-db#7499)", () => {
  const vectors = JSON.parse(readFileSync(new URL("./fixtures/ai-provider-registry-test-vectors.v2.json", import.meta.url), "utf8")) as {
    version: number;
    now: string;
    cases: RegistryVectorCase[];
  };
  const now = Date.parse(vectors.now);

  it("uses version 2 with a fixed clock", () => {
    assert.equal(vectors.version, 2);
    assert.ok(Number.isFinite(now));
    assert.ok(vectors.cases.length > 0);
  });

  for (const c of vectors.cases) {
    it(c.name, () => {
      const rows = c.rules.filter((r) => r.model_id.split(":")[0] === c.model.split(":")[0]);
      const directive = resolveProviderRegistryDirective(rows, c.task_scopes, c.endpoint_tags, true, now);
      const merged = mergeProviderWithRegistry(c.caller_provider ?? undefined, directive);
      assert.deepEqual(merged?.ignore ?? [], c.expect.ignore, "ignore");
      assert.deepEqual(merged?.order ?? [], c.expect.order, "order");
      assert.equal(merged?.allow_fallbacks ?? null, c.expect.allow_fallbacks, "allow_fallbacks");
      assert.equal(merged?.sort ?? null, c.expect.sort, "sort");
      assert.equal(merged?.only, c.caller_provider?.only, "registry never emits only");
      assert.deepEqual(directive.requestTips, c.expect.tips, "tips");
    });
  }

  it("treats a snapshot exactly 8 hours old as fresh and one second older as stale", () => {
    const row = (checked: string): AiProviderRegistryRow => ({
      model_id: "z-ai/glm-5.3-flash", provider_slug: "wafer/us", task_scope: "*", status: "validated",
      price_prompt: 3e-7, price_completion: 1.2e-6, price_checked_at: checked,
    });
    assert.deepEqual(resolveProviderRegistryDirective([row("2026-12-04T13:00:00Z")], ["text"], [], true, now).order, ["wafer/us"]);
    assert.equal(resolveProviderRegistryDirective([row("2026-12-04T12:59:59Z")], ["text"], [], true, now).sort, "price");
    assert.equal(resolveProviderRegistryDirective([row("not a date")], ["text"], [], true, now).sort, "price");
  });

  it("appends caller order entries after the validated cheapest-first order", () => {
    const directive = resolveProviderRegistryDirective([
      { model_id: "m/x", provider_slug: "wafer/us", task_scope: "*", status: "validated", price_prompt: "1", price_completion: "1", price_checked_at: vectors.now },
      { model_id: "m/x", provider_slug: "deepinfra/fp8", task_scope: "*", status: "prefer", price_prompt: 0.1, price_completion: 0.1, price_checked_at: vectors.now },
    ], ["text"], [], true, now);
    const only = { only: ["morph/fp8"], allow_fallbacks: true };
    const stale = resolveProviderRegistryDirective([], ["text"], [], true, now);
    for (const routing of [directive, stale]) {
      assert.deepEqual(mergeProviderWithRegistry(only, { ...routing, ignore: ["blocked"] }), {
        ...only, ignore: ["blocked"],
      });
    }
    assert.deepEqual(mergeProviderWithRegistry({ sort: "latency", order: ["morph/fp8", "wafer/us"] }, directive), {
      order: ["deepinfra/fp8", "wafer/us", "morph/fp8"],
      allow_fallbacks: true,
    });
  });
});
