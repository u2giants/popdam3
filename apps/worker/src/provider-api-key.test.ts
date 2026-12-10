import assert from "node:assert/strict";
import test from "node:test";
import { getMetaApiKey, getScaleDownApiKey, getStraitlyApiKey, getSubqApiKey, resetDirectProviderApiKeyCacheForTests, resolveDirectProviderApiKey } from "./provider-api-key.js";
import { getZaiCodingApiKey } from "./zai-coding.js";
import { setSharedPopdamKeysForTests } from "./shared-ai-config.js";

test("saved direct-provider settings take priority over environment fallbacks", async () => {
  resetDirectProviderApiKeyCacheForTests();
  assert.equal(await resolveDirectProviderApiKey("STRAITLY_ROUTING", "routing-env", async () => ({ found: true, value: "routing-settings" })), "routing-settings");
  resetDirectProviderApiKeyCacheForTests();
  assert.equal(await resolveDirectProviderApiKey("ZAI_CODING_CONCURRENCY", "cap-env", async () => ({ found: true, value: "cap-settings" })), "cap-settings");
});

test("an explicitly cleared database setting does not reactivate the environment fallback", async () => {
  resetDirectProviderApiKeyCacheForTests();
  assert.equal(await resolveDirectProviderApiKey("STRAITLY_ROUTING", "routing-env", async () => ({ found: true, value: "" })), "");
});

test("legacy environment values are used only when a database row is missing or unreadable", async () => {
  resetDirectProviderApiKeyCacheForTests();
  assert.equal(await resolveDirectProviderApiKey("STRAITLY_ROUTING", "routing-env", async () => ({ found: false, value: "" })), "routing-env");
  resetDirectProviderApiKeyCacheForTests();
  assert.equal(await resolveDirectProviderApiKey("ZAI_CODING_CONCURRENCY", "cap-env", async () => { throw new Error("unavailable"); }), "cap-env");
});

test("direct-provider settings are cached and can be refreshed", async () => {
  resetDirectProviderApiKeyCacheForTests();
  let reads = 0;
  const load = async () => ({ found: true, value: `key-${++reads}` });
  assert.equal(await resolveDirectProviderApiKey("STRAITLY_ROUTING", "", load), "key-1");
  assert.equal(await resolveDirectProviderApiKey("STRAITLY_ROUTING", "", load), "key-1");
  assert.equal(reads, 1);
  resetDirectProviderApiKeyCacheForTests();
  assert.equal(await resolveDirectProviderApiKey("STRAITLY_ROUTING", "", load), "key-2");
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

test("SubQ, Straitly and Z.ai Coding keys come only from the central store, never env or admin_config", async () => {
  const names = ["SUBQ_API_KEY", "STRAITLY_API_KEY", "ZAI_CODING_API_KEY"] as const;
  const old = Object.fromEntries(names.map((n) => [n, process.env[n]]));
  for (const n of names) process.env[n] = `${n}-stale-env`;
  try {
    setSharedPopdamKeysForTests({ subq: "subq-central", straitly: "straitly-central", zai: "zai-central" });
    assert.equal(await getSubqApiKey(), "subq-central");
    assert.equal(await getStraitlyApiKey(), "straitly-central");
    assert.equal(await getZaiCodingApiKey(), "zai-central");
    setSharedPopdamKeysForTests({});
    assert.equal(await getSubqApiKey(), "");
    assert.equal(await getStraitlyApiKey(), "");
    assert.equal(await getZaiCodingApiKey(), "");
  } finally {
    setSharedPopdamKeysForTests(null);
    for (const n of names) { if (old[n] === undefined) delete process.env[n]; else process.env[n] = old[n]; }
  }
});
