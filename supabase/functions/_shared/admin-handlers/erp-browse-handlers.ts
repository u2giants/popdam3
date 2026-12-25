/**
 * Extracted admin-api handlers for ERP browsing, review queue, sync triggers, and stats.
 */

import { err, json } from "../http.ts";
import { countOrThrow } from "../db-result.ts";
import { type Database, typedServiceClient as serviceClient } from "../typed-client.ts";
import { optionalString, requireString } from "../validators.ts";
import { canonicalItemKeySql, canonicalItems } from "../canonical-erp-items.ts";

// ── erp-enrichment-stats ────────────────────────────────────────────

export async function handleErpEnrichmentStats() {
  const db = serviceClient();

  const totalErp = countOrThrow(
    await canonicalItems(db)
      .select("*", { count: "exact", head: true })
      .not("is_current", "is", false),
    "the number of items",
  );

  const withMgCat = countOrThrow(
    await canonicalItems(db)
      .select("*", { count: "exact", head: true })
      .not("is_current", "is", false)
      .not("mg_category", "is", null),
    "the number of categorized items",
  );

  const pendingReview = countOrThrow(
    await db.from("product_category_predictions")
      .select("*", { count: "exact", head: true })
      .eq("status", "pending"),
    "the number of pending reviews",
  );

  const aiClassified = countOrThrow(
    await db.from("product_category_predictions")
      .select("*", { count: "exact", head: true })
      .in("status", ["approved", "auto_applied"]),
    "the number of AI classified items",
  );

  const ruleClassified = countOrThrow(
    await canonicalItems(db)
      .select("*", { count: "exact", head: true })
      .not("is_current", "is", false)
      .is("mg_category", null)
      .not("mg01_code", "is", null),
    "the number of rule classified items",
  );

  const needsAiRaw = countOrThrow(
    await canonicalItems(db)
      .select("*", { count: "exact", head: true })
      .not("is_current", "is", false)
      .is("mg_category", null),
    "the number of unclassified items",
  );

  // Predictions of retired items are left out, like the items themselves above.
  const { data: handledRows, error: handledError } = await db.rpc("execute_readonly_query", {
    query_text: `SELECT count(*)::int AS cnt FROM public.product_category_predictions p
      WHERE p.status IN ('auto_applied', 'approved', 'pending')
        AND NOT EXISTS (SELECT 1 FROM plm.item_not_current h WHERE h.id = p.plm_item_id)`,
  });
  if (handledError) return err(`Failed to count handled predictions: ${handledError.message}`, 500);
  const alreadyHandled: number = (handledRows as Array<{ cnt: number }> | null)?.[0]?.cnt ?? 0;

  const needsAi = Math.max(0, needsAiRaw - alreadyHandled);

  const skuMatched = countOrThrow(
    await canonicalItems(db)
      .select("*", { count: "exact", head: true })
      .not("is_current", "is", false)
      .not("style_number", "is", null),
    "the number of matched items",
  );

  // Items where mg01_code couldn't be resolved to a schema code (single-char)
  // These stored descriptions in the code field (pre-fix) or have unmatched API values
  const unresolvedMg = countOrThrow(
    await canonicalItems(db)
      .select("*", { count: "exact", head: true })
      .not("is_current", "is", false)
      .not("mg01_code", "is", null)
      .not("mg01_code", "like", "_"), // single-char codes are length 1; descriptions are longer
    "the number of unresolved codes",
  );

  return json({
    ok: true,
    total_erp_items: totalErp,
    with_mg_category: withMgCat,
    rule_classified: ruleClassified,
    ai_classified: aiClassified,
    needs_ai: needsAi,
    pending_review: pendingReview,
    sku_matched: skuMatched,
    unmatched_skus: totalErp - skuMatched,
    unresolved_mg_codes: unresolvedMg,
  });
}

// ── erp-review-queue ────────────────────────────────────────────────

export async function handleErpReviewQueue(body: Record<string, unknown> = {}) {
  const db = serviceClient();
  const statusFilter = typeof body.status === "string" ? body.status : "pending";
  const page = typeof body.page === "number" ? Math.max(1, body.page) : 1;
  const pageSize = typeof body.page_size === "number" ? Math.min(body.page_size, 200) : 100;
  const offset = (page - 1) * pageSize;

  const validStatuses = ["pending", "low_confidence", "auto_applied", "approved", "rejected", "unclassifiable", "all", "sample"];
  if (!validStatuses.includes(statusFilter)) return err(`Invalid status filter: ${statusFilter}`);

  const isSample = statusFilter === "sample";
  const isLowConfidenceFilter = statusFilter === "low_confidence";
  const effectiveStatus = isSample ? "all" : isLowConfidenceFilter ? "pending" : statusFilter;

  let countQuery = db.from("product_category_predictions").select("id", { count: "exact", head: true });
  if (effectiveStatus !== "all") countQuery = countQuery.eq("status", effectiveStatus);
  if (isLowConfidenceFilter) countQuery = countQuery.lt("confidence", 0.5);
  const { count: totalCount, error: countErr } = await countQuery;
  if (countErr) return err(countErr.message, 500);

  // Parallel status count queries
  const statuses = ["pending", "auto_applied", "approved", "rejected", "unclassifiable"];
  const [statusResults, lowConfRes] = await Promise.all([
    Promise.all(statuses.map((s) =>
      db.from("product_category_predictions").select("id", { count: "exact", head: true }).eq("status", s)
        .then((r) => ({ status: s, count: countOrThrow(r, "the number of predictions") }))
    )),
    db.from("product_category_predictions")
      .select("id", { count: "exact", head: true }).eq("status", "pending").lt("confidence", 0.5),
  ]);
  const statusCounts: Record<string, number> = {};
  for (const r of statusResults) statusCounts[r.status] = r.count;
  statusCounts["low_confidence"] = countOrThrow(lowConfRes, "the number of predictions");

  const predictionColumns =
    "id, external_id, plm_item_id, item_identity_status, predicted_category, confidence, rationale, classification_source, ai_model, status, created_at";
  let query = db.from("product_category_predictions").select(predictionColumns);
  if (effectiveStatus !== "all") query = query.eq("status", effectiveStatus);
  if (isLowConfidenceFilter) query = query.lt("confidence", 0.5);
  query = query.order("confidence", { ascending: true }).range(offset, offset + pageSize - 1);

  // Draw from the full eligible population on every request, without changing
  // review status or rerunning classification. Fixed SQL contains no user input.
  const { data, error } = isSample
    ? await db.rpc("execute_readonly_query", {
      query_text: `SELECT ${predictionColumns} FROM public.product_category_predictions
        WHERE classification_source = 'ai' AND status IN ('pending', 'auto_applied', 'approved')
        ORDER BY random() LIMIT 10`,
    })
    : await query;
  if (error) return err(error.message, 500);
  // The sample query selects the same columns as the ordinary one.
  const predictions = (data || []) as PredictionRow[];

  // Enrich with item descriptions
  // The plm schema is not exposed through the REST API, so read canonical
  // items through the read-only SQL RPC (same path as erp-items-browse).
  const itemIds = [...new Set(predictions.map((d) => d.plm_item_id).filter(isUuid))];
  const { data: erpItems, error: itemError } = itemIds.length
    ? await db.rpc("execute_readonly_query", {
      query_text: `SELECT id, description, item_number FROM plm.item WHERE id IN (${itemIds.map((id) => `'${id}'`).join(", ")})`,
    })
    : { data: [], error: null };
  if (itemError) return err(itemError.message, 500);

  const descMap: Record<string, { description: string; style_number: string }> = {};
  for (const item of (Array.isArray(erpItems) ? erpItems : []) as any[]) {
    const value = {
      description: item.description || "",
      style_number: item.item_number || "",
    };
    descMap[item.id] = value;
  }

  const items = predictions.map((d) => ({
    ...d,
    description: descMap[d.plm_item_id ?? ""]?.description || null,
    style_number: descMap[d.plm_item_id ?? ""]?.style_number || skuFromExternalId(d.external_id),
  }));

  return json({
    ok: true,
    items,
    total: isSample ? items.length : totalCount ?? 0,
    page: isSample ? 1 : page,
    page_size: isSample ? 10 : pageSize,
    total_pages: isSample ? 1 : Math.ceil((totalCount ?? 0) / pageSize),
    status_counts: statusCounts,
  });
}

type PredictionRow = Pick<
  Database["public"]["Tables"]["product_category_predictions"]["Row"],
  | "id"
  | "external_id"
  | "plm_item_id"
  | "item_identity_status"
  | "predicted_category"
  | "confidence"
  | "rationale"
  | "classification_source"
  | "ai_model"
  | "status"
  | "created_at"
>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/**
 * Predictions written after the canonical cutover store the three-part
 * identity (`source_system|division_code|source_id`) as `external_id`; older
 * rows store the bare SKU. Show the SKU either way.
 */
export function skuFromExternalId(externalId: string | null | undefined): string | null {
  if (!externalId) return null;
  const parts = externalId.split("|");
  return parts.length >= 3 ? parts.slice(2).join("|") : externalId;
}

// ── erp-review-action ───────────────────────────────────────────────

export async function handleErpReviewAction(body: Record<string, unknown>, userId: string) {
  const action = requireString(body, "review_action");

  if (!["approve", "reject", "revert", "bulk-reject", "bulk-dismiss", "bulk-approve"].includes(action)) {
    return err("review_action must be 'approve', 'reject', 'revert', 'bulk-reject', 'bulk-dismiss', or 'bulk-approve'");
  }

  const db = serviceClient();
  const now = new Date().toISOString();

  if (action === "bulk-approve") {
    const ids = body.prediction_ids;
    if (!Array.isArray(ids) || ids.length === 0) return err("prediction_ids must be a non-empty array");
    const { error } = await db.from("product_category_predictions")
      .update({ status: "approved", reviewed_by: userId === "system" ? null : userId, reviewed_at: now })
      .in("id", ids);
    if (error) return err(error.message, 500);
    return json({ ok: true, count: ids.length });
  }

  if (action === "bulk-reject") {
    const ids = body.prediction_ids;
    if (!Array.isArray(ids) || ids.length === 0) return err("prediction_ids must be a non-empty array");
    const { error } = await db.from("product_category_predictions")
      .update({ status: "rejected", reviewed_by: userId === "system" ? null : userId, reviewed_at: now })
      .in("id", ids);
    if (error) return err(error.message, 500);
    return json({ ok: true, count: ids.length });
  }

  if (action === "bulk-dismiss") {
    const ids = body.prediction_ids;
    if (!Array.isArray(ids) || ids.length === 0) return err("prediction_ids must be a non-empty array");
    const { error } = await db.from("product_category_predictions")
      .update({ status: "unclassifiable", reviewed_by: userId === "system" ? null : userId, reviewed_at: now })
      .in("id", ids);
    if (error) return err(error.message, 500);
    return json({ ok: true, count: ids.length });
  }

  const predictionId = requireString(body, "prediction_id");

  if (action === "revert") {
    const { error } = await db.from("product_category_predictions")
      .update({ status: "pending", reviewed_by: null, reviewed_at: null })
      .eq("id", predictionId);
    if (error) return err(error.message, 500);
    return json({ ok: true });
  }

  const overrideCategory = optionalString(body, "override_category");

  if (action === "approve") {
    const updates: Record<string, unknown> = {
      status: "approved",
      reviewed_by: userId === "system" ? null : userId,
      reviewed_at: now,
    };
    if (overrideCategory) updates.predicted_category = overrideCategory;
    const { error } = await db.from("product_category_predictions")
      .update(updates).eq("id", predictionId);
    if (error) return err(error.message, 500);
  } else {
    const { error } = await db.from("product_category_predictions")
      .update({ status: "rejected", reviewed_by: userId === "system" ? null : userId, reviewed_at: now })
      .eq("id", predictionId);
    if (error) return err(error.message, 500);
  }

  return json({ ok: true });
}

// ── erp-items-browse ────────────────────────────────────────────────

export async function handleErpItemsBrowse(body: Record<string, unknown>) {
  const db = serviceClient();
  const page = typeof body.page === "number" ? Math.max(1, body.page) : 1;
  const pageSize = typeof body.page_size === "number" ? Math.min(Math.max(1, body.page_size), 500) : 50;
  const search = typeof body.search === "string" ? body.search.trim() : "";
  const sortBy = typeof body.sort_by === "string" ? body.sort_by : "prediction_confidence";
  const sortAsc = body.sort_asc !== false;
  const showDismissed = body.show_dismissed === true;
  const pendingOnly = body.pending_predictions_only !== false;
  const maxDigitsStyle = typeof body.max_digits_style === "number" ? body.max_digits_style : null;
  const maxDigitsDesc = typeof body.max_digits_desc === "number" ? body.max_digits_desc : null;
  const dateFrom = typeof body.date_from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date_from) ? body.date_from : null;
  const dateTo = typeof body.date_to === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date_to) ? body.date_to : null;
  const offset = (page - 1) * pageSize;

  const SORT_MAP: Record<string, string> = {
    style_number: "e.style_number",
    item_description: "e.item_description",
    mg_category: "e.mg_category",
    mg01_code: "e.mg01_code",
    mg02_code: "e.mg02_code",
    mg03_code: "e.mg03_code",
    synced_at: "e.synced_at",
    erp_updated_at: "e.erp_updated_at",
    prediction_confidence: "p.confidence",
    predicted_category: "p.predicted_category",
    category_then_confidence: "p.predicted_category",
  };
  const effectiveSort = SORT_MAP[sortBy] ?? "e.synced_at";
  const secondarySort = sortBy === "category_then_confidence" ? ", p.confidence ASC NULLS LAST" : "";

  // Retired and old-division items are left out, unless their exact number is searched.
  const exactNumber = search ? search.trim().replace(/'/g, "''").toUpperCase() : "";
  const conditions: string[] = [
    exactNumber ? `(e.is_current IS NOT FALSE OR upper(e.style_number) = '${exactNumber}')` : "e.is_current IS NOT FALSE",
  ];
  if (!showDismissed) conditions.push("e.dismissed = false");
  if (maxDigitsStyle !== null && maxDigitsStyle > 0) {
    conditions.push(`(e.style_number IS NOT NULL AND length(e.style_number) <= ${maxDigitsStyle})`);
  }
  if (maxDigitsDesc !== null && maxDigitsDesc > 0) {
    conditions.push(`(e.item_description IS NOT NULL AND length(e.item_description) <= ${maxDigitsDesc})`);
  }
  if (dateFrom) conditions.push(`e.erp_updated_at >= '${dateFrom}'`);
  if (dateTo) conditions.push(`e.erp_updated_at < '${dateTo}'::date + interval '1 day'`);
  if (search) {
    const esc = search.replace(/'/g, "''");
    conditions.push(`(e.style_number ILIKE '%${esc}%' OR e.item_description ILIKE '%${esc}%')`);
  }
  if (pendingOnly) conditions.push("p.id IS NOT NULL");

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const itemKeySql = canonicalItemKeySql("e");
  // Attach a canonical item only when exactly one matches; an ambiguous
  // identity yields no row (never duplicates, never a guessed prediction).
  const predJoin = `LEFT JOIN (
    SELECT match.source_system, match.item_number,
      coalesce(match.raw ->> 'divisionCode', '') AS division_key,
      (array_agg(match.id))[1] AS id
    FROM plm.item match
    GROUP BY 1, 2, 3
    HAVING count(*) = 1
  ) canonical_item
    ON canonical_item.source_system = e.source_system
   AND canonical_item.item_number = e.source_id
   AND canonical_item.division_key = coalesce(e.division_code, '')
  LEFT JOIN LATERAL (
    SELECT id, external_id, predicted_category, confidence, rationale, status
    FROM product_category_predictions candidate
    WHERE candidate.status = 'pending'
      AND candidate.plm_item_id = canonical_item.id
    ORDER BY candidate.created_at DESC, candidate.id
    LIMIT 1
  ) p ON true`;

  const countSql = `SELECT count(*)::int as cnt FROM api.plm_item_list e ${predJoin} ${whereClause}`;
  const dataSql = `SELECT
    e.id, e.source_id as external_id, ${itemKeySql} as item_identity,
    e.style_number, e.item_description, e.mg_category,
    e.mg01_code, e.mg02_code, e.mg03_code, e.size_code, e.licensor_code,
    e.property_code, e.division_code, e.erp_updated_at, e.synced_at,
    jsonb_strip_nulls(jsonb_build_object(
      'mg_category', e.mg_category,
      'mg01', e.mg01_code, 'mg01_code', e.mg01_code,
      'mg02', e.mg02_code, 'mg02_code', e.mg02_code,
      'mg03', e.mg03_code, 'mg03_code', e.mg03_code
    )) as raw_mg_fields,
    e.dismissed, e.is_current,
    p.id as prediction_id, p.predicted_category, p.confidence as prediction_confidence,
    p.rationale as prediction_rationale, p.status as prediction_status
  FROM api.plm_item_list e ${predJoin} ${whereClause}
  ORDER BY ${effectiveSort} ${sortAsc ? "ASC" : "DESC"} NULLS LAST${secondarySort}
  LIMIT ${pageSize} OFFSET ${offset}`;

  const [countRes, dataRes] = await Promise.all([
    db.rpc("execute_readonly_query", { query_text: countSql }),
    db.rpc("execute_readonly_query", { query_text: dataSql }),
  ]);

  if (countRes.error) console.error("ERP browse count failed:", countRes.error.message);
  if (dataRes.error) return err(`ERP browse query failed: ${dataRes.error.message}`, 500);

  const total = Array.isArray(countRes.data) ? ((countRes.data as Array<{ cnt: number }>)[0]?.cnt ?? 0) : 0;

  return json({
    ok: true,
    items: Array.isArray(dataRes.data) ? dataRes.data : [],
    total,
    page,
    page_size: pageSize,
    total_pages: Math.ceil(total / pageSize),
  });
}

// ── erp-items-dismiss ───────────────────────────────────────────────

export async function handleErpItemsDismiss(body: Record<string, unknown>) {
  const db = serviceClient();
  const ids = body.ids;
  const dismiss = body.dismiss !== false;
  if (!Array.isArray(ids) || ids.length === 0) return err("ids must be a non-empty array", 400);
  if (ids.length > 5000) return err("Max 5000 items per batch", 400);

  const itemKeys = ids.filter((id): id is string => typeof id === "string" && id.split("|").length === 3);
  if (itemKeys.length !== ids.length) return err("Every id must be a canonical item identity", 400);

  const { data, error } = await db.rpc("set_popdam_item_dismissed", {
    item_keys: itemKeys,
    dismissed: dismiss,
  });
  if (error) return err(error.message, 500);

  const updated = typeof data === "number" ? data : itemKeys.length;
  return json({ ok: true, updated, dismissed: dismiss });
}
