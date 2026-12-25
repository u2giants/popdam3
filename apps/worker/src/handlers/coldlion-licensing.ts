/**
 * Keep products, files and search in step with ColdLion licensing (popdam3#2581).
 *
 * followColdlion compares every product with the ColdLion copy again. The rules
 * live in the edge function (follow-coldlion.ts).
 *
 * refreshFileSearchNames: a file's search record takes its licensor and property
 * from the product, but a product change rebuilds only the product's own record.
 * This is deliberately not a database trigger: renaming one large property would
 * then rebuild more than 9,000 file records inside one statement and time out.
 */
import { logger } from "../logger.js";
import { db } from "../supabase.js";
import type { BatchResult, OpState } from "../types.js";
import { backgroundCheck } from "./late-licensing.js";
import { handleReprocessMetadata } from "./metadata-reprocess.js";

const FOLLOW_MS = 3 * 60 * 60 * 1000;
const SEARCH_MS = 15 * 60 * 1000;
/** After a restart, look back far enough to cover an outage. */
const LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;
/** Changes saved by a transaction that was still open during the last look. */
const OVERLAP_MS = 10 * 60 * 1000;
const PRODUCT_PAGE = 500;
/** A product has at most about 50 files; the API returns at most 1,000 rows. */
const PRODUCTS_PER_READ = 10;
/** One record takes up to about 0.1 second and a statement may take 8. */
const FILES_PER_REFRESH = 20;

export async function followColdlion(
  step: (op: OpState) => Promise<BatchResult> = handleReprocessMetadata,
): Promise<{ checked: number; updated: number; files: number }> {
  const result = { checked: 0, updated: 0, files: 0 };
  let cursor: string | undefined;
  for (;;) {
    const page = await step({ status: "running", params: { mode: "follow-coldlion" }, cursor });
    if (!page.ok) throw new Error(page.error ?? "following ColdLion failed");
    result.checked += Number(page.checked ?? 0);
    result.updated += Number(page.updated ?? 0);
    result.files += Number(page.files_updated ?? 0);
    if (page.done) break;
    if (typeof page.nextOffset !== "string" || page.nextOffset === cursor) throw new Error("following ColdLion did not advance");
    cursor = page.nextOffset;
  }
  logger.info("coldlion-licensing: compared products with ColdLion", result);
  return result;
}

export interface ProductNames {
  id: string;
  licensor_name: string | null;
  property_name: string | null;
  style_group_changed_at: string | null;
}
export interface FileSearchNames {
  entity_id: string;
  style_group_id: string | null;
  licensor_name: string | null;
  property_name: string | null;
}

export interface SearchNameStore {
  changedProducts(since: string, afterId: string | null, limit: number): Promise<ProductNames[]>;
  fileRecords(productIds: string[]): Promise<FileSearchNames[]>;
  refresh(fileIds: string[]): Promise<void>;
}

const liveStore: SearchNameStore = {
  async changedProducts(since, afterId, limit) {
    let query = db().from("style_groups").select("id, licensor_name, property_name, style_group_changed_at").gt("style_group_changed_at", since);
    if (afterId) query = query.gt("id", afterId);
    const { data, error } = await query.order("id").limit(limit);
    if (error) throw new Error(`Changed products could not be read: ${error.message}`);
    return data ?? [];
  },
  async fileRecords(productIds) {
    const { data, error } = await db().from("dam_search_documents")
      .select("entity_id, style_group_id, licensor_name:metadata->>licensor_name, property_name:metadata->>property_name")
      .eq("document_type", "asset").in("style_group_id", productIds);
    if (error) throw new Error(`File search records could not be read: ${error.message}`);
    return (data ?? []) as FileSearchNames[];
  },
  async refresh(fileIds) {
    const { error } = await db().rpc("refresh_dam_search_documents_batch", {
      p_asset_ids: fileIds,
      p_style_group_ids: [],
      p_limit: fileIds.length,
    });
    if (error) throw new Error(`File search records could not be refreshed: ${error.message}`);
  },
};

export async function refreshFileSearchNames(since: string, store: SearchNameStore = liveStore): Promise<{ products: number; files: number }> {
  const result = { products: 0, files: 0 };
  let after: string | null = null;
  for (;;) {
    const products: ProductNames[] = await store.changedProducts(since, after, PRODUCT_PAGE);
    result.products += products.length;
    for (let i = 0; i < products.length; i += PRODUCTS_PER_READ) {
      const byId = new Map(products.slice(i, i + PRODUCTS_PER_READ).map((product) => [product.id, product]));
      const stale = (await store.fileRecords([...byId.keys()])).filter((file) => {
        const product = byId.get(file.style_group_id ?? "");
        return product && (product.licensor_name !== file.licensor_name || product.property_name !== file.property_name);
      }).map((file) => file.entity_id);
      for (let j = 0; j < stale.length; j += FILES_PER_REFRESH) await store.refresh(stale.slice(j, j + FILES_PER_REFRESH));
      result.files += stale.length;
    }
    if (products.length < PRODUCT_PAGE) break;
    after = products[products.length - 1].id;
  }
  return result;
}

let searchedUntil: number | null = null;

/** Moves forward only after a complete look, so a failed one is repeated. */
export async function catchUpFileSearchNames(store: SearchNameStore = liveStore, now = Date.now()): Promise<{ products: number; files: number }> {
  const since = new Date(searchedUntil === null ? now - LOOKBACK_MS : searchedUntil - OVERLAP_MS).toISOString();
  const result = await refreshFileSearchNames(since, store);
  searchedUntil = now;
  if (result.files) logger.info("coldlion-licensing: refreshed file search records", result);
  return result;
}

const followCheck = backgroundCheck("coldlion-licensing", FOLLOW_MS, () => followColdlion());

/** Never starts between 12:00 and 2:30 AM in New York, the time of the nightly rebuild and its measurements. */
export function maybeFollowColdlion(run?: () => Promise<unknown>, now = Date.now()): boolean {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return part("hour") * 60 + part("minute") >= 150 && followCheck(run, now);
}

export const maybeRefreshFileSearchNames = backgroundCheck("file-search-names", SEARCH_MS, () => catchUpFileSearchNames());
