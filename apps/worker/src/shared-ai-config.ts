/**
 * Runtime reader for the centralized POP Admin Portal AI config (`core.get_app_ai_runtime_config`).
 *
 * Loads PopDAM's Step 2 feature assignments, Step 1 Model Pool rules, and AES-256-GCM encrypted
 * provider API keys on startup and refreshes every hour, retaining the last-good snapshot on transient
 * Supabase errors or decryption misconfiguration.
 */

import crypto from "node:crypto";
import { config } from "./config.js";
import { db, isDummyTestSupabase } from "./supabase.js";
import { logger } from "./logger.js";
import { withDependencyTimeout } from "./bounded-dependency.js";

const APP_SLUG = "popdam";
export const SHARED_AI_CONFIG_REFRESH_MS = 60 * 60 * 1000;
const RETRY_ON_ERROR_MS = 60 * 1000;

export interface SharedAiFeatureAssignment {
  app_slug: string;
  feature_key: string;
  area?: string | null;
  label?: string | null;
  mode?: string | null;
  default_model?: string | null;
  primary_model: string | null;
  fallback_model: string | null;
  provider_pin: string | null;
  display_name: string | null;
}

export interface SharedAiPoolEntry {
  app_slug: string;
  provider_endpoint: string;
  allowed_model_ids: string[];
  use_all: boolean;
}

export interface SharedAiSealedKey {
  provider_id: string;
  ciphertext_b64: string;
  iv_b64: string;
  auth_tag_b64: string;
  key_version?: number;
  key_hint?: string | null;
}

export interface SharedAiRuntimePayload {
  app_slug: string;
  fetched_at?: string;
  assignments?: SharedAiFeatureAssignment[];
  pool?: SharedAiPoolEntry[];
  keys?: SharedAiSealedKey[];
}

export interface SharedAiConfigSnapshot {
  fetchedAt: number;
  assignments: Map<string, SharedAiFeatureAssignment>;
  pool: SharedAiPoolEntry[];
  keys: Map<string, string>;
}

export type SharedAiRuntimeLoader = () => Promise<SharedAiRuntimePayload | null>;

/**
 * Derives the 32-byte AES-256 key from `AI_KEY_ENCRYPTION_SECRET`.
 * Matches `u2giants/central_admin` `server/src/config.ts#parseEncryptionSecret`.
 */
export function parseEncryptionSecret(secret: string): Buffer {
  const trimmed = String(secret ?? "").trim();
  if (!trimmed) {
    throw new Error("AI_KEY_ENCRYPTION_SECRET is required");
  }
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  const b64 = Buffer.from(trimmed, "base64");
  if (b64.length === 32 && trimmed.length >= 43) {
    return b64;
  }
  if (Buffer.byteLength(trimmed, "utf8") < 32) {
    throw new Error("AI_KEY_ENCRYPTION_SECRET must be at least 32 bytes");
  }
  return Buffer.from(crypto.hkdfSync("sha256", trimmed, "pop-central-admin", "ai-provider-keys-v1", 32));
}

/** Decrypts an AES-256-GCM sealed key produced by `u2giants/central_admin`. */
export function unsealApiKey(
  sealed: Pick<SharedAiSealedKey, "ciphertext_b64" | "iv_b64" | "auth_tag_b64">,
  secret: string,
): string {
  const key = parseEncryptionSecret(secret);
  const iv = Buffer.from(sealed.iv_b64, "base64");
  const authTag = Buffer.from(sealed.auth_tag_b64, "base64");
  const ciphertext = Buffer.from(sealed.ciphertext_b64, "base64");
  if (iv.length !== 12) throw new Error("Invalid IV length");
  if (authTag.length !== 16) throw new Error("Invalid auth tag length");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8").trim();
}

async function defaultRpcLoader(): Promise<SharedAiRuntimePayload | null> {
  if (isDummyTestSupabase()) return null;
  const { data, error } = await withDependencyTimeout(
    "Shared AI runtime config RPC",
    db().schema("core").rpc("get_app_ai_runtime_config", { p_app_slug: APP_SLUG }),
  );
  if (error) throw new Error(error.message);
  if (!data || typeof data !== "object") return null;
  return data as SharedAiRuntimePayload;
}

let loader: SharedAiRuntimeLoader = defaultRpcLoader;
let secretResolver: () => string = () => config.aiKeyEncryptionSecret;
let lastGoodSnapshot: SharedAiConfigSnapshot | null = null;
let nextRefreshAt = 0;
let inFlight: Promise<SharedAiConfigSnapshot | null> | null = null;

function buildSnapshot(payload: SharedAiRuntimePayload, secret: string): SharedAiConfigSnapshot {
  const assignments = new Map<string, SharedAiFeatureAssignment>();
  for (const row of payload.assignments ?? []) {
    if (row?.feature_key) {
      assignments.set(String(row.feature_key).trim(), row);
    }
  }

  const keys = new Map<string, string>();
  const rawKeys = payload.keys ?? [];
  if (rawKeys.length > 0 && secret.trim()) {
    for (const row of rawKeys) {
      if (!row?.provider_id || !row.ciphertext_b64) continue;
      try {
        const decrypted = unsealApiKey(row, secret);
        if (decrypted) {
          keys.set(String(row.provider_id).trim().toLowerCase(), decrypted);
        }
      } catch (err) {
        logger.error("shared-ai-config: failed to decrypt provider key; skipping entry", {
          provider: row.provider_id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  } else if (rawKeys.length > 0 && !secret.trim()) {
    logger.warn("shared-ai-config: encrypted keys present but AI_KEY_ENCRYPTION_SECRET is unset; falling back for keys");
  }

  return {
    fetchedAt: Date.now(),
    assignments,
    pool: Array.isArray(payload.pool) ? payload.pool : [],
    keys,
  };
}

/** Forces a fresh load from `core.get_app_ai_runtime_config('popdam')`, keeping last-good on failure. */
export async function refreshSharedAiConfig(): Promise<SharedAiConfigSnapshot | null> {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const payload = await loader();
      if (!payload) {
        nextRefreshAt = Date.now() + RETRY_ON_ERROR_MS;
        return lastGoodSnapshot;
      }
      lastGoodSnapshot = buildSnapshot(payload, secretResolver());
      nextRefreshAt = Date.now() + SHARED_AI_CONFIG_REFRESH_MS;
      return lastGoodSnapshot;
    } catch (err) {
      logger.warn("shared-ai-config: RPC refresh failed; preserving last-good snapshot", {
        error: err instanceof Error ? err.message : String(err),
      });
      nextRefreshAt = Date.now() + RETRY_ON_ERROR_MS;
      return lastGoodSnapshot;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** Returns the cached snapshot, loading/refreshing if stale. */
export async function getSharedAiConfig(): Promise<SharedAiConfigSnapshot | null> {
  if (lastGoodSnapshot && Date.now() < nextRefreshAt) {
    return lastGoodSnapshot;
  }
  return refreshSharedAiConfig();
}

/** Looks up a decrypted provider key for PopDAM, or null if absent/unreadable. */
export async function getSharedPopdamKey(providerId: string): Promise<string | null> {
  const snap = await getSharedAiConfig();
  const normalized = providerId.trim().toLowerCase();
  return snap?.keys.get(normalized) ?? null;
}

/** Looks up a feature assignment for PopDAM, or null if absent. */
export async function getSharedPopdamFeature(featureKey: string): Promise<SharedAiFeatureAssignment | null> {
  const snap = await getSharedAiConfig();
  return snap?.assignments.get(featureKey.trim()) ?? null;
}

/** Returns PopDAM's Step 1 Model Pool entries, or empty array if unavailable. */
export async function getSharedPopdamPool(): Promise<SharedAiPoolEntry[]> {
  const snap = await getSharedAiConfig();
  return snap?.pool ?? [];
}

/** Test hook: injects custom RPC loader and encryption secret, and clears cache. */
export function setSharedAiConfigTestHooks(opts?: {
  loader?: SharedAiRuntimeLoader | null;
  secret?: (() => string) | string | null;
}): void {
  loader = opts?.loader ?? defaultRpcLoader;
  if (typeof opts?.secret === "function") {
    secretResolver = opts.secret;
  } else if (typeof opts?.secret === "string") {
    const val = opts.secret;
    secretResolver = () => val;
  } else if (opts?.secret === null || !opts) {
    secretResolver = () => config.aiKeyEncryptionSecret;
  }
  lastGoodSnapshot = null;
  nextRefreshAt = 0;
  inFlight = null;
}
