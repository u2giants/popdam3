import { changedFields } from "../../../../supabase/functions/_shared/changed-fields.js";
import { parallelTagRun, parallelModel } from "./ai-tag-parallel.js";
import { applyMaxTokensCap, batchRepairProvider, getProviderRegistryDirective, mergeProviderWithRegistry, PROVIDER_REGISTRY_UNAVAILABLE } from "../provider-registry.js";
import { buildStructuredOutputRequest, buildJsonRepairRequest, failedEndpoints, type OutputAttempt } from "../structured-output.js";
/**
 * AI Tagging handler — persistent worker version.
 *
 * All AI calls go through OpenRouter (OpenAI-compatible API) so the model
 * is selectable from the admin panel without code changes.
 *
 * The live model is read from admin_config.AI_TASK_MODELS.vision_tagging
 * (production primary: "qwen/qwen3-vl-32b-instruct", fallback:
 * "minimax/minimax-m3"). DEFAULT_VISION_MODEL below is only a hardcoded
 * last-resort used if that config row is missing — it is NOT the configured
 * default.
 */

import { handleMetaTagResponse } from "./meta-tag-response-state.js";
import { isStraitlyForcedModel } from "../straitly-route.js";
import { isMetaDirectModel } from "../meta-model-api.js";
import { isColabDirectModel, markColabConsumerActive, runColabConsumerPage } from "../colab-vision-api.js";
import { db } from "../supabase.js";
import { config } from "../config.js";
import { logger } from "../logger.js";
import {
  buildProviderPin,
  centralRouteKey,
  OpenRouterError,
  type ChatCompletionRequest,
} from "../openrouter.js";
import {
  assertProviderSubmissionLeaseBudget,
  parseProviderBatchResult,
  prepareProviderBatch,
  providerBatchPageLimit,
  submitPreparedProviderBatch,
  batchJobIdentity,
  getBatchProviderApiKey,
  submittedIdentity,
  type DurableBatchProvider,
  type PreparedProviderBatch,
  type ProviderBatchResultItem,
  providerBatchTerminalReason,
} from "../batch-provider.js";
import { PreSubmissionError } from "../batch-submission-error.js";
import { BatchSchemaValidationError, RepairNotAuthorizedError, RepairUnavailableError, safeRepairReason, structuredBatchResult } from "../batch-result-repair.js";
import { ApplyWriteError, clearRequestJob, MAX_APPLY_WRITE_ATTEMPTS } from "./ai-tagging-batch-state.js";
import type { BatchResult, OpState } from "../types.js";
import { AiTagCursorError, decodeAiTagCursor, encodeAiTagCursor } from "../ai-tag-cursor.js";
import { getAiRetryPageSize } from "../operation-retry.js";
import { buildStructuredOutputPlan, getRuntimeModelCapabilities, type StructuredOutputMethod } from "../model-capabilities.js";
import { withDependencyTimeout } from "../bounded-dependency.js";
import {
  buildImageTaggingMessages,
  buildBatchImageTaggingMessages,
  buildImageTaggingPrompt,
  clearPromptCache,
  validateCharacterReferences,
  addNamedCharacters,
  resolveLicensingNames,
  AssetTagApplyError,
  CharacterReferenceValidationError,
  CharacterCatalogDependencyError,
  callTagAssetModel,
  isRetryableTagTransportError,
  fetchImageData,
  getAiTaggingApiKey,
  isStyleGuideSourcePdf,
  loadSheetFacts,
  parseJsonObject,
  TAG_ASSET_SCHEMA,
  TAG_ASSET_TOOL,
  validateTagAssetData,
  normalizeTagAssetData,
} from "./ai-tagging-shared.js";
import { GROUP_SHOT_CHARACTER_ID, customerMatchForms, finishTagResult, isKnownDesigner, isManagerNotTechnicalDesigner } from "./tag-finish.js";
import { indexBatchResults, nextBatchAction, pollBoundProviderBatch, transientPollDelayMs } from "./ai-tagging-batch-state.js";
import { CentralAiKeyUnavailableError, getCentralKeyStatus, getSharedPopdamFeature } from "../shared-ai-config.js";
import { isDirectGeminiBatchModel } from "../gemini-batch.js";

const AI_TIMEOUT_MS = 60_000;
// Last-resort fallback only, used if admin_config.AI_TASK_MODELS is missing.
// Kept in sync with the live production primary (see getVisionModels()).
const DEFAULT_VISION_MODEL = "qwen/qwen3-vl-32b-instruct";
const SAME_MODEL_STRUCTURED_RETRY_COUNT = 1;
/** Items applied per dispatch before their outcomes are checkpointed on the job. */
export const APPLY_CHECKPOINT_ITEMS = 5;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

/** Convert raw AI/DB error strings into human-readable messages. */
function humanizeError(raw: string): string {
  // Alibaba Cloud / Qwen content inspection failures
  if (raw.includes("data_inspection_failed") || raw.includes("inappropriate content"))
    return "Image rejected by provider content filter (Alibaba/Qwen) — try a different model for this asset";
  if (raw.includes("Unable to download the media resource") || raw.includes("DataInspection") || raw.includes("data_inspection"))
    return "Provider could not process image during content inspection (Alibaba/Qwen) — try a different model";
  if (raw.includes("Failed to download multimodal content"))
    return "Provider failed to fetch image for multimodal processing — try a different model";
  // Raw HTML from a gateway error — strip it
  if (raw.trimStart().startsWith("<!") || raw.trimStart().startsWith("<html"))
    return "Supabase returned a gateway error (502/503) — transient, will retry";
  return raw;
}

// ── Read model assignment from admin_config ─────────────────────────────────

let cachedModels: { primary: string; fallback: string | null; providerPin: string | null } | null = null;
let cacheExpiresAt = 0;

// Owner ruling 2026-12-13: "gemini was never approved as an image tagging model.
// route it to Muse Ember 1.1". Batch routes that are down upstream go there too
// until they work again (z-ai GLM batch fails at Together, #1952).
export const VISION_ROUTE_TARGET = "meta-direct/muse-ember-1.1";
export const DOWN_BATCH_ROUTES: ReadonlySet<string> = new Set(["z-ai/glm-5.3-flash:batch"]);

export function isUnapprovedVisionModel(model: string): boolean {
  return /(^|\/)gemini|^google-direct\//i.test(model.trim());
}

function routeVisionModel(model: string): string {
  return isUnapprovedVisionModel(model) || DOWN_BATCH_ROUTES.has(model.trim()) ? VISION_ROUTE_TARGET : model;
}

/** Applies the image-tagging routing rules to configured models (#1952). */
export function routeVisionModels<T extends { primary: string; fallback: string | null }>(models: T): T {
  const primary = routeVisionModel(models.primary);
  const fallback = models.fallback && routeVisionModel(models.fallback);
  if (primary === models.primary && fallback === models.fallback) return models;
  logger.warn("ai-tag: configured image-tagging model is not allowed or its batch route is down; routing to Muse Ember 1.1", {
    configuredPrimary: models.primary, configuredFallback: models.fallback,
  });
  return { ...models, primary, fallback };
}

export async function getVisionModels(): Promise<{ primary: string; fallback: string | null; providerPin: string | null }> {
  if (cachedModels && Date.now() < cacheExpiresAt) return cachedModels;
  const sharedFeature = await getSharedPopdamFeature("vision_tagging").catch(() => null);
  if (sharedFeature?.primary_model) {
    cachedModels = {
      primary: sharedFeature.primary_model,
      fallback: sharedFeature.fallback_model || null,
      providerPin: sharedFeature.provider_pin || null,
    };
    cachedModels = routeVisionModels(cachedModels);
    cacheExpiresAt = Date.now() + 60_000;
    return cachedModels;
  }
  const client = db();
  const { data, error } = await withDependencyTimeout(
    "AI task model config read",
    client.from("admin_config").select("value").eq("key", "AI_TASK_MODELS").maybeSingle(),
  );
  if (error) {
    logger.warn("ai-tag: model config unavailable; using the last known/default model", { error: error.message });
    // Keep the last known model instead of silently switching to the default.
    if (cachedModels) { cacheExpiresAt = Date.now() + 60_000; return cachedModels; }
  }
  const models = data?.value as Record<string, string> | null;
  cachedModels = {
    primary: models?.vision_tagging || DEFAULT_VISION_MODEL,
    fallback: models?.vision_tagging_fallback || null,
    // Optional: pin routing to specific OpenRouter provider slug(s), comma-separated
    // (e.g. "anthropic" or "anthropic,amazon-bedrock"). When set, fallbacks are
    // disabled so a flaky endpoint hard-fails instead of silently rerouting.
    providerPin: models?.vision_tagging_provider || null,
  };
  cachedModels = routeVisionModels(cachedModels);
  cacheExpiresAt = Date.now() + 60_000; // cache 1 min
  return cachedModels;
}

/** Returns true if the error is specific to the model/provider (not a transient infra failure). */
export function isTooFewTagsError(msg: string): boolean {
  return /asset_tags must contain \d+-\d+ items/.test(msg);
}

/** Why the backup model may be tried for this file, or null when it may not. */
export function shouldUseBackupModel(primaryError: string, failedEndpointList: readonly string[]): "too_few_tags" | "two_endpoints_failed" | null {
  if (isTooFewTagsError(primaryError)) return "too_few_tags";
  return new Set(failedEndpointList).size >= 2 ? "two_endpoints_failed" : null;
}

export function isModelSpecificError(msg: string): boolean {
  return (
    msg.includes("data_inspection_failed") ||
    msg.includes("DataInspection") ||
    msg.includes("data_inspection") ||
    msg.includes("inappropriate content") ||
    msg.includes("Unable to download the media resource") ||
    msg.includes("Failed to download multimodal content") ||
    msg.includes("No endpoints found")
  );
}

/**
 * True only for a model-call error showing the primary model or its provider is
 * unavailable: rate limited, down, timed out or retired. Account faults (bad key,
 * no credit) are excluded, since the backup would fail the same way. Callers pass
 * only errors raised by the model call, never database or storage errors.
 */
export function isModelOutageError(msg: string): boolean {
  if (/^(?:OpenRouter|Straitly|OpenAI) (408|425|429|5\d\d):/.test(msg)) return true;
  if (/^Colab Vision API (404|408|425|429|5\d\d):/.test(msg)) return true;
  if (/not available in the OpenRouter account catalog/.test(msg)) return true;
  if (/^(?:OpenRouter|Straitly|OpenAI) 40[0-4]:/.test(msg) && /not a valid model|no endpoints|model.*(not found|does not exist)/i.test(msg)) return true;
  return /aborted|timed? ?out|fetch failed|econnreset|econnrefused|enotfound|socket hang up|network/i.test(msg);
}

export function isRetryableStructuredOutputError(msg: string): boolean {
  const lower = msg.toLowerCase();
  if (
    lower.includes("data_inspection_failed") ||
    lower.includes("datainspection") ||
    lower.includes("inappropriate content")
  ) {
    return false;
  }

  return (
    (lower.includes("structured output failed") || lower.includes("structured tag output failed")) &&
    (
      lower.includes("no endpoints found") ||
      lower.includes("tool use") ||
      lower.includes("tool_call") ||
      lower.includes("no parsable json") ||
      lower.includes("malformed tool call json") ||
      /\b(?:openrouter|straitly|openai) 404/.test(lower) ||
      lower.includes("invalid structured tag data")
    )
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isVisualAnalysisUnavailableError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.message.startsWith("Asset has no thumbnail:") ||
    /Thumbnail fetch HTTP (403|404)\b/.test(error.message);
}

// ── Single-asset tagging via OpenRouter ──────────────────────────────────────

type TagOutcome = { outcome: "tagged" | "skipped" | "failed" | "visual_analysis_unavailable"; error?: string; fileSourcesFailed?: boolean };

type BatchAsset = {
  id: string;
  filename: string | null;
  relative_path: string | null;
  file_type: string | null;
  tags: string[] | null;
  licensor_id: string | null;
  property_id: string | null;
  thumbnail_url: string | null;
  hires_url: string | null;
  status: string | null;
  ai_tagged_at: string | null;
  sku: string | null;
  division_code: string | null;
  style_group_id: string | null;
};

/**
 * Vision input for tagging (popdam3#1272): the agent's hi-res rendition when
 * present (longest edge up to 1500px), else the 800px thumbnail.
 */
export function taggingImageUrl(asset: { thumbnail_url: string | null; hires_url?: string | null }): string | null {
  return asset.hires_url || asset.thumbnail_url || null;
}

/** Fetch the hi-res rendition, falling back to the thumbnail if it is unreachable. */
async function fetchTaggingImage(
  asset: { thumbnail_url: string | null; hires_url?: string | null },
  assetId: string,
): Promise<{ base64: string; mimeType: string }> {
  if (asset.hires_url) {
    try {
      return await fetchImageData(asset.hires_url);
    } catch (e) {
      logger.warn("ai-tag: hi-res fetch failed, using thumbnail", { assetId, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return fetchImageData(asset.thumbnail_url!);
}

async function buildBatchAssetRequest(
  assetId: string,
  force: boolean,
  model: string,
  customId: string,
  provider: ChatCompletionRequest["provider"],
  method: Exclude<StructuredOutputMethod, "json_repair">,
  maxTokens = 4000,
) {
  const client = db();
  const { data: asset, error } = await client.from("assets")
    .select("id, filename, relative_path, file_type, tags, licensor_id, property_id, thumbnail_url, hires_url, status, ai_tagged_at, sku, division_code, style_group_id")
    .eq("id", assetId).maybeSingle();
  if (error) throw new Error(`Asset reload failed before submission: ${error.message}`);
  if (!asset) throw new AssetMissingError(assetId);
  const typed = asset as BatchAsset;
  if (!force && typed.status === "tagged" && typed.ai_tagged_at) return null;
  if (!typed.thumbnail_url) throw new Error(`Asset has no thumbnail: ${assetId}`);
  const prompt = await buildImageTaggingPrompt(typed);
  const messages = buildBatchImageTaggingMessages(
    prompt,
    taggingImageUrl(typed)!,
    "Analyze this design asset image and return structured tags matching the tag_asset schema.",
  );
  const request: ChatCompletionRequest = {
    model,
    messages,
    max_tokens: maxTokens,
    provider,
  };
  if (method === "json_schema") {
    request.response_format = { type: "json_schema", json_schema: { name: "tag_asset", strict: false, schema: TAG_ASSET_SCHEMA } };
  } else if (method === "json_object") {
    request.response_format = { type: "json_object" };
  } else {
    request.tools = [TAG_ASSET_TOOL];
    request.tool_choice = method === "tool_named"
      ? { type: "function", function: { name: "tag_asset" } }
      : method === "tool_required" ? "required" : "auto";
  }
  return {
    customId,
    request,
  };
}

let knownDesignerCache: { names: Set<string>; expires: number } | null = null;
async function knownDesignerFirstNames(client: ReturnType<typeof db>): Promise<Set<string>> {
  if (knownDesignerCache && Date.now() < knownDesignerCache.expires) return knownDesignerCache.names;
  const { data, error } = await client.from("known_designer_first_name").select("first_name");
  if (error || !data) return knownDesignerCache?.names ?? new Set();
  const names = new Set((data as Array<{ first_name: string }>).map(row => row.first_name.toLowerCase()));
  knownDesignerCache = { names, expires: Date.now() + 600_000 };
  return names;
}

let customerCache: { names: string[]; expires: number } | null = null;
async function customerNames(client: ReturnType<typeof db>): Promise<string[]> {
  if (customerCache && Date.now() < customerCache.expires) return customerCache.names;
  // Customer tags are optional: a failed read must never lose a paid result.
  try {
    const core = client.schema("core");
    const [customers, aliases] = await Promise.all([core.from("customer").select("name, display_name"), core.from("customer_alias").select("alias")]);
    const code = customers.error?.code ?? aliases.error?.code;
    if (code || !customers.data || !aliases.data) {
      logger.warn("ai-tag: customer names unavailable, keeping last known", { code });
      return customerCache?.names ?? [];
    }
    const names = customerMatchForms([
      ...(customers.data as Array<{ name: string | null; display_name: string | null }>).flatMap(row => [row.name, row.display_name]),
      ...(aliases.data as Array<{ alias: string | null }>).map(row => row.alias),
    ]);
    customerCache = { names, expires: Date.now() + 600_000 };
    return names;
  } catch (error) {
    logger.warn("ai-tag: customer names unavailable, keeping last known", { error: String(error) });
    return customerCache?.names ?? [];
  }
}

/** Character names and licensing state the post-model rules need. */
async function loadFinishContext(client: ReturnType<typeof db>, asset: { id: string; sku: string | null; style_group_id?: string | null; licensor_id?: string | null; property_id?: string | null }, characterIds: string[]) {
  const characterNames = new Map<string, string>();
  if (characterIds.length) {
    const { data, error } = await client.schema("core").from("character").select("id, name").in("id", characterIds);
    if (error) throw new CharacterCatalogDependencyError(error.code);
    for (const row of (data ?? []) as Array<{ id: string; name: string }>) characterNames.set(row.id.toLowerCase(), row.name);
  }
  let licensed = !!asset.licensor_id;
  if (asset.style_group_id) {
    const { data } = await client.from("style_groups").select("is_licensed").eq("id", asset.style_group_id).maybeSingle();
    if (typeof data?.is_licensed === "boolean") licensed = data.is_licensed;
  }
  const [sheet, customers, designerFirstNames] = await Promise.all([loadSheetFacts(client, asset), customerNames(client), knownDesignerFirstNames(client)]);
  let groupShotCharacterExists = false;
  if (characterIds.length > 3) {
    const { data, error } = await client.schema("core").from("character").select("id").eq("id", GROUP_SHOT_CHARACTER_ID).maybeSingle();
    if (error) throw new CharacterCatalogDependencyError(error.code);
    groupShotCharacterExists = !!data;
  }
  const { licensorName, propertyName } = await resolveLicensingNames(client, { licensor_id: asset.licensor_id ?? null, property_id: asset.property_id ?? null, style_group_id: asset.style_group_id ?? null });
  return { characterNames, licensed, sheet, customerNames: customers, designerFirstNames, groupShotCharacterExists, licensorName, propertyName };
}

const AI_ONLY_TEXT_FIELDS = new Set(["ai_description", "cover_description", "scene_description", "design_style"]);

export async function applyBatchTagResult(
  assetId: string,
  rawTagData: Record<string, unknown>,
  model: string,
  injectedClient?: ReturnType<typeof db>,
  characterCatalogIds?: string[],
): Promise<{ fileSourcesFailed: boolean }> {
  rawTagData = normalizeTagAssetData(rawTagData);
  validateTagAssetData(rawTagData, "batch");
  const client = injectedClient ?? db();
  const { data: asset, error: assetError } = await client.from("assets").select("id, filename, file_type, sku, style_group_id, licensor_id, property_id, designer_name, technical_designer_name, status, ai_model, ai_description, cover_description, scene_description, asset_type, content_type, art_source, design_style, design_ref, freelancer_name").eq("id", assetId).single();
  if (assetError || !asset) throw new AssetTagApplyError("asset_reload", assetError?.code);
  const validatedCharacterIds = await addNamedCharacters(client, asset, await validateCharacterReferences(rawTagData.character_ids, characterCatalogIds, client), rawTagData.character_names);
  const finished = finishTagResult({ tagData: rawTagData, characterIds: validatedCharacterIds, filename: asset.filename, ...await loadFinishContext(client, asset, validatedCharacterIds) });
  const { tagData, characterIds } = finished;
  // Cleanup can drop every tag. Never mark such a file tagged: untagged runs would skip it forever.
  if (!(tagData.asset_tags as unknown[]).length) throw new BatchSchemaValidationError("finished tag data", ["asset_tags must contain 4-18 items"]);
  // Tags and character links are written first; the asset is marked "tagged"
  // LAST. Style-guide sources (sku_files_used) are supplementary and are
  // written before metadata but are allowed to fail without blocking the
  // metadata save — see file_sources note below.
  try { await writeAssetAiTags(client, assetId, model, tagData); }
  catch (error) { throw new AssetTagApplyError("asset_tags", (error as { code?: string }).code); }
  // A re-tag replaces the asset's character links. Every link is machine-made
  // (no UI writes asset_characters), so stale ones from older prompts or the
  // retired group propagation must not survive a new result. asset_characters
  // holds shared core.character ids (#1301). The new links are saved BEFORE any
  // old one is deleted, so a failed save never leaves the asset without links (#1313).
  if (characterIds.length) {
    const rows = characterIds.map((character_id) => ({ asset_id: assetId, character_id }));
    const savedCharacters = await client.from("asset_characters").upsert(rows, { onConflict: "asset_id,character_id" });
    if (savedCharacters.error) throw new AssetTagApplyError("character_links", savedCharacters.error.code);
  }
  let staleLinks = client.from("asset_characters").delete().eq("asset_id", assetId);
  if (characterIds.length) staleLinks = staleLinks.not("character_id", "in", `(${characterIds.join(",")})`);
  const removedCharacters = await staleLinks;
  if (removedCharacters.error) throw new AssetTagApplyError("character_links", removedCharacters.error.code);
  // The interim asset_licensor_characters copy is cleared, never kept beside the canonical links.
  const removedInterim = await client.from("asset_licensor_characters").delete().eq("asset_id", assetId);
  if (removedInterim.error) throw new AssetTagApplyError("character_links", removedInterim.error.code);
  let fileSourcesFailed = false;
  if (asset && isStyleGuideSourcePdf(asset) && asset.sku && Array.isArray(tagData.files_used)) {
    const rows = tagData.files_used
      .filter((name) => typeof name === "string" && name.trim())
      .map((name) => ({ sku: asset.sku, file_name: String(name).trim(), source: "ai_tag" }));
    if (rows.length) {
      // Best-effort with one retry: trg_fn_resolve_sku_file_used scans
      // style_guide_files with a non-indexable normalize and can hit 57014.
      // file_sources is supplementary; a gap is counted, not fatal. The
      // metadata save below still runs so the asset is not left half-tagged.
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const savedFiles = await client.from("sku_files_used").upsert(rows, { onConflict: "sku,file_name", ignoreDuplicates: true });
          if (!savedFiles.error) { fileSourcesFailed = false; break; }
          fileSourcesFailed = true;
          logger.warn("ai-tag: file_sources save failed", { assetId, code: savedFiles.error.code, rows: rows.length, attempt });
        } catch (error) {
          fileSourcesFailed = true;
          logger.warn("ai-tag: file_sources save threw", { assetId, error: String(error).slice(0, 200), rows: rows.length, attempt });
        }
      }
    }
  }
  const updates: Record<string, unknown> = { status: "tagged", ai_tagged_at: new Date().toISOString(), ai_model: model };
  // The PDF rescan owns designers from sheet headings. The model may only fill a blank, with a known person.
  const knownDesigners = await knownDesignerFirstNames(client);
  for (const [key, current] of [["designer_name", asset.designer_name], ["technical_designer_name", asset.technical_designer_name]] as const) {
    const name = tagData[key];
    if (key === "technical_designer_name" && isManagerNotTechnicalDesigner(name)) continue;
    if (!current && isKnownDesigner(name, knownDesigners)) updates[key] = name;
  }
  for (const key of ["ai_description", "cover_description", "scene_description", "asset_type", "content_type", "art_source", "design_style", "design_ref", "freelancer_name"]) {
    if (tagData[key]) updates[key] = tagData[key];
    // AI-only text: an empty result must not leave an older run's value behind.
    else if (AI_ONLY_TEXT_FIELDS.has(key)) updates[key] = null;
  }
  // ai_tagged_at always records this result; every other field is sent only
  // when it changed, so unchanged indexed columns stay out of the UPDATE and
  // the write can be HOT (popcre/shared-db#5747).
  const { ai_tagged_at, ...resultFields } = updates;
  const { error } = await client.from("assets").update({ ...changedFields(asset as Record<string, unknown>, resultFields), ai_tagged_at }).eq("id", assetId);
  if (error) throw new AssetTagApplyError("asset_metadata", error.code);
  return { fileSourcesFailed };
}

export function assetTagsForRpc(tagData: Record<string, unknown>) {
  if (!Array.isArray(tagData.asset_tags)) return [];
  return (tagData.asset_tags as Array<Record<string, unknown>>).map((item) => ({
    tag: String(item.tag ?? "").trim().replace(/\s+/g, " ").toLowerCase(),
    category: item.category,
    status: "active",
    confidence: item.confidence,
    evidence: item.evidence,
  }));
}

export async function writeAssetAiTags(
  client: { rpc: (name: string, params: Record<string, unknown>) => PromiseLike<{ error: null | { message: string } }> },
  assetId: string,
  model: string,
  tagData: Record<string, unknown>,
) {
  const result = await retryStatementTimeout(() => client.rpc("replace_asset_ai_tag_result", {
    p_asset_id: assetId,
    p_source: "ai",
    p_model: model,
    p_tags: assetTagsForRpc(tagData),
  }));
  if (result.error) throw Object.assign(new Error(`Atomic AI tag write failed: ${result.error.message}`), { code: (result.error as { code?: string }).code });
}

/** The save is one atomic transaction, so a statement timeout left nothing behind; keep the paid AI result and retry. */
export async function retryStatementTimeout<T extends { error: unknown }>(
  save: () => PromiseLike<T>,
  delaysMs: number[] = [2_000, 5_000, 15_000],
): Promise<T> {
  let result = await save();
  for (const delayMs of delaysMs) {
    if ((result.error as { code?: string } | null)?.code !== "57014") break;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    result = await save();
  }
  return result;
}

export interface AiTagRpcClient {
  rpc: (
    name: string,
    params: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: null | { message: string; code?: string } }>;
}

interface AiTagHandlerDependencies {
  client?: AiTagRpcClient;
  tagAsset?: (assetId: string, force: boolean, parallelModel?: string, acceptedModels?: string[]) => Promise<TagOutcome>;
  parallelConfig?: unknown;
  batchSize?: number;
  concurrency?: number;
}

export function requireMetaAssetRow<T>(asset: T | null, error: { message: string; code?: string; details?: string } | null, assetId: string): T {
  if (!asset && (!error || error.code === "PGRST116" && /\b0 rows\b/i.test(error.details ?? error.message))) throw new AssetMissingError(assetId);
  if (error) throw new Error(`Meta asset reload failed: ${error.message}`);
  if (!asset) throw new AssetMissingError(assetId);
  return asset;
}

/** The asset row no longer exists (deleted between paging and preparation). */
export class AssetMissingError extends Error {
  constructor(assetId: string) {
    super(`Asset no longer exists: ${assetId}`);
    this.name = "AssetMissingError";
  }
}

/** Per-page counts for items that are dropped before submission. */
interface PageAccounting {
  skipped: number;
  failed: number;
  image_unusable: number;
  failure_samples: Array<Record<string, unknown>>;
  skip_samples: Array<Record<string, unknown>>;
}

const NO_ACCOUNTING: PageAccounting = { skipped: 0, failed: 0, image_unusable: 0, failure_samples: [], skip_samples: [] };

interface PreparedAssetBatchSubmission {
  batch: PreparedProviderBatch;
  submittedIds: string[];
  /** Items dropped while building this payload; recorded when it is submitted. */
  accounting: PageAccounting;
  /** prepared_at of the job this payload was built for (reuse guard). */
  preparedAt?: string;
}

/** Failure-sample category for items whose image cannot be analyzed. */
export const IMAGE_UNUSABLE_CATEGORY = "image_unusable";

type AssetPageItem = { asset_id: string; custom_id: string; filename?: string | null; relative_path?: string | null };

interface AssetPreparation {
  preparedBatch?: PreparedProviderBatch;
  included: string[];
  unusable: Array<{ custom_id: string; reason: string }>;
  alreadyTagged: string[];
  missing: string[];
}

/**
 * Build the provider requests for a page and filter out items whose image is
 * unusable, that are already tagged, or that no longer exist. Runs before any
 * external_job is created (and again, in memory, only when a claimed job lost
 * its in-process payload). Transient errors propagate.
 */
async function prepareAssetSubmissions(
  items: ReadonlyArray<AssetPageItem>,
  tagAll: boolean,
  model: string,
  provider: ChatCompletionRequest["provider"],
  outputMethod: Exclude<StructuredOutputMethod, "json_repair">,
  batchProvider: DurableBatchProvider,
  maxTokens = 4000,
): Promise<AssetPreparation> {
  const submissions = [];
  const unusable: Array<{ custom_id: string; reason: string }> = [];
  const alreadyTagged: string[] = [];
  const missing: string[] = [];
  for (const item of items) {
    try {
      const prepared = await buildBatchAssetRequest(item.asset_id, tagAll, model, item.custom_id, provider, outputMethod, maxTokens);
      if (prepared) submissions.push(prepared);
      else alreadyTagged.push(item.custom_id);
    } catch (error) {
      if (error instanceof AssetMissingError) {
        missing.push(item.custom_id);
        continue;
      }
      if (!isVisualAnalysisUnavailableError(error)) throw error;
      unusable.push({
        custom_id: item.custom_id,
        reason: (error as Error).message.startsWith("Asset has no thumbnail") ? "no thumbnail" : "thumbnail not found in storage",
      });
    }
  }
  // Direct Gemini drops items whose image it cannot use (download, type, size).
  const preparedBatch = submissions.length ? await prepareProviderBatch(batchProvider, submissions) : undefined;
  const excluded = new Set(preparedBatch && "excludedCustomIds" in preparedBatch ? preparedBatch.excludedCustomIds : []);
  for (const customId of excluded) unusable.push({ custom_id: customId, reason: "image rejected during provider preparation" });
  const included = submissions.map((submission) => submission.customId).filter((customId) => !excluded.has(customId));
  return { preparedBatch: included.length ? preparedBatch : undefined, included, unusable, alreadyTagged, missing };
}

/** Counts and samples for every item a preparation dropped. */
function assetPageAccounting(items: ReadonlyArray<AssetPageItem>, preparation: AssetPreparation): PageAccounting {
  const byCustomId = new Map(items.map((item) => [item.custom_id, item]));
  const at = new Date().toISOString();
  const sample = (customId: string) => {
    const item = byCustomId.get(customId);
    return { at, asset_id: item?.asset_id ?? "(unknown)", filename: item?.filename ?? "", relative_path: item?.relative_path ?? "" };
  };
  return {
    skipped: preparation.alreadyTagged.length + preparation.missing.length,
    failed: preparation.unusable.length,
    image_unusable: preparation.unusable.length,
    failure_samples: preparation.unusable.map((entry) => ({
      ...sample(entry.custom_id),
      error: `Image unusable for visual analysis: ${entry.reason}`,
      reason_category: IMAGE_UNUSABLE_CATEGORY,
    })),
    skip_samples: [
      ...preparation.alreadyTagged.map((customId) => ({ ...sample(customId), reason: "Already tagged" })),
      ...preparation.missing.map((customId) => ({ ...sample(customId), reason: "Asset no longer exists" })),
    ],
  };
}

async function handleDurableBatchTag(
  opState: OpState,
  tagAll: boolean,
  client: AiTagRpcClient,
  batchSize: number,
): Promise<BatchResult> {
  const models = await getVisionModels();
  const job = opState.external_job;
  // Keep the saved identity for submitted work and check current routing
  // restrictions before the first provider submission.
  const identity = batchJobIdentity(job, models);
  const { model, batchProvider, providerPin } = identity;
  if (job && !job.provider_batch_id && (job.phase === "prepared" || job.phase === "submitting")) {
    const error = batchProvider === "google-gemini" || routeVisionModel(model) !== model
      ? `Prepared image-tagging batch cannot submit with saved provider/model ${batchProvider}/${model}`
      : isStraitlyForcedModel(model) ? "Straitly does not support batch submissions for this model" : null;
    if (error) {
      if (job.lease_token && job.phase === "submitting") throw new PreSubmissionError(error, true);
      return { ok: false, done: false, error };
    }
  }
  const apiKey = await getBatchProviderApiKey(batchProvider);
  if (!apiKey) {
    const missing = batchProvider === "google-gemini" ? "No Google AI API key configured" : "No OpenRouter API key configured";
    // With a held receipt nothing was sent yet: fail through the governed
    // never-submitted reset instead of an ordinary error that would strand it.
    if (job?.lease_token && job.phase === "submitting" && !job.provider_batch_id) throw new PreSubmissionError(missing, true);
    return { ok: false, done: false, error: missing };
  }
  const canSubmit = !job || job.phase === "prepared" || (job.phase === "submitting" && !job.provider_batch_id);
  const registryDirective = batchProvider === "openrouter" && canSubmit
    ? await getProviderRegistryDirective(model, ["vision_tagging", "structured_vision_tagging"])
    : null;
  if (registryDirective && !registryDirective.loaded) {
    if (job?.phase === "submitting" && job.lease_token) throw new PreSubmissionError(PROVIDER_REGISTRY_UNAVAILABLE);
    return { ok: true, done: false, nextOffset: job?.page_cursor ?? opState.cursor ?? 0, state_transition: "yield_without_save" };
  }
  const provider = registryDirective
    ? mergeProviderWithRegistry(buildProviderPin(providerPin), registryDirective)
    : undefined;
  // The apply-phase JSON repair must keep the saved pin even after submission.
  const repairProvider = batchRepairProvider(batchProvider, provider, providerPin);
  const maxTokens = applyMaxTokensCap(4000, registryDirective?.requestTips);

  if (!job) {
    const capabilities = await getRuntimeModelCapabilities(apiKey, model);
    const outputMethod = buildStructuredOutputPlan(capabilities)
      .find((method): method is Exclude<StructuredOutputMethod, "json_repair"> => method !== "json_repair");
    if (!outputMethod) return { ok: false, done: false, error: `Model ${model} has no supported structured-output method` };
    const assetIds = Array.isArray(opState.params?.asset_ids) ? opState.params.asset_ids as string[] : null;
    let candidates: Array<{ id: string; filename?: string; relative_path?: string; primary_sort_tier?: number }>;
    let nextCursor: number | string = opState.cursor ?? 0;
    const pageLimit = providerBatchPageLimit(batchProvider, "asset");
    if (assetIds?.length) {
      const assetOffset = typeof opState.cursor === "number" ? opState.cursor : 0;
      candidates = assetIds.slice(assetOffset, assetOffset + pageLimit).map((id) => ({ id }));
      if (!candidates.length) return { ok: true, done: true, tagged: 0, skipped: 0, failed: 0, nextOffset: assetOffset };
      nextCursor = assetOffset + candidates.length;
    } else {
      const cursor = decodeAiTagCursor(opState.cursor);
      const groupIds = Array.isArray(opState.params?.group_ids) ? opState.params.group_ids as string[] : null;
      const response = await client.rpc("get_ai_tag_candidates", {
        p_mode: tagAll ? "all" : "untagged",
        p_limit: Math.min(batchSize, pageLimit),
        p_after_tier: cursor?.tier ?? null,
        p_after_id: cursor?.id ?? null,
        p_group_ids: groupIds?.length ? groupIds : null,
      });
      if (response.error) return { ok: false, done: false, error: response.error.message, error_stage: "candidate_fetch" };
      candidates = (response.data ?? []) as typeof candidates;
      if (!candidates.length) return { ok: true, done: true, tagged: 0, skipped: 0, failed: 0, nextOffset: opState.cursor ?? 0 };
      const last = candidates[candidates.length - 1];
      nextCursor = encodeAiTagCursor({ tier: last.primary_sort_tier!, id: last.id });
    }
    const draftItems = candidates.map((asset) => ({
      asset_id: asset.id,
      custom_id: `a:${asset.id}:${outputMethod}`,
      status: "prepared" as const,
      filename: asset.filename,
      relative_path: asset.relative_path,
    }));
    const operationDoneAfterPage = Boolean(assetIds?.length && typeof nextCursor === "number" && nextCursor >= assetIds.length);
    // Image preparation and usability filtering run BEFORE any external_job
    // exists: a prepared job is protected by the shared-db guarded writer and
    // can never be dropped, so a page with no usable image must never create one.
    const preparation = await prepareAssetSubmissions(draftItems, tagAll, model, provider, outputMethod, batchProvider, maxTokens);
    const pageCounts = { tagged: 0, ...assetPageAccounting(draftItems, preparation) };
    if (!preparation.included.length) {
      // Record the page as per-item failures and advance; no provider job.
      return {
        ok: true,
        done: operationDoneAfterPage,
        nextOffset: nextCursor,
        ...pageCounts,
        last_stage: "state_persist",
      };
    }
    const included = new Set(preparation.included);
    const preparedAt = new Date().toISOString();
    // The payload just built is handed to the submission claim in memory, so
    // the normal path never rebuilds (and never re-checks images) between
    // creating the protected job and submitting it.
    const payload: PreparedAssetBatchSubmission = {
      batch: preparation.preparedBatch!,
      submittedIds: preparation.included,
      accounting: NO_ACCOUNTING,
      preparedAt,
    };
    return {
      ok: true,
      done: false,
      nextOffset: opState.cursor ?? 0,
      ...pageCounts,
      transient_prepared_batch: payload,
      external_job: {
        version: 1,
        provider: batchProvider,
        phase: "prepared",
        model,
        provider_pin: providerPin,
        output_method: outputMethod,
        prepared_at: preparedAt,
        page_cursor: opState.cursor ?? 0,
        next_cursor: nextCursor,
        operation_done_after_clear: operationDoneAfterPage,
        items: draftItems.filter((item) => included.has(item.custom_id)),
      },
      last_stage: "state_persist",
    };
  }

  const action = nextBatchAction(job);
  if (action.type === "blocked") return { ok: false, done: false, error: action.reason, error_code: "contract_error" };
  // A pre-POST local failure after the receipt was minted leaves the receipt
  // with this worker but drops the in-process payload: rebuild it from the
  // durable item mapping and go back through the same-owner lease renewal.
  const reprepareHeldReceipt = action.type === "submit" && !opState.transient_prepared_batch;
  if (action.type === "claim" || reprepareHeldReceipt) {
    if (action.type === "claim" && job.phase !== "prepared") {
      return { ok: true, done: false, nextOffset: job.page_cursor ?? opState.cursor ?? 0, state_transition: "claim_submission" };
    }
    const cached = opState.transient_prepared_batch as PreparedAssetBatchSubmission | undefined;
    if (action.type === "claim" && cached && cached.preparedAt === job.prepared_at && cached.batch.provider === batchProvider) {
      return { ok: true, done: false, nextOffset: job.page_cursor ?? opState.cursor ?? 0, state_transition: "claim_submission", transient_prepared_batch: cached };
    }
    const outputMethod = job.output_method ?? "json_schema";
    const preparation = await prepareAssetSubmissions(job.items ?? [], tagAll, model, provider, outputMethod, batchProvider, maxTokens);
    const visualAnalysisUnavailable = preparation.unusable.length;
    const preparedBatch = preparation.preparedBatch;
    const includedSubmissions = preparation.included;
    if (!preparedBatch || !includedSubmissions.length) {
      if (reprepareHeldReceipt) throw new PreSubmissionError("Provider batch re-preparation produced no usable requests", true);
      // Usability is filtered before a job is created, so this is reached only
      // when every image of an ALREADY-protected prepared job became unusable
      // afterwards. The shared-db guarded writer never lets any caller drop a
      // "prepared" job (external_job_protected, shared-db migration
      // 20260824004025), so this clear cannot persist: the operation loop fails
      // the operation visibly (protected_external_job_clear_refused) instead of
      // re-running this page forever.
      return {
        ok: true,
        done: job.operation_done_after_clear === true,
        nextOffset: job.next_cursor ?? job.page_cursor ?? 0,
        clear_external_job: true,
        skipped: job.items?.length ?? 0,
        visual_analysis_unavailable: visualAnalysisUnavailable,
      };
    }
    const transientPreparedBatch: PreparedAssetBatchSubmission = {
      batch: preparedBatch,
      submittedIds: includedSubmissions,
      // Items dropped by this rebuild are recorded when the payload is submitted.
      accounting: assetPageAccounting(job.items ?? [], preparation),
      preparedAt: job.prepared_at,
    };
    return {
      ok: true,
      done: false,
      nextOffset: job.page_cursor ?? opState.cursor ?? 0,
      state_transition: "claim_submission",
      transient_prepared_batch: transientPreparedBatch,
    };
  }
  if (action.type === "wait") return { ok: true, done: false, nextOffset: job.page_cursor ?? opState.cursor ?? 0, state_transition: "yield_without_save", last_stage: "model_inference" };
  if (action.type === "clear") {
    return {
      ok: true,
      done: job.operation_done_after_clear === true,
      nextOffset: job.next_cursor ?? job.page_cursor ?? opState.cursor ?? 0,
      tagged: 0,
      skipped: 0,
      failed: 0,
      external_job: clearRequestJob(job, action.leaseToken),
      last_stage: "state_persist",
    };
  }

  if (action.type === "submit") {
    const preparedSubmission = opState.transient_prepared_batch as PreparedAssetBatchSubmission | undefined;
    if (!preparedSubmission || preparedSubmission.batch.provider !== batchProvider) throw new PreSubmissionError("Prepared provider batch is unavailable before submission");
    assertProviderSubmissionLeaseBudget(job.lease_expires_at);
    const created = await submitPreparedProviderBatch(apiKey, preparedSubmission.batch);
    const submittedIds = new Set(preparedSubmission.submittedIds);
    return {
      ok: true,
      done: false,
      nextOffset: job.page_cursor ?? opState.cursor ?? 0,
      external_job: {
        ...job,
        // Stamp the identity the batch was actually sent with, so polling and
        // applying never re-read it from Settings (legacy jobs lacked it).
        ...submittedIdentity(identity, apiKey),
        phase: "pending",
        provider_batch_id: created.id,
        submitted_at: new Date().toISOString(),
        lease_token: action.leaseToken,
        next_poll_at: new Date(Date.now() + 10_000).toISOString(),
        items: job.items?.filter((item) => submittedIds.has(item.custom_id)).map((item) => ({ ...item, status: "submitted" })),
      },
      ...(preparedSubmission.accounting ?? NO_ACCOUNTING),
      last_stage: "model_inference",
    };
  }

  const poll = await pollBoundProviderBatch(batchProvider, apiKey, job, action.batchId);
  if (poll.type === "credential_changed") {
    return { ok: false, done: false, error: poll.error, error_code: "credential_changed", external_job: poll.job };
  }
  if (poll.type === "deferred") {
    return {
      ok: true, done: false, nextOffset: job.page_cursor ?? opState.cursor ?? 0,
      external_job: poll.job,
      last_stage: "model_inference",
    };
  }
  const { record } = poll;
  if (record.status !== "completed") {
    // A failed/cancelled/expired provider batch will never produce results.
    // Record every unapplied item as a per-item failure and finish the job, so
    // the receipt-proven clear advances past it. (Failing the operation instead
    // would strand it: the database never lets a live pointer be dropped.)
    const reason = providerBatchTerminalReason(record);
    const at = new Date().toISOString();
    const pendingItems = (job.items ?? []).filter((item) => item.status !== "applied" && item.status !== "failed_terminal");
    return {
      ok: true, done: false, tagged: 0, skipped: 0, failed: pendingItems.length,
      failure_samples: pendingItems.map((item) => ({ at, asset_id: item.asset_id, filename: item.filename ?? "", relative_path: item.relative_path ?? "", error: reason, reason_category: "provider_batch_terminal" })),
      nextOffset: job.next_cursor ?? job.page_cursor ?? opState.cursor ?? 0,
      external_job: {
        ...job,
        phase: "completed",
        provider_status: record.status,
        lease_token: job.lease_token,
        items: (job.items ?? []).map((item) => item.status === "applied" || item.status === "failed_terminal" ? item : { ...item, status: "failed_terminal" as const, error: reason }),
        transient_poll_failures: undefined,
        next_poll_at: undefined,
        last_checked_at: at,
      },
      last_stage: "model_inference",
    };
  }

  if (action.type !== "apply") {
    return {
      ok: true,
      done: false,
      nextOffset: job.page_cursor ?? opState.cursor ?? 0,
      external_job: {
        ...job,
        phase: "applying",
        lease_token: job.lease_token,
        last_checked_at: new Date().toISOString(),
        next_poll_at: undefined,
      },
      last_stage: "state_persist",
    };
  }

  const expectedResultIds = (job.items ?? []).map((item) => item.custom_id);
  const providerResults = (record.results ?? []) as ProviderBatchResultItem[];
  // Results are matched only by their echoed custom_id, never by array
  // position (Gemini inline responses can arrive out of order); a result
  // without its ID fails closed.
  const results = indexBatchResults(expectedResultIds, providerResults);
  // Per-item checkpoints: each item's outcome is saved on the job, so a crash or
  // a paused repair resumes after the last saved item instead of re-applying
  // (and re-repairing) the whole batch. Counts are reported once per item.
  const items = (job.items ?? []).map((item) => ({ ...item }));
  let tagged = 0, failed = 0, processed = 0;
  const failureSamples: Array<Record<string, unknown>> = [];
  let writeFailures = typeof job.apply_write_failures === "number" ? job.apply_write_failures : 0;
  const checkpoint = (extra: Record<string, unknown> = {}) => ({
    ...job, items, phase: "applying" as const, lease_token: job.lease_token, apply_write_failures: writeFailures, last_checked_at: new Date().toISOString(), ...extra,
  });
  for (const item of items) {
    if (item.status === "applied" || item.status === "failed_terminal") continue;
    if (processed >= APPLY_CHECKPOINT_ITEMS) {
      return {
        ok: true, done: false, tagged, failed, skipped: 0, failure_samples: failureSamples,
        nextOffset: job.page_cursor ?? opState.cursor ?? 0,
        external_job: checkpoint(),
        last_stage: "tag_write",
      };
    }
    processed++;
    const raw = results.get(item.custom_id) as ProviderBatchResultItem | undefined;
    try {
      if (!raw) throw new Error("Provider batch result missing");
      const completion = await parseProviderBatchResult(batchProvider, apiKey, raw);
      // Malformed answers go through the shared JSON repair on the same model;
      // only unrepairable ones fall through to `failed` with their reason.
      const { value: tagData } = await structuredBatchResult({
        apiKey,
        model,
        result: completion,
        toolName: "tag_asset",
        schema: TAG_ASSET_SCHEMA as Record<string, unknown>,
        validate: (value) => { const repaired = normalizeTagAssetData(value); validateTagAssetData(repaired, "batch"); return repaired; },
        maxTokens: 4000,
        provider: repairProvider,
      });
      try {
        await applyBatchTagResult(item.asset_id, tagData, model);
      } catch (writeError) {
        // Tags that cleanup emptied are the model's answer, not a database fault.
        if (writeError instanceof BatchSchemaValidationError) throw writeError;
        throw new ApplyWriteError(writeError);
      }
      item.status = "applied";
      writeFailures = 0;
      tagged++;
    } catch (error) {
      if (error instanceof ApplyWriteError) {
        // Our own database write failed, not the model's answer. Retry the item
        // later (a bounded number of times) instead of consuming its result.
        writeFailures++;
        if (writeFailures < MAX_APPLY_WRITE_ATTEMPTS) {
          return {
            ok: true, done: false, tagged, failed, skipped: 0, failure_samples: failureSamples,
            nextOffset: job.page_cursor ?? opState.cursor ?? 0,
            external_job: checkpoint({
              apply_write_failures: writeFailures,
              next_poll_at: new Date(Date.now() + transientPollDelayMs(writeFailures - 1)).toISOString(),
            }),
            last_stage: "tag_write",
          };
        }
        writeFailures = 0;
      }
      if (error instanceof RepairNotAuthorizedError) {
        // Stop immediately; items already applied stay recorded, the rest stay
        // applicable after resume.
        return {
          ok: false,
          done: false,
          error: error.message,
          error_code: "repair_not_authorized",
          tagged, failed, failure_samples: failureSamples,
          external_job: checkpoint(),
        };
      }
      if (error instanceof RepairUnavailableError) {
        // Pause and retry the remaining saved results later; items already
        // applied in this pass are checkpointed and counted now.
        const failures = (job.transient_poll_failures ?? 0) + 1;
        return {
          ok: true,
          done: false,
          tagged, failed, skipped: 0, failure_samples: failureSamples,
          nextOffset: job.page_cursor ?? opState.cursor ?? 0,
          external_job: checkpoint({
            transient_poll_failures: failures,
            next_poll_at: new Date(Date.now() + transientPollDelayMs(failures - 1)).toISOString(),
          }),
          last_stage: "tag_write",
        };
      }
      const reason = safeRepairReason(error);
      item.status = "failed_terminal";
      item.error = reason;
      failed++;
      failureSamples.push({ at: new Date().toISOString(), asset_id: item.asset_id, filename: item.filename ?? "", relative_path: item.relative_path ?? "", error: reason });
    }
  }
  return {
    ok: true, done: false, tagged, failed, skipped: 0,
    failure_samples: failureSamples,
    nextOffset: job.next_cursor ?? job.page_cursor ?? opState.cursor ?? 0,
    external_job: { ...job, items, phase: "completed", lease_token: job.lease_token, transient_poll_failures: undefined, next_poll_at: undefined, last_checked_at: new Date().toISOString() },
    last_stage: "tag_write",
  };
}

async function tagSingleAsset(assetId: string, force: boolean, parallelModel?: string, acceptedModels?: string[]): Promise<TagOutcome> {
  const client = db();

  // Fetch asset
  const { data: asset, error: fetchErr } = await client
    .from("assets")
    .select("id, filename, relative_path, file_type, tags, licensor_id, property_id, thumbnail_url, hires_url, status, ai_tagged_at, ai_description, ai_model, sku, division_code, style_group_id")
    .eq("id", assetId)
    .single();

  if (fetchErr || !asset) {
    logger.warn("ai-tag: asset not found", { assetId });
    return { outcome: "failed", error: `Asset not found: ${fetchErr?.message ?? "no data"}` };
  }

  // Parallel mode never retags a saved complete asset, even on a retried page, unless the exact run sets force.
  if (parallelModel && asset.ai_tagged_at && asset.ai_description?.trim() && asset.ai_model && acceptedModels?.includes(asset.ai_model)) {
    const savedTags = await client.from("asset_tags").select("id").eq("asset_id", assetId).eq("source", "ai").eq("status", "active").eq("model", asset.ai_model).limit(1);
    if (savedTags.error) return { outcome: "failed", error: "Saved tag verification failed" };
    if (savedTags.data?.length) return { outcome: "skipped" };
  }
  // Skip if already tagged (unless force)
  if (asset.status === "tagged" && asset.ai_tagged_at && !force) {
    return { outcome: "skipped" };
  }

  const thumbnailUrl = asset.thumbnail_url;
  if (!thumbnailUrl) {
    logger.warn("ai-tag: no thumbnail_url", { assetId });
    return { outcome: "visual_analysis_unavailable", error: "No thumbnail URL" };
  }

  let characterCatalogIds: string[] | undefined;
  const systemPrompt = await buildImageTaggingPrompt(asset, parallelModel ? {
    requireCharacterReadSuccess: true, onCharacterCatalog: ids => { characterCatalogIds = ids; },
  } : undefined);
  let image: { base64: string; mimeType: string };
  try {
    image = await fetchTaggingImage(asset, assetId);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    logger.warn("ai-tag: thumbnail fetch error", { assetId, error: msg });
    if (msg.includes("Thumbnail fetch HTTP 403") || msg.includes("Thumbnail fetch HTTP 404")) {
      const status = msg.match(/HTTP (\d+)/)?.[1] ?? "unknown";
      await client.from("assets").update({ thumbnail_error: `Thumbnail not found in storage (HTTP ${status})` }).eq("id", assetId);
      return { outcome: "visual_analysis_unavailable", error: `Thumbnail unavailable (HTTP ${status})` };
    }
    return { outcome: "failed", error: `Thumbnail fetch error: ${msg.slice(0, 200)}` };
  }

  // Get model from admin_config (cached for 1 min)
  // A parallel run uses its routed assignment and shares the saved backup.
  const configuredVision = await getVisionModels();
  const selected = parallelModel
    ? { primary: parallelModel, fallback: configuredVision.fallback === parallelModel ? null : configuredVision.fallback, providerPin: null }
    : configuredVision;
  const { primary: primaryModel, fallback: fallbackModel, providerPin } = selected;
  const providerOverride = buildProviderPin(providerPin);

  type AttemptResult = TagOutcome & { _rawMsg?: string; _failedEndpoints?: string[] };
  const describeTagApplyFailure = (model: string, error: unknown): string => {
    const stage = error instanceof AssetTagApplyError ? error.stage
      : error instanceof CharacterReferenceValidationError ? "character_reference"
      : error instanceof CharacterCatalogDependencyError ? "character_catalog"
      : "validation";

    if (parallelModel) {
      const code = error instanceof AssetTagApplyError || error instanceof CharacterCatalogDependencyError
        ? error.code
        : "unknown";
      logger.warn("ai-tag: parallel save failed", { assetId, model, stage, code });
      return error instanceof AssetTagApplyError
        ? `Parallel tagging save failed at ${error.stage} (${error.code})`
        : "Parallel tagging result validation failed";
    }

    const message = error instanceof Error ? error.message : String(error);
    logger.error("ai-tag: save failed", { assetId, model, stage, error: message.slice(0, 300) });
    return `Tagging save failed at ${stage}: ${humanizeError(message).slice(0, 300)}`;
  };

  const attemptTag = async (model: string): Promise<AttemptResult> => {
    // Chat resolves a centrally routed key itself. Keep it out of OpenRouter catalog requests.
    const routed = await centralRouteKey(model, providerOverride);
    const apiKey = routed ? "" : await getAiTaggingApiKey(model);
    if (!(routed ? routed.apiKey : apiKey)) {
      if (isColabDirectModel(model)) {
        return { outcome: "failed", error: "No AI API key configured (set COLAB_VISION_CONFIG in Settings)" };
      }
      const provider = routed ? routed.provider
        : isMetaDirectModel(model) ? "meta" : isDirectGeminiBatchModel(model) ? "google" : "openrouter";
      return { outcome: "failed", error: new CentralAiKeyUnavailableError(provider, await getCentralKeyStatus(provider)).message };
    }
    const endpointsFailed = new Set<string>();
    for (let sameModelRetry = 0; sameModelRetry <= SAME_MODEL_STRUCTURED_RETRY_COUNT; sameModelRetry++) {
      // Call through the provider selected by the model ID.
      try {
        const messages = buildImageTaggingMessages(
          systemPrompt,
          image,
          "Analyze this design asset image and return structured tags matching the tag_asset schema.",
        );
        const { tagData, outputMode, providerInfo, retryCount, attempts } = await callTagAssetModel(apiKey, model, messages, AI_TIMEOUT_MS, 4000, providerOverride, parallelModel ? characterCatalogIds : undefined);
        logger.info("ai-tag: received structured tags", { assetId, model, outputMode, providerInfo, retryCount, sameModelRetry });
        if (attempts.length > 1) logger.warn("ai-tag: model needed structured-output fallback", { assetId, model, attempts });

        // Shared save path: tags and character links are written first and the
        // asset is marked "tagged" LAST, so a failed tag write never leaves an
        // asset flagged tagged with no tags (which ai-tag-untagged would skip
        // forever). Character ids are validated against the catalog.
        try {
          const applied = await applyBatchTagResult(assetId, tagData, model, client, characterCatalogIds);
          return { outcome: "tagged", fileSourcesFailed: applied.fileSourcesFailed };
        } catch (error) {
          return {
            outcome: "failed", error: describeTagApplyFailure(model, error),
            // Keeps the "too few tags" reason for the backup-model decision below.
            ...(error instanceof BatchSchemaValidationError && { _rawMsg: error.message }),
          };
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        for (const endpoint of failedEndpoints((e as { attempts?: OutputAttempt[] })?.attempts)) endpointsFailed.add(endpoint);
        if (sameModelRetry < SAME_MODEL_STRUCTURED_RETRY_COUNT && (isRetryableStructuredOutputError(msg) || ((isMetaDirectModel(model) || isColabDirectModel(model)) && isRetryableTagTransportError(e)))) {
          logger.warn("ai-tag: structured output/routing error, retrying same model", {
            assetId,
            model,
            sameModelRetry: sameModelRetry + 1,
            error: msg.slice(0, 300),
          });
          await sleep(1500 * (sameModelRetry + 1));
          continue;
        }
        logger.warn("ai-tag: AI call error", { assetId, model, error: msg });
        return { outcome: "failed", error: `AI call error: ${humanizeError(msg).slice(0, 300)}`, _rawMsg: msg, _failedEndpoints: [...endpointsFailed] };
      }
    }

    return { outcome: "failed", error: "AI call error: same-model structured output retry exhausted" };
  };

  const primaryResult = await attemptTag(primaryModel);
  if (primaryResult.outcome === "tagged") return primaryResult;

  const rawMsg = primaryResult._rawMsg ?? primaryResult.error ?? "";
  // Owner rulings: the backup model is used when the primary answered with too
  // few tags (2026-11-26), or when the primary failed on two DIFFERENT
  // endpoints for this file (2026-11-27). One endpoint failing twice, or any
  // failure that is not an endpoint failure, never moves to the backup model.
  const failedOn = primaryResult._failedEndpoints ?? [];
  const reason = shouldUseBackupModel(rawMsg, failedOn);
  if (fallbackModel && fallbackModel !== primaryModel && !fallbackModel.trim().endsWith(":batch") && reason) {
    logger.info(reason === "too_few_tags" ? "ai-tag: primary model returned too few tags — trying backup model" : "ai-tag: primary model failed on two endpoints — trying backup model", { assetId, primaryModel, fallbackModel, failedEndpoints: failedOn, error: rawMsg.slice(0, 200) });
    const fallbackResult = await attemptTag(fallbackModel);
    if (fallbackResult.outcome === "tagged") return fallbackResult;
    // Both failed — return the primary error (more informative) with a note
    const fallbackErr = fallbackResult.error ?? "fallback also failed";
    return { outcome: "failed", error: `${primaryResult.error} (fallback ${fallbackModel}: ${fallbackErr})`.slice(0, 400) };
  }

  return primaryResult;
}

// ── Batch handler (called from operation-loop) ───────────────────────────────

const PARALLEL_PAGE_MULTIPLIER = 4;

/** Runs fn over items with at most `limit` in flight; a worker takes the next
 * item as soon as it finishes, so one slow item never idles the others.
 * Results keep input order, in Promise.allSettled shape. */
/**
 * #1598 follow-up: when the OpenRouter/DeepSeek provider rules cannot be read,
 * every picture on a live page fails for the same short database blip. Instead
 * of recording those as failures, the page is paused (non-ok, transient "503"
 * error) without moving the cursor, so the operation loop auto-resumes and the
 * whole page is retried. Pictures already tagged on that page are skipped on
 * retry in untagged-only runs; tag-all/force runs re-tag them (acceptable).
 */
export const PROVIDER_RULES_PAUSE_ERROR = `503: ${PROVIDER_REGISTRY_UNAVAILABLE} — pausing live tagging; this page will be retried`;

export function isProviderRulesUnavailable(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return msg.includes(PROVIDER_REGISTRY_UNAVAILABLE);
}

export function pageHitProviderRulesOutage(results: PromiseSettledResult<{ outcome: string; error?: string }>[]): boolean {
  return results.some((r) => r.status === "fulfilled"
    ? r.value.outcome === "failed" && isProviderRulesUnavailable(r.value.error)
    : isProviderRulesUnavailable(r.reason));
}

export async function settledPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      try { results[index] = { status: "fulfilled", value: await fn(items[index]) }; }
      catch (reason) { results[index] = { status: "rejected", reason }; }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return results;
}

export async function handleBulkAiTag(
  opState: OpState,
  tagAll: boolean,
  dependencies: AiTagHandlerDependencies = {},
  requireAssetIds = false,
  requireParallel = false,
): Promise<BatchResult> {
  const colabConsumerId = `bulk-ai-tag:${opState.run_id ?? "default"}`;
  return runColabConsumerPage(colabConsumerId, "bulk_ai_tag_completed", () =>
    handleBulkAiTagPage(colabConsumerId, opState, tagAll, dependencies, requireAssetIds, requireParallel));
}

async function handleBulkAiTagPage(
  colabConsumerId: string,
  opState: OpState,
  tagAll: boolean,
  dependencies: AiTagHandlerDependencies,
  requireAssetIds: boolean,
  requireParallel: boolean,
): Promise<BatchResult> {
  if (!opState.cursor && !opState.external_job) clearPromptCache();
  const client = (dependencies.client ?? db()) as AiTagRpcClient;
  const configuredBatchSize = dependencies.batchSize ?? config.aiBatchSize;
  let BATCH_SIZE = Math.max(10, Math.min(configuredBatchSize, opState.retry_page_size ?? configuredBatchSize));
  let CONCURRENCY = dependencies.concurrency ?? config.aiBatchConcurrency;
  const tagAsset = dependencies.tagAsset ?? tagSingleAsset;

  const configuredModels = await getVisionModels();
  let parallel = null;
  if (!opState.external_job) {
    let setting = dependencies.parallelConfig;
    if (!dependencies.tagAsset && setting === undefined && requireParallel) {
      const result = await withDependencyTimeout("Parallel tagging config read", db().from("admin_config").select("value").eq("key", "AI_TAG_PARALLEL_RUN").maybeSingle());
      if (result.error) return { ok: false, done: false, error: "Parallel tagging config unavailable" };
      setting = result.data?.value;
    }
    try { parallel = parallelTagRun(setting, opState.run_id, opState.params?.asset_ids); }
    catch (error) { return { ok: false, done: false, error: String(error), error_stage: "candidate_fetch" }; }
    if (parallel) {
      parallel.models = parallel.models.map(routeVisionModel);
      CONCURRENCY = parallel.concurrency;
    }
    // Validation allows untagged_only only for discovery runs. Override the caller's
    // tagAll so get_ai_tag_candidates uses "untagged" for these runs.
    if (parallel?.untagged_only) tagAll = false;
    // A page holds several pool-widths so slow files overlap fast ones
    // instead of stalling the whole page; each page is still checkpointed.
    if (parallel?.discover) BATCH_SIZE = parallel.concurrency * PARALLEL_PAGE_MULTIPLIER;
  }
  if (requireParallel && !parallel) return {ok: false, done: false, error: "Parallel operation requires its exact-run model configuration and no provider receipt"};
  if (opState.external_job?.provider === "meta-responses" || (!opState.external_job && isMetaDirectModel(configuredModels.primary) && !parallel && !dependencies.tagAsset)) {
    const model = opState.external_job?.model ?? configuredModels.primary;
    const ids = Array.isArray(opState.params?.asset_ids) ? opState.params.asset_ids as string[] : null;
    if (requireAssetIds && !ids?.length) return { ok: false, done: true, error: "Single-asset tag operation has no asset ID" };
    return handleMetaTagResponse(opState, {
      model, apiKey: await getAiTaggingApiKey(model), unavailable: isVisualAnalysisUnavailableError, missing: error => error instanceof AssetMissingError, validate: async (value, binding) => { const repaired = normalizeTagAssetData(value); validateTagAssetData(repaired, "structured"); await validateCharacterReferences(repaired.character_ids, binding); return repaired; },
      apply: async (id, value, model, binding) => {
        const applied = await applyBatchTagResult(id, value, model, undefined, binding);
        if (applied.fileSourcesFailed) logger.warn("ai-tag: file_sources gap on Meta-tagged asset", { assetId: id });
      },
      candidate: async () => {
        if (ids?.length) {
          const offset = opState.cursor ?? 0;
          if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0 || offset > ids.length) throw new AiTagCursorError("invalid_cursor", "Invalid explicit Meta tagging cursor");
          return offset === ids.length ? null : { asset_id: ids[offset], next_cursor: offset + 1, done: offset + 1 === ids.length };
        }
        const cursor = decodeAiTagCursor(opState.cursor);
        const groups = Array.isArray(opState.params?.group_ids) ? opState.params.group_ids : null;
        const result = await client.rpc("get_ai_tag_candidates", { p_mode: tagAll ? "all" : "untagged", p_limit: 1,
          p_after_tier: cursor?.tier ?? null, p_after_id: cursor?.id ?? null, p_group_ids: groups?.length ? groups : null });
        if (result.error) throw new Error("Meta candidate query failed");
        const row = (result.data as Array<{ id: string; primary_sort_tier: number }> | null)?.[0];
        return row ? { asset_id: row.id, next_cursor: encodeAiTagCursor({ tier: row.primary_sort_tier, id: row.id }), done: false } : null;
      },
      prepare: async (id, method, repairError, outputTokenLimit) => {
        const { data: loadedAsset, error } = await db().from("assets").select("id, filename, relative_path, file_type, tags, licensor_id, property_id, thumbnail_url, hires_url, status, ai_tagged_at, sku, division_code, style_group_id").eq("id", id).maybeSingle();
        const asset = requireMetaAssetRow(loadedAsset, error, id);
        if (!tagAll && asset.status === "tagged" && asset.ai_tagged_at) return null;
        if (!asset.thumbnail_url) throw new Error(`Asset has no thumbnail: ${id}`);
        const image = await fetchTaggingImage(asset, id);
        let characterCatalogIds: string[] = [];
        const prompt = await buildImageTaggingPrompt(asset, { requireCharacterReadSuccess: true, onCharacterCatalog: ids => { characterCatalogIds = ids; } });
        const messages = buildImageTaggingMessages(prompt, image, "Analyze this design asset image and return structured tags matching the tag_asset schema.");
        const options = { model, messages, maxTokens: 4000, schemaName: "tag_asset", schema: TAG_ASSET_SCHEMA };
        const request = method === "json_repair" ? buildJsonRepairRequest({ ...options, apiKey: "", repairSource: repairError ?? "Previous structured output failed validation" }) : buildStructuredOutputRequest(options, method);
        if (repairError && method !== "json_repair") request.messages = [...request.messages, { role: "user", content: `Correct the previous response: ${repairError}` }];
        if (outputTokenLimit !== undefined) request.meta_max_output_tokens = outputTokenLimit;
        return { request, characterCatalogIds };
      },
    });
  }
  if (opState.external_job || (!parallel && configuredModels.primary.trim().endsWith(":batch") && !isStraitlyForcedModel(configuredModels.primary))) {
    return handleDurableBatchTag(opState, tagAll, client, BATCH_SIZE);
  }

  const rawCursor = opState.cursor;
  const groupIds = Array.isArray(opState.params?.group_ids) ? opState.params.group_ids as string[] : null;
  const assetIds = Array.isArray(opState.params?.asset_ids) ? opState.params.asset_ids as string[] : null;
  const usesColab = isColabDirectModel(configuredModels.primary)
    || Boolean(configuredModels.fallback && isColabDirectModel(configuredModels.fallback))
    || Boolean(parallel?.models.some(isColabDirectModel));
  if (usesColab) markColabConsumerActive(colabConsumerId);

  if (requireAssetIds && !parallel?.discover && (!assetIds || assetIds.length === 0)) {
    return { ok: false, done: true, error: "Single-asset tag operation has no asset ID" };
  }

  // Explicit IDs use the same bounded checkpoints as discovered candidates.
  if (assetIds && assetIds.length > 0) {
    const assetOffset = rawCursor ?? 0;
    if (typeof assetOffset !== "number" || !Number.isSafeInteger(assetOffset) || assetOffset < 0 || assetOffset > assetIds.length) {
      return { ok: false, done: false, error: "Explicit asset IDs require a numeric cursor within the target list", error_stage: "candidate_fetch" };
    }
    if (parallel?.max_cursor !== undefined && assetOffset >= parallel.max_cursor) return {ok: true, done: false, nextOffset: assetOffset, state_transition: "yield_without_save"};
    const end = assetOffset + (parallel ? parallel.concurrency : Math.min(BATCH_SIZE, 50));
    const page = assetIds.slice(assetOffset, parallel?.max_cursor === undefined ? end : Math.min(end, parallel.max_cursor));
    let tagged = 0, skipped = 0, failed = 0, visualAnalysisUnavailable = 0, fileSourcesFailed = 0;
    const failureSamples: Array<{ at: string; asset_id: string; filename: string; relative_path: string; error: string }> = [];

    {
      const acceptedModels = parallel && !parallel.force
        ? [...parallel.models, ...(configuredModels.fallback ? [configuredModels.fallback] : []), "meta-direct/muse-spark-1.3-contributor"]
        : undefined;
      const results = await settledPool(page, CONCURRENCY, async (id) => {
          const result = await tagAsset(id, tagAll, parallel ? parallelModel(parallel, id) : undefined, acceptedModels);
          return { ...result, asset_id: id };
        });
      if (pageHitProviderRulesOutage(results)) {
        logger.warn("ai-tag: provider rules unavailable; pausing page for retry", { offset: assetOffset, page: page.length });
        return { ok: false, done: false, error: PROVIDER_RULES_PAUSE_ERROR, error_stage: "tag_write" };
      }
      for (const r of results) {
        if (r.status === "fulfilled") {
          if (r.value.outcome === "tagged") {
            tagged++;
            if (r.value.fileSourcesFailed) {
              fileSourcesFailed++;
              logger.warn("ai-tag: file_sources gap on tagged asset", { assetId: r.value.asset_id });
            }
          }
          else if (r.value.outcome === "skipped") skipped++;
          else if (r.value.outcome === "visual_analysis_unavailable") visualAnalysisUnavailable++;
          else { failed++; failureSamples.push({ at: new Date().toISOString(), asset_id: r.value.asset_id, filename: "", relative_path: "", error: r.value.error ?? "AI call failed" }); }
        } else {
          failed++;
          failureSamples.push({ at: new Date().toISOString(), asset_id: "(unknown)", filename: "", relative_path: "", error: String(r.reason).slice(0, 500) });
        }
      }
    }
    if (fileSourcesFailed > 0) logger.warn("ai-tag: file_sources failed for tagged assets; metadata saved", { fileSourcesFailed, page: page.length });

    const nextOffset = assetOffset + page.length;
    const done = nextOffset >= assetIds.length;
    return { ok: true, done, tagged, skipped, failed, visual_analysis_unavailable: visualAnalysisUnavailable, file_sources_failed: fileSourcesFailed, failure_samples: failureSamples, skip_samples: [], nextOffset, last_stage: "tag_write" };
  }

  let cursor;
  try {
    cursor = decodeAiTagCursor(rawCursor);
  } catch (error) {
    const cursorError = error instanceof AiTagCursorError ? error : null;
    return {
      ok: false,
      done: false,
      error: cursorError?.message ?? "Invalid AI tagging cursor",
      error_code: cursorError?.code ?? "invalid_cursor",
      error_stage: "candidate_fetch",
      last_stage_started_at: new Date().toISOString(),
    };
  }

  const stageStartedAt = new Date().toISOString();
  const fetchStarted = Date.now();
  const pageParams = {
    p_mode: tagAll ? "all" : "untagged",
    p_limit: BATCH_SIZE,
    p_after_tier: cursor?.tier ?? null,
    p_after_id: cursor?.id ?? null,
    p_group_ids: groupIds && groupIds.length > 0 ? groupIds : null,
  };
  let page = await client.rpc("get_ai_tag_candidates", pageParams);
  const catchUpPass = !page.error && Array.isArray(page.data) && page.data.length === 0
    && cursor !== null && parallel?.discover && parallel.untagged_only
    && Number(opState.progress?.tagged ?? 0) > 0 && !opState.progress?.catch_up_started;
  if (catchUpPass) {
    page = await client.rpc("get_ai_tag_candidates", { ...pageParams, p_after_tier: null, p_after_id: null });
  }
  const { data, error: fetchErr } = page;
  const fetchElapsedMs = Date.now() - fetchStarted;

  if (fetchErr) {
    const isStatementTimeout = fetchErr.code === "57014" || fetchErr.message.toLowerCase().includes("statement timeout");
    logger.error("ai-tag: candidate fetch failed", {
      stage: "candidate_fetch",
      elapsed_ms: fetchElapsedMs,
      page_size: BATCH_SIZE,
      cursor_version: cursor ? "ai1" : "start",
      postgres_code: fetchErr.code,
      error: fetchErr.message,
    });
    return {
      ok: false,
      done: false,
      error: fetchErr.message,
      error_code: isStatementTimeout ? "statement_timeout" : fetchErr.code,
      postgres_code: fetchErr.code,
      error_stage: "candidate_fetch",
      last_stage_started_at: stageStartedAt,
      elapsed_ms: fetchElapsedMs,
      retry_page_size: isStatementTimeout
        ? getAiRetryPageSize(configuredBatchSize, opState.auto_resume_attempts ?? 0)
        : BATCH_SIZE,
    };
  }

  type Candidate = {
    id: string;
    thumbnail_url: string;
    filename: string;
    relative_path: string;
    style_group_id: string | null;
    primary_sort_tier: number;
  };
  const assets = (data ?? []) as Candidate[];

  logger.info("ai-tag: candidate page fetched", {
    stage: "candidate_fetch",
    elapsed_ms: fetchElapsedMs,
    rows: assets.length,
    page_size: BATCH_SIZE,
    cursor_version: cursor ? "ai1" : "start",
  });

  if (!assets || assets.length === 0) {
    return {
      ok: true,
      done: true,
      tagged: 0,
      skipped: 0,
      failed: 0,
      failure_samples: [],
      skip_samples: [],
      nextOffset: rawCursor ?? 0,
      last_stage: "candidate_fetch",
      last_stage_started_at: stageStartedAt,
      elapsed_ms: fetchElapsedMs,
    };
  }

  let tagged = 0;
  let skipped = 0;
  let failed = 0;
  let visualAnalysisUnavailable = 0;
  const failureSamples: Array<{ at: string; asset_id: string; filename: string; relative_path: string; error: string }> = [];
  const skipSamples: Array<{ at: string; asset_id: string; filename: string; relative_path: string; reason: string }> = [];

  // Process in parallel chunks of CONCURRENCY
  {
    const results = await settledPool(assets, CONCURRENCY, async (asset) => {
        const result = parallel
          ? await tagAsset(asset.id as string, tagAll, parallelModel(parallel, asset.id as string), parallel.force ? undefined : [...parallel.models, ...(configuredModels.fallback ? [configuredModels.fallback] : [])])
          : await tagAsset(asset.id as string, tagAll);
        return { ...result, asset };
      });

    if (pageHitProviderRulesOutage(results)) {
      logger.warn("ai-tag: provider rules unavailable; pausing page for retry", { page: assets.length });
      return { ok: false, done: false, error: PROVIDER_RULES_PAUSE_ERROR, error_stage: "tag_write", last_stage_started_at: stageStartedAt, elapsed_ms: fetchElapsedMs };
    }

    for (const r of results) {
      if (r.status === "fulfilled") {
        const { outcome, error: tagError, asset } = r.value;
        if (outcome === "tagged") {
          tagged++;
        } else if (outcome === "skipped") {
          skipped++;
          skipSamples.push({
            at: new Date().toISOString(),
            asset_id: asset.id as string,
            filename: (asset.filename as string) || "(unknown)",
            relative_path: (asset.relative_path as string) || "(unknown)",
            reason: "Already tagged",
          });
        } else if (outcome === "visual_analysis_unavailable") {
          visualAnalysisUnavailable++;
          skipSamples.push({
            at: new Date().toISOString(),
            asset_id: asset.id as string,
            filename: (asset.filename as string) || "(unknown)",
            relative_path: (asset.relative_path as string) || "(unknown)",
            reason: "Visual analysis unavailable: no usable thumbnail",
          });
        } else {
          failed++;
          failureSamples.push({
            at: new Date().toISOString(),
            asset_id: asset.id as string,
            filename: (asset.filename as string) || "(unknown)",
            relative_path: (asset.relative_path as string) || "(unknown)",
            error: tagError ?? "AI call failed",
          });
        }
      } else {
        failed++;
        failureSamples.push({
          at: new Date().toISOString(),
          asset_id: "(unknown)",
          filename: "(unknown)",
          relative_path: "(unknown)",
          error: (r.reason instanceof Error ? r.reason.message : String(r.reason || "Unknown error")).slice(0, 500),
        });
      }
    }
  }

  const finalCandidate = assets[assets.length - 1];
  const nextCursor = encodeAiTagCursor({
    tier: finalCandidate.primary_sort_tier,
    id: finalCandidate.id,
  });

  return {
    ok: true,
    // Confirm completion with an empty page so concurrent inserts cannot make a
    // short page terminate the run early.
    done: false,
    tagged,
    skipped,
    failed,
    visual_analysis_unavailable: visualAnalysisUnavailable,
    failure_samples: failureSamples.slice(-200),
    skip_samples: skipSamples.slice(-200),
    nextOffset: nextCursor,
    ...(catchUpPass ? { catch_up_started: true } : {}),
    last_stage: "tag_write",
    last_stage_started_at: stageStartedAt,
    elapsed_ms: fetchElapsedMs,
  };
}
