/**
 * Provider health: hourly counts of structured-output attempts per
 * model × endpoint (straitly / openrouter) × upstream provider × outcome.
 * Kept in ONE bounded admin_config row (AI_PROVIDER_HEALTH): buckets older than
 * RETAIN_HOURS are dropped on every write, so it never grows long-term.
 */
import { db, isDummyTestSupabase } from "./supabase.js";
import { logger } from "./logger.js";
import { withDependencyTimeout } from "./bounded-dependency.js";

export const PROVIDER_HEALTH_KEY = "AI_PROVIDER_HEALTH";
export const RETAIN_HOURS = 14 * 24;
const FLUSH_MS = 5 * 60_000;

export type HealthOutcome = "ok" | "invalid" | "parse" | "timeout" | "transport";
export type HealthCounts = Partial<Record<HealthOutcome, number>>;
/** hour (UTC "YYYY-MM-DDTHH") → "model|endpoint|provider" → counts */
export type HealthBuckets = Record<string, Record<string, HealthCounts>>;

let pending: HealthBuckets = {};
let lastKnownBuckets: HealthBuckets = {};
let loadedBucketsAt = 0;
let bucketsReadPromise: Promise<HealthBuckets> | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

export function classifyAttempt(a: { status: string; parse?: string; validation?: string; error?: string }): HealthOutcome {
  if (a.status === "success") return "ok";
  if (a.validation === "failed") return "invalid";
  if (a.parse === "failed") return "parse";
  return /timeout|aborted/i.test(a.error ?? "") ? "timeout" : "transport";
}

export function healthKey(model: string, endpoint: string | null | undefined, provider: string | null | undefined): string {
  const clean = (s: string | null | undefined) => (s ?? "unknown").replace(/\|/g, "/").slice(0, 60) || "unknown";
  return `${clean(model)}|${clean(endpoint)}|${clean(provider)}`;
}

export function hourOf(date: Date): string { return date.toISOString().slice(0, 13); }

export function addCount(target: HealthBuckets, hour: string, key: string, outcome: HealthOutcome, n = 1): void {
  const bucket = (target[hour] ??= {});
  const counts = (bucket[key] ??= {});
  counts[outcome] = (counts[outcome] ?? 0) + n;
}

/** Merge `add` into `base` and drop hours older than the retention window. */
export function mergeBuckets(base: HealthBuckets, add: HealthBuckets, now: Date): HealthBuckets {
  const out: HealthBuckets = JSON.parse(JSON.stringify(base ?? {}));
  for (const [hour, keys] of Object.entries(add)) {
    for (const [key, counts] of Object.entries(keys)) {
      for (const [outcome, n] of Object.entries(counts)) addCount(out, hour, key, outcome as HealthOutcome, n ?? 0);
    }
  }
  const cutoff = hourOf(new Date(now.getTime() - RETAIN_HOURS * 3_600_000));
  for (const hour of Object.keys(out)) if (hour < cutoff) delete out[hour];
  return out;
}

/** Record one attempt (never throws; flushed in the background). */
export function recordProviderAttempt(model: string, attempt: {
  status: string; parse?: string; validation?: string; error?: string; endpoint?: string;
  providerInfo?: { provider?: string | null; endpoint?: string | null } | undefined;
}, now = new Date()): void {
  try {
    const upstream = attempt.providerInfo?.provider ?? null;
    // Direct clients (Anthropic, Meta) report endpoint "direct"; only the rest came through OpenRouter.
    const direct = upstream === "straitly" || upstream === "zai-coding" || attempt.providerInfo?.endpoint === "direct";
    const endpoint = attempt.endpoint ?? (direct ? upstream : upstream === "openai-direct" ? "openai" : upstream ? "openrouter" : null);
    const provider = upstream ?? (endpoint === "zai-coding" ? endpoint : null);
    addCount(pending, hourOf(now), healthKey(model, endpoint, provider), classifyAttempt(attempt));
    if (!timer && process.env.NODE_ENV !== "test" && !process.env.VITEST && !process.env.NODE_TEST_CONTEXT) {
      timer = setInterval(() => { void flushProviderHealth(); }, FLUSH_MS);
      timer.unref?.();
    }
  } catch { /* stats must never break a model call */ }
}

export async function flushProviderHealth(now = new Date(), client: Pick<ReturnType<typeof db>, "from"> = db()): Promise<void> {
  if (Object.keys(pending).length === 0) return;
  const batch = pending;
  pending = {};
  try {
    const { data, error } = await client.from("admin_config").select("value").eq("key", PROVIDER_HEALTH_KEY).maybeSingle();
    if (error) throw new Error(error.message);
    const existing = ((data?.value as { buckets?: HealthBuckets } | null)?.buckets) ?? {};
    const buckets = mergeBuckets(existing, batch, now);
    const { error: upErr } = await client.from("admin_config").upsert(
      { key: PROVIDER_HEALTH_KEY, value: { buckets, retain_hours: RETAIN_HOURS, updated_at: now.toISOString() }, updated_at: now.toISOString() },
      { onConflict: "key" },
    );
    if (upErr) throw new Error(upErr.message);
    lastKnownBuckets = buckets;
    loadedBucketsAt = now.getTime();
  } catch (e) {
    pending = mergeBuckets(pending, batch, now);
    logger.warn("provider-health: flush failed", { error: e instanceof Error ? e.message : String(e) });
  }
}

export function getCachedProviderHealthBuckets(now = new Date()): HealthBuckets {
  return mergeBuckets(lastKnownBuckets, pending, now);
}

/** Reads AI_PROVIDER_HEALTH at most once per FLUSH_MS so registry logs can show 14d counts cheaply. */
export async function loadProviderHealthBucketsOnce(now = new Date()): Promise<HealthBuckets> {
  if (isDummyTestSupabase()) return getCachedProviderHealthBuckets(now);
  if (loadedBucketsAt > 0 && now.getTime() - loadedBucketsAt < FLUSH_MS) {
    return getCachedProviderHealthBuckets(now);
  }
  bucketsReadPromise ??= (async () => {
    try {
      const { data, error } = await withDependencyTimeout(
        "AI provider health read",
        db().from("admin_config").select("value").eq("key", PROVIDER_HEALTH_KEY).maybeSingle(),
      );
      if (error) throw new Error(error.message);
      lastKnownBuckets = ((data?.value as { buckets?: HealthBuckets } | null)?.buckets) ?? {};
    } catch (e) {
      logger.warn("provider-health: read failed; using cached counts", {
        error: e instanceof Error ? e.message : String(e),
      });
    } finally {
      loadedBucketsAt = Date.now();
    }
    return getCachedProviderHealthBuckets();
  })().finally(() => { bucketsReadPromise = null; });
  return bucketsReadPromise;
}

export interface Health14dSummary {
  model: string;
  endpoint: string;
  provider: string;
  calls: number;
  failures: number;
  ok: number;
  invalid: number;
  parse: number;
  timeout: number;
  transport: number;
  failureRate: number | null;
}

function normBareModel(model: string): string {
  return model.split(":")[0].trim().toLowerCase();
}

function normProviderToken(provider: string): string {
  return provider.trim().toLowerCase().replace(/\s+/g, "-");
}

export function summarizeProviderHealth14d(
  buckets: HealthBuckets,
  modelFilter?: string,
  now = new Date(),
): Health14dSummary[] {
  const cutoff = hourOf(new Date(now.getTime() - RETAIN_HOURS * 3_600_000));
  const wantedModel = modelFilter ? normBareModel(modelFilter) : null;
  const byKey = new Map<string, Health14dSummary>();
  for (const [hour, keys] of Object.entries(buckets ?? {})) {
    if (hour < cutoff) continue;
    for (const [key, counts] of Object.entries(keys ?? {})) {
      const [model = "unknown", endpoint = "unknown", provider = "unknown"] = key.split("|");
      if (wantedModel && normBareModel(model) !== wantedModel) continue;
      const mapKey = `${normBareModel(model)}|${endpoint}|${provider}`;
      let entry = byKey.get(mapKey);
      if (!entry) {
        entry = {
          model: normBareModel(model),
          endpoint,
          provider,
          calls: 0,
          failures: 0,
          ok: 0,
          invalid: 0,
          parse: 0,
          timeout: 0,
          transport: 0,
          failureRate: null,
        };
        byKey.set(mapKey, entry);
      }
      entry.ok += counts.ok ?? 0;
      entry.invalid += counts.invalid ?? 0;
      entry.parse += counts.parse ?? 0;
      entry.timeout += counts.timeout ?? 0;
      entry.transport += counts.transport ?? 0;
    }
  }
  const out: Health14dSummary[] = [];
  for (const entry of byKey.values()) {
    entry.failures = entry.invalid + entry.parse + entry.timeout + entry.transport;
    entry.calls = entry.ok + entry.failures;
    entry.failureRate = entry.calls > 0 ? Math.round((entry.failures / entry.calls) * 1000) / 1000 : null;
    out.push(entry);
  }
  return out;
}

export interface RegistryHealth14d {
  calls: number;
  failures: number;
  failure_rate: number | null;
  by_outcome: HealthCounts;
}

/** Pairs each registry row with its 14-day OpenRouter failure counts from AI_PROVIDER_HEALTH. */
export function annotateRegistryWithHealth14d<T extends { model_id: string; provider_slug: string }>(
  rows: readonly T[],
  buckets: HealthBuckets,
  now = new Date(),
): Array<T & { health_14d: RegistryHealth14d }> {
  const summaries = summarizeProviderHealth14d(buckets, undefined, now)
    .filter((s) => s.endpoint === "openrouter");
  return rows.map((row) => {
    const model = normBareModel(row.model_id);
    const slug = row.provider_slug.trim().toLowerCase();
    const family = slug.split("/")[0];
    const wildcard = slug.endsWith("/*") ? slug.slice(0, -1) : null;
    const byOutcome: HealthCounts = {};
    let calls = 0;
    let failures = 0;
    for (const s of summaries) {
      if (s.model !== model) continue;
      const p = normProviderToken(s.provider);
      const matches = p === slug || p === family || (wildcard !== null && p.startsWith(wildcard));
      if (!matches) continue;
      calls += s.calls;
      failures += s.failures;
      if (s.ok) byOutcome.ok = (byOutcome.ok ?? 0) + s.ok;
      if (s.invalid) byOutcome.invalid = (byOutcome.invalid ?? 0) + s.invalid;
      if (s.parse) byOutcome.parse = (byOutcome.parse ?? 0) + s.parse;
      if (s.timeout) byOutcome.timeout = (byOutcome.timeout ?? 0) + s.timeout;
      if (s.transport) byOutcome.transport = (byOutcome.transport ?? 0) + s.transport;
    }
    return {
      ...row,
      health_14d: {
        calls,
        failures,
        failure_rate: calls > 0 ? Math.round((failures / calls) * 1000) / 1000 : null,
        by_outcome: byOutcome,
      },
    };
  });
}

export function pendingProviderHealthForTests(): HealthBuckets { return pending; }
export function resetProviderHealthForTests(): void {
  if (timer) clearInterval(timer);
  timer = null;
  pending = {};
  lastKnownBuckets = {};
  loadedBucketsAt = 0;
  bucketsReadPromise = null;
}
