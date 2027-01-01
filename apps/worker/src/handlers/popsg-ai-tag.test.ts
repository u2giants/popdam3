import test from "node:test";
import assert from "node:assert/strict";
import { handlePopSGAiTag, loadLicensedNamesFromClient, popsgTagRun, popsgVisionTags, recordPopSGHost, resetPopSGHostTallyForTests, tagPopSGFile, type LicensedNameCatalog, type PopSGAiTagDeps, type PopSGTagOutcome, type PopSGVisionFile } from "./popsg-ai-tag.js";
import { CharacterReferenceValidationError, callTagAssetModel, validateTagAssetData } from "./ai-tagging-shared.js";
import { POPSG_TAG_SCHEMA_NAME, popSGTagSchemaForCharacters, validatePopSGTagData } from "./popsg-tag-contract.js";
import { BatchSchemaValidationError } from "../batch-result-repair.js";
import { ColabVisionApiError, getColabVisionConfig, resetColabVisionConfigCacheForTests } from "../colab-vision-api.js";
import { META_MUSE_CONTRIBUTOR_MODEL, MetaModelApiError } from "../meta-model-api.js";
import { OpenRouterError } from "../openrouter.js";
import { ZAI_CODING_URL, ZaiCodingError, resetZaiCodingForTests, setZaiCodingForTests, setZaiCodingOnlyForTests } from "../zai-coding.js";
import { logger } from "../logger.js";
import type { OpState } from "../types.js";
import { setCentralModelsForTests, setSharedPopdamKeysForTests } from "../shared-ai-config.js";
import { setModelPoolForTests } from "../model-pool.js";
import { resetCapabilityCacheForTests } from "../model-capabilities.js";
import { resetProviderRegistryForTests, setProviderRegistryForTests } from "../provider-registry.js";
import { setModelRoutesForTests } from "../ai-endpoint-route.js";
import { setStraitlyRoutingForTests } from "../provider-api-key.js";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../database.types.js";

import { buildResultMessage, mergeProgress } from "../operation-progress.js";

const [a, b, c, d] = [1, 2, 3, 4].map(n => `00000000-0000-4000-8000-00000000000${n}`);
const cfg = { models: ["z-ai/glm-5.3-flash"], run_id: "popsg-1", discover: true, untagged_only: true, concurrency: 4 };
const file = (id: string): PopSGVisionFile => ({ id, filename: `${id}.ai`, relative_path: `x/${id}.ai`, file_extension: "ai", licensor_name: "Synthetic Licensor", property_folder: null, style_guide_folder: null, thumbnail_url: "https://t/x.jpg" });
const op = (cursor: unknown = null, run_id = "popsg-1") => ({ status: "running", run_id, cursor } as unknown as OpState);

const sampleUuid = (n: number) => `abcdef00-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const sampleConfig = {
  mode: "sample", run_id: "synthetic-sample", models: ["meta-direct/muse-ember-1.1"], concurrency: 2,
  sample_file_ids: [sampleUuid(1)],
};
const sampleOp = (cursor: unknown = 0): OpState => ({
  ...op(cursor, sampleConfig.run_id), params: { rule_version: "vision-v2" },
  progress: { pass_last_tagged_at: Date.now(), pass_retryable_failures: 1 },
});

test("invalid PopSG sample settings fail before candidate fetch or model lookup", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => assert.fail("unexpected database request"));
  const cases: Array<[string, Record<string, unknown>, RegExp]> = [
    ["empty list", { sample_file_ids: [] }, /unique UUIDs/],
    ["non-array", { sample_file_ids: a }, /unique UUIDs/],
    ["null list", { sample_file_ids: null }, /unique UUIDs/],
    ["malformed UUID", { sample_file_ids: ["invalid"] }, /unique UUIDs/],
    ["non-string ID", { sample_file_ids: [1] }, /unique UUIDs/],
    ["case-insensitive duplicate", { sample_file_ids: [sampleUuid(1), sampleUuid(1).toUpperCase()] }, /unique UUIDs/],
    ["oversize list", { sample_file_ids: Array.from({ length: 301 }, (_, i) => sampleUuid(i)) }, /unique UUIDs/],
    ["missing list", { sample_file_ids: undefined }, /unique UUIDs/],
    ["unknown mode", { mode: "other" }, /mode/],
    ["discover mode with list", { mode: "discover", discover: true }, /mode/],
    ["missing run ID", { run_id: undefined }, /run_id/],
    ["mismatched run ID", { run_id: "other" }, /run_id/],
    ["config discover flag", { discover: true }, /refuses discover:true/],
    ["untagged-only sample", { untagged_only: true }, /refuses untagged_only:true/],
    ["low concurrency", { concurrency: 1 }, /concurrency/],
    ["high concurrency", { concurrency: 49 }, /concurrency/],
    ["fractional concurrency", { concurrency: 2.5 }, /concurrency/],
    ["missing models", { models: [] }, /distinct synchronous/],
    ["duplicate models", { models: [sampleConfig.models[0], sampleConfig.models[0]] }, /distinct synchronous/],
    ["invalid model", { models: ["invalid"] }, /distinct synchronous/],
    ["too many models", { models: [1, 2, 3, 4, 5].map(n => `example/model-${n}`) }, /distinct synchronous/],
  ];
  for (const [label, overrides, error] of cases) {
    const result = await handlePopSGAiTag(sampleOp(), { config: { ...sampleConfig, ...overrides } });
    assert.equal(result.ok, false, label);
    assert.equal(result.done, false, label);
    assert.equal(result.error_stage, "candidate_fetch", label);
    assert.match(result.error ?? "", error, label);
  }
  for (const run_id of [undefined, ""]) {
    const result = await handlePopSGAiTag({ ...sampleOp(), run_id }, { config: sampleConfig });
    assert.equal(result.error_stage, "candidate_fetch");
    assert.match(result.error ?? "", /run_id/);
  }
  assert.throws(() => popsgTagRun(sampleConfig, sampleConfig.run_id, sampleConfig.models[0]), /refuses automatic discovery runs/);
  assert.equal(fetch.mock.callCount(), 0);
});

test("sample configuration refuses discover operations before any database or model request", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => assert.fail("unexpected database request"));
  for (const config of [sampleConfig, { ...sampleConfig, mode: undefined }, { ...sampleConfig, sample_file_ids: undefined }]) {
    for (const [params, error] of [
      [{ automatic: true }, /refuses automatic discovery runs/],
      [{ discover: true }, /refuses discover:true/],
      [{ created_since: null }, /refuses created_since/],
    ] as const) {
      const result = await handlePopSGAiTag({ ...sampleOp(), params }, { config });
      assert.equal(result.ok, false);
      assert.equal(result.done, false);
      assert.equal(result.error_stage, "candidate_fetch");
      assert.match(result.error ?? "", error);
    }
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("sample run accepts either explicit mode or ID list and keeps legacy discover mode", () => {
  const ids = Array.from({ length: 300 }, (_, i) => sampleUuid(i));
  const config = { ...sampleConfig, mode: undefined, sample_file_ids: [...ids].reverse().map(id => id.toUpperCase()) };
  assert.deepEqual(popsgTagRun(config, config.run_id)?.sample_file_ids, ids);
  assert.equal(popsgTagRun({ ...cfg, mode: "discover" }, cfg.run_id)?.discover, true);
  assert.throws(() => popsgTagRun({ ...cfg, mode: "discover", discover: false }, cfg.run_id), /discover:true/);
});

test("sample queries each page by ID and completes a fully missing page without discovery", async (t) => {
  const ids = Array.from({ length: 300 }, (_, i) => sampleUuid(i));
  const urls: URL[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    urls.push(new URL(input instanceof Request ? input.url : String(input)));
    return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  });
  const deps: PopSGAiTagDeps = {
    config: { ...sampleConfig, concurrency: 48, sample_file_ids: ids },
    fetchPage: async () => assert.fail("unexpected discovery"),
    tagFile: async () => assert.fail("unexpected tag"),
  };
  let cursor: unknown = 0;
  for (let start = 0; start < ids.length; start += 100) {
    const result = await handlePopSGAiTag(sampleOp(cursor), deps);
    const page = ids.slice(start, start + 100);
    assert.equal(result.ok, true, result.error);
    assert.equal(result.skipped, page.length);
    assert.equal(result.nextOffset, page.at(-1));
    assert.equal(result.done, start + page.length === ids.length);
    assert.equal(result.full_pass, undefined);
    cursor = result.nextOffset;
    const url = urls.at(-1)!;
    assert.match(url.pathname, /\/style_guide_files$/);
    assert.equal(url.searchParams.get("id"), `in.(${page.join(",")})`);
    assert.equal(url.searchParams.get("is_active"), "eq.true");
    assert.equal(url.searchParams.get("thumbnail_url"), "not.is.null");
    assert.equal(url.searchParams.get("order"), "id.asc");
  }
  const exhausted = await handlePopSGAiTag(sampleOp(cursor), deps);
  assert.deepEqual(exhausted, { ok: true, done: true, tagged: 0, skipped: 0, failed: 0, failure_samples: [], skip_samples: [], nextOffset: cursor });
  assert.equal(urls.length, 3);
});

test("sample resumes in sorted ID order and re-tags completed files within each page", async () => {
  const ids = Array.from({ length: 18 }, (_, i) => sampleUuid(i));
  const seen: string[] = [];
  const pages: string[][] = [];
  const completed = new Map([[ids[0], { status: "completed", attempt_count: 3, rule_version: "vision-v2" }]]);
  let stateReads = 0;
  const deps: PopSGAiTagDeps = {
    config: { ...sampleConfig, sample_file_ids: [...ids].reverse().map(id => id.toUpperCase()) },
    fetchPage: async () => assert.fail("unexpected discovery"),
    fetchSamplePage: async page => {
      pages.push(page);
      // Include an outside ID, an ID belonging to a later page, a duplicate,
      // and omit a page's last ID to exercise cursor advancement.
      return [file(sampleUuid(99)), file(ids[17]), ...page.filter(id => id !== ids[7]).reverse().map(file), file(page[0])];
    },
    doneStates: async () => { stateReads++; return completed; },
    tagFile: async (f, model, attempts) => {
      assert.equal(model, sampleConfig.models[0]);
      assert.equal(attempts, 1);
      seen.push(f.id);
      return f.id === ids[15] ? { outcome: "failed" } : { outcome: "tagged" };
    },
  };
  let cursor: unknown = 0;
  for (const [index, expected] of [
    { done: false, skipped: 1, failed: 0, nextOffset: ids[7] },
    { done: false, skipped: 0, failed: 1, nextOffset: ids[15] },
    { done: true, skipped: 0, failed: 0, nextOffset: ids[17] },
  ].entries()) {
    const result = await handlePopSGAiTag(sampleOp(cursor), deps);
    assert.equal(result.ok, true, result.error);
    assert.equal(result.done, expected.done);
    assert.equal(result.nextOffset, expected.nextOffset);
    assert.equal(result.skipped, expected.skipped);
    assert.equal(result.failed, expected.failed);
    assert.equal(result.full_pass, undefined);
    assert.deepEqual(pages[index], ids.slice(index * 8, index * 8 + 8));
    cursor = result.nextOffset;
  }
  assert.equal(stateReads, 0);
  assert.deepEqual(seen, ids.filter(id => id !== ids[7]));
});

test("a Meta refusal stops the sample without advancing its cursor", async () => {
  const result = await handlePopSGAiTag(sampleOp(), {
    config: sampleConfig,
    fetchSamplePage: async ids => ids.map(file),
    tagFile: async () => ({ outcome: "refused" }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.done, false);
  assert.equal(result.error_stage, "model_inference");
  assert.equal(result.nextOffset, undefined);
  assert.equal(result.failed, 0);
  assert.equal(result.full_pass, undefined);
});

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
  }, "m", licensedNames({ properties: ["example show"], multiWordCharacters: ["example hero", "other hero"] }), guide);
  assert.deepEqual(rows.map(r => [r.normalized, r.facet]), [["example hero", "character"], ["tree", "other"]]);
});

function licensedNames(names: Partial<Record<keyof LicensedNameCatalog, string[]>>): LicensedNameCatalog {
  return {
    licensors: new Set(names.licensors),
    properties: new Set(names.properties),
    multiWordCharacters: new Set(names.multiWordCharacters),
    singleWordCharacters: new Set(names.singleWordCharacters),
  };
}

const catalogRows: Record<string, Record<string, string>[]> = {
  licensor: [{ name: "Synthetic Licensor" }],
  property: [{ name: "Example Show", short_name: "Example Short", nickname: "Example Nickname", submission_property_name: "Example Submission" }],
  character: [{ name: "Synthetic Hero" }],
  character_alias: ["Twin Hero", "cat", "red", "ox", "ai"].map(alias => ({ alias })),
};

// Answer the real client's column selection so missing loader fields cannot pass.
function catalogResponse(url: URL): Response {
  const table = url.pathname.split("/").at(-1) ?? "";
  assert.ok(catalogRows[table], `Unexpected catalog table: ${table}`);
  const columns = (url.searchParams.get("select") ?? "").split(",");
  return Response.json(catalogRows[table].map(row => Object.fromEntries(columns.map(column => [column, row[column]]))));
}

function loadSyntheticNames(): Promise<LicensedNameCatalog> {
  const client = createClient<Database>("https://catalog.example.test", "test", {
    auth: { persistSession: false },
    global: { fetch: async input => catalogResponse(new URL(String(input))) },
  });
  return loadLicensedNamesFromClient(client);
}

test("drops licensor, property, and multiword character names across all categories (including compounds)", async () => {
  const names = await loadSyntheticNames();
  const blocked = ["Synthetic Licensor", "Synthetic Licensor badge", "Example Show", "Example Show logo",
    "Synthetic Hero", "Synthetic Hero sketch", "Twin Hero", "Twin Hero pattern"];
  const guide = {
    characters: [{ id: a, name: "Synthetic Hero" }],
    allowedNames: new Set(["synthetic licensor", "example show", "synthetic hero", "twin hero"]),
  };
  for (const category of ["color", "file_type", "technique", "visible_content", "other"]) {
    const rows = popsgVisionTags({ asset_tags: [...blocked, "tree"].map(tag => ({ tag, category })) }, "m", names, guide);
    assert.deepEqual(rows.map(row => row.normalized), ["tree"], category);
  }
});

test("blocks single-word allowlisted term when it overlaps with a licensor or property name", () => {
  const asset_tags = [{ tag: "red", category: "color" }, { tag: "art", category: "technique" }];
  const singleWordCharacters = ["red", "art"];
  assert.equal(popsgVisionTags({ asset_tags }, "m", licensedNames({ singleWordCharacters })).length, 2);
  const names = licensedNames({ properties: ["red"], licensors: ["art"], singleWordCharacters });
  assert.deepEqual(popsgVisionTags({ asset_tags }, "m", names), []);
});

test("allows single-word character collisions only for exact approved visual tags and rejects mislabeled characters", () => {
  const names = licensedNames({ singleWordCharacters: ["hero", "dark", "navy", "red", "art", "vector"] });
  const tags = (category: string, ...terms: string[]) => terms.map(tag => ({ tag, category }));
  const asset_tags = [
    ...tags("color", "Hero", "dark", "navy blue", "red", "red cape"),
    ...tags("visible_content", "art"),
    ...tags("technique", "line art", "vector", "vector badge"),
    ...tags("file_type", "art"),
  ];
  assert.deepEqual(popsgVisionTags({ asset_tags }, "m", names).map(row => [row.normalized, row.facet]), [
    ["navy blue", "color"], ["red", "color"], ["line art", "style"], ["vector", "style"], ["art", "asset_type"],
  ]);
});

test("enforces word boundaries and 3-char alias threshold without dropping unrelated substrings", async () => {
  const names = await loadSyntheticNames();
  assert.deepEqual(names.singleWordCharacters, new Set(["cat", "red"]));
  const asset_tags = ["cat", "cat badge", "red", "red cape", "ox", "ai", "category", "centered"]
    .map(tag => ({ tag, category: "other" }));
  assert.deepEqual(popsgVisionTags({ asset_tags }, "m", names).map(row => row.normalized), ["ox", "ai", "category", "centered"]);
});

test("filters compound tags using every property name field loaded from the catalog", async () => {
  const names = await loadSyntheticNames();
  assert.deepEqual(names.properties, new Set(["example show", "example short", "example nickname", "example submission"]));
  const asset_tags = ["Example Show logo", "Example Short badge", "Example Nickname logo", "Example Submission sketch", "tree"]
    .map(tag => ({ tag, category: "other" }));
  assert.deepEqual(popsgVisionTags({ asset_tags }, "m", names).map(row => row.normalized), ["tree"]);
});

const visualPayload = {
  asset_tags: [
    { tag: "tree", category: "visible_content", confidence: 0.9, evidence: ["branch silhouette"] },
    { tag: "navy blue", category: "color", confidence: 0.9, evidence: ["blue fill"] },
    { tag: "line art", category: "technique", confidence: 0.9, evidence: ["thin outlines"] },
    { tag: "source art", category: "file_type", confidence: 0.9, evidence: ["layered design"] },
  ],
  character_ids: [],
};

test("accepts slim PopSG payload and enforces empty catalog & foreign character UUID rejection across validation paths", () => {
  const jsonObject: unknown = JSON.parse(JSON.stringify({ asset_tags: visualPayload.asset_tags }));
  assert.ok(jsonObject && typeof jsonObject === "object");
  const missingIds = { ...jsonObject };
  assert.throws(() => validatePopSGTagData(missingIds, []), BatchSchemaValidationError);
  assert.deepEqual(validatePopSGTagData({ ...missingIds, character_ids: [] }, []), { value: visualPayload, dropped: [] });
  assert.throws(() => validateTagAssetData(visualPayload, "structured"), /ai_description.*scene_description.*content_type/);
  const { properties } = popSGTagSchemaForCharacters([]);
  assert.equal((properties as { character_ids: { maxItems: number } }).character_ids.maxItems, 0);
  for (const binding of [[], [a]]) {
    assert.throws(() => validatePopSGTagData({ ...visualPayload, character_ids: [b] }, binding), CharacterReferenceValidationError);
  }
  assert.deepEqual(validatePopSGTagData({ ...visualPayload, character_ids: [a] }, [a]).value.character_ids, [a]);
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

test("fails attempt cleanly when post-filter strips every usable tag", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(init?.method, "GET");
    return catalogResponse(url);
  });
  const writeState = t.mock.fn(async (_id: string, _fields: Record<string, unknown>) => {});
  const tagData = {
    ...visualPayload,
    asset_tags: ["Synthetic Licensor badge", "Example Show logo", "Synthetic Hero", "Twin Hero pattern"]
      .map(tag => ({ ...visualPayload.asset_tags[0], tag })),
  };
  const result = await tagPopSGFile(file(a), cfg.models[0], 2, [], {
    ...refusalDeps,
    callModel: async () => ({ tagData, outputMode: "json_object", retryCount: 0, attempts: [] }),
    writeState,
  });
  assert.deepEqual(result, { outcome: "failed", error: "AI call error: No usable tags" });
  assert.deepEqual(writeState.mock.calls.map(call => call.arguments), [[a, {
    status: "failed", attempt_count: 2, error_code: "ai_call", error_detail: "No usable tags",
  }]]);
  assert.deepEqual(fetch.mock.calls.map(call => new URL(String(call.arguments[0])).pathname.split("/").at(-1)),
    Object.keys(catalogRows));
});

test("tagPopSGFile prompt excludes folder metadata and carries explicit no-copy-from-filename rule", async (t) => {
  const hostileFile = {
    ...file(a), relative_path: "LicensorA/PropertyB/StyleGuide/art_01.psd",
    licensor_name: "LicensorA", property_folder: "PropertyB", style_guide_folder: "StyleGuide",
    filename: "art_01.psd", file_extension: "psd",
  };
  const callModel = t.mock.fn<typeof callTagAssetModel>(async () => ({
    tagData: visualPayload, outputMode: "json_object", retryCount: 0, attempts: [],
  }));
  const result = await tagPopSGFile(hostileFile, cfg.models[0], 1, [], {
    fetchImageData: refusalDeps.fetchImageData, loadCatalog: refusalDeps.loadCatalog,
    getApiKey: refusalDeps.getApiKey, callModel, saveTags: async () => {},
  });
  assert.equal(result.outcome, "tagged");
  assert.equal(callModel.mock.callCount(), 1);
  const [, , messages, , , , , , options] = callModel.mock.calls[0].arguments;
  assert.deepEqual(messages.map(message => message.role), ["system", "user"]);
  for (const forbidden of ["LicensorA", "PropertyB", "StyleGuide", "Path:", "ai_description", "scene_description", "content_type"]) {
    assert.ok(!JSON.stringify(messages).includes(forbidden), forbidden);
  }
  assert.match(String(messages[0].content), /Use the filename and file extension only for format\/layout cues.*never copy licensor, property, studio, brand, or character names from the filename into asset_tags\./);
  assert.match(String(messages[0].content), /art_01\.psd/);
  assert.equal(options?.schemaName, "popsg_tag_asset");
});

const metaModel = "meta-direct/muse-ember-1.1";
const metaEndpoint = "https://api.meta.ai/v1/responses";
const metaResponse = (payload: unknown) => Response.json({
  status: "completed",
  output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(payload) }] }],
});

type ProviderRequestBody = {
  tools?: Array<{ name: string; input_schema: unknown }>;
  tool_choice?: unknown;
  response_format?: { type: string; json_schema?: { name: string; schema: unknown } };
  text?: { format: { name: string; schema: unknown } };
};

test("a pooled Meta Direct config reaches Meta with its configured key, while a bare model fails before discovery", async (t) => {
  setModelPoolForTests({ "meta-direct": [metaModel] });
  setSharedPopdamKeysForTests({ meta: "synthetic-meta-key" });
  t.after(() => {
    setModelPoolForTests(null);
    setSharedPopdamKeysForTests(null);
  });
  const fetch = t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, _init?: RequestInit) => {
    assert.equal(String(input), metaEndpoint);
    return metaResponse(visualPayload);
  });
  const config = { models: [metaModel], run_id: "popsg-meta-1", discover: true, concurrency: 2 };
  const fetchPage = t.mock.fn(async () => [file(a)]);
  const saveTags = t.mock.fn(async (candidate: PopSGVisionFile, _data: Record<string, unknown>, model: string) => {
    assert.equal(candidate.id, a);
    assert.equal(model, metaModel);
  });
  const deps: PopSGAiTagDeps = {
    config, fetchPage, doneStates: async () => new Map(),
    tagFile: (candidate, model, attempts) => tagPopSGFile(candidate, model, attempts, [], {
      fetchImageData: refusalDeps.fetchImageData, loadCatalog: refusalDeps.loadCatalog,
      saveTags, writeState: async () => {},
    }),
  };
  const run = op(null, config.run_id);
  const result = await handlePopSGAiTag(run, deps);
  assert.equal(result.ok, true);
  assert.equal(result.tagged, 1);
  assert.equal(fetchPage.mock.callCount(), 1);
  assert.equal(fetch.mock.callCount(), 1);
  const [, init] = fetch.mock.calls[0].arguments;
  assert.equal(new Headers(init?.headers).get("authorization"), "Bearer synthetic-meta-key");
  assert.equal(JSON.parse(String(init?.body)).model, "muse-ember-1.1");
  assert.deepEqual(saveTags.mock.calls.map(call => [call.arguments[0].id, call.arguments[2]]), [[a, metaModel]]);

  fetchPage.mock.resetCalls();
  const bare = await handlePopSGAiTag(run, { ...deps, config: { ...config, models: ["muse-ember-1.1"] } });
  assert.equal(bare.ok, false);
  assert.equal(fetchPage.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 1);
});

test("threads PopSG schema and validator overrides through z.ai, Anthropic direct, and OpenRouter/Meta paths", async (t) => {
  const zaiModel = cfg.models[0];
  const anthropicModel = "anthropic-direct/claude-sonnet-5-5";
  const openRouterModel = "example/vision-model";
  const anthropicEndpoint = "https://api.anthropic.com/v1/messages";
  const openRouterEndpoint = "https://openrouter.ai/api/v1/chat/completions";
  const schema = popSGTagSchemaForCharacters([]);
  const cases = [
    { name: "z.ai coding only", model: zaiModel, endpoint: ZAI_CODING_URL, mode: "json_object" },
    { name: "z.ai coding key acquired", model: zaiModel, endpoint: ZAI_CODING_URL, mode: "json_object" },
    { name: "Anthropic direct", model: anthropicModel, endpoint: anthropicEndpoint, mode: "tool_named" },
    { name: "OpenRouter", model: openRouterModel, endpoint: openRouterEndpoint, mode: "json_schema" },
    { name: "Meta direct", model: metaModel, endpoint: metaEndpoint, mode: "json_schema" },
  ];

  for (const provider of cases) {
    await t.test(provider.name, async (subtest) => {
      if (provider.endpoint === anthropicEndpoint) {
        const previousBaseUrl = process.env.ANTHROPIC_BASE_URL;
        process.env.ANTHROPIC_BASE_URL = new URL(anthropicEndpoint).origin;
        subtest.after(() => {
          if (previousBaseUrl === undefined) delete process.env.ANTHROPIC_BASE_URL;
          else process.env.ANTHROPIC_BASE_URL = previousBaseUrl;
        });
      }
      setModelPoolForTests({ openrouter: [zaiModel, openRouterModel], "anthropic-direct": [anthropicModel], "meta-direct": [metaModel] });
      setSharedPopdamKeysForTests({ anthropic: "synthetic-anthropic-key" });
      setModelRoutesForTests([]);
      setStraitlyRoutingForTests("off");
      setProviderRegistryForTests({});
      resetCapabilityCacheForTests();
      resetZaiCodingForTests();
      setZaiCodingOnlyForTests(provider.name === "z.ai coding only");
      if (provider.endpoint === ZAI_CODING_URL) setZaiCodingForTests("synthetic-zai-key", 4);
      subtest.after(() => {
        setModelPoolForTests(null);
        setSharedPopdamKeysForTests(null);
        setModelRoutesForTests(null);
        setStraitlyRoutingForTests(null);
        resetProviderRegistryForTests();
        resetCapabilityCacheForTests();
        resetZaiCodingForTests();
      });

      let payload: Record<string, unknown> = visualPayload;
      let lastEndpoint = "";
      const requests: Array<{ endpoint: string; body: ProviderRequestBody; headers: Headers }> = [];
      subtest.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
        const endpoint = String(input);
        if (endpoint.startsWith("http://localhost/rest/v1/admin_config?")) return Response.json(null);
        if (endpoint === "https://openrouter.ai/api/v1/models/user") {
          return Response.json({ data: [zaiModel, openRouterModel].map(id => ({
            id, architecture: { input_modalities: ["text", "image"] }, supported_parameters: ["structured_outputs", "response_format"],
          })) });
        }
        assert.ok(endpoint === provider.endpoint || (provider.name === "z.ai coding key acquired" && endpoint === openRouterEndpoint), endpoint);
        lastEndpoint = endpoint;
        const request = new Request(input, init);
        const body = await request.json() as ProviderRequestBody;
        requests.push({ endpoint, body, headers: request.headers });
        if (endpoint === metaEndpoint) return metaResponse(payload);
        if (endpoint === anthropicEndpoint) {
          const content = body.tools?.length
            ? [{ type: "tool_use", id: "synthetic-tool", name: body.tools[0].name, input: payload }]
            : [{ type: "text", text: JSON.stringify(payload) }];
          return Response.json({ content, usage: { input_tokens: 1, output_tokens: 1 } });
        }
        return Response.json({ choices: [{ message: { content: JSON.stringify(payload) }, finish_reason: "stop" }] });
      });
      const validationEndpoints: string[] = [];
      const validate = subtest.mock.fn((raw: Record<string, unknown>, _dropped: string[]) => {
        validationEndpoints.push(lastEndpoint);
        return validatePopSGTagData(raw, []).value;
      });
      const call = () => callTagAssetModel(
        "synthetic-openrouter-key", provider.model, [{ role: "user", content: "Analyze synthetic artwork." }],
        1000, 4000, undefined, [], provider.endpoint === metaEndpoint ? "synthetic-meta-key" : undefined,
        { schemaName: POPSG_TAG_SCHEMA_NAME, schema, validate },
      );
      const accepted = await call();
      assert.deepEqual(accepted.tagData, visualPayload);
      assert.equal(accepted.outputMode, provider.mode);
      assert.equal(validate.mock.callCount(), 1);
      assert.equal(requests.length, 1);
      const [{ endpoint, body, headers }] = requests;
      assert.equal(endpoint, provider.endpoint);
      if (endpoint === ZAI_CODING_URL) {
        assert.equal(headers.get("authorization"), "Bearer synthetic-zai-key");
        assert.deepEqual(body.response_format, { type: "json_object" });
      } else if (endpoint === anthropicEndpoint) {
        assert.ok(headers.get("x-api-key") === "synthetic-anthropic-key"
          || headers.get("authorization") === "Bearer synthetic-anthropic-key");
        assert.deepEqual(body.tool_choice, { type: "tool", name: "popsg_tag_asset" });
        assert.equal(body.tools?.length, 1);
        assert.equal(body.tools[0].name, "popsg_tag_asset");
        assert.deepEqual(body.tools[0].input_schema, schema);
      } else {
        const sentSchema = endpoint === metaEndpoint ? body.text?.format : body.response_format?.json_schema;
        assert.ok(sentSchema);
        assert.equal(sentSchema.name, "popsg_tag_asset");
        assert.deepEqual(sentSchema.schema, schema);
      }

      payload = { asset_tags: visualPayload.asset_tags };
      requests.length = 0;
      validationEndpoints.length = 0;
      validate.mock.resetCalls();
      await assert.rejects(call(), /character_ids must be an array/);
      assert.equal(requests[0].endpoint, provider.endpoint);
      assert.equal(validationEndpoints[0], provider.endpoint);
      assert.deepEqual(validate.mock.calls[0].arguments[0], payload);
      assert.ok(validate.mock.calls[0].error instanceof BatchSchemaValidationError);
    });
  }
});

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
