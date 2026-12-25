// GENERATED from supabase/functions/_shared/central-pool.ts by scripts/sync-shared-copies.mjs. Do not edit.
/**
 * Turns PopDAM's rows of the POP Admin Portal Model Pool (core.ai_app_model_pool)
 * into the endpoint -> model list object that model-pool-core.ts enforces.
 *
 * CANONICAL COPY. apps/worker/src/central-pool.ts is identical; a worker test
 * fails when they drift. Keep this file dependency-free apart from the core rule.
 */
import { modelPoolEndpoint } from "./model-pool-core.js";

export interface CentralPoolRow {
  provider_endpoint: string;
  allowed_model_ids: string[] | null;
  use_all?: boolean | null;
}

/** The portal calls ScaleDown's endpoint "scaledown"; the enforced rule calls it "scaledown-direct". */
const ENDPOINT_ALIASES: Record<string, string> = { scaledown: "scaledown-direct" };

/**
 * Null when the portal gave no rows (unreadable or never set up): every model is then refused.
 * "Allow all" has no list, so it admits whichever of `candidates` belong to that provider.
 */
export function poolFromCentral(
  rows: readonly CentralPoolRow[] | null | undefined,
  candidates: readonly string[] = [],
): Record<string, string[]> | null {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const pool: Record<string, string[]> = {};
  for (const row of rows as readonly CentralPoolRow[]) {
    const raw = String(row.provider_endpoint ?? "").trim().toLowerCase();
    if (!raw) continue;
    const endpoint = ENDPOINT_ALIASES[raw] ?? raw;
    pool[endpoint] = [
      ...(row.allowed_model_ids ?? []),
      ...(row.use_all ? candidates.filter((id) => modelPoolEndpoint(id) === endpoint) : []),
    ];
  }
  return pool;
}
