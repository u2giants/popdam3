// The rebuild-character-stats admin route (#1095, #1301, #1313).
// Usage counts and priority live in dam.character_usage, keyed by the shared
// core.character id. Every changed row is published in one call to
// api.dam_publish_character_usage, a single upsert statement, so a failure
// never leaves a half-reset table.

import type { Json, TypedClient } from "./typed-client.ts";

export interface CharacterUsageRow {
  core_character_id: string;
  usage_count: number;
  is_priority: boolean;
}

/**
 * Rows (for one publish call) whose stats change. Covers every character
 * that has links now or had a published row before (which drops to zero).
 */
export function planCharacterStats(
  existing: CharacterUsageRow[],
  tally: Map<string, number>,
  threshold: number,
): { changed: CharacterUsageRow[]; priorityCount: number } {
  const previous = new Map(existing.map((r) => [r.core_character_id, r]));
  const ids = new Set<string>([...previous.keys(), ...tally.keys()]);
  const changed: CharacterUsageRow[] = [];
  let priorityCount = 0;
  for (const id of ids) {
    const usage_count = tally.get(id) ?? 0;
    const is_priority = usage_count >= threshold;
    if (is_priority) priorityCount++;
    const old = previous.get(id);
    if (!old || usage_count !== old.usage_count || is_priority !== old.is_priority) {
      changed.push({ core_character_id: id, usage_count, is_priority });
    }
  }
  return { changed, priorityCount };
}

/** PostgREST caps a response at 1000 rows, so both reads page to exhaustion. */
const PAGE = 1000;

/** Counts every live link, plans the changes and publishes them. Throws, writing nothing, when a read fails. */
export async function rebuildCharacterStats(
  db: TypedClient,
  threshold: number,
): Promise<{ total: number; priorityCount: number }> {
  const tally = new Map<string, number>();
  for (let from = 0;; from += PAGE) {
    const { data, error } = await db
      .from("asset_characters")
      .select("character_id, assets!inner(is_deleted)")
      .eq("assets.is_deleted", false)
      .order("asset_id").order("character_id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as Array<{ character_id: string }>) {
      tally.set(row.character_id, (tally.get(row.character_id) ?? 0) + 1);
    }
    if (!data || data.length < PAGE) break;
  }

  // dam is not an API schema; read and publish through the shared-db api objects.
  const existing: CharacterUsageRow[] = [];
  for (let from = 0;; from += PAGE) {
    const { data, error } = await db
      .schema("api").from("dam_character_usage")
      .select("core_character_id, usage_count, is_priority")
      .order("core_character_id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    existing.push(...((data ?? []) as CharacterUsageRow[]));
    if (!data || data.length < PAGE) break;
  }

  const { changed, priorityCount } = planCharacterStats(existing, tally, threshold);
  if (changed.length > 0) {
    const { error } = await db.schema("api").rpc("dam_publish_character_usage", { p_rows: changed as unknown as Json });
    if (error) throw new Error(`character stats publish failed: ${error.message}`);
  }
  return { total: tally.size, priorityCount };
}
