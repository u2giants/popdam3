export const AI_MODEL_ENDPOINTS = [
  "openrouter",
  "openai-direct",
  "anthropic-direct",
  "google-direct",
  "meta-direct",
  "scaledown-direct",
  "subq-direct",
] as const;
export const SCALEDOWN_SUMMARIZE_MODEL = {
  id: "scaledown/summarize",
  name: "ScaleDown: Summarize (direct API)",
} as const;

export type AiModelEndpoint = (typeof AI_MODEL_ENDPOINTS)[number];
export type AiModelPool = Partial<Record<AiModelEndpoint, string[]>> & Record<string, unknown>;

export function aiModelEndpoint(modelId: string): AiModelEndpoint {
  if (modelId.startsWith("openai-direct/")) return "openai-direct";
  if (modelId.startsWith("anthropic-direct/")) return "anthropic-direct";
  if (modelId.startsWith("google-direct/")) return "google-direct";
  if (modelId.startsWith("meta-direct/")) return "meta-direct";
  if (modelId.startsWith("scaledown/")) return "scaledown-direct";
  if (modelId.startsWith("subq-direct/")) return "subq-direct";
  return "openrouter";
}

export function shouldLoadAiModelCatalog(configLoaded: boolean, openRouterKey: string, accountFingerprint: string | null): boolean {
  return configLoaded && (!openRouterKey || accountFingerprint !== null);
}

export function normalizeAiModelPool(value: unknown): AiModelPool {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  // Preserve unknown keys so a future endpoint or typo is not erased by an
  // unrelated settings save. Only known endpoint arrays are normalized.
  const pool = { ...raw } as AiModelPool;
  for (const endpoint of AI_MODEL_ENDPOINTS) {
    const models = raw[endpoint];
    if (!Array.isArray(models)) continue;
    pool[endpoint] = [...new Set(models.filter((model): model is string => typeof model === "string" && model.trim().length > 0))].sort();
  }
  return pool;
}

/** Same rule as the enforced pool: an endpoint without a list allows nothing. {} means the pool has not loaded. */
export function modelInPool(modelId: string, pool: AiModelPool): boolean {
  if (Object.keys(pool).length === 0) return true;
  const endpointModels = pool[aiModelEndpoint(modelId)];
  return Array.isArray(endpointModels) && endpointModels.includes(modelId);
}

export function includeCurrentModel<T extends { id: string }>(models: T[], current?: T): T[] {
  if (!current || models.some((model) => model.id === current.id)) return models;
  return [current, ...models];
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, nested]) => `${JSON.stringify(key)}:${stableJson(nested)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

export function sameAiModelPool(left: unknown, right: unknown): boolean {
  const a = normalizeAiModelPool(left);
  const b = normalizeAiModelPool(right);
  return stableJson(a) === stableJson(b);
}

export function modelAllowedForTask(modelId: string, taskKey: string, fallback = false): boolean {
  const normalizedModelId = modelId.trim();
  if (taskKey === "rich_pdf_extraction") {
    // Match the provider forms in richPdfModelFromSetting without offering
    // blank defaults or incomplete model IDs as choices.
    if (normalizedModelId.startsWith("meta-direct/")) {
      return /^meta-direct\/[^/\s]+$/.test(normalizedModelId);
    }
    const bare = normalizedModelId.replace(/^(?:anthropic-direct|anthropic)\//i, "").trim();
    return /^claude-[^/\s]+$/i.test(bare);
  }
  // ScaleDown `summarize` reaches the PDF page reader; other ScaleDown task
  // models (`classify`, `compress`, `extract`) do not accept page images.
  if (normalizedModelId.startsWith("scaledown/")) {
    return normalizedModelId === "scaledown/summarize" && taskKey === "pdf_extraction" && !fallback;
  }
  // Direct Anthropic models are for direct Anthropic consumers (e.g. Rich PDF
  // Extraction), not the OpenRouter-only connected workers.
  if (normalizedModelId.startsWith("anthropic-direct/")) {
    return !["vision_tagging", "text_classification", "pdf_extraction"].includes(taskKey);
  }
  // Every `:batch` variant (OpenRouter or direct Gemini) needs the durable
  // asynchronous path, which only primary Image Tagging implements.
  if (!normalizedModelId.endsWith(":batch")) return true;
  return taskKey === "vision_tagging" && !fallback;
}

export function modelSelectorPresentation(optionCount: number, hasEligibleModels: boolean, poolHidesAll: boolean): "select" | "pool-empty" | "input" {
  if (optionCount > 0 && (hasEligibleModels || poolHidesAll)) return "select";
  if (poolHidesAll) return "pool-empty";
  return "input";
}

export function preserveCatalogOnWarning<T extends { id: string }>(
  previous: T[] | undefined,
  incoming: T[],
  warning: string | null | undefined,
): T[] {
  if (!warning || !previous?.length) return incoming;
  const merged = new Map(previous.map((model) => [model.id, model]));
  for (const model of incoming) merged.set(model.id, model);
  return [...merged.values()];
}

/** Catalog payload with a warning keeps the last good catalog instead of discarding it. */
export function catalogWarningOf(data: unknown): string | null {
  const warning = (data as { catalog_warning?: unknown } | null | undefined)?.catalog_warning;
  return typeof warning === "string" && warning.trim() ? warning : null;
}
