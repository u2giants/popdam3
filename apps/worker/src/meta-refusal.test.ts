import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { canRestartOnBackup, META_REFUSAL_PAUSE_MS, modelsDuringMetaRefusal, noteMetaRefusal, resetMetaRefusalForTests } from "./meta-refusal.js";

const models = { primary: "meta-direct/muse-ember-1.1", fallback: "z-ai/glm-5.3-flash", providerPin: null };
beforeEach(() => resetMetaRefusalForTests());

test("a key, billing or limit refusal moves tagging to the backup, and Meta is tried again within 30 minutes", () => {
  assert.ok(META_REFUSAL_PAUSE_MS <= 30 * 60_000);
  assert.equal(modelsDuringMetaRefusal(models, 0), models);
  for (const status of [401, 402, 403, 429] as const) {
    resetMetaRefusalForTests();
    noteMetaRefusal({ provider: "Meta", status }, 0);
    assert.deepEqual(modelsDuringMetaRefusal(models, 1), { primary: "z-ai/glm-5.3-flash", fallback: null, providerPin: null });
    assert.equal(canRestartOnBackup(models, 1), true);
    assert.equal(modelsDuringMetaRefusal(models, META_REFUSAL_PAUSE_MS), models);
  }
});

test("a rejected request, another provider, or no usable backup changes nothing", () => {
  noteMetaRefusal({ provider: "Meta", status: 400 }, 0);
  noteMetaRefusal({ provider: "OpenRouter", status: 402 }, 0);
  assert.equal(modelsDuringMetaRefusal(models, 1), models);
  noteMetaRefusal({ provider: "Meta", status: 402 }, 0);
  for (const other of [{ ...models, fallback: null }, { ...models, fallback: "meta-direct/muse-spark-1.3" }, { ...models, primary: "z-ai/glm-5.3-flash" }]) {
    assert.equal(modelsDuringMetaRefusal(other, 1), other);
  }
});
