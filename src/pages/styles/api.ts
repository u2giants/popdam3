import { mergeComputedLicenseStatus } from "@/lib/master-data-workflow";
import { supabase } from "@/integrations/supabase/client";
import { filterStyleTrackerCandidates } from "@/lib/style-tracker-candidates";
import { fetchMasterDataPageRanges, STYLE_TRACKER_ROW_SELECT, nextMasterDataPageOffset, shouldFetchNextMasterDataBatch, masterDataBatchRanges, type MasterDataBatchRange } from "@/lib/master-data-loading";
import { bridgeWriteCounts } from "@/lib/style-tracker-save";
import { attachItemDepths, attachStagedDepths, chunkIds, type DepthOption, type DepthTransferResult, type ItemDepth, type StagedDepth } from "@/lib/style-tracker-depth";
import { type FieldKey, type StyleRow, type ReviewItem, type LinkCandidate, type PickerOption, type AuditLogEntry, type AuditCell, type SavedView } from "./types";
import { MANUAL_CANDIDATE_LIMIT } from "./columns";
import { designerCandidateScore, compactPickerOptions } from "./helpers";

export async function refreshBridgeWithMeasurement() {
  const result = await supabase.rpc("refresh_style_tracker_item_bridge");
  if (import.meta.env.VITE_POP_INDEXED_WRITE_MEASUREMENT === "1") {
    const counts = bridgeWriteCounts(result.data, result.error);
    // Only aggregate result counts. A failed/unknown attempt remains inconclusive.
    console.info("[indexed-write-measurement]", {
      observed_at: new Date().toISOString(),
      table: "plm.style_tracker_item_bridge", path: "style-tracker-refresh",
      attempted_rows: counts?.attempted_rows ?? null,
      succeeded_rows: counts?.succeeded_rows ?? null,
      inserted_rows: counts?.inserted_rows ?? null,
      updated_rows: counts?.updated_rows ?? null,
      base_total_rows: counts?.base_total_rows ?? null,
    });
  }
  return result;
}

export async function fetchRowsPage(sourceSheet: string, pageOffset: number) {
  const fetchBatch = async ({ offset: from, expectedRows }: MasterDataBatchRange) => {
    const { data, error } = await (supabase as any)
      .from("style_tracker_rows_with_bridge")
      .select(STYLE_TRACKER_ROW_SELECT)
      .eq("source_sheet", sourceSheet)
      .order("source_row_number", { ascending: false })
      .range(from, from + expectedRows - 1);
    if (error) throw error;
    const rows = (data ?? []) as StyleRow[];
    if (!rows.length) return rows;
    const { data: statuses, error: statusError } = await (supabase as any).rpc("get_dam_style_tracker_license_status", { p_row_ids: rows.map((row) => row.id) });
    if (statusError) throw statusError;
    const ids = rows.map((row) => row.id);
    const [staged, items] = await Promise.all([fetchStagedDepths(ids), fetchItemDepths(ids)]);
    return attachItemDepths(attachStagedDepths(mergeComputedLicenseStatus(rows, statuses ?? []), staged), items) as StyleRow[];
  };

  // PostgREST caps responses at 1,000 rows. The first page is a 1,000-row and
  // a 500-row range so the grid renders its first 1,500 rows before later
  // 4,000-row pages load in the background.
  const ranges = masterDataBatchRanges(pageOffset);
  const batches = await fetchMasterDataPageRanges(pageOffset, fetchBatch, sourceSheet);
  return {
    rows: batches.flat(),
    hasNextPage: ranges.every((range, index) => shouldFetchNextMasterDataBatch(batches[index]?.length ?? 0, range.expectedRows)),
    nextOffset: nextMasterDataPageOffset(pageOffset),
  };
}

/** Refresh one edited row, including bridge and computed licensing fields. */
export async function fetchStyleRow(id: string) {
  const { data, error } = await (supabase as any).from("style_tracker_rows_with_bridge")
    .select(STYLE_TRACKER_ROW_SELECT).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { data: statuses, error: statusError } = await (supabase as any)
    .rpc("get_dam_style_tracker_license_status", { p_row_ids: [id] });
  if (statusError) throw statusError;
  const [staged, items] = await Promise.all([fetchStagedDepths([id]), fetchItemDepths([id])]);
  return attachItemDepths(attachStagedDepths(mergeComputedLicenseStatus([data as StyleRow], statuses ?? []), staged), items)[0] as StyleRow;
}

export async function fetchCellAuditLog(cell: AuditCell | null) {
  if (!cell) return [] as AuditLogEntry[];
  const { data, error } = await (supabase as any)
    .from("style_tracker_audit_log_with_user")
    .select("*")
    .eq("style_tracker_row_id", cell.row.id)
    .eq("column_letter", cell.column.letter)
    .order("changed_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []) as AuditLogEntry[];
}

export function activeViewStorageKey(sourceSheet: string) {
  return `master-data-active-view:${sourceSheet}`;
}

export async function fetchSavedViews(userId: string | undefined, sourceSheet: string) {
  if (!userId) return [] as SavedView[];
  const { data, error } = await (supabase as any)
    .from("style_tracker_user_views")
    .select("id, view_name, source_sheet, column_state, filter_model, updated_at")
    .eq("user_id", userId)
    .eq("source_sheet", sourceSheet)
    .order("view_name", { ascending: true });
  if (error) throw error;
  return (data ?? []) as SavedView[];
}

export async function fetchCount(sourceSheet: string) {
  // The view is one row per base row; counting the base table avoids running the view's per-row lookups.
  const { count, error } = await (supabase as any)
    .from("style_tracker_rows")
    .select("id", { count: "exact", head: true })
    .eq("source_sheet", sourceSheet);
  if (error) throw error;
  return count ?? 0;
}

export async function searchCandidates(item: ReviewItem | null) {
  if (!item) return [] as LinkCandidate[];
  if (item.fieldKey === "designer") {
    const options = await fetchDesignerRecords();
    return options
      .map((designer) => ({
        target_schema: "core",
        target_table: "creative_designer",
        target_id: designer.id,
        target_label: designer.name,
        score: designerCandidateScore(item.rawValue, designer.name),
      }))
      .filter((candidate) => candidate.score >= 0.55)
      .sort((a, b) => b.score - a.score || a.target_label.localeCompare(b.target_label))
      .slice(0, 8);
  }
  const fuzzy = await (supabase as any).rpc("search_style_tracker_link_candidates", {
    p_field_key: item.fieldKey,
    p_query: item.rawValue,
    p_limit: 8,
    p_match_mode: "fuzzy",
  });
  if (fuzzy.error) throw fuzzy.error;
  const fuzzyCandidates = filterStyleTrackerCandidates(item.rawValue, (fuzzy.data ?? []) as LinkCandidate[]);
  if (fuzzyCandidates.length) return fuzzyCandidates.slice(0, 8);
  if (item.fieldKey === "sku") return [];
  const all = await (supabase as any).rpc("search_style_tracker_link_candidates", {
    p_field_key: item.fieldKey,
    p_query: item.rawValue,
    p_limit: 500,
    p_match_mode: "all",
  });
  if (all.error) throw all.error;
  return filterStyleTrackerCandidates(item.rawValue, (all.data ?? []) as LinkCandidate[]).slice(0, 8);
}

export async function searchManualCandidates(item: ReviewItem | null, query: string, showAll: boolean) {
  if (!item) return [] as LinkCandidate[];
  const term = query.trim();
  if (!showAll && term.length < 2) return [] as LinkCandidate[];

  if (!showAll && item.fieldKey !== "designer") {
    const { data, error } = await (supabase as any).rpc("search_style_tracker_link_candidates", {
      p_field_key: item.fieldKey,
      p_query: term,
      p_limit: MANUAL_CANDIDATE_LIMIT,
      p_match_mode: "fuzzy",
    });
    if (error) throw error;
    return (data ?? []) as LinkCandidate[];
  }

  return fetchCandidateTableRows(item.fieldKey, term, showAll);
}

export async function fetchCandidateTableRows(fieldKey: FieldKey, query: string, showAll: boolean) {
  const term = query.trim();
  if (fieldKey === "sku") {
    let q = (supabase as any)
      .from("style_groups")
      .select("id, sku")
      .not("sku", "is", null)
      .order("sku", { ascending: true })
      .limit(MANUAL_CANDIDATE_LIMIT);
    if (term) q = q.ilike("sku", `%${term}%`);
    else if (!showAll) return [] as LinkCandidate[];
    const { data, error } = await q;
    if (error) throw error;
    return ((data ?? []) as { id: string; sku: string | null }[])
      .filter((row) => row.id && row.sku)
      .map((row) => ({
        target_schema: "public",
        target_table: "style_groups",
        target_id: row.id,
        target_label: row.sku!,
        score: term ? 0.5 : 0,
      }));
  }

  const tableByField: Partial<Record<FieldKey, string>> = {
    customer: "customer",
    licensor: "licensor",
    designer: "creative_designer",
    factory: "factory",
  };
  const table = tableByField[fieldKey];
  if (!table) return [] as LinkCandidate[];

  let q = (supabase as any)
    .schema("core")
    .from(table)
    .select("id, name")
    .not("name", "is", null)
    .order("name", { ascending: true })
    .limit(MANUAL_CANDIDATE_LIMIT);
  if (term) q = q.ilike("name", `%${term}%`);
  else if (!showAll) return [] as LinkCandidate[];

  const { data, error } = await q;
  if (error) throw error;
  return ((data ?? []) as { id: string; name: string | null }[])
    .filter((row) => row.id && row.name)
    .map((row) => ({
      target_schema: "core",
      target_table: table,
      target_id: row.id,
      target_label: row.name!,
      score: term ? 0.5 : 0,
    }));
}

export async function fetchCustomerOptions() {
  const { data, error } = await (supabase as any)
    .schema("api")
    .from("dam_customer_list")
    .select("id, name, display_name")
    .order("display_name", { ascending: true, nullsFirst: false })
    .order("name", { ascending: true });
  if (error) throw error;
  return ((data ?? []) as { id: string; name: string; display_name: string | null }[])
    .map((customer) => ({ id: customer.id, name: customer.display_name?.trim() || customer.name.trim() }))
    .filter((customer) => customer.id && customer.name);
}

export async function fetchLicensorOptions() {
  const { data, error } = await (supabase as any)
    .schema("core")
    .from("licensor")
    .select("id, name")
    .order("name", { ascending: true });
  if (error) throw error;
  return compactPickerOptions(data);
}

export async function fetchDesignerRecords() {
  const { data, error } = await (supabase as any)
    .schema("core")
    .from("creative_designer")
    .select("id, name")
    .eq("status", "active")
    .order("name", { ascending: true });
  if (error) throw error;
  return ((data ?? []) as PickerOption[]).filter((row) => row.id && row.name);
}

export async function fetchDesignerOptions() {
  return compactPickerOptions(await fetchDesignerRecords());
}

/**
 * Vendor picker options from api.dam_factory_list (global active/potential AND
 * DAM extension active). Do not read core.factory directly from the browser.
 * Labels prefer curated display_name. Values remain free-text names until the
 * separate additive factory_id FK tranche lands (not part of this Step 11 change).
 */
export async function fetchFactoryOptions() {
  const { data, error } = await (supabase as any)
    .schema("api")
    .from("dam_factory_list")
    .select("id, name, display_name")
    .order("display_name", { ascending: true, nullsFirst: false })
    .order("name", { ascending: true })
    .limit(1000);
  if (error) throw error;
  return compactPickerOptions(
    ((data ?? []) as { id: string; name: string | null; display_name: string | null }[]).map((row) => ({
      id: row.id,
      name: row.display_name?.trim() || row.name?.trim() || "",
    })),
  );
}

export async function fetchPackagingTypeOptions() {
  const { data, error } = await (supabase as any)
    .schema("core")
    .from("packaging_type")
    .select("id, name")
    .eq("status", "active")
    .order("name", { ascending: true })
    .limit(1000);
  if (error) throw error;
  return compactPickerOptions(data);
}

/** Staged Depth for the given Master Data rows, read in short id chunks. */
export async function fetchStagedDepths(rowIds: string[]) {
  const chunks = await Promise.all(chunkIds(rowIds).map(async (ids) => {
    const { data, error } = await (supabase as any)
      .schema("api")
      .from("style_tracker_staged_product_depth")
      .select("tracker_row_id, product_depth_id, label, selectable")
      .in("tracker_row_id", ids);
    if (error) throw error;
    return (data ?? []) as StagedDepth[];
  }));
  return chunks.flat();
}

/** Active shared Depths, in DesignFlow's original order (api.product_depth_list). */
export async function fetchDepthOptions() {
  const { data, error } = await (supabase as any).schema("api").rpc("product_depth_list", { p_selected_ids: null, p_search: null, p_limit: 1000 });
  if (error) throw error;
  return ((data ?? []) as { id: string; code: string | null; label: string; selectable: boolean }[])
    .map((row): DepthOption => ({ id: row.id, code: row.code, label: row.label, selectable: row.selectable }));
}

/** PostgREST "function not found": the shared-db function has not reached this database yet. */
function isMissingFunction(error: { code?: string } | null) {
  return error?.code === "PGRST202" || error?.code === "42883";
}

/**
 * Current Depth on each linked DesignFlow item. A missing or failing read never
 * blocks Master Data loading; the column then shows staged values only.
 */
export async function fetchItemDepths(rowIds: string[]) {
  if (!rowIds.length) return [] as ItemDepth[];
  const { data, error } = await (supabase as any).rpc("get_style_tracker_item_depth", { p_row_ids: rowIds });
  if (error) {
    if (!isMissingFunction(error)) console.warn("[master-data] linked item Depth read failed", error.message);
    return [] as ItemDepth[];
  }
  return (data ?? []) as ItemDepth[];
}

/** Copy staged Depth onto linked DesignFlow items (shared-db transfer function). */
export async function transferStagedDepths(rowIds: string[]) {
  if (!rowIds.length) return [] as DepthTransferResult[];
  const { data, error } = await (supabase as any).rpc("transfer_style_tracker_staged_depth", { p_row_ids: rowIds });
  if (error) {
    if (isMissingFunction(error)) return [] as DepthTransferResult[];
    throw error;
  }
  return (data ?? []) as DepthTransferResult[];
}
