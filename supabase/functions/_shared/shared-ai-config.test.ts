import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { decodeBase64, deriveAesKeyBytes, unsealSharedApiKey } from "./shared-ai-config.ts";

// Mirrors apps/worker/src/shared-ai-config.ts#parseEncryptionSecret (Node Buffer semantics).
function nodeKey(secret: string): Buffer {
  const t = secret.trim();
  if (/^[0-9a-fA-F]{64}$/.test(t)) return Buffer.from(t, "hex");
  const b64 = Buffer.from(t, "base64");
  if (b64.length === 32 && t.length >= 43) return b64;
  return Buffer.from(crypto.hkdfSync("sha256", t, "pop-central-admin", "ai-provider-keys-v1", 32));
}

function seal(plain: string, key: Buffer) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return {
    provider_id: "openai",
    ciphertext_b64: ct.toString("base64"),
    iv_b64: iv.toString("base64"),
    auth_tag_b64: c.getAuthTag().toString("base64"),
  };
}

describe("edge shared-ai-config unsealing", () => {
  const raw = crypto.randomBytes(32);
  const b64 = raw.toString("base64");
  const secrets = [
    "b".repeat(64),
    b64,
    raw.toString("base64url"),
    `${b64}\n`,
    // Malformed Base64 (stray char): Node skips it; the edge must derive the same key.
    `${b64.slice(0, 10)}!${b64.slice(10)}`,
    "a passphrase that is definitely longer than thirty-two bytes",
  ];

  it.each(secrets)("derives the same key as the worker for %j", async (secret) => {
    expect(Buffer.from(await deriveAesKeyBytes(secret)).equals(nodeKey(secret))).toBe(true);
  });

  it("unseals keys sealed in the worker/central_admin format", async () => {
    const sealed = seal("sk-test-123", nodeKey(b64));
    expect(await unsealSharedApiKey(sealed, b64)).toBe("sk-test-123");
  });

  it("decodes Base64 like Node Buffer", () => {
    for (const s of ["YWJj", "YWJjZA", "YW Jj\nZA==", "a-_b", "YQ=garbage"]) {
      expect(Buffer.from(decodeBase64(s)).equals(Buffer.from(s, "base64"))).toBe(true);
    }
  });
});
