/**
 * Company-wide OpenRouter provider registry client (popcre/shared-db#7245, u2giants/popdam3#1541).
 *
 * Reads `core.ai_provider_registry_effective` per model (cached briefly, keeps last good copy
 * on read errors), expands `family/*` wildcards
 * against OpenRouter's endpoint catalog, merges `block` / `validated` (legacy `prefer`) /
 * `request_tips`, and reports outcomes back through `core.report_ai_provider_observation`.
 *
 * Routing rule (popcre/shared-db#7499, one rule for every app): blocks always go in
 * `provider.ignore`. When the model's central price snapshot (`price_checked_at`) is at most
 * 8 hours old, "validated performance" providers go in `provider.order`, cheapest first by the
 * stored price, with fallback on. When the snapshot is older or missing, the validated list is
 * not used and the call sends `provider.sort = "price"` over every unblocked provider.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { db, isDummyTestSupabase } from "./supabase.js";
import { logger } from "./logger.js";
import { withDependencyTimeout } from "./bounded-dependency.js";
import {
  annotateRegistryWithHealth14d,
  getCachedProviderHealthBuckets,
  loadProviderHealthBucketsOnce,
} from "./provider-health.js";
import type { ChatCompletionRequest, ChatMessage, OpenRouterProviderInfo } from "./openrouter.js";
import { orNull } from "./db-values.js";

/** `prefer` is the legacy name of `validated` ("Validated performance"); both mean the same. */
export type AiProviderRegistryStatus = "allow" | "block" | "validated" | "prefer";
export type AiProviderObservationOutcome =
  | "ok"
  | "schema_invalid"
  | "no_image_support"
  | "http_error"
  | "timeout"
  | "other";

export interface AiProviderRequestTips {
  image_as_base64?: boolean;
  no_strict_schema?: boolean;
  max_tokens_cap?: number;
  [key: string]: unknown;
}

export interface AiProviderRegistryRow {
  id?: number;
  model_id: string;
  provider_slug: string;
  task_scope: string;
  status: AiProviderRegistryStatus;
  image_input?: boolean | null;
  json_schema?: boolean | null;
  json_object?: boolean | null;
  tools?: boolean | null;
  max_output?: number | null;
  request_tips?: AiProviderRequestTips | null;
  notes?: string | null;
  evidence_url?: string | null;
  reporting_app?: string;
  observed_at?: string;
  calls_7d?: number;
  failures_7d?: number;
  failure_rate_7d?: number | null;
  /** USD per token from the central prober; JSON number or numeric string. Absent before the #7499 migration. */
  price_prompt?: number | string | null;
  price_completion?: number | string | null;
  /** Per-model time of the central prober's last price analysis (same on every row of a model). */
  price_checked_at?: string | null;
}

export interface ProviderRegistryDirective {
  ignore: string[];
  /** Validated providers, cheapest first; empty unless the price snapshot is fresh. */
  order: string[];
  /** "price" when the full unblocked list must be sorted by OpenRouter (stale/missing snapshot or nothing validated). */
  sort?: "price";
  /** True when the model's price snapshot is at most 8 hours old. */
  priceSnapshotFresh: boolean;
  requestTips: AiProviderRequestTips;
  matchedRuleCount: number;
  loaded: boolean;
}

export interface ProviderObservationInput {
  modelId: string;
  providerSlug: string;
  taskScope?: string;
  outcome: AiProviderObservationOutcome;
  detail?: string | null;
}

export const PROVIDER_REGISTRY_UNAVAILABLE = "OpenRouter provider rules are temporarily unavailable";

const REGISTRY_CACHE_MS = 60_000;
export const PRICE_SNAPSHOT_MAX_AGE_MS = 8 * 60 * 60_000;
const REGISTRY_FAIL_BACKOFF_MS = 30_000;
const ENDPOINTS_CACHE_MS = 10 * 60_000;
const LOG_THROTTLE_MS = 60_000;
const REPORTING_APP = "popdam3";
const NON_OPENROUTER_HOSTS = new Set(["straitly", "zai-coding", "openai-direct", "meta-direct", "google-colab"]);
const SLUG_RE = /^[a-z0-9._-]+(\/[a-z0-9._-]+)?$/;

interface CacheEntry<T> {
  value: T;
  fetchedAt: number;
  nextRetryAt: number;
  hasLoaded: boolean;
  signature?: string;
}

const registryCache = new Map<string, CacheEntry<AiProviderRegistryRow[]>>();
const registryInFlight = new Map<string, Promise<AiProviderRegistryRow[]>>();
const endpointsCache = new Map<string, CacheEntry<string[]>>();
const endpointsInFlight = new Map<string, Promise<string[]>>();

let lastReadWarnAt = 0;
let lastEndpointWarnAt = 0;
let lastObservationWarnAt = 0;

// Test overrides (no DB/network in unit tests unless explicitly injected).
let testRowsByModel: Record<string, AiProviderRegistryRow[]> | null = null;
let testRegistryLoader: ((modelId: string) => Promise<AiProviderRegistryRow[]>) | null = null;
let testEndpointsByModel: Record<string, string[]> | null = null;
let testObservationReporter: ((obs: ProviderObservationInput) => void | Promise<void>) | null = null;

export function setProviderRegistryForTests(rowsByModel: Record<string, AiProviderRegistryRow[]> | null): void {
  testRowsByModel = rowsByModel;
  registryCache.clear();
  registryInFlight.clear();
}

export function setProviderRegistryLoaderForTests(loader: ((modelId: string) => Promise<AiProviderRegistryRow[]>) | null): void {
  testRegistryLoader = loader;
  registryCache.clear();
  registryInFlight.clear();
}

export function setProviderEndpointsForTests(tagsByModel: Record<string, string[]> | null): void {
  testEndpointsByModel = tagsByModel;
  endpointsCache.clear();
  endpointsInFlight.clear();
}

export function setObservationReporterForTests(fn: ((obs: ProviderObservationInput) => void | Promise<void>) | null): void {
  testObservationReporter = fn;
}

export function resetProviderRegistryForTests(): void {
  testRowsByModel = null;
  testRegistryLoader = null;
  testEndpointsByModel = null;
  testObservationReporter = null;
  registryCache.clear();
  registryInFlight.clear();
  endpointsCache.clear();
  endpointsInFlight.clear();
  lastReadWarnAt = 0;
  lastEndpointWarnAt = 0;
  lastObservationWarnAt = 0;
}

function bareModel(modelId: string): string {
  return modelId.split(":")[0].trim().toLowerCase();
}

/** True when a caller specified an explicit hard pin (`allow_fallbacks: false` with `only` or `order`). */
export function isHardProviderPin(provider?: ChatCompletionRequest["provider"]): boolean {
  return provider?.allow_fallbacks === false && ((provider.only?.length ?? 0) > 0 || (provider.order?.length ?? 0) > 0);
}

function rulesSignature(rows: readonly AiProviderRegistryRow[]): string {
  return rows
    .map((r) => `${r.provider_slug}|${r.task_scope}|${r.status}|${JSON.stringify(r.request_tips ?? {})}|${r.price_prompt ?? ""}|${r.price_completion ?? ""}|${r.price_checked_at ?? ""}`)
    .sort()
    .join(";");
}

/**
 * Loads `core.ai_provider_registry_effective` rows for `modelId` with brief caching.
 * Keeps the last good copy if a refresh fails; returns `[]` if never loaded.
 */
export async function getProviderRegistryRules(modelId: string, now = Date.now()): Promise<{ rows: AiProviderRegistryRow[]; loaded: boolean }> {
  const key = bareModel(modelId);
  if (!key) return { rows: [], loaded: false };

  if (testRowsByModel !== null) {
    return { rows: testRowsByModel[key] ?? [], loaded: true };
  }
  // Hermetic suites use an empty snapshot unless they provide a registry loader.
  if (!testRegistryLoader && isDummyTestSupabase()) {
    return { rows: [], loaded: true };
  }

  const cached = registryCache.get(key);
  if (cached) {
    if (cached.hasLoaded && now - cached.fetchedAt < REGISTRY_CACHE_MS) {
      return { rows: cached.value, loaded: true };
    }
    if (now < cached.nextRetryAt) {
      return { rows: cached.value, loaded: cached.hasLoaded };
    }
  }

  let pending = registryInFlight.get(key);
  if (!pending) {
    pending = (async () => {
      try {
        let rows: AiProviderRegistryRow[];
        const readOnce = async (): Promise<AiProviderRegistryRow[]> => {
          if (testRegistryLoader) return testRegistryLoader(key);
          const { data, error } = await withDependencyTimeout(
            "AI provider registry read",
            db().schema("core").from("ai_provider_registry_effective").select("*").eq("model_id", key),
          );
          if (error) throw new Error(error.message);
          if (!Array.isArray(data)) throw new Error("Invalid provider registry response");
          return data as AiProviderRegistryRow[];
        };
        try {
          rows = await readOnce();
        } catch (firstError) {
          // With no good copy yet, one transient error would defer every
          // OpenRouter call for this model for the backoff window: retry once.
          if (registryCache.get(key)?.hasLoaded) throw firstError;
          rows = await readOnce();
        }

        const sig = rulesSignature(rows);
        const prev = registryCache.get(key);
        registryCache.set(key, {
          value: rows,
          fetchedAt: now,
          nextRetryAt: 0,
          hasLoaded: true,
          signature: sig,
        });

        if (!prev?.hasLoaded || prev.signature !== sig) {
          if (!isDummyTestSupabase()) {
            await loadProviderHealthBucketsOnce().catch(() => undefined);
          }
          const annotated = annotateRegistryWithHealth14d(rows, getCachedProviderHealthBuckets());
          logger.info("provider-registry: loaded rules", {
            model: key,
            rule_count: rows.length,
            rules: annotated.map((r) => ({
              provider_slug: r.provider_slug,
              task_scope: r.task_scope,
              status: r.status,
              request_tips: r.request_tips ?? {},
              calls_7d: r.calls_7d ?? 0,
              failures_7d: r.failures_7d ?? 0,
              failure_rate_7d: r.failure_rate_7d ?? null,
              health_14d: r.health_14d,
              price_prompt: r.price_prompt ?? null,
              price_completion: r.price_completion ?? null,
              price_checked_at: r.price_checked_at ?? null,
            })),
          });
        }
        return rows;
      } catch (error) {
        const prev = registryCache.get(key);
        const msg = error instanceof Error ? error.message : String(error);
        if (Date.now() - lastReadWarnAt > LOG_THROTTLE_MS) {
          lastReadWarnAt = Date.now();
          logger.warn(
            prev?.hasLoaded
              ? "provider-registry: refresh failed; keeping last good rules"
              : "provider-registry: initial read failed; OpenRouter requests are deferred",
            { model: key, error: msg.slice(0, 200) },
          );
        }
        if (prev?.hasLoaded) {
          prev.nextRetryAt = now + REGISTRY_CACHE_MS;
          return prev.value;
        }
        registryCache.set(key, {
          value: [],
          fetchedAt: 0,
          nextRetryAt: now + REGISTRY_FAIL_BACKOFF_MS,
          hasLoaded: false,
        });
        return [];
      }
    })().finally(() => { registryInFlight.delete(key); });
    registryInFlight.set(key, pending);
  }

  const rows = await pending;
  const entry = registryCache.get(key);
  return { rows, loaded: entry?.hasLoaded ?? false };
}

/** Fetches and caches OpenRouter endpoint tags for `modelId` (used to expand `family/*` rules). */
export async function getModelEndpointTags(modelId: string, now = Date.now()): Promise<string[]> {
  const key = bareModel(modelId);
  if (!key) return [];
  if (testEndpointsByModel !== null) return testEndpointsByModel[key] ?? [];
  if (isDummyTestSupabase()) return [];

  const cached = endpointsCache.get(key);
  if (cached) {
    if (cached.hasLoaded && now - cached.fetchedAt < ENDPOINTS_CACHE_MS) return cached.value;
    if (now < cached.nextRetryAt) return cached.value;
  }

  let pending = endpointsInFlight.get(key);
  if (!pending) {
    pending = (async () => {
      try {
        const encoded = key.split("/").map(encodeURIComponent).join("/");
        const resp = await fetch(`https://openrouter.ai/api/v1/models/${encoded}/endpoints`, {
          signal: AbortSignal.timeout(10_000),
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const payload = await resp.json() as { data?: { endpoints?: Array<{ tag?: unknown }> } };
        const rawList = payload?.data?.endpoints ?? [];
        const tags = [...new Set(
          rawList
            .map((e) => (typeof e?.tag === "string" ? e.tag.trim().toLowerCase() : ""))
            .filter(Boolean),
        )];
        endpointsCache.set(key, { value: tags, fetchedAt: Date.now(), nextRetryAt: 0, hasLoaded: true });
        return tags;
      } catch (error) {
        const prev = endpointsCache.get(key);
        if (Date.now() - lastEndpointWarnAt > LOG_THROTTLE_MS) {
          lastEndpointWarnAt = Date.now();
          logger.warn("provider-registry: failed to load OpenRouter endpoints for wildcard expansion", {
            model: key,
            error: (error instanceof Error ? error.message : String(error)).slice(0, 200),
          });
        }
        if (prev?.hasLoaded) {
          prev.nextRetryAt = Date.now() + REGISTRY_CACHE_MS;
          return prev.value;
        }
        endpointsCache.set(key, {
          value: [],
          fetchedAt: 0,
          nextRetryAt: Date.now() + REGISTRY_FAIL_BACKOFF_MS,
          hasLoaded: false,
        });
        return [];
      }
    })().finally(() => { endpointsInFlight.delete(key); });
    endpointsInFlight.set(key, pending);
  }
  return pending;
}

function isValidRegistryRule(row: AiProviderRegistryRow): boolean {
  if (!["allow", "block", "validated", "prefer"].includes(row.status) || typeof row.provider_slug !== "string") return false;
  const slug = row.provider_slug.trim().toLowerCase();
  const tag = /^[^/]+\/\*$/.test(slug) ? slug.slice(0, -2) : slug;
  return SLUG_RE.test(tag) && tag.split("/").every((part) => part !== "." && part !== "..");
}

function expandProviderSlug(slugRaw: string, endpointTags: readonly string[]): string[] {
  const slug = slugRaw.trim().toLowerCase();
  if (!slug) return [];
  if (slug.endsWith("/*")) {
    const prefix = slug.slice(0, -1); // "family/"
    const matched = endpointTags.filter((tag) => tag.startsWith(prefix));
    // If endpoint catalog is unavailable, emit the bare family slug as a safe fallback for provider.ignore.
    return matched.length > 0 ? matched : [slug.slice(0, -2)];
  }
  return [slug];
}

function isValidatedStatus(status: AiProviderRegistryStatus): boolean {
  return status === "validated" || status === "prefer";
}

function priceNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Newest `price_checked_at` over every row of the model (any scope, any status), or null. */
export function priceSnapshotTime(rows: readonly AiProviderRegistryRow[]): number | null {
  let latest: number | null = null;
  for (const row of rows) {
    if (typeof row.price_checked_at !== "string" || !row.price_checked_at) continue;
    const t = Date.parse(row.price_checked_at);
    if (Number.isFinite(t) && (latest === null || t > latest)) latest = t;
  }
  return latest;
}

/**
 * Pure rule resolver matching `docs/ai-provider-registry.md` (popcre/shared-db#7499):
 * - `task_scope` matches `*` or any scope in `taskScopes`
 * - `block` overrides `validated` / `prefer` and `allow`, and always goes to `ignore`
 * - fresh price snapshot (≤ 8 h): validated tags go into `order`, cheapest first by stored price
 *   (unpriced last, ties by slug)
 * - stale/missing snapshot or nothing validated: `order` is empty and `sort` is "price"
 * - `request_tips` are merged from active non-blocked rows
 */
export function resolveProviderRegistryDirective(
  rows: readonly AiProviderRegistryRow[],
  taskScopes: readonly string[] = [],
  endpointTags: readonly string[] = [],
  loaded = true,
  now: number = Date.now(),
): ProviderRegistryDirective {
  const scopeSet = new Set(taskScopes.map((s) => s.trim()).filter(Boolean));
  const matching = rows.filter((row) => (row.task_scope === "*" || scopeSet.has(row.task_scope)) && isValidRegistryRule(row));
  const normalizedTags = endpointTags.map((t) => t.trim().toLowerCase()).filter(Boolean);

  const statusesByTag = new Map<string, Set<AiProviderRegistryStatus>>();
  const priceByTag = new Map<string, number>();
  const expandedByRule = new Map<AiProviderRegistryRow, string[]>();

  for (const row of matching) {
    const expanded = expandProviderSlug(row.provider_slug, normalizedTags);
    expandedByRule.set(row, expanded);
    const prompt = priceNumber(row.price_prompt);
    const completion = priceNumber(row.price_completion);
    const price = prompt !== null && completion !== null ? prompt + completion : null;
    for (const tag of expanded) {
      let set = statusesByTag.get(tag);
      if (!set) {
        set = new Set();
        statusesByTag.set(tag, set);
      }
      set.add(row.status);
      if (isValidatedStatus(row.status) && price !== null) {
        const prev = priceByTag.get(tag);
        priceByTag.set(tag, prev === undefined ? price : Math.min(prev, price));
      }
    }
  }

  const ignore: string[] = [];
  const validated: string[] = [];
  for (const [tag, statuses] of statusesByTag.entries()) {
    if (statuses.has("block")) {
      ignore.push(tag);
    } else if (statuses.has("validated") || statuses.has("prefer")) {
      validated.push(tag);
    }
  }
  const ignoreSet = new Set(ignore);
  const blockedPrefixes = ignore.filter((t) => !t.includes("/")).map((t) => `${t}/`);
  const isBlockedTag = (tag: string) => ignoreSet.has(tag) || blockedPrefixes.some((prefix) => tag.startsWith(prefix));

  // Rows are loaded per model, so every row here belongs to the same model (any scope, any status).
  const snapshot = priceSnapshotTime(rows);
  const priceSnapshotFresh = snapshot !== null && now - snapshot <= PRICE_SNAPSHOT_MAX_AGE_MS;

  const validatedTags = validated.filter((tag) => !isBlockedTag(tag));
  const order = priceSnapshotFresh
    ? [...validatedTags].sort((a, b) => {
        const pa = priceByTag.get(a);
        const pb = priceByTag.get(b);
        if (pa !== undefined && pb !== undefined && pa !== pb) return pa - pb;
        if (pa === undefined && pb !== undefined) return 1;
        if (pb === undefined && pa !== undefined) return -1;
        return a < b ? -1 : a > b ? 1 : 0;
      })
    : [];

  const requestTips: AiProviderRequestTips = {};
  for (const row of matching) {
    if (row.status === "block") continue;
    const expanded = expandedByRule.get(row) ?? [];
    if (expanded.length > 0 && expanded.every((tag) => isBlockedTag(tag))) continue;
    const tips = row.request_tips;
    if (!tips || typeof tips !== "object" || Array.isArray(tips)) continue;
    if (tips.image_as_base64 === true) requestTips.image_as_base64 = true;
    if (tips.no_strict_schema === true) requestTips.no_strict_schema = true;
    if (typeof tips.max_tokens_cap === "number" && Number.isFinite(tips.max_tokens_cap) && tips.max_tokens_cap > 0) {
      const cap = Math.floor(tips.max_tokens_cap);
      requestTips.max_tokens_cap = requestTips.max_tokens_cap ? Math.min(requestTips.max_tokens_cap, cap) : cap;
    }
  }

  return {
    ignore,
    order,
    ...(order.length === 0 ? { sort: "price" as const } : {}),
    priceSnapshotFresh,
    requestTips,
    matchedRuleCount: matching.length,
    loaded,
  };
}

/** Loads cached registry rules + wildcard endpoints and computes the active directive for `(modelId, taskScopes)`. */
export async function getProviderRegistryDirective(
  modelId: string,
  taskScopes: readonly string[] = [],
): Promise<ProviderRegistryDirective> {
  const { rows, loaded } = await getProviderRegistryRules(modelId);
  if (rows.length === 0) {
    // No rules for this model: the full provider list, cheapest first.
    return { ignore: [], order: [], sort: "price", priceSnapshotFresh: false, requestTips: {}, matchedRuleCount: 0, loaded };
  }
  const scopeSet = new Set(taskScopes.map((s) => s.trim()).filter(Boolean));
  const needsWildcard = rows.some(
    (r) => (r.task_scope === "*" || scopeSet.has(r.task_scope)) && isValidRegistryRule(r) && r.provider_slug.trim().endsWith("/*"),
  );
  const endpointTags = needsWildcard ? await getModelEndpointTags(modelId) : [];
  return resolveProviderRegistryDirective(rows, taskScopes, endpointTags, loaded);
}

/**
 * Merges a caller-supplied `provider` object with registry directives (popcre/shared-db#7499).
 * - Registry `block` (`ignore`) always applies, even alongside a caller hard pin.
 * - Caller hard pin (`allow_fallbacks: false` with `order`/`only`): kept as is, only `ignore` added.
 * - Caller only lists also retain their selection regardless of fallback.
 * - Fresh validated list: `order` = validated cheapest first, then any caller `order` entries;
 *   `allow_fallbacks` true unless the caller set it. No `sort`.
 * - Otherwise: `sort: "price"` over every unblocked provider, unless the caller set `sort` or `order`.
 * The registry never emits `only` and never turns fallback off.
 */
export function mergeProviderWithRegistry(
  callerProvider: ChatCompletionRequest["provider"],
  directive: ProviderRegistryDirective,
): ChatCompletionRequest["provider"] {
  const ignore = [...new Set([...(callerProvider?.ignore ?? []), ...directive.ignore])];
  const withIgnore = ignore.length > 0 ? { ignore } : {};
  if (callerProvider?.only?.length || isHardProviderPin(callerProvider)) {
    return ignore.length > 0 ? { ...callerProvider, ignore } : callerProvider;
  }
  if (directive.order.length > 0) {
    const { sort: _sort, ...provider } = callerProvider ?? {};
    return {
      ...provider,
      order: [...new Set([...directive.order, ...(callerProvider?.order ?? [])])],
      allow_fallbacks: callerProvider?.allow_fallbacks ?? true,
      ...withIgnore,
    };
  }
  if (directive.sort && !callerProvider?.sort && !callerProvider?.order?.length) {
    return { ...(callerProvider ?? {}), sort: directive.sort, ...withIgnore };
  }
  if (ignore.length > 0) {
    return { ...(callerProvider ?? {}), ignore };
  }
  return callerProvider;
}

/**
 * Provider routing for the apply-phase JSON repair of a saved batch. After
 * submission the registry directive is not re-read, but the repair must still
 * keep the batch's saved hard pin (never drop it or fall through to Straitly).
 */
export function batchRepairProvider(
  batchProvider: string,
  submitProvider: ChatCompletionRequest["provider"] | undefined,
  savedPin: string | null | undefined,
): ChatCompletionRequest["provider"] | undefined {
  if (submitProvider) return submitProvider;
  if (batchProvider !== "openrouter") return undefined;
  const only = (savedPin ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return only.length ? { only, allow_fallbacks: false } : undefined;
}

export function applyMaxTokensCap(maxTokens: number, tips?: AiProviderRequestTips): number {
  const cap = tips?.max_tokens_cap;
  if (typeof cap === "number" && Number.isFinite(cap) && cap > 0) {
    return Math.min(maxTokens, Math.floor(cap));
  }
  return maxTokens;
}

export async function fetchImageAsDataUrl(url: string, timeoutMs = 20_000): Promise<string> {
  const resp = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!resp.ok) throw new Error(`Image fetch HTTP ${resp.status}`);
  const mimeType = (resp.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
  const bytes = Buffer.from(await resp.arrayBuffer());
  return `data:${mimeType};base64,${bytes.toString("base64")}`;
}

/** Converts remote `http(s)` image_url parts to base64 data URLs when `request_tips.image_as_base64` is set. */
export async function ensureBase64ImageMessages(
  messages: ChatMessage[],
  toDataUrl: (url: string) => Promise<string> = fetchImageAsDataUrl,
): Promise<ChatMessage[]> {
  let changed = false;
  const out: ChatMessage[] = [];
  for (const msg of messages) {
    if (!Array.isArray(msg.content)) {
      out.push(msg);
      continue;
    }
    const parts = [];
    let msgChanged = false;
    for (const part of msg.content) {
      if (part.type === "image_url" && /^https?:\/\//i.test(part.image_url.url)) {
        try {
          const dataUrl = await toDataUrl(part.image_url.url);
          parts.push({ type: "image_url" as const, image_url: { url: dataUrl } });
          msgChanged = true;
          changed = true;
          continue;
        } catch (error) {
          logger.warn("provider-registry: image_as_base64 conversion failed; keeping URL", {
            error: (error instanceof Error ? error.message : String(error)).slice(0, 200),
          });
        }
      }
      parts.push(part);
    }
    out.push(msgChanged ? { ...msg, content: parts } : msg);
  }
  return changed ? out : messages;
}

/**
 * Extracts a normalized provider slug for `core.report_ai_provider_observation`.
 * Prefers confirmed OpenRouter endpoint tags (`wafer/us`); falls back to normalized
 * provider family slug (`wafer`); returns null for non-OpenRouter gateways or unknown hosts.
 */
export function extractProviderSlug(providerInfo?: OpenRouterProviderInfo, modelId?: string): string | null {
  if (!providerInfo) return null;
  const rawProvider = providerInfo.provider?.trim().toLowerCase() ?? "";
  if (NON_OPENROUTER_HOSTS.has(rawProvider)) return null;

  const disallowed = new Set(
    [providerInfo.model, modelId]
      .filter((v): v is string => typeof v === "string" && v.trim() !== "")
      .flatMap((v) => {
        const lower = v.trim().toLowerCase();
        return [lower, bareModel(lower)];
      }),
  );
  const disallowedPrefixes = [...disallowed].map((d) => `${d}-`);
  const isModelLike = (val: string) => disallowed.has(val) || disallowedPrefixes.some((p) => val.startsWith(p));

  const candidates = [providerInfo.tag, providerInfo.endpoint];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const clean = candidate.trim().toLowerCase();
    if (clean && !NON_OPENROUTER_HOSTS.has(clean) && !isModelLike(clean) && SLUG_RE.test(clean)) return clean;
  }

  if (rawProvider) {
    const normalized = rawProvider.replace(/\s+/g, "-");
    if (!isModelLike(normalized) && SLUG_RE.test(normalized)) return normalized;
  }
  return null;
}

export function classifyObservationOutcome(input: {
  ok: boolean;
  stage?: "transport" | "parse" | "validation";
  httpStatus?: number;
  errorMessage?: string;
}): AiProviderObservationOutcome {
  if (input.ok) return "ok";
  if (input.stage === "parse" || input.stage === "validation") return "schema_invalid";
  const msg = input.errorMessage ?? "";
  if ((input.httpStatus === 404 || input.httpStatus === 400) && /filter by image support|image input|support image/i.test(msg)) {
    return "no_image_support";
  }
  if (input.httpStatus === 408 || /timeout|timed out|aborted/i.test(msg)) return "timeout";
  if (typeof input.httpStatus === "number") return "http_error";
  return "other";
}

/** Technical-only summary for observation detail (never includes prompts, content, or licensed names). */
export function buildSafeObservationDetail(input: {
  method?: string;
  stage?: "transport" | "parse" | "validation";
  httpStatus?: number;
  latencyMs?: number;
  errorClass?: string;
}): string | null {
  const parts: string[] = [];
  if (input.method) parts.push(`method=${input.method}`);
  if (input.stage && input.stage !== "transport") parts.push(`stage=${input.stage}`);
  if (typeof input.httpStatus === "number") parts.push(`http=${input.httpStatus}`);
  if (input.errorClass) parts.push(`err=${input.errorClass}`);
  if (typeof input.latencyMs === "number") parts.push(`ms=${Math.max(0, Math.round(input.latencyMs))}`);
  if (parts.length === 0) return null;
  return parts.join(" ").slice(0, 500);
}

const structuredScope = new AsyncLocalStorage<boolean>();
export function withStructuredObservationScope<T>(fn: () => T): T {
  return structuredScope.run(true, fn);
}
export function inStructuredObservationScope(): boolean {
  return structuredScope.getStore() === true;
}

/** Fire-and-forget observation reporter via `core.report_ai_provider_observation`. Never throws. */
export function reportProviderObservation(input: ProviderObservationInput): void {
  const slug = input.providerSlug.trim().toLowerCase();
  const model = bareModel(input.modelId);
  if (!slug || !model || !SLUG_RE.test(slug) || NON_OPENROUTER_HOSTS.has(slug)) return;

  if (testObservationReporter) {
    try {
      void Promise.resolve(testObservationReporter({ ...input, modelId: model, providerSlug: slug })).catch(() => undefined);
    } catch { /* ignore */ }
    return;
  }
  if (isDummyTestSupabase()) return;

  const detail = input.detail ? input.detail.slice(0, 500) : null;
  void (async () => {
    try {
      const { error } = await withDependencyTimeout(
        "AI provider observation report",
        db().schema("core").rpc("report_ai_provider_observation", {
          p_model_id: model,
          p_provider_slug: slug,
          p_task_scope: input.taskScope?.trim() || "*",
          p_reporting_app: REPORTING_APP,
          p_outcome: input.outcome,
          p_detail: orNull(detail),
        }),
      );
      if (error && Date.now() - lastObservationWarnAt > LOG_THROTTLE_MS) {
        lastObservationWarnAt = Date.now();
        logger.warn("provider-registry: failed to report observation", { error: error.message.slice(0, 200) });
      }
    } catch (error) {
      if (Date.now() - lastObservationWarnAt > LOG_THROTTLE_MS) {
        lastObservationWarnAt = Date.now();
        logger.warn("provider-registry: observation report errored", {
          error: (error instanceof Error ? error.message : String(error)).slice(0, 200),
        });
      }
    }
  })();
}
