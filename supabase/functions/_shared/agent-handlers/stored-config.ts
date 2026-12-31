/**
 * Reads one setting or progress record an agent feature keeps in admin_config.
 */
import { rowOrThrow } from "../db-result.ts";
import { serviceClient } from "../service-client.ts";

// ── Stored requests (admin_config) ──────────────────────────────────

export async function readRequest(db: ReturnType<typeof serviceClient>, key: string): Promise<Record<string, unknown> | null> {
  const row = rowOrThrow(await db.from("admin_config").select("value").eq("key", key).maybeSingle(), key);
  return (row?.value as Record<string, unknown> | null | undefined) ?? null;
}
