import test from "node:test";
import assert from "node:assert/strict";
import { handlePopSGAiTag, popsgVisionTags, recordPopSGHost, resetPopSGHostTallyForTests, tagPopSGFile, type PopSGAiTagDeps, type PopSGTagOutcome, type PopSGVisionFile } from "./popsg-ai-tag.js";
import { ColabVisionApiError, getColabVisionConfig, resetColabVisionConfigCacheForTests } from "../colab-vision-api.js";
import { META_MUSE_CONTRIBUTOR_MODEL, MetaModelApiError } from "../meta-model-api.js";
import { OpenRouterError } from "../openrouter.js";
import { ZaiCodingError } from "../zai-coding.js";
import { logger } from "../logger.js";
import type { OpState } from "../types.js";
import { setCentralModelsForTests } from "../shared-ai-config.js";

import { buildResultMessage, mergeProgress } from "../operation-progress.js";

const [a, b, c, d] = [1, 2, 3, 4].map(n => `00000000-0000-4000-8000-00000000000${n}`);
const cfg = { models: ["z-ai/glm-5.3-flash"], run_id: "popsg-1", discover: true, untagged_only: true, concurrency: 4 };
const file = (id: string): PopSGVisionFile => ({ id, filename: `${id}.ai`, relative_path: `x/${id}.ai`, file_extension: "ai", licensor_name: "WB", property_folder: null, style_guide_folder: null, thumbnail_url: "https://t/x.jpg" });
const op = (cursor: unknown = null, run_id = "popsg-1") => ({ status: "running", run_id, cursor } as unknown as OpState);

test("tags only files without a completed vision state and advances the cursor", async () => {
  const seen: string[] = [];
  const r = await handlePopSGAiTag(op(), { config: cfg,
    fetchPage: async () => [file(a), file(b), file(c)],
    doneStates: async () => new Map([[b, { status: "completed", attempt_count: 1 }], [c, { status: "failed", attempt_count: 2 }]]),
    tagFile: async (f, model, attempts) => { seen.push(`${f.id}:${model}:${attempts}`); return f.id === c ? { outcome: "failed", error: "missing tag" } : { outcome: "tagged" }; } });
  assert.deepEqual(seen.sort(), [`${a}:z-ai/glm-5.3-flash:1`, `${c}:z-ai/glm-5.3-flash:3`]);
  assert.equal(r.tagged, 1); assert.equal(r.failed, 1); assert.equal(r.skipped, 1); assert.equal(r.nextOffset, c); assert.equal(r.done, false);
});

test("run_id mismatch refuses to run", async () => {
  const r = await handlePopSGAiTag(op(null, "other"), { config: cfg, fetchPage: async () => [] });
  assert.equal(r.ok, false);
});

test("only a productive pass restarts, with a valid resume cursor", async () => {
  const key = "ai-tag-popsg";
  const progress = mergeProgress(key, {}, { ok: true, done: false, tagged: 2, skipped: 1, failed: 3 });
  assert.match(buildResultMessage(key, progress), /Tagged 2.*1 skipped.*3 failed/);
  const deps = { config: cfg, fetchPage: async (cursor: string | null) => {
    assert.equal(cursor, c);
    return [];
  } };
  const again = await handlePopSGAiTag({ ...op(c), progress }, deps);
  assert.equal(again.nextOffset, 0);
  const done = await handlePopSGAiTag({ ...op(c), progress: mergeProgress(key, progress, again) }, deps);
  assert.equal(done.done, true);
  const reset = await handlePopSGAiTag(op("invalid"), { ...deps, fetchPage: async cursor => { assert.equal(cursor, null); return []; } });
  assert.equal(reset.ok, true);
});

test("maps tag_asset items to PopSG facets and drops duplicates", () => {
  const rows = popsgVisionTags({ asset_tags: [{ tag: "Example Hero", category: "visible_content", confidence: 0.9, evidence: ["logo"] }, { tag: "example hero", category: "other" }, { tag: "Red", category: "color", confidence: 3 }] }, "m");
  assert.deepEqual(rows.map(r => [r.normalized, r.facet, r.confidence]), [["example hero", "other", 0.9], ["red", "color", 1]]);
});

test("drops licensed names outside the file's candidates, whole or partial (#1505)", () => {
  const guide = { characters: [{ id: "11111111-1111-4111-8111-111111111111", name: "Example Hero" }], allowedNames: new Set(["example hero", "example show"]) };
  const rows = popsgVisionTags({
    character_ids: ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"],
    asset_tags: [{ tag: "Other Hero", category: "visible_content" }, { tag: "Other Hero Logo", category: "visible_content" },
      { tag: "Example Show logo", category: "visible_content" }, { tag: "Tree", category: "visible_content" }],
  }, "m", new Set(["example hero", "example show", "other hero"]), guide);
  assert.deepEqual(rows.map(r => [r.normalized, r.facet]), [["example hero", "character"], ["example show logo", "other"], ["tree", "other"]]);
});

test("a color tag survives only a single-color character name (#1466)", () => {
  const none = { characters: [], allowedNames: new Set<string>() };
  const tags = (items: Array<[string, string]>, names: string[], brands: string[]) =>
    popsgVisionTags({ asset_tags: items.map(([tag, category]) => ({ tag, category })) }, "m", new Set(names), none, new Set(brands)).map(r => r.normalized);
  assert.deepEqual(tags([["Red", "color"], ["Dark Red", "color"], ["Hero", "color"], ["Red Hero", "color"], ["Red Cape", "visible_content"]], ["red", "hero"], []), ["red", "dark red"]);
  assert.deepEqual(tags([["Red", "color"], ["Dark Red", "color"]], ["red"], ["red"]), []);
  assert.deepEqual(tags([["Black White", "color"], ["Black", "color"]], ["black white"], []), ["black"]);
  assert.deepEqual(tags([["Dark", "color"]], ["dark"], []), []);
});

test("a failed file-name lookup stops the page before any file is tagged (#1532)", async () => {
  let calls = 0;
  const r = await handlePopSGAiTag(op(), { config: cfg, fetchPage: async () => [file(a)], doneStates: async () => new Map(),
    loadScrapeCharacters: async () => { throw new Error("lookup down"); },
    tagFile: async () => { calls++; return { outcome: "tagged" }; } });
  assert.equal(r.ok, false); assert.equal(r.done, false); assert.equal(r.error_stage, "candidate_fetch");
  assert.match(r.error ?? "", /lookup down/); assert.equal(calls, 0);
});

test("a skipped batch lookup leaves the per-file lookup to the tagger (#1532)", async () => {
  const passed: unknown[] = [];
  await handlePopSGAiTag(op(), { config: cfg, fetchPage: async () => [file(a)], doneStates: async () => new Map(),
    tagFile: async (_f, _m, _a, chars) => { passed.push(chars); return { outcome: "tagged" }; } });
  assert.deepEqual(passed, [undefined]);
});

test("files tagged by an older rule version are tagged again (#1505)", async () => {
  const seen: string[] = [];
  await handlePopSGAiTag(op(), { config: cfg, fetchPage: async () => [file(a), file(b)],
    doneStates: async () => new Map([[a, { status: "completed", attempt_count: 1, rule_version: "vision-v1" }], [b, { status: "completed", attempt_count: 1, rule_version: "vision-v2" }]]),
    tagFile: async (f) => { seen.push(f.id); return { outcome: "tagged" }; } });
  assert.deepEqual(seen, [a]);
});

test("batches Phase 2 file-name character lookups for todo files (#1505)", async () => {
  let queried: string[] = [];
  const passed = new Map<string, readonly string[]>();
  const r = await handlePopSGAiTag(op(), {
    config: cfg,
    fetchPage: async () => [file(a), file(b)],
    doneStates: async () => new Map([[b, { status: "completed", attempt_count: 1, rule_version: "vision-v2" }]]),
    loadScrapeCharacters: async (ids) => { queried = ids; return new Map([[a, ["c1", "c2"]]]); },
    tagFile: async (f, _m, _a, chars) => { passed.set(f.id, chars ?? []); return { outcome: "tagged" }; },
  });
  assert.equal(r.ok, true);
  assert.deepEqual(queried, [a]);
  assert.deepEqual(passed.get(a), ["c1", "c2"]);
});

test("skips terminal content_filtered and image_unavailable failures on vision-v2, while retrying ai_call (#1505)", async () => {
  const seen: string[] = [];
  const r = await handlePopSGAiTag(op(), {
    config: cfg,
    fetchPage: async () => [file(a), file(b), file(c), file(d), file(refusalFile.id)],
    doneStates: async () => new Map([
      [refusalFile.id, { status: "failed", attempt_count: 3, rule_version: "vision-v2", error_code: "ai_call" }],
      [a, { status: "failed", attempt_count: 3, rule_version: "vision-v2", error_code: "content_filtered" }],
      [b, { status: "failed", attempt_count: 1, rule_version: "vision-v2", error_code: "image_unavailable" }],
      [c, { status: "failed", attempt_count: 2, rule_version: "vision-v2", error_code: "ai_call" }],
      [d, { status: "failed", attempt_count: 1, rule_version: "vision-v1", error_code: "content_filtered" }],
    ]),
    loadScrapeCharacters: async () => new Map(),
    tagFile: async (f) => { seen.push(f.id); return { outcome: "tagged" }; },
  });
  assert.equal(r.ok, true);
  assert.equal(r.skipped, 3);
  assert.equal(r.tagged, 2);
  assert.deepEqual(seen.sort(), [c, d]);
});

const refusalFile = file("11111111-1111-4111-8111-111111111111");
const refusalDeps = {
  fetchImageData: async () => ({ base64: "AA==", mimeType: "image/jpeg" }),
  loadCatalog: async () => ({ licensorMap: {}, licensors: new Map(), properties: [], propertyCharacters: new Map(), licensorCharacters: new Map() }),
  buildPrompt: async () => "system prompt",
  getApiKey: async () => "",
};

test("assigns files across both configured models", async () => {
  const models = [...cfg.models, "example/second"];
  const seen = new Set<string>();
  await handlePopSGAiTag(op(), {
    config: { ...cfg, models }, fetchPage: async () => [file(a), file(b)],
    doneStates: async () => new Map(),
    tagFile: async (_f, model) => { seen.add(model); return { outcome: "tagged" }; },
  });
  assert.deepEqual(seen, new Set(models));
});

for (const stage of ["fetchImageData", "buildPrompt", "getApiKey"] as const) {
  test(`records an attempt when ${stage} fails`, async () => {
    const writes: Record<string, unknown>[] = [];
    const result = await tagPopSGFile(refusalFile, cfg.models[0], 2, [], {
      ...refusalDeps, [stage]: async () => { throw new Error("temporarily unavailable"); },
      writeState: async (_id, fields) => { writes.push(fields); },
    });
    assert.equal(result.outcome, "failed");
    assert.deepEqual(writes.map(row => row.attempt_count), [2]);
  });
}

for (const [model, error] of [
  ["z-ai/glm-5.3-flash", new ZaiCodingError(400, JSON.stringify({ contentFilter: [{ level: 2, role: "user" }], error: { code: "1301", message: "System detected potentially unsafe or sensitive content" } }))],
  [META_MUSE_CONTRIBUTOR_MODEL, new MetaModelApiError(400, JSON.stringify({ detail: "x".repeat(300), error: { code: "content_filter" } }))],
] as const) {
  test(`tagPopSGFile records a ${error.name} refusal as content_filtered without retrying`, async (t) => {
    const callModel = t.mock.fn(async () => { throw error; });
    const writeState = t.mock.fn(async (_fileId: string, _fields: Record<string, unknown>) => {});
    const outcome = await tagPopSGFile(refusalFile, model, 4, [], { ...refusalDeps, callModel, writeState });
    assert.equal(callModel.mock.callCount(), 1);
    assert.equal(outcome.outcome, "unavailable");
    assert.equal(writeState.mock.callCount(), 1);
    const [fileId, fields] = writeState.mock.calls[0].arguments;
    assert.equal(fileId, refusalFile.id);
    assert.equal(fields.status, "failed");
    assert.equal(fields.error_code, "content_filtered");
    assert.equal(fields.attempt_count, 4);
  });
}

test("tagPopSGFile keeps a Colab HTTP 400 content refusal through structured output", async (t) => {
  resetColabVisionConfigCacheForTests();
  t.after(resetColabVisionConfigCacheForTests);
  await getColabVisionConfig(async () => ({
    found: true, baseUrl: "https://colab.example.com", apiKey: "test", autoShutdown: false,
  }));
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    new Response(JSON.stringify({ error: { code: "content_filter" } }), { status: 400 }));
  const writes: Array<{ fileId: string; fields: Record<string, unknown> }> = [];
  const outcome = await tagPopSGFile(refusalFile, "colab-direct/qwen", 1, [], {
    ...refusalDeps,
    writeState: async (fileId, fields) => { writes.push({ fileId, fields }); },
  });
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(outcome.outcome, "unavailable");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].fields.error_code, "content_filtered");
});

test("tagPopSGFile records a generic content_filter error as ai_call after one model call (#1584)", async (t) => {
  const callModel = t.mock.fn(async () => { throw new Error("HTTP 403: proxy denied /content_filter"); });
  const writes: Array<{ fileId: string; fields: Record<string, unknown> }> = [];
  const outcome = await tagPopSGFile(refusalFile, "z-ai/glm-5.3-flash", 2, [], {
    ...refusalDeps,
    callModel,
    writeState: async (fileId, fields) => { writes.push({ fileId, fields }); },
  });
  assert.equal(callModel.mock.callCount(), 1);
  assert.equal(outcome.outcome, "failed");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].fields.error_code, "ai_call");
});

test("recordPopSGHost accumulates counts, throttles to 60s, logs window_ms/since, and resets (#1487)", (t) => {
  const logs: Array<{ msg: string; meta?: Record<string, unknown> }> = [];
  t.mock.method(logger, "info", (msg: string, meta?: Record<string, unknown>) => { logs.push({ msg, meta }); });
  t.after(() => resetPopSGHostTallyForTests());

  resetPopSGHostTallyForTests(1_000_000);
  recordPopSGHost("straitly", true, 1_010_000);
  recordPopSGHost("straitly", false, 1_020_000);
  recordPopSGHost(undefined, false, 1_030_000);
  recordPopSGHost("openrouter", true, 1_059_999);
  assert.equal(logs.length, 0);

  recordPopSGHost("openrouter", true, 1_060_000);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].msg, "ai-tag-popsg: hosts served");
  assert.deepEqual(logs[0].meta?.hosts, {
    straitly: { ok: 1, failed: 1 },
    unknown: { ok: 0, failed: 1 },
    openrouter: { ok: 2, failed: 0 },
  });
  assert.equal(logs[0].meta?.window_ms, 60_000);
  assert.equal(logs[0].meta?.since, new Date(1_000_000).toISOString());

  // Cleared after flush and throttled for the next window
  recordPopSGHost("straitly", true, 1_070_000);
  assert.equal(logs.length, 1);

  // resetPopSGHostTallyForTests clears accumulated counts and sets window start
  resetPopSGHostTallyForTests(2_000_000);
  recordPopSGHost("Novita", true, 2_065_000);
  assert.equal(logs.length, 2);
  assert.deepEqual(logs[1].meta?.hosts, { Novita: { ok: 1, failed: 0 } });
  assert.equal(logs[1].meta?.window_ms, 65_000);
  assert.equal(logs[1].meta?.since, new Date(2_000_000).toISOString());
});

for (const [label, error, expectedHosts] of [
  ["OpenRouterError with endpoint (takes precedence over providerInfo)", Object.assign(new OpenRouterError(429, "rate limited", { provider: "Novita" }), { endpoint: "straitly" }), { straitly: { ok: 0, failed: 1 } }],
  ["OpenRouterError with endpoint openrouter and providerInfo.provider (prefers upstream provider)", Object.assign(new OpenRouterError(400, "bad", { provider: "AtlasCloud" }), { endpoint: "openrouter" }), { AtlasCloud: { ok: 0, failed: 1 } }],
  ["OpenRouterError with endpoint openrouter and providerInfo.refusedProvider (prefers refused upstream provider)", Object.assign(new OpenRouterError(400, "refused", { refusedProvider: "Novita" }), { endpoint: "openrouter" }), { Novita: { ok: 0, failed: 1 } }],
  ["OpenRouterError with endpoint openrouter and empty providerInfo (falls back to openrouter)", Object.assign(new OpenRouterError(502, "bad gateway"), { endpoint: "openrouter" }), { openrouter: { ok: 0, failed: 1 } }],
  ["transport Error with endpoint", Object.assign(new Error("fetch failed"), { endpoint: "straitly" }), { straitly: { ok: 0, failed: 1 } }],
  ["StructuredOutput ladder exhausted with attempts across hosts", Object.assign(new Error("Structured output failed: tool_named: 429; json_object: bad"), {
    attempts: [
      { method: "tool_named", status: "failed", latencyMs: 10, endpoint: "straitly", endpointFailure: true },
      { method: "json_object", status: "failed", latencyMs: 20, endpoint: "openrouter", providerInfo: { provider: "Novita" } },
      { method: "json_schema", status: "failed", latencyMs: 25, endpoint: "openrouter", providerInfo: { refusedProvider: "DeepInfra" } },
    ],
  }), { straitly: { ok: 0, failed: 1 }, Novita: { ok: 0, failed: 1 }, DeepInfra: { ok: 0, failed: 1 } }],
  ["ZaiCodingError", new ZaiCodingError(500, "server error"), { "zai-coding": { ok: 0, failed: 1 } }],
  ["MetaModelApiError with attempts", Object.assign(new MetaModelApiError(503, "overloaded"), {
    attempts: [{ method: "json_schema", status: "failed", latencyMs: 10 }],
  }), { "meta-model-api": { ok: 0, failed: 1 } }],
  ["ColabVisionApiError", new ColabVisionApiError(503, "down"), { "google-colab": { ok: 0, failed: 1 } }],
  ["OpenRouterError with providerInfo only", new OpenRouterError(400, "bad", { provider: "AtlasCloud" }), { AtlasCloud: { ok: 0, failed: 1 } }],
] as const) {
  test(`tagPopSGFile attributes host failure for ${label} (#1487)`, async (t) => {
    const logs: Array<{ msg: string; meta?: Record<string, unknown> }> = [];
    t.mock.method(logger, "info", (msg: string, meta?: Record<string, unknown>) => { logs.push({ msg, meta }); });
    t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
    t.after(() => resetPopSGHostTallyForTests());
    resetPopSGHostTallyForTests(1_000_000);

    const outcome = await tagPopSGFile(refusalFile, "z-ai/glm-5.3-flash", 1, [], {
      ...refusalDeps,
      callModel: async () => { throw error; },
      writeState: async () => {},
    });
    assert.equal(outcome.outcome, "failed");

    recordPopSGHost("flush-marker", true, 1_060_000);
    assert.equal(logs.length, 1);
    assert.deepEqual(logs[0].meta?.hosts, { ...expectedHosts, "flush-marker": { ok: 1, failed: 0 } });
  });
}

test("tagPopSGFile attributes prior failed fallback attempts when callModel succeeds (#1487)", async (t) => {
  const logs: Array<{ msg: string; meta?: Record<string, unknown> }> = [];
  t.mock.method(logger, "info", (msg: string, meta?: Record<string, unknown>) => { logs.push({ msg, meta }); });
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  t.after(() => resetPopSGHostTallyForTests());
  resetPopSGHostTallyForTests(1_000_000);

  const outcome = await tagPopSGFile(refusalFile, "z-ai/glm-5.3-flash", 1, [], {
    ...refusalDeps,
    callModel: async () => ({
      tagData: { asset_tags: [] },
      outputMode: "json_object",
      retryCount: 0,
      providerInfo: { provider: "Novita" },
      attempts: [
        { method: "json_object", status: "failed", latencyMs: 10, endpoint: "straitly", endpointFailure: true },
        { method: "json_object", status: "success", latencyMs: 20, providerInfo: { provider: "Novita" } },
      ],
    }),
    saveTags: async () => {},
    writeState: async () => {},
  });
  assert.equal(outcome.outcome, "tagged");

  recordPopSGHost("flush-marker", true, 1_060_000);
  assert.equal(logs.length, 1);
  assert.deepEqual(logs[0].meta?.hosts, {
    straitly: { ok: 0, failed: 1 },
    Novita: { ok: 1, failed: 0 },
    "flush-marker": { ok: 1, failed: 0 },
  });
});

test("tagPopSGFile does not record a host failure or double-count when saveTags throws (#1487)", async (t) => {
  const logs: Array<{ msg: string; meta?: Record<string, unknown> }> = [];
  t.mock.method(logger, "info", (msg: string, meta?: Record<string, unknown>) => { logs.push({ msg, meta }); });
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  t.after(() => resetPopSGHostTallyForTests());
  resetPopSGHostTallyForTests(1_000_000);

  const callModel = t.mock.fn(async () => ({
    tagData: { asset_tags: [] },
    outputMode: "json_object" as const,
    retryCount: 0,
    providerInfo: { provider: "straitly" },
    attempts: [{ method: "json_object" as const, status: "success" as const, latencyMs: 15, providerInfo: { provider: "straitly" } }],
  }));
  const writes: Array<{ fileId: string; fields: Record<string, unknown> }> = [];

  const outcome = await tagPopSGFile(refusalFile, "z-ai/glm-5.3-flash", 2, [], {
    ...refusalDeps,
    callModel,
    saveTags: async () => { throw new Error("No usable tags"); },
    writeState: async (fileId, fields) => { writes.push({ fileId, fields }); },
  });

  assert.equal(callModel.mock.callCount(), 1);
  assert.equal(outcome.outcome, "failed");
  assert.match(outcome.error ?? "", /No usable tags/);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].fields.error_code, "ai_call");

  recordPopSGHost("flush-marker", true, 1_060_000);
  assert.equal(logs.length, 1);
  assert.deepEqual(logs[0].meta?.hosts, {
    straitly: { ok: 1, failed: 0 },
    "flush-marker": { ok: 1, failed: 0 },
  });
});

// Whole-library run (#2199 step 1): 1,000 completed files and 3 new ones, driven batch by batch like the operation loop.
const LIB_SIZE = 1003, NEW_POS = [10, 500, 1002];
const libId = (i: number) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
const LIB = Array.from({ length: LIB_SIZE }, (_, i) => ({ file: file(libId(i)), created: NEW_POS.includes(i) ? "2026-12-20T00:00:00.000Z" : "2026-01-01T00:00:00.000Z" }));
const NEW_IDS = NEW_POS.map(libId);
const [X, Y, Z] = NEW_IDS;
const CREATED_SINCE = "2026-12-10T00:00:00.000Z";
type Done = { status: string; attempt_count: number; rule_version?: string | null; error_code?: string | null };
async function runLibrary(params: Record<string, unknown>, outcomes = new Map<string, Array<PopSGTagOutcome["outcome"]>>()) {
  const queue = new Map([...outcomes].map(([id, list]) => [id, [...list]]));
  const state = new Map<string, Done>(LIB.filter(e => !NEW_IDS.includes(e.file.id)).map(e => [e.file.id, { status: "completed", attempt_count: 1, rule_version: "vision-v2" }]));
  const calls = new Map<string, number>();
  let looked = 0, ends = 0;
  const deps: PopSGAiTagDeps = {
    config: { ...cfg, concurrency: 48 },
    fetchPage: async (afterId: string | null, limit: number, createdSince?: string) => {
      const out = LIB.filter(e => (!afterId || e.file.id > afterId) && (!createdSince || new Date(e.created) >= new Date(createdSince))).map(e => e.file).slice(0, limit);
      looked += out.length;
      return out;
    },
    doneStates: async ids => new Map(ids.filter(id => state.has(id)).map(id => [id, state.get(id)!])),
    tagFile: async (f, _model, attempts) => {
      calls.set(f.id, (calls.get(f.id) ?? 0) + 1);
      const outcome = queue.get(f.id)?.shift() ?? "tagged";
      state.set(f.id, outcome === "tagged" ? { status: "completed", attempt_count: attempts, rule_version: "vision-v2" }
        : { status: "failed", attempt_count: attempts, rule_version: "vision-v2", error_code: outcome === "unavailable" ? "content_filtered" : "ai_call" });
      return outcome === "tagged" ? { outcome } : { outcome, error: "simulated" };
    },
  };
  const automatic = params.automatic === true;
  if (automatic) setCentralModelsForTests({ vision_tagging: { primary: cfg.models[0] } });
  let progress: Record<string, unknown> = {}, cursor: number | string = 0;
  try {
    for (let batch = 1; ; batch++) {
      assert.ok(batch <= 200, "the run did not finish within 200 batches");
      const result = await handlePopSGAiTag({ status: "running", run_id: cfg.run_id, cursor, params, progress } as unknown as OpState, deps);
      assert.ok(result.ok, result.error);
      progress = mergeProgress("ai-tag-popsg", progress, result);
      cursor = result.nextOffset as number | string;
      if (result.nextOffset === 0 && !result.done) ends++;
      if (result.done) return { looked, passes: 1 + ends, calls };
    }
  } finally {
    if (automatic) setCentralModelsForTests(null);
  }
}

test("automatic run tags only files added in the window, each once (#2199)", async () => {
  const r = await runLibrary({ automatic: true, created_since: CREATED_SINCE });
  assert.equal(r.looked, 3);
  assert.equal(r.passes, 1);
  assert.deepEqual(Object.fromEntries(r.calls), { [X]: 1, [Y]: 1, [Z]: 1 });
});

test("automatic run retries a file that failed once and tags it on the next pass (#2199)", async () => {
  const r = await runLibrary({ automatic: true, created_since: CREATED_SINCE }, new Map([[X, ["failed"]]]));
  assert.equal(r.passes, 2);
  assert.deepEqual(Object.fromEntries(r.calls), { [X]: 2, [Y]: 1, [Z]: 1 });
});

test("automatic run does not retry a file the AI refused as unavailable (#2199)", async () => {
  const r = await runLibrary({ automatic: true, created_since: CREATED_SINCE }, new Map([[Y, ["unavailable"]]]));
  assert.equal(r.passes, 1);
  assert.deepEqual(Object.fromEntries(r.calls), { [X]: 1, [Y]: 1, [Z]: 1 });
});

test("automatic run stops retrying a file that always fails after three attempts (#2199)", async () => {
  const r = await runLibrary({ automatic: true, created_since: CREATED_SINCE }, new Map([[X, Array(20).fill("failed")]]));
  assert.ok((r.calls.get(X) ?? 0) <= 3);
  assert.deepEqual({ [Y]: r.calls.get(Y), [Z]: r.calls.get(Z) }, { [Y]: 1, [Z]: 1 });
});

test("administrator run without a window looks at the whole library (#2199)", async () => {
  const r = await runLibrary({});
  assert.equal(r.looked, 1003);
  assert.equal(r.passes, 1);
});

test("a damaged window date is refused before any file is read (#2199)", async () => {
  for (const created_since of ["yesterday", "", null, 1_700_000_000_000, "2026-12-10", "2026-02-31T00:00:00.000Z"]) {
    let reads = 0;
    const r = await handlePopSGAiTag({ ...op(), params: { created_since } }, { config: cfg, fetchPage: async () => { reads++; return []; } });
    assert.equal(r.ok, false); assert.equal(reads, 0); assert.match(r.error ?? "", /created_since/);
  }
});

test("the page query keeps the window, id order and cursor when a run resumes half-way (#2199)", async (t) => {
  const urls: URL[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    urls.push(new URL(input instanceof Request ? input.url : String(input)));
    return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  });
  await handlePopSGAiTag({ ...op(b), params: { created_since: CREATED_SINCE } }, { config: cfg });
  await handlePopSGAiTag({ ...op(b), params: {} }, { config: cfg });
  assert.deepEqual(urls.map(u => [u.searchParams.get("created_at"), u.searchParams.get("id"), u.searchParams.get("order")]),
    [[`gte.${CREATED_SINCE}`, `gt.${b}`, "id.asc"], [null, `gt.${b}`, "id.asc"]]);
});

test("a full pass is recorded only for a whole-library run queued under the current rule version (#2199)", async () => {
  const finish = async (params: Record<string, unknown>, cursor: unknown = c) =>
    (await handlePopSGAiTag({ ...op(cursor), params }, { config: cfg, fetchPage: async () => [] })).full_pass as { finished_at: string; rule_version: string } | undefined;
  const full = await finish({ rule_version: "vision-v2" });
  assert.equal(full?.rule_version, "vision-v2");
  assert.ok(Math.abs(Date.now() - Date.parse(full!.finished_at)) < 60_000);
  assert.equal(await finish({ rule_version: "vision-v1" }), undefined, "the rule changed during the pass");
  assert.equal(await finish({ created_since: CREATED_SINCE }), undefined);
  assert.equal(await finish({}), undefined);
  assert.equal(await finish({ rule_version: "vision-v2" }, 0), undefined, "nothing was read");
  const kept = mergeProgress("ai-tag-popsg", mergeProgress("ai-tag-popsg", {}, { ok: true, done: false, nextOffset: 0, full_pass: full }), { ok: true, done: false, tagged: 1, nextOffset: a });
  assert.deepEqual(kept.full_pass, full);
});
