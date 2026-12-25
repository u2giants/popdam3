/**
 * Owner ruling 2026-12-11 (u2giants/popdam3#1969): OpenAI and Anthropic calls
 * use the direct provider APIs first (free monthly allotment) and move to
 * Straitly only when the direct account's credit/quota runs out. The route is
 * set once in Central Admin (core.ai_model_endpoint_route: provider_endpoint +
 * fallback_endpoint). A model with no central route goes direct, then Straitly.
 * Only credit/quota exhaustion triggers the fallback; other errors surface.
 */
import { db } from "./supabase.js";
import { withDependencyTimeout } from "./bounded-dependency.js";
import { logger } from "./logger.js";

export type RouteEndpoint = "direct" | "straitly" | "openrouter";
export interface ModelRoute { primary: RouteEndpoint; fallback: RouteEndpoint | null }
export interface CentralRouteRow { model_id: string; provider_endpoint: string; fallback_endpoint?: string | null }

export const DEFAULT_ROUTE: ModelRoute = { primary: "direct", fallback: "straitly" };
const CACHE_TTL_MS = 60_000;

/** "openai/gpt-6-luna:exacto" | "anthropic-direct/claude-haiku-5-5" → bare lower-case id. */
export function bareModelId(model: string): string {
  return model.trim().split(":")[0].replace(/^[^/]+\//, "").toLowerCase();
}

export function modelFamily(model: string): "openai" | "anthropic" | null {
  const m = model.trim().toLowerCase();
  if (/^(openai|openai-direct)\//.test(m) || /^(gpt-|o\d)/.test(bareModelId(m))) return "openai";
  if (/^(anthropic|anthropic-direct)\//.test(m) || /^claude-/.test(bareModelId(m))) return "anthropic";
  return null;
}

function toEndpoint(value: string | null | undefined): RouteEndpoint | null {
  const v = (value ?? "").trim().toLowerCase();
  if (v === "openai-direct" || v === "anthropic-direct") return "direct";
  if (v === "straitly-direct") return "straitly";
  if (v === "openrouter") return "openrouter";
  return null;
}

/** Central rows → route for one model. Rows naming any other endpoint keep the default. */
export function resolveRoute(model: string, rows: CentralRouteRow[]): ModelRoute {
  const id = bareModelId(model);
  const row = rows.find((r) => bareModelId(r.model_id) === id);
  const primary = row ? toEndpoint(row.provider_endpoint) : null;
  if (!row || !primary) return DEFAULT_ROUTE;
  // Rows written before fallback_endpoint existed carry no key: keep the default fallback.
  const fallback = !("fallback_endpoint" in row) ? (primary === "direct" ? "straitly" : null) : toEndpoint(row.fallback_endpoint);
  return { primary, fallback: fallback === primary ? null : fallback };
}

let cached: CentralRouteRow[] | null = null;
let cachedAt = 0;
const centralLoader = async (): Promise<CentralRouteRow[]> => {
  const { data, error } = await withDependencyTimeout(
    "AI model route read",
    db().schema("core").rpc("get_ai_model_routes", { p_app_slug: "popdam" }),
  );
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data as unknown as CentralRouteRow[] : [];
};
let loader: () => Promise<CentralRouteRow[]> = centralLoader;

async function centralRows(): Promise<CentralRouteRow[]> {
  const now = Date.now();
  if (!cached || now - cachedAt >= CACHE_TTL_MS) {
    try {
      cached = await loader();
    } catch (error) {
      logger.warn("ai-route: central route read failed; using direct then Straitly", { error: String(error).slice(0, 200) });
      cached = cached ?? [];
    }
    cachedAt = now;
  }
  return cached;
}

export async function getModelRoute(model: string): Promise<ModelRoute> {
  return resolveRoute(model, await centralRows());
}

/** True when Central Admin names an endpoint this worker supports for the model. */
export async function hasCentralRoute(model: string): Promise<boolean> {
  const id = bareModelId(model);
  return (await centralRows()).some((row) => bareModelId(row.model_id) === id && toEndpoint(row.provider_endpoint) !== null);
}

const CREDIT_PATTERNS = /insufficient_quota|no credits remaining|credit balance is too low|exceeded your current quota|billing_hard_limit_reached|billing_hard_limit|billing hard limit has been reached/i;

/** True when a direct provider refused the call because its credit/quota is used up. */
export function isCreditExhaustedError(error: unknown): boolean {
  if (!error) return false;
  const e = error as { message?: unknown; body?: unknown; error?: unknown };
  const text = [e.message, e.body, typeof e.error === "object" ? JSON.stringify(e.error) : e.error, typeof error === "string" ? error : ""]
    .filter((x) => typeof x === "string").join(" ");
  return CREDIT_PATTERNS.test(text);
}

/** Runs the call on the primary endpoint; on credit exhaustion retries once on the fallback. */
export async function runOnRoute<T>(model: string, run: (endpoint: RouteEndpoint) => Promise<T>): Promise<T> {
  const route = await getModelRoute(model);
  try {
    return await run(route.primary);
  } catch (error) {
    const outOfCredit = isCreditExhaustedError(error)
      || (route.primary === "openrouter" && (error as { status?: unknown } | null)?.status === 402);
    if (!route.fallback || !outOfCredit) throw error;
    logger.warn("ai-route: credit exhausted, retrying on fallback", { model, from: route.primary, to: route.fallback });
    return await run(route.fallback);
  }
}

/** Test hook: inject the central rows and drop the cache. */
export function setModelRoutesForTests(rows: CentralRouteRow[] | null): void {
  loader = rows ? async () => rows : centralLoader;
  cached = null;
  cachedAt = 0;
}
