/**
 * Reads and saves one record an admin feature keeps in admin_config.
 */
import { okOrThrow, rowOrThrow } from "../db-result.ts";
import type { Json } from "../db-values.ts";
import { serviceClient } from "../service-client.ts";

// ── Stored settings (admin_config) ──────────────────────────────────

export async function readConfig(db: ReturnType<typeof serviceClient>, key: string): Promise<Record<string, unknown> | null> {
  const row = rowOrThrow(await db.from("admin_config").select("value").eq("key", key).maybeSingle(), key);
  return (row?.value as Record<string, unknown> | null | undefined) ?? null;
}

export async function saveConfig(db: ReturnType<typeof serviceClient>, key: string, value: Record<string, unknown>): Promise<void> {
  okOrThrow(await db.from("admin_config").upsert({ key, value: value as NonNullable<Json>, updated_at: new Date().toISOString() }), key);
}
