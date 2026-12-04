/**
 * Starts ERP category sorting on its own when new ERP items arrive without a
 * category (owner request 2026-12-04). Checks every 30 minutes; a run only
 * starts when an item missing a category was synced after the last run began.
 */
import { randomUUID } from "node:crypto";
import { db } from "../supabase.js";
import { logger } from "../logger.js";
import { canonicalItems } from "../canonical-erp-items.js";
import { persistOpState } from "../operation-loop.js";
import type { OpState } from "../types.js";
import { ERP_MISSING_CATEGORY_OR } from "./erp.js";

const CHECK_EVERY_MS = 30 * 60_000;
const BUSY = new Set(["running", "queued", "interrupted"]);

export function shouldAutoStartErpClassify(current: OpState | undefined, newItemCount: number): boolean {
  if (current && BUSY.has(current.status)) return false;
  return newItemCount > 0;
}

let checking: Promise<void> | null = null;
let nextCheckAt = 0;

export function maybeAutoStartErpClassify(): Promise<void> {
  if (checking) return checking;
  if (Date.now() < nextCheckAt) return Promise.resolve();
  nextCheckAt = Date.now() + CHECK_EVERY_MS;
  checking = (async () => {
    const { data, error } = await db().from("admin_config").select("value").eq("key", "BULK_OPERATIONS").maybeSingle();
    if (error) throw new Error(error.message);
    const current = (data?.value as Record<string, OpState> | null)?.["erp-classify"];
    if (current && BUSY.has(current.status)) return;
    const since = current?.started_at ?? "1970-01-01T00:00:00Z";
    const { count, error: countError } = await canonicalItems(db())
      .select("id", { count: "exact", head: true })
      .or(ERP_MISSING_CATEGORY_OR)
      .not("style_number", "is", null)
      .neq("style_number", "")
      .gt("synced_at", since);
    if (countError) throw new Error(countError.message);
    if (!shouldAutoStartErpClassify(current, count ?? 0)) return;
    const now = new Date().toISOString();
    const queued: OpState = {
      status: "queued", cursor: 0, params: { auto: true }, started_at: now, updated_at: now,
      progress: {}, run_id: randomUUID(), queue_position: Date.now(),
    };
    const ok = await persistOpState("erp-classify", queued);
    logger.info("erp-classify: automatic run queued for new ERP items", { new_items: count, queued: ok });
  })().catch((e) => {
    logger.error("erp-classify: automatic start check failed", { error: e instanceof Error ? e.message : String(e) });
  }).finally(() => { checking = null; });
  return checking;
}
