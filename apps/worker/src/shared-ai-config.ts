/**
 * Runtime reader for the centralized POP Admin Portal AI config (`core.get_app_ai_runtime_config`).
 *
 * Loads PopDAM's Step 2 feature assignments, Step 1 Model Pool rules, and AES-256-GCM encrypted
 * provider API keys on startup and refreshes every few minutes (so a key rotated in the portal lands
 * within SHARED_AI_CONFIG_REFRESH_MS), retaining the last-good snapshot on transient Supabase errors.
 *
 * This is the ONLY source of the six AI provider keys (anthropic, openai, openrouter, google, meta,
 * scaledown): there is no admin_config or env fallback. A missing or undecryptable key is logged by
 * name and callers fail with a CENTRAL_AI_KEY_UNAVAILABLE error.
 */

import crypto from "node:crypto";
import { config } from "./config.js";
import { db, isDummyTestSupabase } from "./supabase.js";
import { logger } from "./logger.js";
import { withDependencyTimeout } from "./bounded-dependency.js";
import { alertMissingCentralKey } from "./teams-alert.js";

const APP_SLUG = "popdam";
export const SHARED_AI_CONFIG_REFRESH_MS = 5 * 60 * 1000;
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
  /** Per-provider unseal outcome for keys present in the payload. */
  keyStatus: Map<string, CentralKeyStatus>;
}

/** The provider keys read ONLY from the central store, by provider id → legacy config name. */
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
export type CentralKeyStatus = "ok" | "missing" | "unseal_failed" | "no_secret" | "rpc_failed";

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
  return data as unknown as SharedAiRuntimePayload;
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
  const keyStatus = new Map<string, CentralKeyStatus>();
  const rawKeys = payload.keys ?? [];
  for (const row of rawKeys) {
    if (!row?.provider_id || !row.ciphertext_b64) continue;
    const provider = String(row.provider_id).trim().toLowerCase();
    if (!secret.trim()) {
      keyStatus.set(provider, "no_secret");
      continue;
    }
    try {
      const decrypted = unsealApiKey(row, secret);
      if (decrypted) {
        keys.set(provider, decrypted);
        keyStatus.set(provider, "ok");
      }
    } catch (err) {
      keyStatus.set(provider, "unseal_failed");
      logger.error("shared-ai-config: failed to decrypt central provider key", {
        provider,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  if (rawKeys.length > 0 && !secret.trim()) {
    logger.error("shared-ai-config: encrypted keys present but AI_KEY_ENCRYPTION_SECRET is unset; no provider keys are available");
  }
  for (const provider of Object.keys(CENTRAL_PROVIDER_KEY_NAMES)) {
    if (!keyStatus.has(provider)) keyStatus.set(provider, "missing");
    if (keyStatus.get(provider) !== "ok") {
      logger.error(centralKeyErrorMessage(provider, keyStatus.get(provider)));
    }
  }

  return {
    fetchedAt: Date.now(),
    assignments,
    pool: Array.isArray(payload.pool) ? payload.pool : [],
    keys,
    keyStatus,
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
  if (Date.now() < nextRefreshAt) {
    return lastGoodSnapshot;
  }
  return refreshSharedAiConfig();
}

/** Names the provider key and the reason it is unavailable, with where to fix it. */
export function centralKeyErrorMessage(providerId: string, status: CentralKeyStatus | undefined): string {
  const provider = providerId.trim().toLowerCase();
  const name = CENTRAL_PROVIDER_KEY_NAMES[provider as CentralProviderId] ?? provider;
  const why = status === "no_secret"
    ? "AI_KEY_ENCRYPTION_SECRET is not set on the worker"
    : status === "unseal_failed"
      ? "the sealed key could not be decrypted (AI_KEY_ENCRYPTION_SECRET mismatch?)"
      : status === "rpc_failed"
        ? "core.get_app_ai_runtime_config('popdam') has never loaded"
        : "no key is saved for PopDAM";
  const fix = status === "no_secret" || status === "unseal_failed"
    ? "Set the worker's AI_KEY_ENCRYPTION_SECRET to the POP Admin Portal's value; if it already matches, save the key again there."
    : status === "rpc_failed"
      ? "Check the worker's database connection; the saved key itself may be fine."
      : "Save it in the POP Admin Portal (AI Settings → PopDAM → API keys).";
  return `CENTRAL_AI_KEY_UNAVAILABLE: ${name} (${provider}) — ${why}. ${fix}`;
}

/** Named error for a central provider key that is unavailable. */
export class CentralAiKeyUnavailableError extends Error {
  constructor(public provider: string, public status: CentralKeyStatus) {
    super(centralKeyErrorMessage(provider, status));
    this.name = "CentralAiKeyUnavailableError";
    alertMissingCentralKey(provider, status, this.message).catch(() => {
      logger.error("missing-AI-key Teams alert did not complete", { provider, status });
    });
  }
}

let keyOverridesForTests: Map<string, string> | null = null;

/** Current status of one central provider key (refreshing the snapshot if stale). */
export async function getCentralKeyStatus(providerId: string): Promise<CentralKeyStatus> {
  const provider = providerId.trim().toLowerCase();
  if (keyOverridesForTests) return keyOverridesForTests.get(provider) ? "ok" : "missing";
  const snap = await getSharedAiConfig();
  if (!snap) return "rpc_failed";
  return snap.keyStatus.get(provider) ?? "missing";
}

/**
 * Looks up a decrypted provider key for PopDAM from the central store ONLY, or null if
 * absent/unreadable (the reason is logged by name on every refresh).
 */
export async function getSharedPopdamKey(providerId: string): Promise<string | null> {
  const normalized = providerId.trim().toLowerCase();
  if (keyOverridesForTests) return keyOverridesForTests.get(normalized) || null;
  const snap = await getSharedAiConfig();
  return snap?.keys.get(normalized) ?? null;
}

/** Central-only lookup that throws CentralAiKeyUnavailableError naming the provider and reason. */
export async function requireSharedPopdamKey(providerId: string): Promise<string> {
  const key = await getSharedPopdamKey(providerId);
  if (key) return key;
  throw new CentralAiKeyUnavailableError(providerId.trim().toLowerCase(), await getCentralKeyStatus(providerId));
}

/** Test hook: serve these plaintext provider keys instead of the central store (null restores it). */
export function setSharedPopdamKeysForTests(keys: Record<string, string> | null): void {
  keyOverridesForTests = keys ? new Map(Object.entries(keys).map(([k, v]) => [k.toLowerCase(), v])) : null;
}

/** The models the POP Admin Portal assigns to one PopDAM job. */
export interface CentralFeatureModels {
  primary: string;
  /** Null when the portal has no backup: the job then runs without one. */
  fallback: string | null;
  providerPin: string | null;
}

let modelOverridesForTests: Record<string, { primary: string; fallback?: string | null; providerPin?: string | null }> | null = null;

/** Test hook: serve these assignments instead of the central ones (null restores them). */
export function setCentralModelsForTests(models: typeof modelOverridesForTests): void {
  modelOverridesForTests = models;
}

/**
 * The only source of which model runs a job and which one backs it up (owner ruling 2026-12-24).
 * PopDAM has no local setting and no built-in default: a blank assignment stops the job with a
 * message that says where to set it, and an unreadable one is retried as a dependency timeout.
 */
export async function requireCentralModels(featureKey: string): Promise<CentralFeatureModels> {
  let feature: { primary?: string | null; fallback?: string | null; providerPin?: string | null } | undefined;
  if (modelOverridesForTests) feature = modelOverridesForTests[featureKey];
  else {
    const snap = await getSharedAiConfig();
    if (!snap) throw new Error("POP Admin Portal AI settings dependency timed out; the model choice could not be read");
    const row = snap.assignments.get(featureKey);
    feature = row && { primary: row.primary_model, fallback: row.fallback_model, providerPin: row.provider_pin };
  }
  const primary = feature?.primary?.trim();
  if (!primary) {
    throw new Error(`CENTRAL_MODEL_NOT_SET: no model is chosen for "${featureKey}". Choose one in the POP Admin Portal (AI Settings \u2192 PopDAM \u2192 Step 2 \u00b7 AI Features).`);
  }
  return { primary, fallback: feature?.fallback?.trim() || null, providerPin: feature?.providerPin?.trim() || null };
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
