/**
 * Starts ERP category sorting on its own when new ERP items arrive without a
 * category (owner request 2026-12-04). Checks every 30 minutes; a run only
 * starts when an item missing a category was synced after the last run began.
 */
import { createErpClassifyCheck } from "./erp-classify-check.js";
import { db } from "../supabase.js";
import { logger } from "../logger.js";
import { canonicalItems } from "../canonical-erp-items.js";
import { persistOpState } from "../operation-loop.js";
import type { OpState } from "../types.js";
import { ERP_MISSING_CATEGORY_OR } from "./erp.js";
import { storedOperations } from "../db-values.js";

export { shouldAutoStartErpClassify } from "./erp-classify-check.js";

export const maybeAutoStartErpClassify = createErpClassifyCheck({
  async loadCurrent() {
    const { data, error } = await db().from("admin_config").select("value").eq("key", "BULK_OPERATIONS").maybeSingle();
    if (error) throw new Error(error.message);
    return storedOperations(data?.value)["erp-classify"];
  },
  async countSince(since) {
    const { count, error: countError } = await canonicalItems(db())
      .select("id", { count: "exact", head: true })
      .or(ERP_MISSING_CATEGORY_OR)
      .not("is_current", "is", false)
      .not("style_number", "is", null)
      .neq("style_number", "")
      .gt("synced_at", since);
    if (countError) throw new Error(countError.message);
    return count ?? 0;
  },
  persist: persistOpState,
  now: Date.now,
  logger,
});
