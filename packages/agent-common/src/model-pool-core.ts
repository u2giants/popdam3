// GENERATED from supabase/functions/_shared/model-pool-core.ts by scripts/sync-shared-copies.mjs. Do not edit.
/**
 * Model Pool enforcement rule (admin_config.AI_MODEL_POOL).
 *
 * CANONICAL COPY. Identical copies live in apps/worker/src/model-pool-core.ts
 * and packages/agent-common/src/model-pool-core.ts; a test fails when they
 * drift. Keep this file dependency-free.
 *
 * Rule: a model may run only if its id is listed under its provider endpoint
 * in the pool. A provider endpoint that is absent or empty allows nothing.
 * A pool that is missing or unreadable allows nothing (fail closed).
 */

export const MODEL_POOL_ENDPOINTS = [
  "openrouter",
  "openai-direct",
  "anthropic-direct",
  "google-direct",
  "meta-direct",
  "scaledown-direct",
  "subq-direct",
  "colab-direct",
] as const;

export type ModelPoolEndpoint = (typeof MODEL_POOL_ENDPOINTS)[number];

export function modelPoolEndpoint(modelId: string): ModelPoolEndpoint {
  const id = modelId.trim();
  if (id.startsWith("openai-direct/")) return "openai-direct";
  if (id.startsWith("anthropic-direct/")) return "anthropic-direct";
  if (id.startsWith("google-direct/")) return "google-direct";
  if (id.startsWith("meta-direct/")) return "meta-direct";
  if (id.startsWith("scaledown/")) return "scaledown-direct";
  if (id.startsWith("subq-direct/")) return "subq-direct";
  if (id.startsWith("colab-direct/")) return "colab-direct";
  return "openrouter";
}

function unwrapPool(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if ("value" in raw && raw.value && typeof raw.value === "object" && !Array.isArray(raw.value)) {
    return raw.value as Record<string, unknown>;
  }
  return raw;
}

/** Null when the model may run; otherwise the plain-language refusal reason. */
export function modelPoolRefusal(modelId: string, pool: unknown): string | null {
  const id = String(modelId ?? "").trim();
  if (!id) return "No model was selected.";
  const parsed = unwrapPool(pool);
  if (!parsed) {
    return `Model "${id}" refused: the Model Pool (Settings → AI Settings → Step 1) is not set or could not be read.`;
  }
  const endpoint = modelPoolEndpoint(id);
  const listed = parsed[endpoint];
  if (Array.isArray(listed) && listed.some((entry) => typeof entry === "string" && entry.trim() === id)) return null;
  return `Model "${id}" is not in the Model Pool (${endpoint}). Tick it in Settings → AI Settings → Step 1 · Model Pool before it can run.`;
}

export function modelInEnforcedPool(modelId: string, pool: unknown): boolean {
  return modelPoolRefusal(modelId, pool) === null;
}

export class ModelNotInPoolError extends Error {
  readonly code = "MODEL_NOT_IN_POOL";
  readonly modelId: string;
  constructor(modelId: string, reason: string) {
    super(`MODEL_NOT_IN_POOL: ${reason}`);
    this.name = "ModelNotInPoolError";
    this.modelId = modelId;
  }
}

export function isModelNotInPoolError(error: unknown): boolean {
  return error instanceof ModelNotInPoolError ||
    (error instanceof Error && error.message.startsWith("MODEL_NOT_IN_POOL:"));
}

/** Throws ModelNotInPoolError when the model is not pooled. */
export function assertModelInPool(modelId: string, pool: unknown): void {
  const reason = modelPoolRefusal(modelId, pool);
  if (reason) throw new ModelNotInPoolError(String(modelId ?? "").trim(), reason);
}

/** Every assigned task model that the pool would refuse, as [task, model]. */
export function unpooledAssignments(
  taskModels: Record<string, unknown> | null | undefined,
  pool: unknown,
  ignoreTasks: readonly string[] = ["vision_tagging_provider"],
): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const [task, model] of Object.entries(taskModels ?? {})) {
    if (ignoreTasks.includes(task) || typeof model !== "string" || !model.trim()) continue;
    if (!modelInEnforcedPool(model, pool)) out.push([task, model.trim()]);
  }
  return out;
}
