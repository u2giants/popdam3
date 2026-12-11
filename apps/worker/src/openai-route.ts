/**
 * OpenAI model routing switch.
 *
 * Every "openai/..." model goes straight to OpenAI's own API by default
 * (owner decision 2026-11-24). The admin switch in Settings → APIs
 * ("Send OpenAI models directly to OpenAI") writes admin_config.OPENAI_ROUTE:
 *   absent or "direct" → api.openai.com with the central (POP Admin Portal) OpenAI key
 *   "openrouter"       → the normal OpenRouter path
 * Non-OpenAI models are never affected.
 *
 * Direct mode never falls back to OpenRouter silently: a missing key is an error.
 */
import { db } from "./supabase.js";
import { withDependencyTimeout } from "./bounded-dependency.js";
import { getSharedPopdamKey } from "./shared-ai-config.js";
import { isStraitlyForcedModel } from "./straitly-route.js";

export type OpenAiRoute = "direct" | "openrouter";
export interface OpenAiRouting { route: OpenAiRoute; apiKey: string }

const CACHE_TTL_MS = 60_000;
let cached: OpenAiRouting | null = null;
let cachedAt = 0;

export function isOpenAiDirectModel(model: string): boolean {
  return model.trim().toLowerCase().startsWith("openai-direct/");
}

export function isOpenAiModel(model: string): boolean {
  const lower = model.trim().toLowerCase();
  return lower.startsWith("openai/") || lower.startsWith("openai-direct/");
}

/** OpenAI's own model id: "openai/gpt-6-luna:exacto" or "openai-direct/gpt-6-luna" → "gpt-6-luna". */
export function openAiDirectModelId(model: string): string {
  return model.trim().split(":")[0].replace(/^(?:openai-direct|openai)\//i, "");
}

function unwrap(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (value && typeof value === "object") {
    const inner = (value as Record<string, unknown>).value;
    if (typeof inner === "string") return inner.trim();
  }
  return "";
}

export function parseOpenAiRoute(value: unknown): OpenAiRoute {
  return unwrap(value).toLowerCase() === "openrouter" ? "openrouter" : "direct";
}

async function loadFromAdminConfig(): Promise<OpenAiRouting> {
  const [sharedKey, { data, error }] = await Promise.all([
    getSharedPopdamKey("openai"),
    withDependencyTimeout(
      "OpenAI routing config read",
      db().from("admin_config").select("key, value").in("key", ["OPENAI_ROUTE"]),
    ),
  ]);
  if (error) throw new Error(`Could not read OpenAI routing config: ${error.message}`);
  const rows = (data ?? []) as Array<{ key: string; value: unknown }>;
  return {
    route: parseOpenAiRoute(rows.find((r) => r.key === "OPENAI_ROUTE")?.value),
    // Central-only: no admin_config fallback for the key.
    apiKey: sharedKey ?? "",
  };
}

let loader: () => Promise<OpenAiRouting> = loadFromAdminConfig;

export async function getOpenAiRouting(): Promise<OpenAiRouting> {
  const now = Date.now();
  if (cached && now - cachedAt < CACHE_TTL_MS) return cached;
  cached = await loader();
  cachedAt = now;
  return cached;
}

/** Resolve the effective direct route, including explicit direct model IDs. */
export async function getDirectOpenAiRouting(model: string): Promise<OpenAiRouting | null> {
  // Luna goes through Straitly (straitly-route.ts), never OpenAI direct.
  if (!isOpenAiModel(model) || isStraitlyForcedModel(model)) return null;
  const routing = await getOpenAiRouting();
  return isOpenAiDirectModel(model) || routing.route === "direct" ? routing : null;
}

/** Test hook: inject the config source and drop the cache. */
export function setOpenAiRoutingLoaderForTests(next: (() => Promise<OpenAiRouting>) | null): void {
  loader = next ?? loadFromAdminConfig;
  cached = null;
  cachedAt = 0;
}
