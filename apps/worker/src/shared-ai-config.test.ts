import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it, beforeEach } from "node:test";
import {
  getCentralKeyStatus,
  getSharedPopdamKey,
  requireSharedPopdamKey,
  getSharedPopdamPool,
  parseEncryptionSecret,
  refreshSharedAiConfig,
  requireCentralModels,
  setSharedAiConfigTestHooks,
  unsealApiKey,
} from "./shared-ai-config.js";

function sealForTest(plaintext: string, secretHex: string) {
  const key = parseEncryptionSecret(secretHex);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    ciphertext_b64: ciphertext.toString("base64"),
    iv_b64: iv.toString("base64"),
    auth_tag_b64: cipher.getAuthTag().toString("base64"),
  };
}

describe("shared-ai-config", () => {
  const secretHex = "a".repeat(64);

  beforeEach(() => {
    setSharedAiConfigTestHooks();
  });

  it("fails loudly with a named error when a central key is missing or undecryptable", async () => {
    const good = sealForTest("sk-ant-central", secretHex);
    const wrongSecret = sealForTest("sk-or-other-secret", "b".repeat(64));
    setSharedAiConfigTestHooks({
      secret: secretHex,
      loader: async () => ({
        app_slug: "popdam",
        keys: [
          { provider_id: "anthropic", ...good },
          { provider_id: "openrouter", ...wrongSecret },
        ],
      }),
    });
    assert.equal(await requireSharedPopdamKey("anthropic"), "sk-ant-central");
    assert.equal(await getCentralKeyStatus("openrouter"), "unseal_failed");
    await assert.rejects(requireSharedPopdamKey("openrouter"), /CENTRAL_AI_KEY_UNAVAILABLE: OPENROUTER_API_KEY \(openrouter\).*could not be decrypted/);
    assert.equal(await getCentralKeyStatus("meta"), "missing");
    await assert.rejects(requireSharedPopdamKey("meta"), /CENTRAL_AI_KEY_UNAVAILABLE: META_API_KEY \(meta\).*no key is saved/);
  });

  it("reports no_secret when AI_KEY_ENCRYPTION_SECRET is unset", async () => {
    setSharedAiConfigTestHooks({
      secret: "",
      loader: async () => ({ app_slug: "popdam", keys: [{ provider_id: "google", ...sealForTest("g", secretHex) }] }),
    });
    assert.equal(await getSharedPopdamKey("google"), null);
    assert.equal(await getCentralKeyStatus("google"), "no_secret");
    await assert.rejects(requireSharedPopdamKey("google"), /AI_KEY_ENCRYPTION_SECRET is not set/);
  });

  it("unseals AES-256-GCM keys matching central_admin format", () => {
    const sealed = sealForTest("sk-or-v1-test-key-1234567890", secretHex);
    assert.equal(unsealApiKey(sealed, secretHex), "sk-or-v1-test-key-1234567890");
  });

  it("caches runtime config and preserves last-good snapshot when refresh fails", async () => {
    let calls = 0;
    const sealed = sealForTest("sk-or-v1-live-openrouter", secretHex);

    setSharedAiConfigTestHooks({
      secret: secretHex,
      loader: async () => {
        calls += 1;
        if (calls === 2) {
          throw new Error("transient supabase failure");
        }
        return {
          app_slug: "popdam",
          assignments: [
            {
              app_slug: "popdam",
              feature_key: "vision_tagging",
              primary_model: "qwen/qwen3-vl-32b-instruct",
              fallback_model: "openai/gpt-6-luna",
              provider_pin: "alibaba",
              display_name: null,
            },
          ],
          pool: [
            {
              app_slug: "popdam",
              provider_endpoint: "openrouter",
              allowed_model_ids: ["qwen/qwen3-vl-32b-instruct"],
              use_all: false,
            },
          ],
          keys: [{ provider_id: "openrouter", ...sealed }],
        };
      },
    });

    assert.equal(await getSharedPopdamKey("openrouter"), "sk-or-v1-live-openrouter");
    const feat = await requireCentralModels("vision_tagging");
    assert.equal(feat.primary, "qwen/qwen3-vl-32b-instruct");
    assert.equal(feat.fallback, "openai/gpt-6-luna");
    assert.equal((await getSharedPopdamPool()).length, 1);
    assert.equal(calls, 1);

    // Forced refresh throws -> last-good values stay intact
    await refreshSharedAiConfig();
    assert.equal(calls, 2);
    assert.equal(await getSharedPopdamKey("openrouter"), "sk-or-v1-live-openrouter");
    assert.equal((await requireCentralModels("vision_tagging")).providerPin, "alibaba");
  });

  it("handles missing encryption secret gracefully without throwing", async () => {
    const sealed = sealForTest("sk-or-v1-should-skip", secretHex);
    setSharedAiConfigTestHooks({
      secret: "",
      loader: async () => ({
        app_slug: "popdam",
        assignments: [
          {
            app_slug: "popdam",
            feature_key: "text_classification",
            primary_model: "anthropic/claude-haiku-4.5",
            fallback_model: null,
            provider_pin: null,
            display_name: null,
          },
        ],
        pool: [],
        keys: [{ provider_id: "openrouter", ...sealed }],
      }),
    });

    assert.equal(await getSharedPopdamKey("openrouter"), null);
    assert.equal((await requireCentralModels("text_classification")).primary, "anthropic/claude-haiku-4.5");
    await assert.rejects(requireCentralModels("item_short_description"), /CENTRAL_MODEL_NOT_SET/);
  });

  it("backs off after a cold-start failure instead of retrying on every lookup", async () => {
    let calls = 0;
    setSharedAiConfigTestHooks({
      secret: secretHex,
      loader: async () => {
        calls += 1;
        throw new Error("cold start failure");
      },
    });
    assert.equal(await getSharedPopdamKey("openai"), null);
    assert.equal(await getSharedPopdamKey("openai"), null);
    // Unreadable is retried; it never falls back to another model.
    await assert.rejects(requireCentralModels("vision_tagging"), /dependency timed out/);
    assert.equal(calls, 1);
  });
});
