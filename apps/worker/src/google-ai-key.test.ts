import assert from "node:assert/strict";
import test from "node:test";
import { getGoogleAiApiKey } from "./google-ai-key.js";
import { setSharedPopdamKeysForTests } from "./shared-ai-config.js";

test("the Google AI key comes only from the central store", async () => {
  setSharedPopdamKeysForTests({ google: "google-central" });
  try {
    assert.equal(await getGoogleAiApiKey(), "google-central");
  } finally {
    setSharedPopdamKeysForTests(null);
  }
});

test("a missing central Google key is empty (no env or admin_config fallback)", async () => {
  setSharedPopdamKeysForTests({});
  try {
    assert.equal(await getGoogleAiApiKey(), "");
  } finally {
    setSharedPopdamKeysForTests(null);
  }
});
