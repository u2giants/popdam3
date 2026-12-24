/**
 * ERP enrichment & classification handlers — persistent worker version.
 *
 * Classification calls go through OpenRouter so the model is admin-selectable.
 * Model is read from admin_config.AI_TASK_MODELS.text_classification
 * (default: "anthropic/claude-haiku-4.5").
 */

import { db, type DB } from "../supabase.js";
import { isStraitlyForcedModel } from "../straitly-route.js";
import { getDirectOpenAiRouting } from "../openai-route.js";
import { getOpenRouterApiKey } from "../openrouter-key.js";
import { logger } from "../logger.js";
import { centralKeyErrorMessage, getCentralKeyStatus, getSharedPopdamFeature } from "../shared-ai-config.js";
import type { ChatMessage } from "../openrouter.js";
import { getRuntimeModelCapabilities } from "../model-capabilities.js";
import { executeStructuredOutput } from "../structured-output.js";
import type { BatchResult, OpState } from "../types.js";
import {
  canonicalItemIdMap,
  canonicalItemKey,
  resolvedErpItems,
  selectClassificationCandidates,
  canonicalItemMatchKey,
  canonicalItems,
  rawMgFieldsFromCanonical,
} from "../canonical-erp-items.js";
import { getSubqApiKey, getMetaApiKey, getStraitlyApiKey } from "../provider-api-key.js";
import { isMetaDirectModel, isTerminalMetaModelApiError, metaChatCompletion } from "../meta-model-api.js";
import type { ModelCapabilities } from "../model-capabilities.js";
import { isSubqDirectModel, SubqError } from "../subq.js";
import { decideChoice, isDecisionModel } from "../decisions.js";
import { isModelNotInPoolError } from "../model-pool.js";
import {
  classifyBatchWithSubq,
  ERP_BATCH_TASK_KEY,
  SUBQ_BATCH_SIZE,
  SUBQ_PROMPT_VERSION,
  type BatchAnswer,
  ERP_OWNER_RULINGS,
  ownerRulingCategory,
} from "./erp-subq-batch.js";

const ERP_ITEM_PROMPT_VERSION = "v4";
const DEFAULT_CLASSIFICATION_MODEL = "anthropic/claude-haiku-4.5";
/**
 * Product-category sorting models, picked by the 2026-12-08 bake-off
 * (docs/bake-offs/2026-12-08-erp-sorting-decision-model.md): Liquid D1.3 Ultra
 * first, SubQ Snap 1.3 (a separate provider) when it fails. Overridden by
 * AI_TASK_MODELS.erp_classification_batch / erp_classification_batch_fallback.
 */
export const DEFAULT_SORTING_MODEL = "liquid/d1.3-ultra";
export const DEFAULT_SORTING_FALLBACK_MODEL = "subq-direct/subq-snap-1.3";
export const ERP_BATCH_FALLBACK_TASK_KEY = "erp_classification_batch_fallback";
const DECISION_PROMPT_VERSION = "decision-v2";
export const ERP_DECISION_INSTRUCTIONS = "Sort this POP Creations home decor product into exactly one category.";
export const ERP_DECISION_CRITERIA: Record<string, string> = {
  Wall: "Hangs on a wall: wall art, wall signs, porch leaners, letters/plaques (standing or not), embroidery kits with a hoop, canvas, wall frames, mirrors, MDF letters, MDF boxes, shadowboxes, printed glass, tall MDF signs with easel back, and functional wall items (corkboards, memo/dry-erase/chalk/letter boards, pegboards, wall shelves, hooks, key holders, wall calendars, coat racks).",
  Tabletop: "Sits on a table: small photo frames (incl. die-cut MDF photo frames), MDF blocks, wood piggy banks, ceramic planters with a photo frame, decorative objects, figurines, candle holders, vases, easels, countdown calendars (they show the days left until a holiday, even when the name says perpetual).",
  Clock: "Any type of clock.",
  Storage: "Boxes, baskets, bins, fabric cubes, organizers, chests, cabinets.",
  Workspace: "Desk organizers, office supplies, pen holders, paperweights, desk lamps, lap desks, perpetual calendars (they show the weekday, date and month).",
  Floor: "Doormats (coir, rubber, outdoor, shaped) and all floor mats, floor lamps, large floor sculptures, plant stands, umbrella stands.",
  Garden: "Outdoor decor, planters (incl. paint-your-own planter kits, but not ceramic planters with a photo frame), garden statues, wind chimes, outdoor signs, thermometers. Never doormats.",
  Other: "Only when no other category applies.",
};
const CATEGORIES = ["Wall", "Tabletop", "Clock", "Storage", "Workspace", "Floor", "Garden", "Other"];
const META_CAPABILITIES = (model: string): ModelCapabilities => ({
  modelId: model,
  imageInput: false,
  tools: true,
  toolChoice: true,
  toolChoiceModes: ["auto"],
  structuredOutputs: true,
  jsonObject: true,
  prefer: ["json_schema", "json_object", "tool_auto"],
  source: "override",
  fetchedAt: new Date().toISOString(),
});
/**
 * The ColdLion mirror carries mGCategory as '' (empty string) on every item
 * (measured 2026-10-31: 19,893 of 19,893), never NULL. An is-null-only filter
 * matches zero rows, so the AI classification candidate scan silently stopped
 * (last prediction 2026-05-29). Missing means NULL or ''.
 */
export const ERP_MISSING_CATEGORY_OR = 'mg_category.is.null,mg_category.eq.""';
export const ERP_CLASSIFICATION_SCHEMA = {
  type: "object", properties: { category: { type: "string", enum: CATEGORIES }, confidence: { type: "number", minimum: 0, maximum: 1 }, rationale: { type: "string", maxLength: 200 } },
  required: ["category", "confidence", "rationale"], additionalProperties: false,
};
export function validateErpClassification(value: Record<string, unknown>) {
  const { category, confidence, rationale } = value;
  if (typeof category !== "string" || !CATEGORIES.includes(category)) throw new Error("category is not recognized");
  if (typeof confidence !== "number" || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new Error("confidence must be between 0 and 1");
  if (typeof rationale !== "string" || !rationale.trim()) throw new Error("rationale is required");
  return { category, confidence, rationale };
}
let cachedClassModel: string | null = null;
let classCacheExpires = 0;

export async function getClassificationModel(): Promise<string> {
  if (cachedClassModel && Date.now() < classCacheExpires) return cachedClassModel;
  const sharedFeature = await getSharedPopdamFeature("text_classification").catch(() => null);
  if (sharedFeature?.primary_model) {
    cachedClassModel = sharedFeature.primary_model;
    classCacheExpires = Date.now() + 60_000;
    return cachedClassModel;
  }
  const client = db();
  const { data, error } = await client
    .from("admin_config")
    .select("value")
    .eq("key", "AI_TASK_MODELS")
    .maybeSingle();
  if (error && cachedClassModel) {
    // Transient config read failure: keep the last known model.
    classCacheExpires = Date.now() + 60_000;
    return cachedClassModel;
  }
  const models = data?.value as Record<string, string> | null;
  cachedClassModel = models?.text_classification || DEFAULT_CLASSIFICATION_MODEL;
  classCacheExpires = Date.now() + 60_000;
  return cachedClassModel;
}

let cachedBatchModel: string | null = null;
let cachedBatchFallback = DEFAULT_SORTING_FALLBACK_MODEL;
let batchCacheExpires = 0;

/** Fallback sorting model (AI_TASK_MODELS.erp_classification_batch_fallback, default SubQ Snap 1.3). */
export async function getBatchFallbackModel(): Promise<string> {
  await getBatchClassificationModel();
  return cachedBatchFallback;
}

/**
 * Batch sorting model (admin_config.AI_TASK_MODELS.erp_classification_batch).
 * Only product-category sorting reads it; the short-description writer keeps
 * using text_classification. Blank means the decision-model default.
 */
export async function getBatchClassificationModel(): Promise<string> {
  if (cachedBatchModel !== null && Date.now() < batchCacheExpires) return cachedBatchModel;
  const { data, error } = await db()
    .from("admin_config")
    .select("value")
    .eq("key", "AI_TASK_MODELS")
    .maybeSingle();
  if (error && cachedBatchModel !== null) {
    batchCacheExpires = Date.now() + 60_000;
    return cachedBatchModel;
  }
  if (error) throw new Error(`Could not read AI_TASK_MODELS: ${error.message}`);
  const models = data?.value as Record<string, string> | null;
  cachedBatchModel = (models?.[ERP_BATCH_TASK_KEY] ?? "").trim() || DEFAULT_SORTING_MODEL;
  cachedBatchFallback = (models?.[ERP_BATCH_FALLBACK_TASK_KEY] ?? "").trim() || DEFAULT_SORTING_FALLBACK_MODEL;
  batchCacheExpires = Date.now() + 60_000;
  return cachedBatchModel;
}

// ── ERP Enrichment ───────────────────────────────────────────────────────────

/** Derive a short card label from an ERP item_description.
 *  "Lapdesk_Solid Blue_23.5x10" x15.5"" → "Lapdesk Solid Blue"
 */
function deriveErpCoverDescription(itemDescription: string | null): string | null {
  if (!itemDescription?.trim()) return null;
  let s = itemDescription.replace(/_/g, " ");
  // Strip dimension patterns: 23.5x10" x15.5", 10x15, etc.
  s = s.replace(/\b\d+\.?\d*["″]?\s*[xX×]\s*\d+\.?\d*["″]?(?:\s*[xX×]\s*\d+\.?\d*["″]?)*/g, "");
  s = s.replace(/\s+/g, " ").replace(/^[\s\-_,"″]+|[\s\-_,"″]+$/g, "").trim();
  return s || null;
}

/**
 * ERP paging uses keyset pagination on the unique `id` column (#203): offset
 * paging over a non-unique sort could skip or repeat rows, and rows inserted
 * mid-run shifted every later offset. The cursor is the last processed id.
 * A legacy numeric offset cursor (or none) restarts from the beginning; both
 * handlers are idempotent per item, so a restart is safe.
 */
export function erpKeysetAfter(cursor: unknown): string | null {
  return typeof cursor === "string" && cursor.length > 0 ? cursor : null;
}

interface KeysetQuery<Q> {
  order(column: string, options: { ascending: boolean }): Q;
  gt(column: string, value: string): Q;
  limit(count: number): Q;
}

/** Orders by the unique id, resumes strictly after `afterId`, and caps the page. */
export function applyErpKeysetPage<Q extends KeysetQuery<Q>>(query: Q, afterId: string | null, size: number): Q {
  const ordered = query.order("id", { ascending: true });
  return (afterId ? ordered.gt("id", afterId) : ordered).limit(size);
}

type ErpApplyRow = {
  id: string;
  source_id: string;
  source_system: string;
  style_number: string | null;
  item_description: string | null;
  mg_category: string | null;
  mg01_code: string | null;
  mg02_code: string | null;
  mg03_code: string | null;
  size_code: string | null;
  licensor_code: string | null;
  property_code: string | null;
  division_code: string | null;
  erp_updated_at: string | null;
};

export type ErpPredictionRow = {
  plm_item_id: string | null;
  predicted_category: string | null;
  confidence: number | null;
  classification_source: string | null;
  status: string;
  created_at?: string | null;
};

export interface ErpApplyPlan {
  item: ErpApplyRow;
  updates: Record<string, unknown>;
  classificationSource: string;
  confidence: number | null;
}

export type ErpEnrichmentLogEntry = {
  target_type: string;
  target_id: string;
  field_name: string;
  old_value: string | null;
  new_value: string | null;
  source: string;
  confidence: number | null;
  run_id: string;
};

/** Newest prediction per canonical item id (rows must already be newest-first). */
export function latestPredictionByItem(rows: ErpPredictionRow[]): Map<string, ErpPredictionRow> {
  const latest = new Map<string, ErpPredictionRow>();
  for (const row of rows) {
    if (row.plm_item_id && !latest.has(row.plm_item_id)) latest.set(row.plm_item_id, row);
  }
  return latest;
}

const ERP_COPIED_FIELDS = ["mg01_code", "mg02_code", "mg03_code", "size_code", "licensor_code", "property_code", "division_code"] as const;

/** Pure: decides which fields to write for one ERP item. Returns null when nothing applies. */
export function planErpItemUpdate(item: ErpApplyRow, prediction: ErpPredictionRow | undefined): ErpApplyPlan | null {
  if (!item.style_number) return null;
  const updates: Record<string, unknown> = {};
  let productCategory: string | null = null;
  let classificationSource = "erp";
  let confidence: number | null = null;

  // MG codes before 2025-05-10 were unreliable; only trust mg_category for items updated on or after that date
  const mgCategoryReliable =
    item.mg_category && item.erp_updated_at && new Date(item.erp_updated_at) >= new Date("2025-05-10");

  if (mgCategoryReliable) {
    productCategory = item.mg_category;
    confidence = 1;
  } else if (prediction && ["approved", "auto_applied"].includes(prediction.status)) {
    productCategory = prediction.predicted_category;
    classificationSource = prediction.classification_source || "ai";
    confidence = prediction.confidence ?? null;
  }

  for (const field of ERP_COPIED_FIELDS) {
    if (item[field]) updates[field] = item[field];
  }
  if (productCategory) updates.product_category = productCategory;
  const coverDesc = deriveErpCoverDescription(item.item_description ?? null);
  if (coverDesc) updates.cover_description = coverDesc;

  if (Object.keys(updates).length === 0) return null;
  return { item, updates, classificationSource, confidence };
}

/** Pure: audit-log rows for fields whose value actually changes. */
export function buildErpLogEntries(
  plan: ErpApplyPlan,
  representative: Record<string, unknown> | null,
  target: { type: string; id: string },
  runId: string,
): ErpEnrichmentLogEntry[] {
  const entries: ErpEnrichmentLogEntry[] = [];
  for (const [field, newVal] of Object.entries(plan.updates)) {
    const oldVal = representative?.[field];
    if (String(oldVal ?? "") === String(newVal ?? "")) continue;
    entries.push({
      target_type: target.type,
      target_id: target.id,
      field_name: field,
      old_value: oldVal != null ? String(oldVal) : null,
      new_value: newVal != null ? String(newVal) : null,
      source: plan.classificationSource,
      confidence: plan.confidence,
      run_id: runId,
    });
  }
  return entries;
}

export type ErpApplyRpcResult = {
  asset_count: number;
  group_count: number;
  asset_id: string | null;
  group_id: string | null;
};

/** Pure: the apply_erp_item_updates payload, one element per plan, in order. */
export function buildErpApplyPayload(plans: ErpApplyPlan[]): Array<{ sku: string; division_code: string | null; updates: Record<string, unknown> }> {
  return plans.map((p) => ({
    sku: p.item.style_number as string,
    division_code: p.item.division_code,
    updates: p.updates,
  }));
}

/** Pure: validates the RPC result shape; one result per plan, in order. */
export function parseErpApplyResults(data: unknown, expected: number): ErpApplyRpcResult[] {
  if (!Array.isArray(data) || data.length !== expected) {
    throw new Error(`apply_erp_item_updates returned ${Array.isArray(data) ? data.length : typeof data} results for ${expected} items`);
  }
  const count = (v: unknown, i: number, field: string) => {
    if (!Number.isInteger(v) || (v as number) < 0) {
      throw new Error(`apply_erp_item_updates result ${i} has invalid ${field}: ${JSON.stringify(v)}`);
    }
    return v as number;
  };
  const id = (v: unknown) => (typeof v === "string" && v.length > 0 ? v : null);
  return data.map((r, i) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const res = {
      asset_count: count(o.asset_count, i, "asset_count"),
      group_count: count(o.group_count, i, "group_count"),
      asset_id: id(o.asset_id),
      group_id: id(o.group_id),
    };
    if ((res.asset_count > 0) !== (res.asset_id !== null) || (res.group_count > 0) !== (res.group_id !== null)) {
      throw new Error(`apply_erp_item_updates result ${i} has counts that disagree with its ids`);
    }
    return res;
  });
}

function firstRowByMatchKey(rows: unknown): Map<string, Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>();
  for (const row of (rows ?? []) as Array<Record<string, unknown>>) {
    const key = canonicalItemMatchKey(row.sku as string | null, row.division_code as string | null);
    if (!map.has(key)) map.set(key, row);
  }
  return map;
}

/**
 * Per page (#204): one prediction read, one current-values read per target
 * table, one atomic apply_erp_item_updates call, and one audit-log insert.
 * Every read/write error fails the page without advancing the cursor (#205);
 * the handler is idempotent so the retry is safe.
 *
 * A full 100-item page's apply RPC runs close to the statement cap once the
 * per-row DAM-search refresh triggers fire, so under concurrent load a page can
 * cancel with a statement/lock timeout even though nothing is wrong (#630).
 * The handler therefore retries a transient-timeout page at the SAME cursor
 * with a halved page size — at most ERP_APPLY_MAX_DOWNSIZE_STEPS times, never
 * below ERP_APPLY_MIN_PAGE_SIZE. Returned and thrown timeouts both downsize.
 * Later ticks start at the working size, or at the floor if timeouts persist.
 * Every smaller page keeps the same per-page atomicity contract.
 */
export const ERP_APPLY_PAGE_SIZE = 100;
export const ERP_APPLY_MIN_PAGE_SIZE = 10;
// Four halvings take a full page 100 -> 50 -> 25 -> 12 -> 10, ending exactly
// at the floor; one more transient failure there parks the op as before.
export const ERP_APPLY_MAX_DOWNSIZE_STEPS = 4;

/** Exactly the two transient DB cap classes observed for this op (#630). */
export function isErpTransientDbTimeout(message: string | undefined): boolean {
  return typeof message === "string" && /statement timeout|lock timeout|57014/i.test(message);
}

export function nextErpApplyPageSize(size: number): number {
  return Math.max(ERP_APPLY_MIN_PAGE_SIZE, Math.floor(size / 2));
}

export async function handleApplyErpEnrichment(opState: OpState, client: DB = db()): Promise<BatchResult> {
  const mode = (opState.params?.mode as string) || "apply";
  const afterId = erpKeysetAfter(opState.cursor);
  const persistedSize = opState.progress?.retry_page_size;
  let pageSize = Number.isSafeInteger(persistedSize)
    && (persistedSize as number) >= ERP_APPLY_MIN_PAGE_SIZE
    && (persistedSize as number) <= ERP_APPLY_PAGE_SIZE
    ? persistedSize as number
    : ERP_APPLY_PAGE_SIZE;
  let downsizeSteps = 0;
  for (;;) {
    let result: BatchResult;
    try {
      result = await runErpApplyPage(mode, afterId, opState, client, pageSize);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!isErpTransientDbTimeout(message)) throw error;
      result = { ok: false, done: false, error: message };
    }
    if (result.ok) return { ...result, retry_page_size: pageSize };
    if (!isErpTransientDbTimeout(result.error)) return result;
    if (pageSize <= ERP_APPLY_MIN_PAGE_SIZE || downsizeSteps >= ERP_APPLY_MAX_DOWNSIZE_STEPS) {
      return { ...result, retry_page_size: ERP_APPLY_MIN_PAGE_SIZE };
    }
    pageSize = nextErpApplyPageSize(pageSize);
    downsizeSteps += 1;
  }
}

async function runErpApplyPage(
  mode: string,
  afterId: string | null,
  opState: OpState,
  client: DB,
  batchSize: number,
): Promise<BatchResult> {
  const processedBefore = typeof opState.progress?.total === "number" && afterId ? opState.progress.total : 0;
  const runId = typeof opState.run_id === "string" && opState.run_id.length > 0
    ? opState.run_id
    : crypto.randomUUID();

  const erpQuery = canonicalItems(client)
    .select("id, source_id, source_system, style_number, item_description, mg_category, mg01_code, mg02_code, mg03_code, size_code, licensor_code, property_code, division_code, erp_updated_at")
    .not("is_current", "is", false)
    .not("style_number", "is", null)
    .neq("style_number", "");
  const { data: erpItems, error: erpErr } = await applyErpKeysetPage(erpQuery, afterId, batchSize);

  if (erpErr) return { ok: false, done: false, error: erpErr.message };
  if (!erpItems || erpItems.length === 0) {
    return { ok: true, done: true, updated: 0, assets_updated: 0, groups_updated: 0, total: processedBefore };
  }
  const canonicalIds = await canonicalItemIdMap(client, erpItems);

  // Ambiguous identities are skipped entirely: two duplicates would otherwise
  // write competing values to the same SKU/division and the last would win.
  const items = resolvedErpItems(erpItems as ErpApplyRow[], canonicalIds).filter((i) => !!i.style_number);

  const predictionIds = [...new Set(items.map((i) => canonicalIds.get(canonicalItemKey(i))).filter((v): v is string => !!v))];
  let predictions = new Map<string, ErpPredictionRow>();
  if (predictionIds.length > 0) {
    const { data: predictionRows, error: predErr } = await client
      .from("product_category_predictions")
      .select("plm_item_id, predicted_category, confidence, classification_source, status, created_at")
      .in("plm_item_id", predictionIds)
      .order("created_at", { ascending: false });
    if (predErr) return { ok: false, done: false, error: `prediction lookup failed: ${predErr.message}` };
    predictions = latestPredictionByItem((predictionRows ?? []) as ErpPredictionRow[]);
  }

  const plans = items
    .map((item) => {
      const predId = canonicalIds.get(canonicalItemKey(item));
      return planErpItemUpdate(item, predId ? predictions.get(predId) : undefined);
    })
    .filter((p): p is ErpApplyPlan => p !== null);

  let assetsUpdated = 0;
  let groupsUpdated = 0;

  if (mode !== "dry-run" && plans.length > 0) {
    const skus = [...new Set(plans.map((p) => p.item.style_number as string))];
    const fields = [...new Set(plans.flatMap((p) => Object.keys(p.updates)))];
    const selectCols = [...new Set(["id", "sku", "division_code", ...fields])].join(", ");

    const [assetsRes, groupsRes] = await Promise.all([
      client.from("assets").select(selectCols).in("sku", skus).eq("is_deleted", false),
      client.from("style_groups").select(selectCols).in("sku", skus),
    ]);
    if (assetsRes.error) return { ok: false, done: false, error: `assets lookup failed: ${assetsRes.error.message}` };
    if (groupsRes.error) return { ok: false, done: false, error: `style_groups lookup failed: ${groupsRes.error.message}` };
    const currentAssets = firstRowByMatchKey(assetsRes.data);
    const currentGroups = firstRowByMatchKey(groupsRes.data);

    // One atomic call for the whole page (popcre/shared-db#4167): each item's
    // assets and style group are updated together, or the page fails as a unit.
    const { data: rpcData, error: rpcErr } = await client.rpc("apply_erp_item_updates", {
      p_items: buildErpApplyPayload(plans),
    });
    if (rpcErr) return { ok: false, done: false, error: `apply_erp_item_updates failed: ${rpcErr.message}` };
    let results: ErpApplyRpcResult[];
    try {
      results = parseErpApplyResults(rpcData, plans.length);
    } catch (e) {
      return { ok: false, done: false, error: e instanceof Error ? e.message : String(e) };
    }
    const outcomes = plans.map((plan, i) => {
      const r = results[i];
      const key = canonicalItemMatchKey(plan.item.style_number as string, plan.item.division_code);
      const representative = currentAssets.get(key) ?? currentGroups.get(key) ?? null;
      const target = r.asset_id
        ? { type: "asset", id: r.asset_id }
        : r.group_id
          ? { type: "style_group", id: r.group_id }
          : { type: "erp_item", id: plan.item.id };
      return { assets: r.asset_count, groups: r.group_count, logs: buildErpLogEntries(plan, representative, target, runId) };
    });

    for (const o of outcomes) { assetsUpdated += o.assets; groupsUpdated += o.groups; }
    const logEntries = outcomes.flatMap((o) => o.logs);
    if (logEntries.length > 0) {
      const { error: logErr } = await client.from("erp_enrichment_log").insert(logEntries);
      if (logErr) {
        return { ok: false, done: false, error: `erp_enrichment_log insert failed (${logEntries.length} rows): ${logErr.message}` };
      }
    }
  }

  const done = erpItems.length < batchSize;
  return {
    ok: true,
    done,
    nextOffset: erpItems[erpItems.length - 1].id,
    assets_updated: assetsUpdated,
    groups_updated: groupsUpdated,
    updated: assetsUpdated + groupsUpdated,
    total: processedBefore + erpItems.length,
  };
}


// ── ERP Classification ───────────────────────────────────────────────────────

export function isUnclassifiable(item: { item_description: string | null; style_number: string | null; source_id: string }): boolean {
  const desc = (item.item_description || "").trim().toLowerCase();
  const style = (item.style_number || "").trim();
  // Owner 2026-12-08: an item with no description is never sorted, and a lone
  // product code (one word with digits, e.g. "MFZ93SWYD01") is not a description.
  if (!desc) return true;
  // A joined-up label with a real word in it ("8x10-Photo-Frame") is one.
  if (/^[a-z]+[-_./]\d+$/.test(desc)) return true;
  if (/^[a-z0-9]+(?:[-_./][a-z0-9]+)*$/.test(desc) && /\d/.test(desc)
    && !/(?:^|[-_./])[a-z]{4,}(?=$|[-_./])/.test(desc)) return true;
  if (desc === item.source_id?.toLowerCase() || desc === style?.toLowerCase()) return true;
  if (desc.length > 0 && desc.length <= 6 && /^[a-z0-9]+$/i.test(desc)) return true;
  const junkPatterns = [
    /^assortment$/i, /^test$/i, /^testing$/i, /^sample$/i, /^n\/?a$/i,
    /^tbd$/i, /^none$/i, /^null$/i, /^placeholder$/i,
    /^(desing|design)\s*(number|num|#)?(\s+function)?\s*(test)?\s*\d*$/i,
    /^\d{4,}$/, /^[a-z]{1,3}\d{4,}$/i,
  ];
  if (junkPatterns.some((p) => p.test(desc))) return true;
  return false;
}

export function buildErpItemPrompt(
  item: { style_number: string | null; item_description: string | null },
  rawMgFields: Record<string, string>,
): string {
  return `Classify this product into exactly ONE of these 8 categories for home décor products:
- Wall (wall art, wall clocks, wall signs, letters/plaques, canvas, frames, mirrors mounted on walls)
- Tabletop (picture frames that sit on tables, decorative objects, sculptures, figurines, candle holders, vases, desk accessories)
- Clock (any type of clock - wall clocks, desk clocks, mantle clocks, alarm clocks)
- Storage (boxes, baskets, bins, fabric cubes, organizers, chests, cabinets)
- Workspace (desk organizers, office supplies, pen holders, paperweights, desk lamps)
- Floor (floor lamps, large sculptures, plant stands, umbrella stands, floor decor)
- Garden (outdoor décor, planters, garden statues, wind chimes, outdoor signs)
- Other (odds and ends that don't fit any of the above — use only when no other category applies)

IMPORTANT CLASSIFICATION RULES:
1. "MDF letter" or "letter" items are WALL products (decorative letters mount on walls)
2. "Canvas" items are always WALL products
3. "MDF box" items are WALL products (decorative MDF wall art), NOT Storage
4. If description mentions specific characters (Marvel, Disney, etc.) look for product type keywords
5. If you cannot determine the category with certainty, set confidence below 0.5
6. DO NOT guess - if the description is ambiguous or unclear, use low confidence

CORRECTION EXAMPLES (learn from these past mistakes):
- "Disney MDF box" → Wall (MDF boxes in this company are decorative wall art panels, not storage)
- "Marvel MDF box 3D" → Wall (3D MDF wall art)
- "MDF letter A Disney" → Wall (decorative wall letter)
- "Canvas stretched Disney Princess" → Wall (stretched canvas wall art)
- "LED canvas Disney" → Wall (illuminated wall art)
- "Disney wooden box" → Wall (decorative wooden wall panels, not storage containers)
- "printed glass" → Wall (glass panels with printed artwork are wall art, not Tabletop)
- "molded shadowbox" → Wall (shadow boxes in this catalog are wall-hung display frames, not Storage)
- "shadowbox" → Wall (all shadowbox items are wall-mounted, not freestanding storage)

OWNER RULINGS (always follow):
${ERP_OWNER_RULINGS}

Product to classify:
- Style Number: ${item.style_number || "unknown"}
- Description: ${item.item_description || "none"}
- MG fields: ${JSON.stringify(rawMgFields)}

Use the provided tool to return your classification.`;
}

/** The fields of an ERP row that decision-model sorting reads and saves. */
export type DecisionSortItem = {
  source_id: string;
  source_system: string;
  division_code: string | null;
  style_number: string | null;
  item_description: string | null;
  mg01_code: string | null;
  mg02_code: string | null;
  mg03_code: string | null;
  mg04_code: string | null;
  mg05_code: string | null;
  mg06_code: string | null;
};

/**
 * Sort one item with decision models tried in order (primary, then backup)
 * and save the prediction, naming the model that answered. Returns "failed"
 * when every model failed or the save failed, and "stopped" when the run was
 * stopped while a model was answering. A Model Pool refusal is thrown: it never
 * falls through to the backup.
 */
export async function sortItemWithDecisionModels(
  client: DB,
  item: DecisionSortItem,
  models: ReadonlyArray<readonly [string, string]>,
  canApplyResults?: () => Promise<boolean>,
): Promise<"saved" | "failed" | "stopped"> {
  const rawMgFields = rawMgFieldsFromCanonical(item);
  const description = (item.item_description || item.style_number || "").replace(/\s+/g, " ").trim();
  let decided: { choice: string; probability: number } | null = null;
  let usedModel = "";
  for (const [model, key] of models) {
    if (!model || !key || !isDecisionModel(model)) continue;
    try {
      decided = await decideChoice({ model, apiKey: key, state: description, instructions: ERP_DECISION_INSTRUCTIONS, criteria: ERP_DECISION_CRITERIA });
      usedModel = model;
      break;
    } catch (e) {
      if (isModelNotInPoolError(e)) throw e;
      logger.warn("erp-classify: decision model failed", { model, external_id: item.source_id, error: String(e) });
    }
  }
  if (!decided) return "failed";
  if (canApplyResults && !await canApplyResults()) return "stopped";
  const forced = ownerRulingCategory(description);
  const overridden = forced && forced !== decided.choice ? decided.choice : undefined;
  const category = forced ?? decided.choice;
  const confidence = overridden ? 1 : decided.probability;
  const { error: insertError } = await client.from("product_category_predictions").insert({
    erp_item_id: null,
    external_id: canonicalItemKey(item),
    predicted_category: category,
    confidence,
    rationale: overridden
      ? `Owner ruling overrode ${usedModel}'s category ${overridden}`
      : `Sorted by decision model ${usedModel}`,
    classification_source: overridden ? "rule" : "ai",
    ai_model: overridden ? null : usedModel,
    ai_prompt_version: overridden ? null : DECISION_PROMPT_VERSION,
    status: confidence >= 0.65 ? "auto_applied" : "pending",
    input_context: { style_number: item.style_number, item_description: item.item_description, raw_mg_fields: rawMgFields },
  });
  if (insertError) {
    logger.warn("erp-classify: failed to save decision result", { external_id: item.source_id, error: insertError.message });
    return "failed";
  }
  return "saved";
}

export async function handleClassifyErpCategories(
  opState: OpState,
  canApplyResults?: () => Promise<boolean>,
): Promise<BatchResult> {
  const client = db();
  const batchModel = await getBatchClassificationModel();
  const useDecision = isDecisionModel(batchModel);
  const useSubq = !useDecision && isSubqDirectModel(batchModel);
  const fallbackModel = useDecision ? await getBatchFallbackModel() : "";
  const classificationModel = useSubq || useDecision ? batchModel : await getClassificationModel();
  if (!useSubq && !useDecision && isSubqDirectModel(classificationModel)) {
    // The per-item path would send the SubQ key to OpenRouter.
    return { ok: false, done: false, error: `${classificationModel} cannot sort items one at a time; choose it as the ERP batch sorting model instead` };
  }
  const directMeta = !useSubq && !useDecision && isMetaDirectModel(classificationModel);
  const keyFor = async (model: string) =>
    isSubqDirectModel(model) ? await getSubqApiKey()
    : isMetaDirectModel(model) ? await getMetaApiKey()
    : await getOpenRouterApiKey();
  const directOpenAi = await getDirectOpenAiRouting(classificationModel);
  const forcedStraitly = isStraitlyForcedModel(classificationModel);
  // The chat transport loads the Straitly key. Catalog requests receive only an OpenRouter key.
  const apiKey = directOpenAi || forcedStraitly ? "" : await keyFor(classificationModel);
  const routeKey = forcedStraitly ? await getStraitlyApiKey() : directOpenAi?.apiKey ?? apiKey;
  const fallbackKey = fallbackModel ? await keyFor(fallbackModel) : "";
  if (!routeKey && !(fallbackKey && isDecisionModel(fallbackModel))) {
    const provider = forcedStraitly ? "straitly" : directOpenAi ? "openai" : useSubq ? "subq"
      : directMeta ? "meta" : "openrouter";
    return { ok: false, done: false, error: centralKeyErrorMessage(provider, await getCentralKeyStatus(provider)) };
  }

  // Under the old 45s edge function these were 5/80/50. The persistent worker
  // has no timeout, so we can classify more candidates per tick. SubQ sorts a
  // whole batch in one slow call, so it takes a larger batch.
  const batchSize = useSubq || useDecision ? SUBQ_BATCH_SIZE : 15;
  const scanWindow = 200;
  const maxScanWindows = useSubq ? 100 : 20;
  let scanAfter = erpKeysetAfter(opState.cursor);
  let scanned = 0;
  let exhausted = false;

  type ErpCandidate = {
    id: string;
    source_id: string;
    source_system: string;
    division_code: string | null;
    style_number: string | null;
    item_description: string | null;
    mg_category: string | null;
    mg01_code: string | null;
    mg02_code: string | null;
    mg03_code: string | null;
    mg04_code: string | null;
    mg05_code: string | null;
    mg06_code: string | null;
  };

  const candidates: ErpCandidate[] = [];

  for (let i = 0; i < maxScanWindows && candidates.length < batchSize; i++) {
    const windowQuery = canonicalItems(client)
      .select("id, source_id, source_system, division_code, style_number, item_description, mg_category, mg01_code, mg02_code, mg03_code, mg04_code, mg05_code, mg06_code")
      // The ColdLion mirror carries mGCategory as '' (empty string) on every
      // item (measured 2026-10-31: 19,893 of 19,893), never NULL. An
      // is-null-only filter matches zero rows, so the AI classification path
      // silently stopped (last prediction 2026-05-29). Treat '' as missing.
      .or(ERP_MISSING_CATEGORY_OR)
      .not("is_current", "is", false)
      .not("style_number", "is", null)
      .neq("style_number", "");
    const { data: windowRows, error: windowErr } = await applyErpKeysetPage(windowQuery, scanAfter, scanWindow);

    if (windowErr) return { ok: false, done: false, error: windowErr.message };

    // Belt and braces: the server-side or-filter above is the documented
    // PostgREST empty-string form (eq.""), but a quoting regression there
    // must never silently empty the scan again — enforce the same predicate
    // on the fetched rows too.
    const rows = ((windowRows ?? []) as ErpCandidate[]).filter((r) => !r.mg_category);
    if (rows.length === 0) { exhausted = true; break; }

    scanned += rows.length;
    scanAfter = rows[rows.length - 1].id;

    const styleNumbers = [...new Set(rows.map((r) => r.style_number).filter((v): v is string => !!v))];
    const canonicalIds = await canonicalItemIdMap(client, rows);
    const predictionItemIds = [...canonicalIds.values()];

    const [assetMatchRes, groupMatchRes, existingPredictionsRes] = await Promise.all([
      styleNumbers.length
        ? client.from("assets").select("sku, division_code").in("sku", styleNumbers).eq("is_deleted", false)
        : Promise.resolve({ data: [], error: null }),
      styleNumbers.length
        ? client.from("style_groups").select("sku, division_code").in("sku", styleNumbers)
        : Promise.resolve({ data: [], error: null }),
      predictionItemIds.length
        ? client.from("product_category_predictions").select("plm_item_id,status").in("plm_item_id", predictionItemIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const matchedSkuSet = new Set<string>([
      ...((assetMatchRes.data ?? []).map((r) => canonicalItemMatchKey(r.sku, r.division_code))),
      ...((groupMatchRes.data ?? []).map((r) => canonicalItemMatchKey(r.sku, r.division_code))),
    ]);

    const terminalPredictionIds = new Set<string>(
      (existingPredictionsRes.data ?? [])
        // "pending" waits for a person in the Review Queue; never sort it again.
        .filter((r) => ["auto_applied", "approved", "unclassifiable", "pending"].includes(r.status))
        .map((r) => r.plm_item_id)
        .filter((v): v is string => !!v),
    );

    candidates.push(...selectClassificationCandidates(rows, {
      matchedSkuSet,
      canonicalIds,
      terminalPredictionIds,
      limit: batchSize - candidates.length,
    }));

    if (rows.length < scanWindow) { exhausted = true; break; }
  }

  if (candidates.length === 0) {
    return { ok: true, done: exhausted, classified: 0, skipped_unclassifiable: 0, total: 0, scanned, nextOffset: scanAfter ?? undefined };
  }

  let classified = 0;
  let skippedUnclassifiable = 0;
  let failed = 0;

  // SubQ: one call sorts every classifiable candidate, with all past decisions as examples.
  const subqAnswers = new Map<ErpCandidate, BatchAnswer>();
  if (useSubq) {
    const toSort = candidates.filter((item) => !isUnclassifiable(item));
    if (toSort.length > 0) {
      if (canApplyResults && !await canApplyResults()) return { ok: true, done: false };
      try {
        const { answers } = await classifyBatchWithSubq({
          apiKey,
          model: classificationModel,
          items: toSort.map((item) => ({ description: item.item_description || item.style_number || "" })),
        });
        toSort.forEach((item, i) => {
          const answer = answers.get(i);
          if (answer) subqAnswers.set(item, answer);
        });
      } catch (e) {
        return {
          ok: false,
          done: false,
          error: e instanceof SubqError ? e.message : "SubQ batch sorting failed while preparing or reading results",
          error_code: e instanceof SubqError ? e.reason : undefined,
        };
      }
    }
  }

  for (const item of candidates) {
    if (canApplyResults && !await canApplyResults()) return { ok: true, done: false };
    const rawMgFields = rawMgFieldsFromCanonical(item);
    if (isUnclassifiable(item)) {
      const { error: insertError } = await client.from("product_category_predictions").insert({
        erp_item_id: null,
        external_id: canonicalItemKey(item),
        predicted_category: "Unknown",
        confidence: 0,
        rationale: "Insufficient product data for classification",
        classification_source: "ai",
        ai_model: null,
        ai_prompt_version: "v1",
        status: "unclassifiable",
        input_context: { style_number: item.style_number, item_description: item.item_description, raw_mg_fields: rawMgFields },
      });
      if (insertError) {
        failed++;
        logger.warn("erp-classify: failed to save unclassifiable result", { external_id: item.source_id, error: insertError.message });
        continue;
      }
      skippedUnclassifiable++;
      continue;
    }

    if (useSubq) {
      const answer = subqAnswers.get(item);
      if (!answer) {
        failed++;
        logger.warn("erp-classify: SubQ gave no valid answer", { external_id: item.source_id });
        continue;
      }
      const { error: insertError } = await client.from("product_category_predictions").insert({
        erp_item_id: null,
        external_id: canonicalItemKey(item),
        predicted_category: answer.category,
        confidence: answer.confidence,
        rationale: answer.overriddenCategory
          ? `Owner ruling overrode SubQ Savant’s category ${answer.overriddenCategory}`
          : "Sorted in a batch by SubQ Savant using past sorting decisions as examples",
        classification_source: answer.overriddenCategory ? "rule" : "ai",
        ai_model: answer.overriddenCategory ? null : classificationModel,
        ai_prompt_version: answer.overriddenCategory ? null : SUBQ_PROMPT_VERSION,
        status: answer.confidence >= 0.65 ? "auto_applied" : "pending",
        input_context: { style_number: item.style_number, item_description: item.item_description, raw_mg_fields: rawMgFields },
      });
      if (insertError) {
        failed++;
        logger.warn("erp-classify: failed to save SubQ result", { external_id: item.source_id, error: insertError.message });
        continue;
      }
      classified++;
      continue;
    }

    if (useDecision) {
      const outcome = await sortItemWithDecisionModels(
        client, item, [[classificationModel, apiKey], [fallbackModel, fallbackKey]], canApplyResults,
      );
      if (outcome === "stopped") return { ok: true, done: false };
      if (outcome === "failed") {
        // Keep the cursor so the automatic retry reaches this item again;
        // items already saved in this batch are skipped then.
        return {
          ok: false, done: false, classified, failed: 1, skipped_unclassifiable: skippedUnclassifiable,
          total: classified + skippedUnclassifiable + 1,
          error: "An item could not be sorted by the primary or backup model; the run will retry it",
          error_code: "dependency_timeout",
        };
      }
      classified++;
      continue;
    }

    try {
      const prompt = buildErpItemPrompt(item, rawMgFields);

      const messages: ChatMessage[] = [
        { role: "system", content: "You are a product classification expert for a home décor company. Classify each product into exactly one category." },
        { role: "user", content: prompt },
      ];

      const capabilities = directMeta
        ? META_CAPABILITIES(classificationModel)
        : await getRuntimeModelCapabilities(apiKey, classificationModel);
      const aiResult = await executeStructuredOutput({
        apiKey, model: classificationModel, messages, maxTokens: 1024,
        schemaName: "classify_product", schema: ERP_CLASSIFICATION_SCHEMA, capabilities,
        taskScopes: directMeta ? undefined : ["text"],
        completion: directMeta ? metaChatCompletion : undefined,
        isTerminalError: directMeta ? isTerminalMetaModelApiError : undefined,
        validate: validateErpClassification,
      });
      const parsed = aiResult.value;

      const status = parsed.confidence >= 0.65 ? "auto_applied" : "pending";

      const { error: insertError } = await client.from("product_category_predictions").insert({
        erp_item_id: null,
        external_id: canonicalItemKey(item),
        predicted_category: parsed.category,
        confidence: parsed.confidence,
        rationale: parsed.rationale,
        classification_source: "ai",
        ai_model: classificationModel,
        ai_prompt_version: ERP_ITEM_PROMPT_VERSION,
        status,
        input_context: { style_number: item.style_number, item_description: item.item_description, raw_mg_fields: rawMgFields },
      });
      if (insertError) throw new Error(`Failed to save classification: ${insertError.message}`);

      classified++;
    } catch (e) {
      failed++;
      const msg = e instanceof Error ? e.message : String(e);
      logger.warn("erp-classify: classification error", { external_id: item.source_id, error: msg });
      if (isModelNotInPoolError(e) || (directMeta && isTerminalMetaModelApiError(e))) {
        return { ok: false, done: false, error: msg.slice(0, 300) };
      }
    }
  }

  return {
    ok: true,
    done: exhausted && candidates.length < batchSize,
    classified,
    failed,
    skipped_unclassifiable: skippedUnclassifiable,
    total: classified + skippedUnclassifiable + failed,
    scanned,
    nextOffset: scanAfter ?? undefined,
  };
}
