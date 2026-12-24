import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { accountFingerprint } from "./batch-provider.js";
import { DefinitiveBatchRejectionError } from "./batch-submission-error.js";
import { META_REFUSAL_PAUSE_MS, metaTaggingKey, resetMetaRefusalForTests, taggingRoute, withMetaRefusalNoted } from "./meta-refusal.js";
import { setModelPoolForTests } from "./model-pool.js";
import { setSharedPopdamKeysForTests } from "./shared-ai-config.js";

const models = { primary: "meta-direct/muse-ember-1.1", fallback: "z-ai/glm-5.3-flash", providerPin: null };
const viaOpenRouter = { primary: "meta/muse-ember-1.1", fallback: "z-ai/glm-5.3-flash", providerPin: null };
const refuse = (key: string, status: 400 | 401 | 402 | 403 | 429, at = 0) =>
  assert.rejects(withMetaRefusalNoted(key, () => Promise.reject(new DefinitiveBatchRejectionError("Meta", status, {})), () => at));

beforeEach(() => {
  resetMetaRefusalForTests();
  setSharedPopdamKeysForTests({ meta: "first", "meta-backup": "second" });
  setModelPoolForTests({ openrouter: ["meta/muse-ember-1.1", "z-ai/glm-5.3-flash"], "meta-direct": ["meta-direct/muse-ember-1.1"] });
});
afterEach(() => { setSharedPopdamKeysForTests(null); setModelPoolForTests(null); });

test("each refusal moves one step: first key, second key, OpenRouter, backup", async () => {
  assert.equal(await metaTaggingKey(undefined, 1), "first");
  for (const status of [401, 402, 403, 429] as const) {
    resetMetaRefusalForTests();
    await refuse("first", status);
    assert.equal(await metaTaggingKey(undefined, 1), "second");
    assert.deepEqual(await taggingRoute(models, 1), { models, stuck: false });
    await refuse("second", status);
    assert.deepEqual(await taggingRoute(models, 1), { models: viaOpenRouter, stuck: false });
  }
  setModelPoolForTests({ openrouter: ["z-ai/glm-5.3-flash"] });
  assert.deepEqual((await taggingRoute(models, 1)).models, { primary: "z-ai/glm-5.3-flash", fallback: null, providerPin: null });
  assert.equal((await taggingRoute({ ...models, fallback: null }, 1)).stuck, true);
});

test("the first key is tried again within 30 minutes", async () => {
  assert.ok(META_REFUSAL_PAUSE_MS <= 30 * 60_000);
  await refuse("first", 402);
  await refuse("second", 402, 60_000);
  assert.deepEqual(await taggingRoute(models, META_REFUSAL_PAUSE_MS), { models, stuck: false });
  assert.equal(await metaTaggingKey(undefined, META_REFUSAL_PAUSE_MS), "first");
});

test("without a second key, or when Meta only rejects the request, no step is invented", async () => {
  await refuse("first", 400);
  assert.equal(await metaTaggingKey(undefined, 1), "first");
  setSharedPopdamKeysForTests({ meta: "first" });
  await refuse("first", 402);
  assert.deepEqual((await taggingRoute(models, 1)).models, viaOpenRouter);
});

test("a saved answer is fetched with the key that asked for it", async () => {
  await refuse("first", 402);
  assert.equal(await metaTaggingKey(accountFingerprint("first"), 1), "first");
  assert.equal(await metaTaggingKey(accountFingerprint("second"), META_REFUSAL_PAUSE_MS), "second");
});

test("another assigned model is left alone", async () => {
  await refuse("first", 402);
  const other = { ...models, primary: "z-ai/glm-5.3-flash" };
  assert.deepEqual((await taggingRoute(other, 1)).models, other);
});
