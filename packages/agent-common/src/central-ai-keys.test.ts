import assert from "node:assert/strict";
import test from "node:test";
import { applyCentralAiKeys, resetCentralAiKeyStatusForTests, type CentralAiKeys } from "./central-ai-keys.js";

const stale: CentralAiKeys = { anthropic: "old-a", google: "old-g", openai: "old-o", openrouter: "old-r", meta: "old-m", scaledown: "old-s" };
const quiet = () => {
  const errors: string[] = [];
  return { errors, log: { error: (m: string) => errors.push(m), info: () => {} } };
};

test("with key_status, an unavailable key clears the stale value and is logged by name once", () => {
  resetCentralAiKeyStatusForTests();
  const { errors, log } = quiet();
  const ai = {
    anthropic_api_key: "", openrouter_api_key: "new-r",
    key_status: { anthropic: "unseal_failed", openrouter: "ok", google: "ok", openai: "ok", meta: "ok", scaledown: "ok" },
    key_errors: { anthropic: "CENTRAL_AI_KEY_UNAVAILABLE: ANTHROPIC_API_KEY (anthropic) — could not be decrypted" },
  };
  const next = applyCentralAiKeys(stale, ai, log);
  assert.equal(next.anthropic, "");
  assert.equal(next.openrouter, "new-r");
  assert.deepEqual(errors, ["CENTRAL_AI_KEY_UNAVAILABLE: ANTHROPIC_API_KEY (anthropic) — could not be decrypted"]);
  applyCentralAiKeys(next, ai, log);
  assert.equal(errors.length, 1);
});

test("without key_status (older server) empty values keep the previous key", () => {
  resetCentralAiKeyStatusForTests();
  const { log } = quiet();
  const next = applyCentralAiKeys(stale, { anthropic_api_key: "", meta_api_key: "new-m" }, log);
  assert.equal(next.anthropic, "old-a");
  assert.equal(next.meta, "new-m");
});
