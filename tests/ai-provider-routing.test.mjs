import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { applyCentralAiKeys } from "../packages/agent-common/src/central-ai-keys.ts";

// Load the real handlers without installing agent native modules or SDKs.
const fixtures = globalThis.providerRoutingFixtures = {};
const modules = new Map();
function stub(specifier, exports) {
  const binding = Object.keys(fixtures).length;
  fixtures[binding] = exports;
  const declarations = Object.keys(exports).map((name) => name === "default"
    ? `export default fixture.default;` : `export const ${name} = fixture.${name};`);
  modules.set(specifier, `data:text/javascript,${encodeURIComponent(
    `const fixture = globalThis.providerRoutingFixtures[${binding}];\n${declarations.join("\n")}`,
  )}`);
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    let stubUrl = modules.get(specifier);
    if (context.parentURL?.endsWith("/pdf-backfill.ts")) {
      stubUrl ??= modules.get(specifier.replace(/\.js$/, "") + ":backfill");
    }
    if (stubUrl) return { url: stubUrl, shortCircuit: true };
    if (specifier.startsWith(".") && context.parentURL?.startsWith("file:")) {
      if (specifier.startsWith("./common/") && context.parentURL.includes("-agent/src/")) {
        const source = new URL("../packages/agent-common/src/" + specifier.slice(9).replace(/\.js$/, ".ts"), import.meta.url);
        return nextResolve(source.href, context);
      }
      const ts = new URL(specifier.replace(/\.js$/, "") + ".ts", context.parentURL);
      if (existsSync(ts)) return nextResolve(ts.href, context);
    }
    return nextResolve(specifier, context);
  },
});

const logger = { info() {}, warn() {}, error() {} };
const page = {
  toStructuredText: () => ({ asText: () => "" }),
  toPixmap: () => ({ asPNG: () => Buffer.from("preview") }),
};
stub("mupdf", {
  Document: { openDocument: () => ({ countPages: () => 1, loadPage: () => page }) },
  ColorSpace: { DeviceRGB: {} },
});
stub("sharp", { default: () => assert.fail("Thumbnail generation was not requested") });
stub("tesseract.js", { createWorker: () => assert.fail("Indra should handle OCR") });
stub("./uploader:backfill", { uploadPdfPage: async () => null, uploadThumbnail: async () => null });
stub("./thumbnailer:backfill", { isAiWithoutPdfCompat: async () => false });
stub("./common/indra-ocr:backfill", {
  indraPython: () => "fixture", ocrPngWithIndra: async () => "",
  ocrPngsWithIndra: () => assert.fail("Embedded-text path was not requested"),
});

let backfill;
stub("./api-client:backfill", {
  claimPdfBackfillBatch: async () => ({ status: "running", assets: backfill.assets, total: 2 }),
  reportPdfBackfillProgress: async (processed, _total, _file, step) => {
    if (processed === 1 && step === "processing") backfill.rotate();
  },
  completePdfBackfillBatch: async (results) => {
    backfill.results.push(...results);
    return { remaining: 0 };
  },
});
stub("./pdf-text-sampler:backfill", {
  callAiVision: async (_image, config) => {
    backfill.keys.push(config.openAiApiKey);
    return "transcribed text";
  },
});

for (const agent of ["bridge", "windows"]) {
  test(`${agent} PDF backfill uses the new heartbeat key on its second file`, async (t) => {
    const root = await mkdtemp(join(tmpdir(), "pdf-key-rotation-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const base = new URL(`../apps/${agent}-agent/src/`, import.meta.url);
    const { runPdfBackfill } = await import(new URL("pdf-backfill.ts", base));

    // Evaluate the real dispatch callback without starting the agent or its timers.
    const index = await readFile(new URL("index.ts", base), "utf8");
    const callback = index.match(/^  runPdfBackfill: (.*\n[\s\S]*?^  (?:\}\)|\})),/m)?.[1];
    assert.ok(callback);
    const context = {
      runPdfBackfill, config: { nasContainerMountRoot: root }, cloudNasMountPath: root,
      cloudAiModels: [], cloudPdfExtractionConfig: null, cloudAiTaskModels: {}, cloudModelPool: null,
      cloudGoogleAiApiKey: "", cloudAnthropicApiKey: "", cloudOpenRouterApiKey: "",
      cloudOpenAiApiKey: "before", cloudOpenAiRoute: "direct", cloudMetaApiKey: "", cloudScaleDownApiKey: "",
    };
    const assets = ["first.pdf", "second.pdf"].map((filename) => ({
      id: filename, filename, relative_path: filename, needs_thumbnail: false,
    }));
    await Promise.all(assets.map(({ filename }) => writeFile(join(root, filename), "fixture")));
    backfill = {
      assets, keys: [], results: [],
      rotate() {
        const keys = applyCentralAiKeys({ openai: context.cloudOpenAiApiKey }, {
          openai_api_key: "after", key_status: { openai: "ok" },
        }, logger);
        context.cloudOpenAiApiKey = keys.openai;
      },
    };
    await runInNewContext(`(${callback})()`, context);
    assert.deepEqual(backfill.keys, ["before", "after"]);
    assert.deepEqual(backfill.results.map((row) => row.extraction_method), ["ai_vision", "ai_vision"]);
  });
}

let worker;
stub("@supabase/supabase-js", {
  SupabaseClient: class {},
  createClient: () => ({
    schema() { return this; },
    from(table) {
      let key, ids, range;
      const query = {
        eq(column, value) { if (column === "key") key = value; return query; },
        in(column, values) { if (column === "asset_id" || column === "id") ids = values; return query; },
        range(start, end) { range = [start, end]; return query; },
        upsert(row) { worker.pending = row.value; return query; },
        single: async () => ({ data: worker.asset, error: null }),
        maybeSingle: async () => ({ data: key === "AI_TASK_MODELS" ? { value: worker.models } : key === worker.pendingKey ? { value: worker.pending } : null, error: null }),
        then(resolve, reject) {
          let data = key === undefined && table === "admin_config"
            ? [{ key: "OPENAI_ROUTE", value: worker.route }] : worker.rows[table] ?? [];
          if (range) data = data.slice(range[0], range[1] + 1);
          if (ids) data = data.filter((row) => ids.includes(row.asset_id ?? row.id));
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
      };
      for (const method of ["select", "or", "not", "neq", "order", "limit", "gt", "gte", "is", "insert", "update", "delete"]) {
        query[method] = () => query;
      }
      return query;
    },
    rpc: async (name) => ({ data: name === "get_ai_model_routes" ? worker.routes : [], error: null }),
  }),
});
stub("undici", { Agent: class {}, fetch: () => assert.fail("Unexpected undici request") });
stub("@anthropic-ai/sdk", { default: class {
  static APIError = Error;
  constructor({ apiKey, baseURL = "https://api.anthropic.com" }) {
    this.messages = {
      create: async ({ model }) => {
        worker.calls.push(baseURL === "https://api.anthropic.com" ? ["anthropic", apiKey, model] : [`${baseURL}/v1/messages`, apiKey, model]);
        return { id: "message", model, stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(worker.response ?? worker.tags) }], usage: {} };
      },
      batches: {
        create: async () => {
          worker.calls.push([`${baseURL}/v1/messages/batches`, apiKey]);
          return { id: "fixture-batch" };
        },
        retrieve: async (id) => {
          worker.calls.push([`${baseURL}/v1/messages/batches/${id}`, apiKey]);
          return { processing_status: "in_progress" };
        },
      },
    };
  }
} });

process.env.SUPABASE_URL = "http://localhost";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
const { setSharedPopdamKeysForTests } = await import("../apps/worker/src/shared-ai-config.ts");
const { handleBulkAiTag } = await import("../apps/worker/src/handlers/ai-tagging.ts");
const { handleClassifyErpCategories } = await import("../apps/worker/src/handlers/erp.ts");
const assetId = "123e4567-e89b-42d3-a456-426614174000";
const thumbnail = "https://example.invalid/asset.png";

function setupWorker(t, provider, model, route = "direct") {
  setSharedPopdamKeysForTests({ [provider]: "fixture-key" });
  t.after(() => setSharedPopdamKeysForTests(null));
  worker = {
    calls: [], route,
    routes: provider === "straitly" || provider === "openrouter"
      ? [{ model_id: model, provider_endpoint: provider === "straitly" ? "straitly-direct" : provider }] : [],
    models: { vision_tagging: model, text_classification: model, erp_classification_batch: model },
    asset: { id: assetId, filename: "test.png", relative_path: "test.png", file_type: "png", thumbnail_url: thumbnail, tags: [] },
    rows: {},
    tags: {
      asset_tags: ["plant", "flower", "leaf", "garden"].map((tag) => ({
        tag, category: "visible_content", confidence: 0.9, evidence: [tag],
      })),
      ai_description: "A plant illustration", scene_description: "Flowers and leaves", content_type: "source_art",
    },
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url === thumbnail) return new Response("preview", { headers: { "content-type": "image/png" } });
    worker.calls.push([url, new Headers(options?.headers).get("authorization")]);
    const content = JSON.stringify(worker.response ?? worker.tags);
    return Response.json({ choices: [{ message: { content } }] });
  });
}

for (const [index, [provider, model, route, destination]] of [
  ["anthropic", "anthropic-direct/test", "direct", "anthropic"],
  ["openai", "openai-direct/test", "openrouter", "https://api.openai.com/v1/chat/completions"],
  ["openai", "openai/test", "direct", "https://api.openai.com/v1/chat/completions"],
  ["openrouter", "openai/gpt-6-luna", "direct", "https://openrouter.ai/api/v1/chat/completions"],
  ["straitly", "openai/gpt-test", "openrouter", "https://api.straitly.ai/v1/chat/completions"],
  ["straitly", "anthropic/claude-sonnet-5-5", "direct", "https://api.straitly.ai/v1/chat/completions"],
  ["straitly", "openai/gpt-6-luna:batch", "direct", "https://api.straitly.ai/v1/chat/completions"],
  ["straitly", "anthropic/claude-haiku-4.5:batch", "direct", "https://api.straitly.ai/v1/chat/completions"],
  ["straitly", "anthropic-direct/claude-haiku-5-5:batch", "direct", "https://api.straitly.ai/v1/messages"],
].entries()) {
  test(`image tagging reaches ${model} with only its provider key`, async (t) => {
    t.mock.method(Date, "now", () => 1_800_000_000_000 + index * 120_000);
    setupWorker(t, provider, model, route);
    const result = await handleBulkAiTag({ status: "running", params: { asset_ids: [assetId] } }, true);
    const expected = destination.endsWith("/v1/messages")
      ? [destination, "fixture-key", "claude-haiku-5-5"]
      : provider === "anthropic" ? [destination, "fixture-key", "test"] : [destination, "Bearer fixture-key"];
    assert.equal(result.tagged, 1, JSON.stringify(result));
    assert.deepEqual(worker.calls, [expected]);
  });
}

for (const [index, [provider, model, host]] of [
  ["openai", "openai-direct/test", "api.openai.com"],
  ["straitly", "openai/gpt-6-luna", "api.straitly.ai"],
  ["straitly", "anthropic/claude-haiku-4.5", "api.straitly.ai"],
  ["anthropic", "anthropic/claude-haiku-4.5", "api.anthropic.com"],
].entries()) {
  test(`ERP classification reaches ${model} with only its provider key`, async (t) => {
    t.mock.method(Date, "now", () => 1_800_001_000_000 + index * 120_000);
    setupWorker(t, provider, model, "openrouter");
    worker.rows.plm_item_list = [{
      id: "item", source_id: "SKU", source_system: "coldlion", division_code: "D",
      style_number: "SKU", item_description: "Wall-mounted canvas",
    }];
    worker.rows.pim_item_picker = [{ item_id: "canonical", item_number: "SKU", source_system: "coldlion", division_code: "D" }];
    worker.rows.assets = [{ sku: "SKU", division_code: "D" }];
    worker.response = { category: "Wall", confidence: 0.9, rationale: "Wall-mounted canvas" };
    const result = await handleClassifyErpCategories({ status: "running" });
    assert.equal(result.classified, 1, JSON.stringify(result));
    assert.deepEqual(worker.calls, provider === "anthropic"
      ? [["anthropic", "fixture-key", "claude-haiku-4-5"]]
      : [[`https://${host}/v1/chat/completions`, "Bearer fixture-key"]]);
  });
}

test("Straitly Haiku rejects truncated and empty PDF transcriptions", async (t) => {
  const { callPdfAiVision } = await import("../packages/agent-common/src/pdf-ai-vision.ts");
  const config = {
    models: [], pdf_extraction: null, googleApiKey: "", anthropicApiKey: "", openRouterApiKey: "",
    straitlyApiKey: "fixture-key", aiTaskModels: { pdf_extraction: "anthropic-direct/claude-haiku-5-5" },
  };
  const deps = { loadAnthropicSdk: () => null, metaDirectUnavailableMessage: "no lease" };
  const choices = [
    { finish_reason: "length", message: { content: "Item 123, cotton, blue" } },
    { finish_reason: "stop", message: { content: "  " } },
  ];
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "https://api.straitly.ai/v1/chat/completions");
    return Response.json({ choices: [choices.shift()] });
  });
  const page = Buffer.from("fixture");
  await assert.rejects(callPdfAiVision(page, config, deps), /output token limit/);
  await assert.rejects(callPdfAiVision(page, config, deps), /empty PDF transcription/);
  assert.equal(choices.length, 0);
});

const { handleRichPdfExtract, PENDING_BATCH_KEY } = await import("../apps/worker/src/handlers/rich-pdf.ts");

function setupRichPdf(t, provider, model, count) {
  setupWorker(t, provider, model);
  worker.models.rich_pdf_extraction = model;
  worker.pendingKey = PENDING_BATCH_KEY;
  worker.rows.pdf_text_samples = Array.from({ length: count }, (_, i) => ({
    asset_id: String(i), filename: "tech pack.pdf", extracted_text: "Tech pack text",
  }));
  worker.rows.assets = worker.rows.pdf_text_samples.map(({ asset_id: id }) => ({ id }));
  worker.response = { season: "FW26" };
}

test("Rich PDF bounds Straitly calls and resumes partway through a short scan window", async (t) => {
  t.mock.method(Date, "now", () => 1_800_009_000_000);
  setupRichPdf(t, "straitly", "claude-haiku-5-5", 25);
  worker.rows.pdf_text_samples[4].filename = "unrelated.jpg";
  const first = await handleRichPdfExtract({ status: "running" });
  assert.equal(first.ok, true, first.error);
  assert.equal(first.processed, 20);
  assert.equal(first.nextOffset, 21);
  assert.equal(first.done, false);
  assert.equal(worker.calls.length, 20);

  const second = await handleRichPdfExtract({ status: "running", cursor: first.nextOffset });
  assert.equal(second.ok, true, second.error);
  assert.equal(second.processed, 4);
  assert.equal(second.nextOffset, 25);
  assert.equal(second.done, true);
  assert.equal(worker.calls.length, 24);
  assert.ok(worker.calls.every(([url, key]) => url === "https://api.straitly.ai/v1/messages" && key === "fixture-key"));
});

test("Rich PDF reads Haiku with only the Anthropic key", async (t) => {
  t.mock.method(Date, "now", () => 1_800_010_000_000);
  setupRichPdf(t, "anthropic", "claude-haiku-4.5", 1);
  const result = await handleRichPdfExtract({ status: "running" });
  assert.equal(result.processed, 1, JSON.stringify(result));
  assert.deepEqual(worker.calls, [["anthropic", "fixture-key", "claude-haiku-4-5"]]);
});

test("Rich PDF submits and polls on Anthropic even after switching the reader to Haiku", async (t) => {
  let now = 1_800_011_000_000;
  t.mock.method(Date, "now", () => now);
  setupRichPdf(t, "anthropic", "claude-sonnet-5-5", 1);
  const submitted = await handleRichPdfExtract({ status: "running" });
  assert.equal(submitted.ok, true, submitted.error);
  assert.equal(submitted.submitted, 1);
  worker.models.rich_pdf_extraction = "claude-haiku-5-5";
  const submittedAt = Date.parse(worker.pending.submitted_at);
  now = submittedAt + 30_000;
  const polled = await handleRichPdfExtract({ status: "running" });
  assert.equal(polled.ok, true, polled.error);
  assert.equal(polled.batch_waiting, 1);
  assert.deepEqual(worker.calls, [
    ["https://api.anthropic.com/v1/messages/batches", "fixture-key"],
    ["https://api.anthropic.com/v1/messages/batches/fixture-batch", "fixture-key"],
  ]);
});

test("OpenAI credit exhaustion sends a bare non-Luna model to Straitly", async (t) => {
  t.mock.method(Date, "now", () => 1_800_012_000_000);
  setupWorker(t, "openai", "openai-direct/gpt-test");
  setSharedPopdamKeysForTests({ openai: "direct-key", straitly: "fallback-key" });
  const { chatCompletion } = await import("../apps/worker/src/openrouter.ts");
  const calls = [];
  globalThis.fetch.mock.mockImplementation(async (url, options) => {
    calls.push([url, new Headers(options.headers).get("authorization"), JSON.parse(options.body).model]);
    if (calls.length === 1) return Response.json({ error: { code: "insufficient_quota" } }, { status: 429 });
    return Response.json({ choices: [{ message: { content: "ok" } }] });
  });
  const result = await chatCompletion("", { model: "openai-direct/gpt-test", messages: [{ role: "user", content: "Hello" }] });
  assert.equal(result.content, "ok");
  assert.deepEqual(calls, [
    ["https://api.openai.com/v1/chat/completions", "Bearer direct-key", "gpt-test"],
    ["https://api.straitly.ai/v1/chat/completions", "Bearer fallback-key", "gpt-test"],
  ]);
});
