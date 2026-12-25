import { setModelRoutesForTests } from "../ai-endpoint-route.js";
setModelRoutesForTests([]);
import { setSharedPopdamKeysForTests } from "../shared-ai-config.js";
import assert from "node:assert/strict";
import test from "node:test";
import { handleAiTagBakeoff } from "./ai-tag-bakeoff.js";
import type { OpState } from "../types.js";
import { config } from "../config.js";
import { setModelPoolForTests } from "../model-pool.js";

test("a bake-off with a batch-only model is marked failed, never left running", async () => {
  const patches: Array<Record<string, unknown>> = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const accept = new Headers(init?.headers).get("accept") ?? "";
    const reply = (row: unknown) => new Response(JSON.stringify(accept.includes("pgrst.object") ? row : (row ? [row] : [])), { status: 200, headers: { "content-type": "application/json" } });
    if (url.includes("/rest/v1/admin_config")) return reply(null); // no OpenRouter key: the batch-only refusal must not depend on it
    if (url.includes("/rest/v1/ai_tag_bakeoff_runs")) {
      if (method === "PATCH") {
        patches.push(JSON.parse(String(init?.body)));
        return new Response(null, { status: 204 });
      }
      return reply({ id: "run-1", model_a: "google-direct/gemini-3.8-flash:batch", model_b: "qwen/qwen3-vl-32b-instruct", model_c: null, model_d: null, model_e: null, asset_ids: ["a1"] });
    }
    return reply(null);
  }) as typeof fetch;
  try {
    const result = await handleAiTagBakeoff({ status: "running", cursor: 0, params: { run_id: "run-1" } } as unknown as OpState);
    assert.equal(result.ok, false);
    assert.match(String(result.error), /Batch-only models/);
    const statuses = patches.map((patch) => patch.status).filter(Boolean);
    assert.deepEqual(statuses, ["failed"], `saw ${JSON.stringify(patches)}`);
  } finally {
    globalThis.fetch = original;
  }
});

test("a re-queued bake-off skips answers that already succeeded", async (t) => {
  setSharedPopdamKeysForTests({ openrouter: "test-key" });
  t.after(() => setSharedPopdamKeysForTests(null));
  const modelCalls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const accept = new Headers(init?.headers).get("accept") ?? "";
    const reply = (rows: unknown[]) => new Response(JSON.stringify(accept.includes("pgrst.object") ? (rows[0] ?? null) : rows), { status: 200, headers: { "content-type": "application/json" } });
    if (url.includes("/rest/v1/admin_config")) return reply([{ value: "test-key" }]);
    if (url.includes("/rest/v1/ai_tag_bakeoff_runs")) {
      if (method === "PATCH") return new Response(null, { status: 204 });
      return reply([{ id: "run-1", model_a: "qwen/qwen3-vl-32b-instruct", model_b: "openai/gpt-5.6", model_c: null, model_d: null, model_e: null, asset_ids: ["a1"] }]);
    }
    if (url.includes("/rest/v1/ai_tag_bakeoff_results") && method === "GET") return reply([{ asset_id: "a1", model_slot: "a" }, { asset_id: "a1", model_slot: "b" }]);
    if (url.includes("/rest/v1/assets")) return reply([{ id: "a1", filename: "f.png", relative_path: "x/f.png", thumbnail_url: "https://example.test/t.png" }]);
    if (url.includes("openrouter.ai") || url.includes("example.test")) modelCalls.push(url);
    return reply([]);
  }) as typeof fetch;
  try {
    const result = await handleAiTagBakeoff({ status: "running", cursor: 0, params: { run_id: "run-1" } } as unknown as OpState);
    assert.equal(result.ok, true);
    assert.equal(result.evaluated, 2);
    assert.equal(result.failed, 0);
    assert.deepEqual(modelCalls.filter((u) => !u.includes("/models")), []);
  } finally {
    globalThis.fetch = original;
  }
});

test("a direct-only bake-off stores the Anthropic list-price estimate without an OpenRouter key", async (t) => {
  const model = "anthropic-direct/claude-haiku-5-5";
  const results: Array<Record<string, unknown>> = [];
  setSharedPopdamKeysForTests({ anthropic: "test-anthropic-key", straitly: "test-straitly-key" });
  setModelPoolForTests({ "anthropic-direct": [model] });
  t.after(() => {
    setSharedPopdamKeysForTests(null);
    setModelPoolForTests(null);
  });

  let completionCalls = 0;
  const openRouterRequests: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url.includes("openrouter.ai") || url.includes("OPENROUTER_API_KEY")) {
      openRouterRequests.push(url);
    }
    if (url === "https://example.test/t.png") {
      return new Response("image", { headers: { "content-type": "image/png" } });
    }
    // Haiku goes to Anthropic direct first (central route, ai-endpoint-route.ts).
    if (url === "https://api.anthropic.com/v1/messages") {
      completionCalls++;
      return Response.json({
        id: "msg_fixture",
        model: "claude-haiku-5-5",
        stop_reason: "tool_use",
        usage: { input_tokens: 1000, output_tokens: 200 },
        content: [{
          type: "tool_use",
          name: "tag_asset",
          input: {
            asset_tags: ["blue", "striped", "oval", "gradient"].map(tag => ({
              tag, category: "visible_content", confidence: 1, evidence: [tag],
            })),
            ai_description: "Blue striped oval with a gradient.",
            scene_description: "A striped oval centered on a blue background.",
            content_type: "source_art",
          },
        }],
      });
    }
    if (url.includes("/ai_tag_bakeoff_runs") && method === "GET") {
      return Response.json({ id: "run-1", model_a: model, asset_ids: ["a1"] });
    }
    if (url.includes("/ai_tag_bakeoff_results") && method === "POST") {
      results.push(JSON.parse(String(init?.body)));
    }
    if (url.includes("/rest/v1/assets")) {
      return Response.json([{ id: "a1", filename: "a.png", relative_path: "x/a.png", thumbnail_url: "https://example.test/t.png" }]);
    }
    if (method === "PATCH" || url.includes("/ai_tag_bakeoff_results") && method === "POST") {
      return new Response(null, { status: 204 });
    }
    return Response.json([]);
  });

  const result = await handleAiTagBakeoff({ status: "running", cursor: 0, params: { run_id: "run-1" } } as unknown as OpState);
  assert.equal(result.done, true);
  assert.equal(result.evaluated, 1, JSON.stringify(result));
  assert.equal(result.failed, 0);
  assert.equal(completionCalls, 1);
  assert.deepEqual(openRouterRequests, []);
  const saved = results.find(row => row.status === "succeeded");
  assert.ok(saved);
  const snapshot = saved.pricing_snapshot as Record<string, unknown>;
  assert.match(String(snapshot.source), /claude\.com/);
  assert.equal(snapshot.prompt_per_token, 0.0000001);
  assert.equal(snapshot.completion_per_token, 0.0000005);
  assert.equal(Number(Number(saved.cost_usd).toFixed(8)), 0.0002);
});

for (const [name, table, method] of [
  ["the answers it already has cannot be read", "ai_tag_bakeoff_results", "GET"],
  ["the run cannot be marked running", "ai_tag_bakeoff_runs", "PATCH"],
  ["the page picture cannot be read", "pdf_text_samples", "GET"],
] as const) {
  test(`a bake-off pays no model when ${name}`, async (t) => {
    setSharedPopdamKeysForTests({ openrouter: "test-key" });
    t.after(() => setSharedPopdamKeysForTests(null));
    const modelCalls: string[] = [];
    t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes(`/rest/v1/${table}`) && (init?.method ?? "GET") === method) {
        return Response.json({ code: "57014", message: "row contents (secret-row)" }, { status: 500 });
      }
      if (url.includes("/ai_tag_bakeoff_runs") && init?.method !== "PATCH") {
        return Response.json({ id: "run-1", model_a: "qwen/qwen3-vl-32b-instruct", asset_ids: ["a1"] });
      }
      if (url.includes("/rest/v1/assets")) return Response.json([{ id: "a1", filename: "f.png", relative_path: "x/f.png", thumbnail_url: "https://example.test/t.png" }]);
      if (url.includes("chat/completions")) modelCalls.push(url);
      return Response.json([]);
    });
    await assert.rejects(
      handleAiTagBakeoff({ status: "running", cursor: 0, params: { run_id: "run-1" } } as unknown as OpState),
      /^Error: Could not (read|save) .* \(database error 57014\)\.$/,
    );
    assert.deepEqual(modelCalls, []);
  });
}
