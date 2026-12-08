/**
 * Worker-side Model Pool enforcement. Every provider entry point calls
 * `requirePooledModel(model)` before sending a request; a model that is not
 * ticked in admin_config.AI_MODEL_POOL is refused with ModelNotInPoolError.
 * No substitution happens here: the caller's job fails loudly.
 *
 * The pool is cached for 60 seconds. A failed read keeps the last good pool;
 * if no pool was ever read, every model is refused (fail closed).
 */

import { db, isDummyTestSupabase } from "./supabase.js";
import { withDependencyTimeout } from "./bounded-dependency.js";
import { logger } from "./logger.js";
import { assertModelInPool, ModelNotInPoolError } from "./model-pool-core.js";

export { ModelNotInPoolError, isModelNotInPoolError, modelPoolRefusal } from "./model-pool-core.js";

const CACHE_TTL_MS = 60_000;
let cached: unknown = undefined;
let cachedAt = 0;

/** Unit-test database only (SUPABASE_URL=http://localhost, key "test"): no real pool exists. */
const TEST_ALLOW_ALL = Symbol("test-allow-all");

async function loadPoolFromAdminConfig(): Promise<unknown> {
  if (isDummyTestSupabase()) return TEST_ALLOW_ALL;
  const { data, error } = await withDependencyTimeout(
    "Model Pool read",
    db().from("admin_config").select("value").eq("key", "AI_MODEL_POOL").maybeSingle(),
  );
  if (error) throw new Error(`Could not read Model Pool: ${error.message}`);
  return (data as { value?: unknown } | null)?.value ?? null;
}

let loader: () => Promise<unknown> = loadPoolFromAdminConfig;

export async function getModelPool(): Promise<unknown> {
  const now = Date.now();
  if (cached !== undefined && now - cachedAt < CACHE_TTL_MS) return cached;
  try {
    cached = await loader();
    cachedAt = now;
  } catch (error) {
    logger.warn("model-pool: read failed", { error: error instanceof Error ? error.message : String(error), keptLastGood: cached !== undefined });
    if (cached === undefined) return null;
  }
  return cached;
}

/** Throws ModelNotInPoolError when `model` is not in the Model Pool. */
export async function requirePooledModel(model: string): Promise<void> {
  const pool = await getModelPool();
  if (pool === TEST_ALLOW_ALL) return;
  try {
    assertModelInPool(model, pool);
  } catch (error) {
    if (error instanceof ModelNotInPoolError) logger.error("model-pool: refused unpooled model", { model: error.modelId });
    throw error;
  }
}

/** Test hook: inject the pool source (or a fixed pool) and drop the cache. */
export function setModelPoolForTests(next: unknown | (() => Promise<unknown>) | null): void {
  loader = next === null ? loadPoolFromAdminConfig : typeof next === "function" ? next as () => Promise<unknown> : async () => next;
  cached = undefined;
  cachedAt = 0;
}
