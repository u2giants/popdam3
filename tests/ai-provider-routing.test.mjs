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
      let key;
      const query = {
        eq(column, value) { if (column === "key") key = value; return query; },
        single: async () => ({ data: worker.asset, error: null }),
        maybeSingle: async () => ({ data: key === "AI_TASK_MODELS" ? { value: worker.models } : null, error: null }),
        then(resolve, reject) {
          const data = key === undefined && table === "admin_config"
            ? [{ key: "OPENAI_ROUTE", value: worker.route }] : worker.rows[table] ?? [];
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
      };
      for (const method of ["select", "in", "or", "not", "neq", "order", "limit", "gt", "is", "insert", "update", "delete"]) {
        query[method] = () => query;
      }
      return query;
    },
    rpc: async () => ({ data: [], error: null }),
  }),
});
stub("undici", { Agent: class {}, fetch: () => assert.fail("Unexpected undici request") });
stub("@anthropic-ai/sdk", { default: class {
  static APIError = Error;
  constructor({ apiKey }) {
    this.messages = { create: async () => {
      worker.calls.push(["anthropic", apiKey]);
      return { id: "message", model: "test", content: [{ type: "text", text: JSON.stringify(worker.tags) }], usage: {} };
    } };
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
].entries()) {
  test(`image tagging reaches ${model} with only its provider key`, async (t) => {
    t.mock.method(Date, "now", () => 1_800_000_000_000 + index * 120_000);
    setupWorker(t, provider, model, route);
    const result = await handleBulkAiTag({ status: "running", params: { asset_ids: [assetId] } }, true);
    const expected = [destination, provider === "openai" ? "Bearer fixture-key" : "fixture-key"];
    assert.equal(result.tagged, 1, JSON.stringify(result));
    assert.deepEqual(worker.calls, [expected]);
  });
}

test("ERP classification reaches OpenAI directly with only an OpenAI key", async (t) => {
  t.mock.method(Date, "now", () => 1_800_001_000_000);
  setupWorker(t, "openai", "openai-direct/test", "openrouter");
  worker.rows.plm_item_list = [{
    id: "item", source_id: "SKU", source_system: "coldlion", division_code: "D",
    style_number: "SKU", item_description: "Wall-mounted canvas",
  }];
  worker.rows.pim_item_picker = [{ item_id: "canonical", item_number: "SKU", source_system: "coldlion", division_code: "D" }];
  worker.rows.assets = [{ sku: "SKU", division_code: "D" }];
  worker.response = { category: "Wall", confidence: 0.9, rationale: "Wall-mounted canvas" };
  const result = await handleClassifyErpCategories({ status: "running" });
  assert.equal(result.classified, 1, JSON.stringify(result));
  assert.deepEqual(worker.calls, [["https://api.openai.com/v1/chat/completions", "Bearer fixture-key"]]);
});
