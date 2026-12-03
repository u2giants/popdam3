/**
 * Edge Function reader for POP Admin Portal centralized AI configuration (`core.get_app_ai_runtime_config`).
 * Decrypts AES-256-GCM keys sealed by `u2giants/central_admin` using Web Crypto.
 */

import type { SupabaseClient } from "./supabase-js.ts";

const APP_SLUG = "popdam";

export interface SharedAiFeatureAssignment {
  feature_key: string;
  primary_model: string | null;
  fallback_model: string | null;
  provider_pin: string | null;
}

export interface SharedAiSealedKey {
  provider_id: string;
  ciphertext_b64: string;
  iv_b64: string;
  auth_tag_b64: string;
}

export interface SharedAiRuntimePayload {
  assignments?: SharedAiFeatureAssignment[];
  keys?: SharedAiSealedKey[];
}

/**
 * Lenient Base64 decode matching Node's `Buffer.from(s, "base64")` used by the worker:
 * accepts URL-safe chars, stops at the first "=", skips invalid characters, tolerates missing padding.
 */
export function decodeBase64(b64: string): Uint8Array {
  let clean = String(b64 ?? "").replace(/-/g, "+").replace(/_/g, "/");
  const padAt = clean.indexOf("=");
  if (padAt >= 0) clean = clean.slice(0, padAt);
  clean = clean.replace(/[^A-Za-z0-9+/]/g, "");
  if (clean.length % 4 === 1) clean = clean.slice(0, -1);
  while (clean.length % 4 !== 0) clean += "=";
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function decodeHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/** Raw 32-byte AES key derivation; must match the worker's `parseEncryptionSecret`. */
export async function deriveAesKeyBytes(secret: string): Promise<Uint8Array> {
  const trimmed = secret.trim();
  if (!trimmed) throw new Error("AI_KEY_ENCRYPTION_SECRET is empty");

  let rawKeyBytes: Uint8Array;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    rawKeyBytes = decodeHex(trimmed);
  } else {
    const b64 = (() => {
      try {
        return decodeBase64(trimmed);
      } catch {
        return new Uint8Array(0);
      }
    })();
    if (b64.length === 32 && trimmed.length >= 43) {
      rawKeyBytes = b64;
    } else {
      const enc = new TextEncoder();
      const secretBytes = enc.encode(trimmed);
      if (secretBytes.byteLength < 32) {
        throw new Error("AI_KEY_ENCRYPTION_SECRET must be at least 32 bytes");
      }
      const baseKey = await crypto.subtle.importKey("raw", secretBytes, "HKDF", false, ["deriveBits"]);
      const bits = await crypto.subtle.deriveBits(
        {
          name: "HKDF",
          hash: "SHA-256",
          salt: enc.encode("pop-central-admin"),
          info: enc.encode("ai-provider-keys-v1"),
        },
        baseKey,
        256,
      );
      rawKeyBytes = new Uint8Array(bits);
    }
  }

  return rawKeyBytes;
}

async function deriveAesKey(secret: string): Promise<CryptoKey> {
  const rawKeyBytes = await deriveAesKeyBytes(secret);
  return crypto.subtle.importKey("raw", rawKeyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
}

export async function unsealSharedApiKey(sealed: SharedAiSealedKey, secret: string): Promise<string> {
  const key = await deriveAesKey(secret);
  const iv = decodeBase64(sealed.iv_b64);
  const ciphertext = decodeBase64(sealed.ciphertext_b64);
  const authTag = decodeBase64(sealed.auth_tag_b64);
  if (iv.length !== 12 || authTag.length !== 16) {
    throw new Error("Invalid sealed key metadata");
  }
  const combined = new Uint8Array(ciphertext.length + authTag.length);
  combined.set(ciphertext, 0);
  combined.set(authTag, ciphertext.length);
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, combined);
  return new TextDecoder().decode(decrypted).trim();
}

export async function getSharedPopdamRuntimeConfig(
  db: SupabaseClient,
): Promise<SharedAiRuntimePayload | null> {
  const { data, error } = await db.schema("core").rpc("get_app_ai_runtime_config", { p_app_slug: APP_SLUG });
  if (error || !data || typeof data !== "object") return null;
  return data as SharedAiRuntimePayload;
}

export async function getSharedPopdamKey(db: SupabaseClient, providerId: string): Promise<string | null> {
  const secret = (Deno.env.get("AI_KEY_ENCRYPTION_SECRET") ?? "").trim();
  if (!secret) return null;
  const payload = await getSharedPopdamRuntimeConfig(db);
  const row = payload?.keys?.find((k) => k.provider_id.toLowerCase() === providerId.trim().toLowerCase());
  if (!row) return null;
  try {
    const val = await unsealSharedApiKey(row, secret);
    return val || null;
  } catch {
    return null;
  }
}
