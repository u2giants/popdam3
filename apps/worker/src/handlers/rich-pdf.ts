/**
 * Rich tech-pack / licensing-sheet PDF extraction (op key: "rich-pdf-extract").
 *
 * Reads extracted PDF text from pdf_text_samples for tech-pack / licensing-sheet
 * PDFs (eligibility via isStyleGuideSourcePdf), sends them to Claude Haiku 5.5
 * (low effort) through the Anthropic Message Batches API, upserts
 * dam.pdf_rich_extraction from the results, then rolls each style group up
 * (refresh_style_group_rich_metadata) and refreshes its search document.
 * A batch not finished within 30 minutes is cancelled and its unfinished items
 * are read with direct Haiku calls instead. See docs/RICH_PDF_EXTRACTION.md.
 *
 * Idempotent: each extraction records source_text_sha256 (text + prompt
 * version); a PDF whose text and prompt are unchanged is skipped on re-run.
 */

import { requirePooledModel } from "../model-pool.js";
import { createHash } from "node:crypto";
import { db } from "../supabase.js";
import Anthropic from "@anthropic-ai/sdk";
import { isStyleGuideSourcePdf } from "./ai-tagging-shared.js";
import { logger } from "../logger.js";
import { centralKeyErrorMessage, getCentralKeyStatus, getSharedPopdamFeature, getSharedPopdamKey } from "../shared-ai-config.js";
import { isMetaDirectModel, isTerminalMetaModelApiError, metaChatCompletion, metaModelId } from "../meta-model-api.js";
import { getMetaApiKey } from "../provider-api-key.js";
import { anthropicClientFor, anthropicKeyFor, anthropicNativeModelId, type AnthropicEndpoint } from "../anthropic-direct.js";
import { getModelRoute, runOnRoute, type RouteEndpoint } from "../ai-endpoint-route.js";
import { explicitOpenRouterCompletion } from "../openrouter.js";
import { getOpenRouterApiKey } from "../openrouter-key.js";
import { isStraitlyForcedModel } from "../straitly-route.js";
import type { BatchResult, OpState } from "../types.js";

export const RICH_PDF_SCHEMA_VERSION = 1;
export const RICH_PDF_PROMPT_VERSION = "rich-pdf-v2";
/** Owner decision 2026-11-27 (bake-off on #1488): Claude Haiku 5.5, low effort, Message Batches. */
export const RICH_PDF_MODEL = "claude-haiku-5-5";
export const RICH_PDF_EFFORT = "low";

/** Canonical field shape (collapsed from the discovery-spike field zoo). */
const RICH_PDF_FIELD_DOC = `{
  "source_files": [{ "name": string, "normalized": string, "confidence": number 0..1 }],
  "style_guide_reference": string | null,
  "approval_date": string(YYYY-MM-DD) | null,
  "submission_date": string(YYYY-MM-DD) | null,
  "production_specs": {
    "dimensions": string | null,
    "materials": string[],
    "component_materials": string[],
    "finish": string[],
    "hardware": string[],
    "packaging": string | null,
    "print_process": string | null,
    "construction_notes": string | null
  } | null,
  "compliance": {
    "regulatory": string[],
    "age_rating": string | null,
    "warnings": string[],
    "country_of_origin": string | null
  } | null,
  "legal": {
    "copyright": string[],
    "required_text": string[],
    "placement": string | null,
    "font_size": string | null
  } | null,
  "manufacturer": { "name": string | null, "address": string | null } | null,
  "colors": [{ "pantone": string | null, "name": string | null }],
  "retailer_program": string | null,
  "season": string | null
}`;

/**
 * Stable system prompt (instructions + schema). This is IDENTICAL for every
 * call, so it forms the shared prompt prefix — keep it constant.
 */
export function buildRichPdfSystemPrompt(): string {
  return [
    "You extract structured product data from a licensed-product tech pack or licensing sheet.",
    "You are given the plain text of one PDF. Return ONLY a single JSON object matching this shape:",
    RICH_PDF_FIELD_DOC,
    "",
    "Rules:",
    "- Use only information present in the text. Never invent values.",
    "- Every field is optional: use null for missing scalars and [] for missing arrays.",
    "- Dates as YYYY-MM-DD when a full date is present; otherwise null.",
    "- 'source_files' = entries from any 'Files Used' / 'Source Files' / 'Art Files' section; 'normalized' is the filename lowercased with surrounding whitespace trimmed.",
    "- 'materials' = ONLY the main body material(s) the product itself is made of, most important first, usually one value (e.g. MDF, CANVAS, 100% COTTON BLEND, METAL, CERAMIC, PLASTIC). For a printed piece, the material the art is printed on or mounted to. Never list hangers, hooks, ropes, dowels, frames or moulding of a framed print, glass/acrylic glazing, backing boards, inserts, easels, mechanisms, batteries, labels, stickers or packaging here.",
    "- 'component_materials' = every other material call-out (frame, glass covering, backing board, insert, hanging rope, dowel, hardware materials), as written.",
    "- 'finish'/'hardware' capture finishes (e.g. high-gloss, sugar glitter) and hardware (e.g. sawtooth hanger, keyhole hanger, easel back).",
    "- 'packaging' = how the product is packed (e.g. OPP bag, header card, UPC sticker); never a product material.",
    "- 'regulatory'/'warnings' capture compliance/legal requirements (e.g. TSCA Title VI, CARB Phase 2, Prop 65, 'not a toy').",
    "- Respond with the json object only. No markdown, no commentary.",
  ].join("\n");
}

export interface RichPdfData {
  [key: string]: unknown;
}

/** Parse + lightly validate the model's JSON. Throws on unusable output. */
export function parseRichPdfData(content: string): RichPdfData {
  let text = content.trim();
  // Tolerate accidental code fences.
  if (text.startsWith("```")) {
    text = text.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Salvage the outermost object if the model added stray prose.
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      parsed = JSON.parse(text.slice(start, end + 1));
    } else {
      throw new Error("Rich-PDF model did not return JSON");
    }
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Rich-PDF model returned non-object JSON");
  }
  return parsed as RichPdfData;
}

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

/**
 * Normalize a materials list so the DAM Material facet doesn't split on casing
 * or whitespace noise (canvas / Canvas / CANVAS / " canvas "). Uppercasing is
 * acronym-safe (MDF, DIY, GSM stay intact) and fully dedupes case variants.
 * Genuinely different values (CANVAS vs PLAIN CANVAS) are preserved. Exported
 * for reuse by the one-time backfill-cleanup path and tests.
 */
export function normalizeMaterialList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of v) {
    if (typeof raw !== "string") continue;
    const norm = raw.trim().replace(/\s+/g, " ").toUpperCase();
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  }
  return out;
}

/** Call-outs that are never the product's main body material. */
const NON_BODY_MATERIAL =
  /\b(HANGERS?|HOOKS?|SAWTOOTH|KEYHOLE|ROPES?|DOWELS?|EASEL|UPC|STICKERS?|LABELS?|PACKAG\w*|OPP|POLYBAG|HEADER ?CARD|BATTER(Y|IES)|MECHANISM|BACKING|BACKER|INSERT|GLASS COVERING|SCREWS?|NAILS?)\b/;

/**
 * Keep only main body materials in `materials` (feeds assets.product_material);
 * move frame/hanger/backing/packaging call-outs that slipped through into
 * `component_materials`. Exported for tests.
 */
export function splitMainMaterials(materials: unknown, components: unknown): { materials: string[]; component_materials: string[] } {
  const main: string[] = [];
  const real = (m: string) => /[A-Z0-9]/.test(m); // drop OCR bullets like "•"
  const other = normalizeMaterialList(components).filter(real);
  for (const m of normalizeMaterialList(materials).filter(real)) {
    if (NON_BODY_MATERIAL.test(m)) {
      if (!other.includes(m)) other.push(m);
    } else main.push(m);
  }
  return { materials: main, component_materials: other };
}

/** Normalize the materials arrays in-place on a parsed extraction object. */
function normalizeExtraction(data: RichPdfData): RichPdfData {
  const ps = (data as { production_specs?: unknown }).production_specs;
  if (ps && typeof ps === "object" && !Array.isArray(ps)) {
    const specs = ps as { materials?: unknown; component_materials?: unknown };
    Object.assign(specs, splitMainMaterials(specs.materials, specs.component_materials));
  }
  return data;
}

/**
 * Idempotency key stored in source_text_sha256: the prompt version is folded in
 * so a prompt change re-extracts every PDF once (the hash RPC does not return
 * prompt_version), while unchanged text under the same prompt is still skipped.
 */
export function richPdfSourceKey(text: string, promptVersion = RICH_PDF_PROMPT_VERSION): string {
  return sha256(`${promptVersion}\n${text}`);
}

function docKindFromFilename(filename: string): "tech_pack" | "licensing_sheet" {
  return /licens/i.test(filename) ? "licensing_sheet" : "tech_pack";
}

export interface RichPdfExtractionState {
  source_text_sha256: string | null;
  parse_error: string | null;
  extracted_at: string | null;
}

/** Successful hashes remain idempotent; provider failures retry after a cooldown. */
export function shouldExtractRichPdf(
  existing: RichPdfExtractionState | undefined,
  hash: string,
  now = Date.now(),
  retryAfterHours = 24,
): boolean {
  if (!existing || existing.source_text_sha256 !== hash) return true;
  if (existing.parse_error == null) return false;
  const extracted = Date.parse(existing.extracted_at ?? "");
  const hours = Number.isFinite(retryAfterHours) && retryAfterHours > 0 ? retryAfterHours : 24;
  return Number.isFinite(extracted) && now - extracted >= hours * 60 * 60 * 1000;
}

type SampleRow = {
  asset_id: string;
  filename: string | null;
  extracted_text: string | null;
  char_count: number | null;
};

/** One PDF sent to the model. Asset metadata is read when applying results. */
export interface RichPdfItem {
  asset_id: string;
  doc_kind: "tech_pack" | "licensing_sheet";
  hash: string;
}

/** The batch in flight, kept in admin_config so a worker restart resumes it. */
export interface PendingRichPdfBatch {
  batch_id: string;
  submitted_at: string;
  last_checked_at?: string;
  cursor_after: number;
  items: RichPdfItem[];
  direct_fallback?: true;
}

export const PENDING_BATCH_KEY = "RICH_PDF_PENDING_BATCH";
const BATCH_POLL_INTERVAL_MS = 20_000;
/** Owner rule: no automated hold longer than 30 minutes. */
export const BATCH_MAX_WAIT_MS = 30 * 60 * 1000;

export function richPdfUserMessage(docKind: string, filename: string, text: string): string {
  return `Document kind: ${docKind}\nFilename: ${filename}\n\nPDF TEXT:\n${text}\n\nReturn the json object.`;
}

/**
 * Supported providers for Rich PDF Extraction: Claude models (Anthropic direct)
 * and Direct Meta models (`meta-direct/*`). Anything else is refused loudly
 * rather than silently swapped. Blank means the default Claude Haiku 5.5.
 */
export function richPdfModelFromSetting(setting: string | null | undefined): string {
  const trimmed = (setting ?? "").trim();
  if (!trimmed) return RICH_PDF_MODEL;
  if (isMetaDirectModel(trimmed)) {
    if (!metaModelId(trimmed)) {
      throw new Error(`Rich PDF Extraction Meta Direct model "${setting}" is missing a model name.`);
    }
    return trimmed;
  }
  const bare = trimmed.replace(/^(?:anthropic-direct|anthropic)\//i, "").trim();
  if (!bare) return RICH_PDF_MODEL;
  if (/^claude-/i.test(bare)) return bare;
  // No silent substitution: an unsupported choice stops the job with a clear reason.
  throw new Error(`Rich PDF Extraction only runs Claude models (Anthropic direct) or Direct Meta models; "${setting}" is selected. Choose a supported model for Rich PDF Extraction.`);
}

export function richPdfRequestParams(user: string, model: string = RICH_PDF_MODEL): Anthropic.MessageCreateParamsNonStreaming {
  const bareModel = model.replace(/^(?:anthropic-direct|anthropic)\//i, "").trim() || RICH_PDF_MODEL;
  return {
    model: bareModel,
    max_tokens: 16000,
    system: buildRichPdfSystemPrompt(),
    messages: [{ role: "user", content: user }],
    output_config: { effort: RICH_PDF_EFFORT },
  } as Anthropic.MessageCreateParamsNonStreaming;
}

/** Text of a Claude reply; a refusal or a cut-off reply is a failure. */
export function messageText(m: Pick<Anthropic.Message, "stop_reason" | "content">): string {
  if (m.stop_reason === "refusal") throw new Error("model refused");
  if (m.stop_reason === "max_tokens") throw new Error("reply cut off at max_tokens");
  return m.content.filter((b) => b.type === "text").map((b) => (b as Anthropic.TextBlock).text).join("");
}

/** Whether a pending batch has waited past the 30-minute limit. */
export function batchOverdue(pending: Pick<PendingRichPdfBatch, "submitted_at">, now = Date.now()): boolean {
  const t = Date.parse(pending.submitted_at);
  return !Number.isFinite(t) || now - t >= BATCH_MAX_WAIT_MS;
}

export function batchCheckDue(pending: Pick<PendingRichPdfBatch, "submitted_at" | "last_checked_at">, now = Date.now()): boolean {
  const lastCheck = Date.parse(pending.last_checked_at ?? pending.submitted_at);
  return batchOverdue(pending, now) || !Number.isFinite(lastCheck) || now - lastCheck >= BATCH_POLL_INTERVAL_MS;
}

const anthropicClients = new Map<string, Anthropic>();
/** Messages client for one endpoint of the central route (ai-endpoint-route.ts). */
function anthropic(apiKey: string, endpoint: AnthropicEndpoint): Anthropic {
  const cacheKey = `${endpoint}:${apiKey}`;
  let client = anthropicClients.get(cacheKey);
  if (!client) {
    client = anthropicClientFor(endpoint, apiKey, { maxRetries: 4 });
    anthropicClients.set(cacheKey, client);
  }
  return client;
}

function anthropicBatchClient(apiKey: string): Anthropic {
  return new Anthropic({ apiKey, baseURL: "https://api.anthropic.com", maxRetries: 4 });
}

async function readerCredentials(model: string) {
  const { primary } = await getModelRoute(model);
  const provider = primary === "direct" ? "anthropic" : primary;
  const apiKey = primary === "openrouter" ? await getOpenRouterApiKey() : await anthropicKeyFor(primary);
  return { primary, provider, apiKey } as const;
}

async function readPending(): Promise<PendingRichPdfBatch | null> {
  const { data, error } = await db().from("admin_config").select("value").eq("key", PENDING_BATCH_KEY).maybeSingle();
  if (error) throw new Error(error.message);
  const v = data?.value as PendingRichPdfBatch | null | undefined;
  return v && typeof v.batch_id === "string" ? v : null;
}

/** admin_config.value is NOT NULL, so "no batch" is stored as {}. */
async function writePending(value: PendingRichPdfBatch | null): Promise<void> {
  const { error } = await db().from("admin_config").upsert({ key: PENDING_BATCH_KEY, value: value ?? {}, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) throw new Error(error.message);
}

type RichPdfAsset = { id: string; sku: string | null; style_group_id: string | null; is_deleted: boolean };
type RichPdfApplyItem = RichPdfItem & Pick<RichPdfAsset, "sku" | "style_group_id">;
const ASSET_LOOKUP_LIMIT = 150;
const DIRECT_RECOVERY_LIMIT = 6;

async function lookupActiveAssets(ids: readonly string[]): Promise<Map<string, RichPdfAsset>> {
  const client = db();
  const assets = new Map<string, RichPdfAsset>();
  // PostgREST encodes each UUID in the URL, so a full batch must be split.
  for (let i = 0; i < ids.length; i += ASSET_LOOKUP_LIMIT) {
    const { data, error } = await client.from("assets")
      .select("id, sku, style_group_id, is_deleted").in("id", ids.slice(i, i + ASSET_LOOKUP_LIMIT));
    if (error) throw new Error(error.message || "assets lookup failed");
    for (const asset of (data ?? []) as RichPdfAsset[]) {
      if (!asset.is_deleted) assets.set(asset.id, asset);
    }
  }
  return assets;
}

async function lookupApplyItems(items: RichPdfItem[]): Promise<Map<string, RichPdfApplyItem>> {
  const activeAssets = await lookupActiveAssets(items.map((item) => item.asset_id));
  const byId = new Map<string, RichPdfApplyItem>();
  for (const item of items) {
    const asset = activeAssets.get(item.asset_id);
    if (asset) byId.set(item.asset_id, { ...item, sku: asset.sku, style_group_id: asset.style_group_id });
  }
  return byId;
}

/** Save one model answer (or failure) and note the style group to roll up. */
async function saveResult(item: RichPdfApplyItem, outcome: { text: string } | { error: string }, groups: Set<string>, model: string = RICH_PDF_MODEL): Promise<boolean> {
  const client = db();
  let data: RichPdfData = {};
  let parseError: string | null = null;
  if ("text" in outcome) {
    try { data = normalizeExtraction(parseRichPdfData(outcome.text)); } catch (e) { parseError = (e as Error).message; }
  } else parseError = outcome.error;
  const { error } = await client.rpc("upsert_pdf_rich_extraction", {
    p_asset_id: item.asset_id,
    p_style_group_id: item.style_group_id,
    p_sku: item.sku,
    p_doc_kind: item.doc_kind,
    p_data: parseError ? {} : data,
    p_source_text_sha256: item.hash,
    p_model: model,
    p_prompt_version: RICH_PDF_PROMPT_VERSION,
    p_schema_version: RICH_PDF_SCHEMA_VERSION,
    p_parse_error: parseError ? parseError.slice(0, 500) : null,
  });
  if (error) throw new Error(`upsert_pdf_rich_extraction failed for ${item.asset_id}: ${error.message}`);
  if (!parseError && item.style_group_id) groups.add(item.style_group_id);
  return !parseError;
}

async function rollUp(groups: Set<string>, concurrency = 6): Promise<void> {
  const client = db();
  const ids = [...groups];
  for (let i = 0; i < ids.length; i += concurrency) {
    await Promise.all(ids.slice(i, i + concurrency).map(async (gid) => {
      const { error: rollupErr } = await client.rpc("refresh_style_group_rich_metadata", { p_style_group_id: gid });
      if (rollupErr) logger.warn(`refresh_style_group_rich_metadata failed for ${gid}: ${rollupErr.message}`);
      const { error: searchErr } = await client.rpc("refresh_dam_search_style_group_document", { p_style_group_id: gid });
      if (searchErr) logger.warn(`refresh_dam_search_style_group_document failed for ${gid}: ${searchErr.message}`);
    }));
  }
}

/** Fallback for a batch past 30 minutes: read the unfinished items directly. */
async function readDirect(credentials: { primary: RouteEndpoint; apiKey: string }, items: RichPdfApplyItem[], groups: Set<string>, model: string = RICH_PDF_MODEL): Promise<{ ok: number; failed: number }> {
  const client = db();
  const { data: rows, error } = await client.from("pdf_text_samples").select("asset_id, filename, extracted_text").in("asset_id", items.map((i) => i.asset_id));
  if (error) throw new Error(error.message);
  const textById = new Map((rows ?? []).map((r) => [r.asset_id as string, r as { filename: string | null; extracted_text: string | null }]));
  const results = await Promise.allSettled(items.map(async (item) => {
    const row = textById.get(item.asset_id);
    let outcome: { text: string } | { error: string };
    if (!row?.extracted_text) outcome = { error: "PDF text no longer available" };
    else {
      try {
        // Central route: Anthropic direct first, Straitly when the direct credit runs out.
        const user = richPdfUserMessage(item.doc_kind, row.filename ?? "", row.extracted_text);
        const params = richPdfRequestParams(user, model);
        const text = await runOnRoute(model, async (endpoint) => {
          if (endpoint === "openrouter") {
            const result = await explicitOpenRouterCompletion({
              model: `anthropic/${model}`, max_tokens: params.max_tokens,
              messages: [{ role: "system", content: buildRichPdfSystemPrompt() }, { role: "user", content: user }],
            }, 60_000, endpoint === credentials.primary ? credentials.apiKey : undefined);
            if (!result.content?.trim()) throw new Error("empty PDF reading");
            return result.content;
          }
          const key = endpoint === credentials.primary ? credentials.apiKey : await anthropicKeyFor(endpoint);
          if (!key) throw new Error(centralKeyErrorMessage(endpoint === "direct" ? "anthropic" : endpoint, "missing"));
          const nativeModel = endpoint === "direct" ? anthropicNativeModelId(params.model) : params.model;
          return messageText(await anthropic(key, endpoint).messages.create({ ...params, model: nativeModel }));
        });
        outcome = { text };
      } catch (e) { outcome = { error: (e as Error).message }; }
    }
    return saveResult(item, outcome, groups, model);
  }));
  let ok = 0, failed = 0;
  for (const result of results) {
    if (result.status === "rejected") throw result.reason;
    if (result.value) ok++; else failed++;
  }
  return { ok, failed };
}

/** Collect eligible PDFs whose text or prompt changed since their last reading. */
async function gatherWork(offset: number, target: number): Promise<{ items: RichPdfItem[]; texts: Map<string, { filename: string; text: string }>; scanned: number; scanOffset: number; exhausted: boolean; skipped: number }> {
  const client = db();
  const scanWindow = 1000;
  const maxScanWindows = 20;
  let scanOffset = offset, scanned = 0, exhausted = false, skipped = 0;
  const items: RichPdfItem[] = [];
  const texts = new Map<string, { filename: string; text: string }>();
  const retryAfterHours = Number(process.env.RICH_PDF_RETRY_AFTER_HOURS ?? 24);

  for (let w = 0; w < maxScanWindows && items.length < target; w++) {
    const { data: rows, error } = await client
      .from("pdf_text_samples")
      .select("asset_id, filename, extracted_text, char_count")
      .not("extracted_text", "is", null)
      .gte("char_count", 50)
      .order("asset_id", { ascending: true })
      .range(scanOffset, scanOffset + scanWindow - 1);
    if (error) throw new Error(error.message);
    const window = (rows ?? []) as SampleRow[];
    if (window.length === 0) { exhausted = true; break; }
    let consumed = window.length;

    const eligible = window.filter((r) => r.filename && r.extracted_text && isStyleGuideSourcePdf({ filename: r.filename, file_type: "pdf" }));
    if (eligible.length > 0) {
      const ids = eligible.map((r) => r.asset_id);
      const assetById = await lookupActiveAssets(ids);
      // dam.* is not exposed to PostgREST, so go through the public RPC wrapper (POST body, no URL limit).
      const { data: existing, error: exErr } = await client.rpc("get_pdf_rich_extraction_hashes", { p_asset_ids: ids });
      if (exErr) throw new Error(exErr.message || "rich extraction hash lookup failed");
      const existingByAsset = new Map(((existing ?? []) as Array<RichPdfExtractionState & { asset_id: string }>).map((r) => [r.asset_id, r]));
      const now = Date.now();
      for (const [index, r] of window.entries()) {
        if (!assetById.has(r.asset_id)) continue;
        const hash = richPdfSourceKey(r.extracted_text as string);
        if (!shouldExtractRichPdf(existingByAsset.get(r.asset_id), hash, now, retryAfterHours)) { skipped++; continue; }
        const docKind = docKindFromFilename(r.filename ?? "");
        items.push({ asset_id: r.asset_id, doc_kind: docKind, hash });
        texts.set(r.asset_id, { filename: r.filename ?? "", text: r.extracted_text as string });
        if (items.length >= target) {
          consumed = index + 1;
          break;
        }
      }
    }
    scanned += consumed;
    scanOffset += consumed;
    if (consumed === window.length && window.length < scanWindow) { exhausted = true; break; }
  }
  return { items, texts, scanned, scanOffset, exhausted, skipped };
}

const META_DIRECT_CONCURRENCY = 4;

async function loadRichPdfTaskModelFallback(): Promise<string | null> {
  const { data } = await db().from("admin_config").select("value").eq("key", "AI_TASK_MODELS").maybeSingle();
  const value = data?.value as Record<string, unknown> | null | undefined;
  const unwrapped = value && typeof value === "object" && "value" in value && typeof value.value === "object"
    ? (value.value as Record<string, unknown>)
    : value;
  const raw = unwrapped?.rich_pdf_extraction;
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

async function readMetaDirect(
  metaKey: string,
  items: RichPdfApplyItem[],
  texts: Map<string, { filename: string; text: string }>,
  groups: Set<string>,
  model: string,
): Promise<{ ok: number; failed: number; terminalError?: string }> {
  let ok = 0;
  let failed = 0;
  let terminalError: string | undefined;
  for (let i = 0; i < items.length && !terminalError; i += META_DIRECT_CONCURRENCY) {
    const chunk = items.slice(i, i + META_DIRECT_CONCURRENCY);
    const settled = await Promise.allSettled(chunk.map(async (item) => {
      const textEntry = texts.get(item.asset_id);
      if (!textEntry?.text) {
        return saveResult(item, { error: "PDF text no longer available" }, groups, model);
      }
      let outcome: { text: string } | { error: string };
      try {
        const res = await metaChatCompletion(metaKey, {
          model,
          messages: [
            { role: "system", content: buildRichPdfSystemPrompt() },
            { role: "user", content: richPdfUserMessage(item.doc_kind, textEntry.filename, textEntry.text) },
          ],
          response_format: { type: "json_object" },
          max_tokens: 8000,
        }, 120_000);
        const content = res.content;
        if (!content?.trim()) throw new Error("Meta Model API returned an empty reply");
        outcome = { text: content };
      } catch (e) {
        if (isTerminalMetaModelApiError(e)) throw e;
        outcome = { error: e instanceof Error ? e.message : String(e) };
      }
      return saveResult(item, outcome, groups, model);
    }));
    for (const r of settled) {
      if (r.status === "rejected") {
        const reason = r.reason;
        if (isTerminalMetaModelApiError(reason)) {
          terminalError = reason instanceof Error ? reason.message : String(reason);
          failed++;
        } else {
          throw reason;
        }
      } else if (r.value) ok++;
      else failed++;
    }
  }
  return { ok, failed, ...(terminalError ? { terminalError } : {}) };
}

/**
 * One tick. With an Anthropic batch in flight: check once (yielding the worker if unfinished),
 * apply results when it has ended, or switch to direct reads past 30 minutes.
 * Otherwise gather the next PDFs and submit via Anthropic batch or run directly on Meta Direct.
 */
export async function handleRichPdfExtract(opState: OpState): Promise<BatchResult> {
  const [sharedAnthropicKey, sharedFeature] = await Promise.all([
    getSharedPopdamKey("anthropic"),
    getSharedPopdamFeature("rich_pdf_extraction").catch(() => null),
  ]);
  const configuredSetting = sharedFeature?.primary_model?.trim()
    ? sharedFeature.primary_model
    : await loadRichPdfTaskModelFallback();
  const activeModel = richPdfModelFromSetting(configuredSetting);
  const directMeta = isMetaDirectModel(activeModel);
  // Model Pool enforcement: the model this reader actually calls must be ticked.
  await requirePooledModel(directMeta ? activeModel : `anthropic-direct/${activeModel}`);
  // Central-only: the POP Admin Portal sealed store is the sole source of this key.
  const anthropicKey = sharedAnthropicKey ?? "";
  const offset = typeof opState.cursor === "number" ? opState.cursor : 0;
  const groups = new Set<string>();

  try {
    const pending = await readPending();
    if (pending) {
      if (!anthropicKey && !pending.direct_fallback) {
        return { ok: false, done: false, error: centralKeyErrorMessage("anthropic", await getCentralKeyStatus("anthropic")) };
      }
      if (pending.direct_fallback) {
        const currentItems = await lookupApplyItems(pending.items.slice(0, DIRECT_RECOVERY_LIMIT));
        const fallbackModel = /^claude-/i.test(activeModel) ? activeModel : RICH_PDF_MODEL;
        const credentials = await readerCredentials(fallbackModel);
        if (!credentials.apiKey) return { ok: false, done: false, error: centralKeyErrorMessage(credentials.provider, await getCentralKeyStatus(credentials.provider)) };
        const { ok: processed, failed } = currentItems.size > 0
          ? await readDirect(credentials, [...currentItems.values()], groups, fallbackModel)
          : { ok: 0, failed: 0 };
        await rollUp(groups);
        const remaining = pending.items.slice(DIRECT_RECOVERY_LIMIT);
        await writePending(remaining.length > 0 ? { ...pending, items: remaining } : null);
        return {
          ok: true, done: false, processed, failed, groups_rolled_up: groups.size,
          batch_id: pending.batch_id, batch_waiting: remaining.length,
          nextOffset: remaining.length > 0 ? offset : pending.cursor_after,
          yield_tick: true,
        };
      }
      const waiting: BatchResult = {
        ok: true,
        done: false,
        processed: 0,
        batch_id: pending.batch_id,
        batch_waiting: pending.items.length,
        nextOffset: offset,
        yield_tick: true,
      };
      if (!batchCheckDue(pending)) return waiting;

      const client = anthropicBatchClient(anthropicKey);
      const batch = await client.messages.batches.retrieve(pending.batch_id);
      if (batch.processing_status !== "ended") {
        if (!batchOverdue(pending)) {
          await writePending({ ...pending, last_checked_at: new Date().toISOString() });
          return waiting;
        }
        // Past 30 minutes: stop waiting. Cancel, then read whatever the batch did not finish.
        logger.warn(`rich-pdf batch ${pending.batch_id} unfinished after 30 min; cancelling and reading directly`);
        await client.messages.batches.cancel(pending.batch_id).catch((e) => logger.warn(`cancel failed: ${(e as Error).message}`));
      }
      const byId = await lookupApplyItems(pending.items);
      const done = new Set<string>();
      const batchModel = /^claude-/i.test(activeModel) ? activeModel : RICH_PDF_MODEL;
      let processed = 0, failed = 0;
      if (batch.processing_status === "ended" || batch.results_url) {
        for await (const res of await client.messages.batches.results(pending.batch_id)) {
          const item = byId.get(res.custom_id);
          if (!item) continue;
          if (res.result.type === "succeeded") {
            let outcome: { text: string } | { error: string };
            try { outcome = { text: messageText(res.result.message) }; } catch (e) { outcome = { error: (e as Error).message }; }
            if (await saveResult(item, outcome, groups, batchModel)) processed++; else failed++;
            done.add(item.asset_id);
          } else if (res.result.type === "errored" && res.result.error.error?.type === "invalid_request_error") {
            await saveResult(item, { error: `batch request rejected: ${res.result.error.error.message ?? "invalid request"}` }, groups, batchModel);
            failed++; done.add(item.asset_id);
          }
          // errored (server), canceled, expired: left for the direct fallback below.
        }
      }
      await rollUp(groups);
      const remaining = pending.items.filter((item) => byId.has(item.asset_id) && !done.has(item.asset_id));
      if (remaining.length > 0) {
        // Save the fallback queue before yielding. Later ticks never reapply the provider's results.
        await writePending({ ...pending, items: remaining, direct_fallback: true });
        return {
          ok: true, done: false, processed, failed, groups_rolled_up: groups.size,
          batch_id: pending.batch_id, batch_waiting: remaining.length, nextOffset: offset, yield_tick: true,
        };
      }
      await writePending(null);
      return { ok: true, done: false, processed, failed, groups_rolled_up: groups.size, batch_id: pending.batch_id, nextOffset: pending.cursor_after };
    }

    if (directMeta) {
      const metaKey = await getMetaApiKey();
      if (!metaKey) {
        return { ok: false, done: false, error: centralKeyErrorMessage("meta", await getCentralKeyStatus("meta")) };
      }
      const metaTargetRaw = Number(process.env.RICH_PDF_META_BATCH_SIZE ?? 20);
      const metaTarget = Number.isFinite(metaTargetRaw) && metaTargetRaw > 0 ? metaTargetRaw : 20;
      const work = await gatherWork(offset, metaTarget);
      if (work.items.length === 0) {
        return { ok: true, done: work.exhausted, processed: 0, skipped: work.skipped, scanned: work.scanned, nextOffset: work.scanOffset };
      }
      const byId = await lookupApplyItems(work.items);
      const activeItems = work.items.map((item) => byId.get(item.asset_id)).filter((item): item is RichPdfApplyItem => Boolean(item));
      const { ok: processed, failed, terminalError } = activeItems.length > 0
        ? await readMetaDirect(metaKey, activeItems, work.texts, groups, activeModel)
        : { ok: 0, failed: 0 };
      await rollUp(groups);
      if (terminalError) {
        return { ok: false, done: false, processed, failed, groups_rolled_up: groups.size, error: terminalError.slice(0, 300) };
      }
      return {
        ok: true, done: work.exhausted, processed, failed,
        skipped: work.skipped, scanned: work.scanned, groups_rolled_up: groups.size,
        nextOffset: work.scanOffset,
      };
    }

    const { primary } = await getModelRoute(activeModel);
    if (isStraitlyForcedModel(activeModel) || primary !== "direct") {
      const credentials = await readerCredentials(activeModel);
      if (!credentials.apiKey) {
        return { ok: false, done: false, error: centralKeyErrorMessage(credentials.provider, await getCentralKeyStatus(credentials.provider)) };
      }
      const sliceRaw = Number(process.env.RICH_PDF_STRAITLY_BATCH_SIZE ?? 20);
      const work = await gatherWork(offset, Number.isFinite(sliceRaw) && sliceRaw > 0 ? sliceRaw : 20);
      if (work.items.length === 0) {
        return { ok: true, done: work.exhausted, processed: 0, skipped: work.skipped, scanned: work.scanned, nextOffset: work.scanOffset };
      }
      const byId = await lookupApplyItems(work.items);
      const activeItems = work.items.map((item) => byId.get(item.asset_id)).filter((item): item is RichPdfApplyItem => Boolean(item));
      const { ok: processed, failed } = activeItems.length > 0 ? await readDirect(credentials, activeItems, groups, activeModel) : { ok: 0, failed: 0 };
      await rollUp(groups);
      return {
        ok: true, done: work.exhausted, processed, failed,
        skipped: work.skipped, scanned: work.scanned, groups_rolled_up: groups.size, nextOffset: work.scanOffset,
      };
    }

    if (!anthropicKey) {
      return { ok: false, done: false, error: centralKeyErrorMessage("anthropic", await getCentralKeyStatus("anthropic")) };
    }
    const batchTarget = Number(process.env.RICH_PDF_BATCH_SIZE ?? 1000);
    const work = await gatherWork(offset, Number.isFinite(batchTarget) && batchTarget > 0 ? batchTarget : 1000);
    if (work.items.length === 0) {
      return { ok: true, done: work.exhausted, processed: 0, skipped: work.skipped, scanned: work.scanned, nextOffset: work.scanOffset };
    }
    const client = anthropicBatchClient(anthropicKey);
    const batch = await client.messages.batches.create({
      requests: work.items.map((item) => {
        const t = work.texts.get(item.asset_id)!;
        return { custom_id: item.asset_id, params: richPdfRequestParams(richPdfUserMessage(item.doc_kind, t.filename, t.text), anthropicNativeModelId(activeModel)) };
      }),
    });
    await writePending({ batch_id: batch.id, submitted_at: new Date().toISOString(), cursor_after: work.scanOffset, items: work.items });
    logger.info(`rich-pdf batch ${batch.id} submitted with ${work.items.length} PDFs`);
    return { ok: true, done: false, processed: 0, submitted: work.items.length, batch_waiting: work.items.length, skipped: work.skipped, scanned: work.scanned, batch_id: batch.id, nextOffset: offset, yield_tick: true };
  } catch (err) {
    return { ok: false, done: false, error: (err as Error).message };
  }
}
