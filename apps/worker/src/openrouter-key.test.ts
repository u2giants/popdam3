import assert from "node:assert/strict";
import test from "node:test";
import { getOpenRouterApiKey } from "./openrouter-key.js";
import { setSharedPopdamKeysForTests } from "./shared-ai-config.js";

test("the OpenRouter key comes only from the central store", async () => {
  setSharedPopdamKeysForTests({ openrouter: "sk-or-central" });
  try {
    assert.equal(await getOpenRouterApiKey(), "sk-or-central");
  } finally {
    setSharedPopdamKeysForTests(null);
  }
});

test("a missing central OpenRouter key never falls back to the Railway env var", async () => {
  const old = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = "sk-or-stale-env";
  setSharedPopdamKeysForTests({});
  try {
    assert.equal(await getOpenRouterApiKey(), "");
  } finally {
    setSharedPopdamKeysForTests(null);
    if (old === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = old;
  }
});
