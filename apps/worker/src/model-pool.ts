/**
 * Worker-side Model Pool enforcement. Every provider entry point calls
 * `requirePooledModel(model)` before sending a request; a model that is not
 * ticked for PopDAM in the POP Admin Portal (AI Settings, Step 1) is refused
 * with ModelNotInPoolError. No substitution happens here: the caller's job
 * fails loudly.
 *
 * The list comes with the other central AI settings (shared-ai-config.ts),
 * which refresh every few minutes and keep the last good copy when a read
 * fails. If they were never read, every model is refused (fail closed).
 */

import { isDummyTestSupabase } from "./supabase.js";
import { logger } from "./logger.js";
import { poolFromCentral } from "./central-pool.js";
import { getSharedPopdamPool } from "./shared-ai-config.js";
import { assertModelInPool, ModelNotInPoolError } from "./model-pool-core.js";

export { ModelNotInPoolError, isModelNotInPoolError, modelPoolRefusal } from "./model-pool-core.js";

let poolForTests: unknown = null;

/** Throws ModelNotInPoolError when `model` is not in the Model Pool. */
export async function requirePooledModel(model: string): Promise<void> {
  // Unit-test database (SUPABASE_URL=http://localhost, key "test") with no fixed pool: allow all.
  if (poolForTests === null && isDummyTestSupabase()) return;
  const pool = poolForTests ?? poolFromCentral(await getSharedPopdamPool(), [model]);
  try {
    assertModelInPool(model, pool);
  } catch (error) {
    if (error instanceof ModelNotInPoolError) logger.error("model-pool: refused unpooled model", { model: error.modelId });
    throw error;
  }
}

/** Test hook: enforce this fixed pool; null restores the central one. */
export function setModelPoolForTests(next: object | null): void {
  poolForTests = next;
}
