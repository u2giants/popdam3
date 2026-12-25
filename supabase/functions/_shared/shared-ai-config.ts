/**
 * Edge Function reader for POP Admin Portal centralized AI configuration (`core.get_app_ai_runtime_config`).
 * Decrypts AES-256-GCM keys sealed by `u2giants/central_admin` using Web Crypto.
 */

import type { SupabaseClient } from "./supabase-js.ts";
import type { CentralPoolRow } from "./central-pool.ts";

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
  updated_at?: string | null;
}

export interface SharedAiRuntimePayload {
  assignments?: SharedAiFeatureAssignment[];
  pool?: CentralPoolRow[];
  keys?: SharedAiSealedKey[];
}

/**
 * Lenient Base64 decode matching Node's `Buffer.from(s, "base64")` used by the worker:
 * accepts URL-safe chars, stops at the first "=", skips invalid characters, tolerates missing padding.
 */
export function decodeBase64(b64: string): Uint8Array<ArrayBuffer> {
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

function decodeHex(hex: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/** Raw 32-byte AES key derivation; must match the worker's `parseEncryptionSecret`. */
export async function deriveAesKeyBytes(secret: string): Promise<Uint8Array<ArrayBuffer>> {
  const trimmed = secret.trim();
  if (!trimmed) throw new Error("AI_KEY_ENCRYPTION_SECRET is empty");

  let rawKeyBytes: Uint8Array<ArrayBuffer>;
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

/**
 * The provider keys PopDAM reads ONLY from the central sealed store (`core.ai_app_provider_key`).
 * There is no `admin_config` or env fallback for these: a missing or undecryptable key is an error.
 */
export const CENTRAL_PROVIDER_KEY_NAMES = {
  anthropic: "ANTHROPIC_API_KEY",
  google: "GOOGLE_AI_API_KEY",
  openai: "OPENAI_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  meta: "META_API_KEY",
  scaledown: "SCALEDOWN_API_KEY",
  // Key-only direct providers (no Portal model catalog); see docs/runbooks/ai-provider-key-rotation.md.
  subq: "SUBQ_API_KEY",
  straitly: "STRAITLY_API_KEY",
  zai: "ZAI_CODING_API_KEY",
} as const;
export type CentralProviderId = keyof typeof CENTRAL_PROVIDER_KEY_NAMES;
export const CENTRAL_PROVIDER_IDS = Object.keys(CENTRAL_PROVIDER_KEY_NAMES) as CentralProviderId[];
export const CENTRAL_KEY_CONFIG_NAMES: readonly string[] = Object.values(CENTRAL_PROVIDER_KEY_NAMES);

/** ok | missing (no sealed row) | unseal_failed | no_secret (AI_KEY_ENCRYPTION_SECRET unset) | rpc_failed */
export type CentralKeyStatus = "ok" | "missing" | "unseal_failed" | "no_secret" | "rpc_failed";

export interface CentralKeyLoad {
  keys: Map<string, string>;
  status: Record<CentralProviderId, CentralKeyStatus>;
  updatedAt: Record<string, string | null>;
  runtime: SharedAiRuntimePayload | null;
}

export function centralKeyError(providerId: string, status: CentralKeyStatus | undefined): string {
  const name = CENTRAL_PROVIDER_KEY_NAMES[providerId as CentralProviderId] ?? providerId;
  const why = status === "no_secret"
    ? "AI_KEY_ENCRYPTION_SECRET is not set on this runtime"
    : status === "unseal_failed"
    ? "the sealed key could not be decrypted (AI_KEY_ENCRYPTION_SECRET mismatch?)"
    : status === "rpc_failed"
    ? "core.get_app_ai_runtime_config('popdam') could not be read"
    : "no key is saved for PopDAM";
  return `CENTRAL_AI_KEY_UNAVAILABLE: ${name} (${providerId}) — ${why}. Save it in the POP Admin Portal (AI Settings → PopDAM → API keys).`;
}

/** Loads and unseals every central PopDAM provider key, logging each failure by name. Never throws. */
export async function loadCentralPopdamKeys(db: SupabaseClient): Promise<CentralKeyLoad> {
  const status = Object.fromEntries(CENTRAL_PROVIDER_IDS.map((p) => [p, "missing"])) as Record<CentralProviderId, CentralKeyStatus>;
  const keys = new Map<string, string>();
  const updatedAt: Record<string, string | null> = {};
  let runtime: SharedAiRuntimePayload | null = null;
  try {
    const { data, error } = await db.schema("core").rpc("get_app_ai_runtime_config", { p_app_slug: APP_SLUG });
    if (error) throw new Error(error.message);
    runtime = data && typeof data === "object" ? data as SharedAiRuntimePayload : null;
  } catch (e) {
    console.error("shared-ai-config: get_app_ai_runtime_config('popdam') failed", e instanceof Error ? e.message : String(e));
    for (const p of CENTRAL_PROVIDER_IDS) status[p] = "rpc_failed";
    return { keys, status, updatedAt, runtime: null };
  }
  const secret = (Deno.env.get("AI_KEY_ENCRYPTION_SECRET") ?? "").trim();
  for (const row of runtime?.keys ?? []) {
    const provider = String(row?.provider_id ?? "").trim().toLowerCase();
    if (!provider || !row.ciphertext_b64) continue;
    updatedAt[provider] = row.updated_at ?? null;
    if (!secret) {
      if (provider in status) status[provider as CentralProviderId] = "no_secret";
      continue;
    }
    try {
      const plain = await unsealSharedApiKey(row, secret);
      if (plain) {
        keys.set(provider, plain);
        if (provider in status) status[provider as CentralProviderId] = "ok";
      }
    } catch (e) {
      if (provider in status) status[provider as CentralProviderId] = "unseal_failed";
      console.error(`shared-ai-config: failed to unseal central ${provider} key`, e instanceof Error ? e.message : String(e));
    }
  }
  for (const p of CENTRAL_PROVIDER_IDS) {
    if (status[p] !== "ok") console.error(centralKeyError(p, status[p]));
  }
  return { keys, status, updatedAt, runtime };
}

/** Central-only key lookup; returns null (after logging the named reason) when unavailable. */
export async function getSharedPopdamKey(db: SupabaseClient, providerId: string): Promise<string | null> {
  const provider = providerId.trim().toLowerCase();
  const loaded = await loadCentralPopdamKeys(db);
  return loaded.keys.get(provider) ?? null;
}

/** Central-only key lookup that throws a named CENTRAL_AI_KEY_UNAVAILABLE error. */
export async function requireSharedPopdamKey(db: SupabaseClient, providerId: string): Promise<string> {
  const provider = providerId.trim().toLowerCase();
  const loaded = await loadCentralPopdamKeys(db);
  const key = loaded.keys.get(provider);
  if (!key) throw new Error(centralKeyError(provider, loaded.status[provider as CentralProviderId]));
  return key;
}
