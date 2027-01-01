// PopSG follows the ruled order when Meta refuses the account (#2312).
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { OpenRouterError } from "../openrouter.js";
import { MetaModelApiError } from "../meta-model-api.js";
import { isMetaAccountRefusal, META_REFUSAL_PAUSE_MS, metaTaggingKey, resetMetaRefusalForTests } from "../meta-refusal.js";
import { setModelPoolForTests } from "../model-pool.js";
import { isTransientInterruption } from "../operation-retry.js";
import { classifyError } from "../operation-state.js";
import { setCentralModelsForTests, setSharedPopdamKeysForTests } from "../shared-ai-config.js";
import type { OpState } from "../types.js";
import { handlePopSGAiTag, popSGVisionDone, tagPopSGFile, type PopSGTagFileDeps, type PopSGVisionFile } from "./popsg-ai-tag.js";

const META = "meta-direct/muse-ember-1.1", TWIN = "meta/muse-ember-1.1", BACKUP = "z-ai/glm-5.3-flash";
const assigned = { primary: META, fallback: BACKUP as string | null, providerPin: null };
const file: PopSGVisionFile = {
  id: "11111111-1111-4111-8111-111111111111", filename: "x.ai", relative_path: "x/x.ai", file_extension: "ai",
  licensor_name: null, property_folder: null, style_guide_folder: null, thumbnail_url: "https://t/x.jpg",
};
const billing = () => new MetaModelApiError(402, JSON.stringify({ error: { code: "billing_not_configured" } }));
const answer = { tagData: { asset_tags: [] }, outputMode: "json_schema", retryCount: 0, providerInfo: null, attempts: [] } as never;

beforeEach(() => {
  resetMetaRefusalForTests();
  setSharedPopdamKeysForTests({ meta: "first", "meta-backup": "second" });
  setModelPoolForTests({ openrouter: [TWIN, BACKUP], "meta-direct": [META] });
});
afterEach(() => { setSharedPopdamKeysForTests(null); setModelPoolForTests(null); setCentralModelsForTests(null); });

/** Tags one file; `respond` answers each request. Returns every request, save and state write. */
async function tag(respond: (step: string) => unknown, { attempts = 2, models = assigned, saveError }: { attempts?: number; models?: typeof assigned | null; saveError?: Error } = {}) {
  const asked: string[] = [], saved: string[] = [], writes: Record<string, unknown>[] = [];
  const deps: PopSGTagFileDeps = {
    fetchImageData: async () => ({ base64: "AA==", mimeType: "image/jpeg" }) as never,
    loadCatalog: async () => ({ licensorMap: {}, licensors: new Map(), properties: [], propertyCharacters: new Map(), licensorCharacters: new Map() }) as never,
    buildPrompt: async () => "prompt",
    getApiKey: async m => m === META ? metaTaggingKey() : "openrouter",
    callModel: async (key, model, ...rest) => {
      assert.equal(rest[5], model === META ? key : undefined, "only Meta gets the Meta key");
      const step = `${key}:${model}`;
      asked.push(step);
      const reply = respond(step);
      if (reply instanceof Error) throw reply;
      return answer;
    },
    saveTags: async (_f, _d, model) => { if (saveError) throw saveError; saved.push(model); },
    writeState: async (_id, fields) => { writes.push(fields); },
  };
  const { outcome } = await tagPopSGFile(file, META, attempts, [], deps, models ?? undefined);
  return { outcome, asked, saved, writes };
}
const FIRST = `first:${META}`, SECOND = `second:${META}`, OPENROUTER = `openrouter:${TWIN}`, LAST = `openrouter:${BACKUP}`;

test("a refused file moves to the next step, is answered once and records the model that tagged it", async () => {
  const cases: Array<[string[], string]> = [[[], META], [[FIRST], META], [[FIRST, SECOND], TWIN]];
  for (const [refusedSteps, model] of cases) {
    resetMetaRefusalForTests();
    const r = await tag(step => refusedSteps.includes(step) ? billing() : null);
    assert.equal(r.outcome, "tagged");
    assert.deepEqual(r.asked, [FIRST, SECOND, OPENROUTER].slice(0, refusedSteps.length + 1));
    assert.deepEqual(r.saved, [model]);
    assert.deepEqual(r.writes, [], "no attempt is written for a refusal");
  }
});

test("administrator runs retry the second key with the selected Meta model", async () => {
  const r = await tag(step => step === FIRST ? billing() : null, { models: null });
  assert.deepEqual([r.outcome, r.asked, r.saved, r.writes], ["tagged", [FIRST, SECOND], [META], []]);
});

test("administrator runs stop after both Meta keys refuse without switching models or spending an attempt", async () => {
  const r = await tag(() => billing(), { models: null });
  assert.deepEqual([r.outcome, r.asked, r.saved, r.writes], ["refused", [FIRST, SECOND], [], []]);
});

test("a failure of the OpenRouter step moves the file to the backup", async () => {
  const r = await tag(step => step === LAST ? null : step === OPENROUTER ? new Error("HTTP 500") : billing());
  assert.deepEqual([r.outcome, r.asked, r.saved], ["tagged", [FIRST, SECOND, OPENROUTER, LAST], [BACKUP]]);
});

test("the next file starts at the step that works", async () => {
  await tag(step => step === FIRST ? billing() : null);
  assert.deepEqual((await tag(() => null)).asked, [SECOND]);
});

test("when every step refuses, the file keeps its attempts and still counts as waiting", async () => {
  setModelPoolForTests({ "meta-direct": [META] });
  for (const fallback of [null, "z-ai/glm-5.3-flash:batch"]) {
    resetMetaRefusalForTests();
    const r = await tag(() => billing(), { models: { ...assigned, fallback } });
    assert.deepEqual([r.outcome, r.asked, r.saved, r.writes], ["refused", [FIRST, SECOND], [], []]);
  }
});

test("OpenRouter and backup credit refusals leave a previously failed file waiting", async () => {
  const r = await tag(step => step === LAST ? new OpenRouterError(403, "insufficient credits")
    : step === OPENROUTER ? new OpenRouterError(402, "payment required") : billing(), { attempts: 3 });
  assert.deepEqual([r.outcome, r.asked, r.saved, r.writes], ["refused", [FIRST, SECOND, OPENROUTER, LAST], [], []]);
  const prior = { status: "failed", attempt_count: 2, error_code: "ai_call" };
  assert.equal(popSGVisionDone(prior), false);
  assert.equal(popSGVisionDone({ ...prior, attempt_count: 3 }), true);
  assert.equal(popSGVisionDone({ ...prior, error_code: "content_filtered" }), true);
  assert.equal(popSGVisionDone({ ...prior, status: "completed" }), true);
});

test("OpenRouter billing refusal with no backup uses no attempt", async () => {
  const r = await tag(step => step === OPENROUTER ? new OpenRouterError(402, "billing") : billing(),
    { models: { ...assigned, fallback: null } });
  assert.deepEqual([r.outcome, r.asked, r.writes], ["refused", [FIRST, SECOND, OPENROUTER], []]);
});

test("a real failure still uses an attempt and does not change the step", async () => {
  const r = await tag(() => new MetaModelApiError(500, "server error"));
  assert.deepEqual([r.outcome, new Set(r.asked)], ["failed", new Set([FIRST])]);
  assert.deepEqual(r.writes.map(w => [w.status, w.attempt_count, w.error_code]), [["failed", 2, "ai_call"]]);
});

test("a refused picture is final, never a refused account", async () => {
  const refusedPicture = new MetaModelApiError(403, JSON.stringify({ error: { code: "content_filter" } }));
  assert.equal(isMetaAccountRefusal(refusedPicture), false);
  const r = await tag(() => refusedPicture);
  assert.deepEqual([r.outcome, r.asked, r.writes[0].error_code], ["unavailable", [FIRST], "content_filtered"]);
});

test("an answer that was paid for is not asked for again when saving it fails", async () => {
  const r = await tag(() => null, { attempts: 1, saveError: new Error("tag upsert: down") });
  assert.deepEqual([r.outcome, r.asked, r.writes.length], ["failed", [FIRST], 1]);
});

test("files already being tagged when the key is refused are each answered once", async () => {
  const runs = await Promise.all(Array.from({ length: 8 }, () => tag(step => step === FIRST ? billing() : null)));
  for (const r of runs) assert.deepEqual([r.outcome, r.saved.length, r.asked.filter(s => s !== FIRST)], ["tagged", 1, [SECOND]]);
});

test("a run stops, without counting failures or moving on, when every service refuses", async () => {
  setCentralModelsForTests({ vision_tagging: { primary: META } });
  const r = await handlePopSGAiTag({ status: "running", run_id: "r", cursor: 0, params: { automatic: true } } as unknown as OpState, {
    config: { models: [BACKUP], run_id: "r", discover: true, untagged_only: true, concurrency: 4 },
    fetchPage: async () => [file], doneStates: async () => new Map(), tagFile: async () => ({ outcome: "refused" }),
  });
  assert.deepEqual([r.ok, r.done, r.tagged, r.failed, r.nextOffset], [false, false, 0, 0, undefined]);
  assert.equal(isTransientInterruption(classifyError(r.error!)), false, "the automatic check queues a new run; it is not resumed within seconds");
});

test("when the pause ends in the middle of a run and the first key is refused again, no file loses an attempt", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  const firstRefused = (step: string) => step === FIRST ? billing() : null;
  assert.deepEqual((await tag(firstRefused)).asked, [FIRST, SECOND]);
  t.mock.timers.tick(META_REFUSAL_PAUSE_MS - 1);
  assert.deepEqual((await tag(firstRefused)).asked, [SECOND]);
  t.mock.timers.tick(1);
  const lapsed = await tag(firstRefused);
  assert.deepEqual([lapsed.outcome, lapsed.asked, lapsed.saved, lapsed.writes], ["tagged", [FIRST, SECOND], [META], []]);
  assert.deepEqual((await tag(firstRefused)).asked, [SECOND], "PopSG's own refusal started a new pause");
});
