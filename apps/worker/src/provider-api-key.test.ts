import assert from "node:assert/strict";
import test from "node:test";
import { getMetaApiKey, getScaleDownApiKey, resetDirectProviderApiKeyCacheForTests, resolveDirectProviderApiKey } from "./provider-api-key.js";
import { setSharedPopdamKeysForTests } from "./shared-ai-config.js";

test("saved direct-provider keys take priority over environment fallbacks", async () => {
  resetDirectProviderApiKeyCacheForTests();
  assert.equal(await resolveDirectProviderApiKey("SUBQ_API_KEY", "subq-env", async () => ({ found: true, value: "subq-settings" })), "subq-settings");
  resetDirectProviderApiKeyCacheForTests();
  assert.equal(await resolveDirectProviderApiKey("STRAITLY_API_KEY", "straitly-env", async () => ({ found: true, value: "straitly-settings" })), "straitly-settings");
});

test("an explicitly cleared database key does not reactivate the environment fallback", async () => {
  resetDirectProviderApiKeyCacheForTests();
  assert.equal(await resolveDirectProviderApiKey("SUBQ_API_KEY", "subq-env", async () => ({ found: true, value: "" })), "");
});

test("legacy environment values are used only when a database row is missing or unreadable", async () => {
  resetDirectProviderApiKeyCacheForTests();
  assert.equal(await resolveDirectProviderApiKey("SUBQ_API_KEY", "subq-env", async () => ({ found: false, value: "" })), "subq-env");
  resetDirectProviderApiKeyCacheForTests();
  assert.equal(await resolveDirectProviderApiKey("STRAITLY_API_KEY", "straitly-env", async () => { throw new Error("unavailable"); }), "straitly-env");
});

test("direct-provider keys are cached and can be refreshed", async () => {
  resetDirectProviderApiKeyCacheForTests();
  let reads = 0;
  const load = async () => ({ found: true, value: `key-${++reads}` });
  assert.equal(await resolveDirectProviderApiKey("SUBQ_API_KEY", "", load), "key-1");
  assert.equal(await resolveDirectProviderApiKey("SUBQ_API_KEY", "", load), "key-1");
  assert.equal(reads, 1);
  resetDirectProviderApiKeyCacheForTests();
  assert.equal(await resolveDirectProviderApiKey("SUBQ_API_KEY", "", load), "key-2");
});

test("Meta and ScaleDown keys come only from the central store, never env or admin_config", async () => {
  const old = { meta: process.env.META_API_KEY, scaledown: process.env.SCALEDOWN_API_KEY };
  process.env.META_API_KEY = "meta-stale-env";
  process.env.SCALEDOWN_API_KEY = "scaledown-stale-env";
  try {
    setSharedPopdamKeysForTests({ meta: "meta-central", scaledown: "scaledown-central" });
    assert.equal(await getMetaApiKey(), "meta-central");
    assert.equal(await getScaleDownApiKey(), "scaledown-central");
    setSharedPopdamKeysForTests({});
    assert.equal(await getMetaApiKey(), "");
    assert.equal(await getScaleDownApiKey(), "");
  } finally {
    setSharedPopdamKeysForTests(null);
    if (old.meta === undefined) delete process.env.META_API_KEY; else process.env.META_API_KEY = old.meta;
    if (old.scaledown === undefined) delete process.env.SCALEDOWN_API_KEY; else process.env.SCALEDOWN_API_KEY = old.scaledown;
  }
});
