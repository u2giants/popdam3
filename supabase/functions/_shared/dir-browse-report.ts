/**
 * Stores an agent's folder listing for the settings Directory Browser (#468).
 *
 * There is one request slot. An answer counts only while its own request is
 * still the pending one, so a late or repeated answer cannot replace a newer
 * listing or mark a newer request completed.
 */
import { asJson } from "./db-values.ts";
import type { TypedClient } from "./typed-client.ts";

export interface DirBrowseReport {
  requestId: string;
  path: string;
  entries: unknown[];
  error: string | null;
}

export async function storeDirBrowseReport(db: TypedClient, report: DirBrowseReport): Promise<{ stored: boolean; error?: string }> {
  const now = new Date().toISOString();
  const { data: closed, error: closeError } = await db
    .from("admin_config")
    .update({ value: { request_id: report.requestId, path: report.path, status: "completed" }, updated_at: now })
    .eq("key", "DIR_BROWSE_REQUEST")
    .eq("value->>request_id", report.requestId)
    .eq("value->>status", "pending")
    .select("key");
  if (closeError) return { stored: false, error: closeError.message };
  if (!closed?.length) return { stored: false };

  const { error } = await db.from("admin_config").upsert({
    key: "DIR_BROWSE_RESULT",
    value: asJson({
      request_id: report.requestId,
      path: report.path,
      entries: report.entries,
      ...(report.error ? { error: report.error } : {}),
      listed_at: now,
    }),
    updated_at: now,
  }, { onConflict: "key" });
  return error ? { stored: false, error: error.message } : { stored: true };
}
