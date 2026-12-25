import type { SupabaseClient } from "@supabase/supabase-js";
import { CentralAiKeyUnavailableError } from "../shared-ai-config.js";
import { isMetaDirectModel, isTerminalMetaModelApiError, MetaModelApiError, metaChatCompletion } from "../meta-model-api.js";
import {
  colabChatCompletion,
  ColabVisionApiError,
  getColabVisionApiKey,
  getColabVisionConfig,
  COLAB_DIRECT_PREFIX,
  colabModelId,
  isTerminalColabVisionApiError,
} from "../colab-vision-api.js";
import { db } from "../supabase.js";
import { logger } from "../logger.js";
import { rowOrThrow } from "../db-result.js";
import { getOpenRouterApiKey } from "../openrouter-key.js";
import { getGoogleAiApiKey } from "../google-ai-key.js";
import { metaTaggingKey } from "../meta-refusal.js";
import { isZaiModel, zaiCodingAcquireKey, zaiCodingBusyAwareCompletion, zaiCodingOnly, zaiCodingOnlyCompletion } from "../zai-coding.js";
import { isDirectGeminiBatchModel } from "../gemini-batch.js";
import { imageContent, isContentFilterError, publicImageContent, tool, OpenRouterError, type ChatCompletionRequest, type ChatMessage, type OpenRouterProviderInfo } from "../openrouter.js";
import { getRuntimeModelCapabilities } from "../model-capabilities.js";
import { isHardProviderPin } from "../provider-registry.js";
import { isModelNotInPoolError, requirePooledModel } from "../model-pool.js";
import { anthropicDirectCapabilities, anthropicDirectChatCompletion, isAnthropicDirectModel, isTerminalAnthropicDirectError } from "../anthropic-direct.js";
import { BatchSchemaValidationError } from "../batch-result-repair.js";
import { executeStructuredOutput, type OutputAttempt } from "../structured-output.js";
import {
  TAG_ASSET_SCHEMA,
  CONTENT_TYPE_VALUES,
  buildTaggingSystemPrompt,
  isStyleGuideSourcePdf,
} from "../../../../supabase/functions/_shared/tag-asset-contract.js";
import { ASSET_TAG_CATEGORIES, normalizeMetadataTag } from "../tagging-metadata-policy.js";
import { canonicalItems } from "../canonical-erp-items.js";
import { displayCharacterName } from "./tag-finish.js";

/**
 * `dam` is not a schema that the worker's connection can read, so the generated
 * description leaves it out and this read always fails (issue #2474). These are
 * only the columns it asks for.
 */
type DamDescriptions = SupabaseClient<{ dam: {
  Tables: { sku_human_description: { Row: { sku: string; description: string | null }; Insert: never; Update: never; Relationships: [] } };
  Views: Record<never, never>;
  Functions: Record<never, never>;
} }, "dam">;

const THUMBNAIL_FETCH_TIMEOUT_MS = 20_000;
/** A file's structured-output ladder starts no new step after this long. */
export const TAG_LADDER_BUDGET_MS = 60_000;

export function isTagProviderContentFilterRefusal(error: unknown): boolean {
  return (error instanceof OpenRouterError || error instanceof MetaModelApiError || error instanceof ColabVisionApiError)
    && isContentFilterError(error.body);
}

export { TAG_ASSET_SCHEMA };

export const TAG_ASSET_TOOL = tool(
  "tag_asset",
  "Return structured tagging data for this design asset.",
  TAG_ASSET_SCHEMA,
);

export type TaggingPromptAsset = {
  id: string;
  filename: string | null;
  relative_path: string | null;
  file_type: string | null;
  tags: string[] | null;
  licensor_id: string | null;
  property_id: string | null;
  sku: string | null;
  division_code?: string | null;
  style_group_id?: string | null;
};

export type ImageData = {
  base64: string;
  mimeType: string;
};

export type TagAssetCompletionResult = {
  tagData: Record<string, unknown>;
  /** Tags the worker dropped or cut while repairing the model's answer. */
  droppedTags?: string[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  outputMode: "json_schema" | "json_object" | "tool_named" | "tool_required" | "tool_auto" | "json_repair";
  providerInfo?: OpenRouterProviderInfo;
  retryCount: number;
  attempts: OutputAttempt[];
};

export function parseJsonObject(content: string | undefined): Record<string, unknown> | null {
  if (!content) return null;
  const trimmed = content.trim();
  if (!trimmed) return null;

  const candidates = [
    trimmed,
    trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim(),
    trimmed.match(/\{[\s\S]*\}/)?.[0],
  ].filter((value): value is string => !!value);

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

function isToolCapabilityError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes("tool_choice") ||
    msg.includes("tools") ||
    msg.includes("No endpoints found") ||
    msg.includes("unsupported") ||
    msg.includes("require_parameters") ||
    msg.includes("no structured tags")
  );
}

/**
 * Repairs common model slips before validation: evidence given as one string
 * becomes a one-item list, and a numeric confidence string becomes a number
 * (a blank one is left for validation to reject). Tags whose name is not a
 * non-empty string, that lack evidence, or that repeat an earlier tag
 * (case-insensitive) are dropped, and the list is cut to the first 18. The
 * 4-tag minimum still applies after. Every dropped or cut tag is appended to
 * `dropped`. Idempotent; the input object is not changed.
 */
export function normalizeTagAssetData(value: Record<string, unknown>, dropped: string[] = []): Record<string, unknown> {
  if (!Array.isArray(value.asset_tags)) return value;
  const seen = new Set<string>();
  const kept: Array<Record<string, unknown>> = [];
  for (const raw of value.asset_tags as unknown[]) {
    if (!raw || typeof raw !== "object") { dropped.push(String(raw)); continue; }
    const item = { ...(raw as Record<string, unknown>) };
    if (typeof item.evidence === "string") item.evidence = [item.evidence];
    if (Array.isArray(item.evidence)) {
      item.evidence = item.evidence.filter((e): e is string => typeof e === "string" && e.trim() !== "");
    }
    if (typeof item.confidence === "string" && item.confidence.trim() !== "" && Number.isFinite(Number(item.confidence))) item.confidence = Number(item.confidence);
    const tag = typeof item.tag === "string" ? normalizeMetadataTag(item.tag) : "";
    if (!tag || !Array.isArray(item.evidence) || item.evidence.length === 0 || seen.has(tag)) {
      dropped.push(typeof item.tag === "string" ? item.tag : String(JSON.stringify(item.tag)));
      continue;
    }
    seen.add(tag);
    kept.push(item);
  }
  for (const item of kept.slice(18)) dropped.push(String(item.tag));
  return { ...value, asset_tags: kept.slice(0, 18) };
}

/** Last "invalid sample" log time per model, so one model cannot hide another's. */
const lastInvalidSampleLog = new Map<string, number>();
const lastRepairLog = new Map<string, number>();

export function validateTagAssetData(value: Record<string, unknown>, mode: string) {
  const errors: string[] = [];
  if (!Array.isArray(value.asset_tags)) {
    errors.push("asset_tags must be an array");
  } else {
    const tags = value.asset_tags as Array<Record<string, unknown>>;
    if (tags.length < 4) errors.push("asset_tags must contain 4-18 items");
    if (tags.length > 18) errors.push("asset_tags must contain at most 18 items");
    const normalizedTags: string[] = [];
    for (const item of tags) {
      if (!item || typeof item !== "object") {
        errors.push("every asset tag must be an object");
        continue;
      }
      const tag = normalizeMetadataTag(item.tag);
      if (!tag) errors.push("every asset tag must have a non-empty tag");
      else normalizedTags.push(tag);
      if (typeof item.category !== "string" || !ASSET_TAG_CATEGORIES.includes(item.category)) {
        errors.push("every asset tag must use an asset-only category");
      }
      if (typeof item.confidence !== "number" || !Number.isFinite(item.confidence) || item.confidence < 0 || item.confidence > 1) {
        errors.push("every asset tag confidence must be between 0 and 1");
      }
      if (!Array.isArray(item.evidence) || item.evidence.length === 0 || item.evidence.some((entry) => typeof entry !== "string" || !entry.trim())) {
        errors.push("every asset tag must contain string evidence");
      }
    }
    if (new Set(normalizedTags).size !== normalizedTags.length) errors.push("asset tags must be distinct");
  }
  if (typeof value.ai_description !== "string" || value.ai_description.trim().length === 0) {
    errors.push("ai_description must be a non-empty string");
  }
  if (typeof value.scene_description !== "string" || value.scene_description.trim().length === 0) {
    errors.push("scene_description must be a non-empty string");
  }
  if (typeof value.content_type !== "string" || !CONTENT_TYPE_VALUES.includes(value.content_type)) {
    errors.push("content_type must be a recognized file kind");
  }
  for (const field of ["asset_type", "art_source"] as const) {
    const properties = TAG_ASSET_SCHEMA.properties as Record<string, { enum: unknown[] }>;
    const allowed = properties[field].enum;
    if (value[field] !== undefined && !allowed.includes(value[field])) {
      errors.push(`${field} must be one of ${JSON.stringify(allowed)}; use JSON null, never the string "null"`);
    }
  }
  if (errors.length > 0) {
    throw new BatchSchemaValidationError(`${mode} tag data`, errors);
  }
}

function validatedTagResult(
  tagData: Record<string, unknown>,
  usage: TagAssetCompletionResult["usage"],
  outputMode: TagAssetCompletionResult["outputMode"],
  providerInfo: OpenRouterProviderInfo | undefined,
  retryCount: number,
): TagAssetCompletionResult {
  validateTagAssetData(tagData, outputMode);
  return { tagData, usage, outputMode, providerInfo, retryCount, attempts: [] };
}

function withJsonObjectInstruction(messages: ChatMessage[]): ChatMessage[] {
  return [
    ...messages,
    {
      role: "user",
      content:
        "Return only a valid JSON object matching the tag_asset schema. Include at minimum asset_tags, ai_description, scene_description, and content_type. Do not wrap it in markdown or prose.",
    },
  ];
}

function withJsonRepairInstruction(messages: ChatMessage[], errorMessage: string): ChatMessage[] {
  return [
    ...messages,
    {
      role: "user",
      content:
        `The previous response could not be parsed or validated as JSON: ${errorMessage.slice(0, 300)}. Return a corrected JSON object only. Include asset_tags, ai_description, scene_description, and content_type. No markdown, no commentary.`,
    },
  ];
}

function providerInfoFromError(error: unknown): OpenRouterProviderInfo | undefined {
  if (error instanceof OpenRouterError) return error.providerInfo;
  const maybe = error as Error & { providerInfo?: OpenRouterProviderInfo };
  return maybe?.providerInfo;
}

export { isStyleGuideSourcePdf };

export async function fetchImageData(thumbnailUrl: string, timeoutMs = THUMBNAIL_FETCH_TIMEOUT_MS): Promise<ImageData> {
  const resp = await fetch(thumbnailUrl, { signal: AbortSignal.timeout(timeoutMs) });
  if (!resp.ok) throw new Error(`Thumbnail fetch HTTP ${resp.status}`);
  const mimeType = (resp.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
  const bytes = Buffer.from(await resp.arrayBuffer());
  return { base64: bytes.toString("base64"), mimeType };
}

export class CharacterCatalogDependencyError extends Error {
  readonly code: string;
  constructor(code = "unknown") { super("Character catalog dependency failed; accepted response retained"); this.code = /^[A-Z0-9_]{1,16}$/i.test(code) ? code : "unknown"; this.name = "CharacterCatalogDependencyError"; }
}
export class AssetTagApplyError extends Error {
  readonly code: string;
  constructor(public readonly stage: "asset_reload" | "asset_tags" | "character_links" | "file_sources" | "asset_metadata", code?: string) {
    super(stage === "asset_tags" ? "Atomic AI tag write failed" : `Asset tagging save failed at ${stage}`); this.name = "AssetTagApplyError";
    this.code = code && /^[A-Z0-9_]{1,16}$/i.test(code) ? code : "unknown";
  }
}
export class CharacterReferenceValidationError extends Error {
  constructor() { super("Model returned invalid character references: character_ids must be UUIDs from the supplied character catalog and existing characters; select only exact visual matches"); this.name = "CharacterReferenceValidationError"; }
}
const CHARACTER_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function normalizeCharacterIds(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some(id => typeof id !== "string" || !CHARACTER_UUID.test(id))) throw new CharacterReferenceValidationError();
  return [...new Set((value as string[]).map(id => id.toLowerCase()))];
}
/** Constrain synchronous trial output to the exact catalog supplied in its prompt. */
export function tagAssetSchemaForCharacters(binding?: string[]): Record<string, unknown> {
  if (binding === undefined) return TAG_ASSET_SCHEMA;
  const ids = normalizeCharacterIds(binding);
  const schema = structuredClone(TAG_ASSET_SCHEMA) as Record<string, unknown>;
  const properties = schema.properties as Record<string, Record<string, unknown>>;
  properties.character_ids = {
    ...properties.character_ids,
    ...(ids.length ? { items: { type: "string", enum: ids } } : { maxItems: 0 }),
  };
  return schema;
}

export function validateTagCharacterBinding(value: unknown, binding: string[]): void {
  const ids = normalizeCharacterIds(value);
  const allowed = new Set(normalizeCharacterIds(binding));
  if (ids.some(id => !allowed.has(id))) throw new CharacterReferenceValidationError();
}

export async function validateCharacterReferences(
  value: unknown, binding: string[] | undefined, client: ReturnType<typeof db> = db(),
): Promise<string[]> {
  const ids = normalizeCharacterIds(value);
  if (binding && ids.some(id => !binding.includes(id))) throw new CharacterReferenceValidationError();
  if (!ids.length) return ids;
  let response;
  try { response = await client.schema("core").from("character").select("id").in("id", ids); }
  catch { throw new CharacterCatalogDependencyError("transport"); }
  const { data, error } = response;
  if (error || !data) throw new CharacterCatalogDependencyError(error?.code);
  if (!Array.isArray(data)) throw new CharacterCatalogDependencyError("catalog_contract");
  let existing: Set<string>;
  try { existing = new Set(normalizeCharacterIds(data.map(row => row.id))); } catch { throw new CharacterCatalogDependencyError("catalog_contract"); }
  if (ids.some(id => !existing.has(id))) throw new CharacterReferenceValidationError();
  return ids;
}
/** Exclude retired labels and artwork descriptors from the licensor character list. */
export const NOT_A_CHARACTER = /do not use|\b(?:dnu|discontinued|logo)\b|no character likeness|no reportable elements|\(general\)|\bno likeness\b|\bwith likeness\b|general \(no name|film elements/i;

function normalizedCharacterName(name: string): string {
  return displayCharacterName(name).toLowerCase().replace(/^the\s+/, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/**
 * The offered list is empty for a large licensor whose property has no links, and can
 * miss a character the licensor's own records hold. The model's named characters are
 * matched exactly against that licensor's records, so a name can only ever become a
 * licensed character, never free text. A failed read keeps the ids already chosen.
 */
export async function addNamedCharacters(
  client: ReturnType<typeof db>,
  asset: Pick<TaggingPromptAsset, "licensor_id" | "property_id" | "style_group_id" | "sku">,
  characterIds: string[],
  names: unknown,
  onMissingLicense?: () => void,
): Promise<string[]> {
  const wanted = [...new Set((Array.isArray(names) ? names : []).filter((name): name is string => typeof name === "string").map(normalizedCharacterName).filter(name => name.length >= 2 && name !== "group shot"))];
  if (!wanted.length) return characterIds;
  try {
    const unchecked = async <T>(query: PromiseLike<T>) => query;
    const scope = await resolveCharacterScope(client, asset, unchecked, error => {
      if (error) throw new CharacterCatalogDependencyError(error.code);
    });
    if (scope.unlicensed) {
      onMissingLicense?.();
      return characterIds;
    }
    if (!scope.licensor_id && scope.property_id) {
      const data = rowOrThrow(await client.schema("core").from("property").select("licensor_id").eq("id", scope.property_id).maybeSingle(), "the property");
      scope.licensor_id = (data as { licensor_id: string | null } | null)?.licensor_id ?? null;
    }
    if (!scope.licensor_id) {
      onMissingLicense?.();
      return characterIds;
    }
    const chosen = characterIds.length ? rowOrThrow(await client.schema("core").from("character").select("id, name").in("id", characterIds), "the characters") ?? [] : [];
    const have = new Set((chosen as Array<{ name: string }>).map(row => normalizedCharacterName(row.name)));
    const added: string[] = [];
    for (const name of wanted) {
      if (have.has(name)) continue;
      const pattern = `${name.replace(/[%_\\]/g, "").replace(/ /g, "%")}%`;
      const data = rowOrThrow(await client.schema("core").from("character").select("id, name, status").eq("licensor_id", scope.licensor_id).ilike("name", pattern).order("name").limit(200), "the characters");
      const match = ((data ?? []) as Array<{ id: string; name: string; status?: string | null }>)
        .filter(row => !["archived", "deleted"].includes(row.status ?? "") && !NOT_A_CHARACTER.test(row.name) && normalizedCharacterName(row.name) === name)[0];
      if (match) { added.push(match.id.toLowerCase()); have.add(name); continue; }
      // The licensor's label can differ from the everyday name; its aliases still resolve to one record.
      const aliases = rowOrThrow(await client.schema("core").from("character_alias").select("alias, character:character_id(id, name, status)").eq("licensor_id", scope.licensor_id).ilike("alias", pattern).limit(50), "the character aliases");
      // A full response may hide a conflicting match beyond the query cap.
      if ((aliases ?? []).length >= 50) continue;
      const aliasIds = new Set(((aliases ?? []) as unknown as Array<{ alias: string; character: { id: string; name: string; status?: string | null } | null }>)
        .filter(row => row.character
          && !["archived", "deleted"].includes(row.character.status ?? "")
          && !NOT_A_CHARACTER.test(row.character.name)
          && !NOT_A_CHARACTER.test(row.alias)
          && normalizedCharacterName(row.alias) === name)
        .map(row => row.character!.id.toLowerCase()));
      if (aliasIds.size !== 1) continue;
      const [aliasId] = aliasIds;
      if (!added.includes(aliasId) && !characterIds.some(id => id.toLowerCase() === aliasId)) { added.push(aliasId); have.add(name); }
    }
    return [...characterIds, ...added];
  } catch (error) {
    // The characters the model chose stand; only the extra names are left out.
    logger.warn("ai-tag: named characters not looked up", { error: (error as Error).message });
    return characterIds;
  }
}

export interface TaggingPromptOptions {
  onCharacterCatalog?: (ids: string[]) => void;
  requireCharacterReadSuccess?: boolean;
  client?: ReturnType<typeof db>;
  cache?: PromptCache;
  /** Catalog-chosen candidate characters (PopSG #1505); replaces the licensing-scope lookup. */
  characters?: { id: string; name: string }[];
}

/**
 * Grouped assets take licensing from their Style Group; only ungrouped assets fall back to their own columns.
 * A failed read throws the error that every tagging path retries without paying again.
 */
export async function resolveLicensingNames(
  client: ReturnType<typeof db>,
  asset: Pick<TaggingPromptAsset, "licensor_id" | "property_id" | "style_group_id">,
): Promise<{ licensorName: string | null; propertyName: string | null }> {
  if (asset.style_group_id) {
    const { data, error } = await client.from("style_groups").select("licensor_name, property_name").eq("id", asset.style_group_id).maybeSingle();
    if (error) throw new CharacterCatalogDependencyError(error.code);
    return { licensorName: data?.licensor_name ?? null, propertyName: data?.property_name ?? null };
  }
  const [licensor, property] = await Promise.all([
    asset.licensor_id ? client.schema("core").from("licensor").select("name").eq("id", asset.licensor_id).maybeSingle() : null,
    asset.property_id ? client.schema("core").from("property").select("name").eq("id", asset.property_id).maybeSingle() : null,
  ]);
  const failed = licensor?.error ?? property?.error;
  if (failed) throw new CharacterCatalogDependencyError(failed.code);
  return { licensorName: licensor?.data?.name ?? null, propertyName: property?.data?.name ?? null };
}

/**
 * Character catalog scope follows the same licensing source as the prompt:
 * grouped assets use their Style Group, ungrouped assets their own columns.
 */
export async function resolveCharacterScope(
  client: ReturnType<typeof db>,
  asset: Pick<TaggingPromptAsset, "licensor_id" | "property_id" | "style_group_id" | "sku">,
  checkedQuery: <T>(query: PromiseLike<T>) => Promise<T>,
  checkedCharacterRead: (error: { code?: string } | null, data: unknown) => void,
): Promise<{ licensor_id: string | null; property_id: string | null; unlicensed: boolean }> {
  let scope = { licensor_id: asset.licensor_id, property_id: asset.property_id, unlicensed: false };
  let sku = asset.sku;
  if (asset.style_group_id) {
    const { data, error } = await checkedQuery(client
      .from("style_groups")
      .select("sku, licensor_id, property_id, is_licensed")
      .eq("id", asset.style_group_id)
      .maybeSingle());
    if (error) checkedCharacterRead(error, null);
    const group = data as { sku: string | null; licensor_id: string | null; property_id: string | null; is_licensed: boolean | null } | null;
    if (group) {
      scope = {
        licensor_id: group.licensor_id ?? asset.licensor_id,
        property_id: group.property_id ?? asset.property_id,
        unlicensed: group.is_licensed === false,
      };
      sku = group.sku ?? sku;
    }
  }
  // No licensing ids: the SKU's licensor code (characters 6-7, e.g. VSM22MVDP01 → MV)
  // still scopes characters, so a Disney or DC product is never offered Marvel's list.
  const code = skuLicensorCode(sku);
  if (!scope.unlicensed && !scope.licensor_id && !scope.property_id && code) {
    const { data, error } = await checkedQuery(client.schema("core").from("licensor").select("id").eq("code", code).limit(2));
    checkedCharacterRead(error, data);
    if (data?.length === 1) scope.licensor_id = (data[0] as { id: string }).id;
  }
  return scope;
}

/** A property or licensor list longer than this is too broad to offer. */
export const LICENSOR_CHARACTER_LIST_LIMIT = 400;

export function skuLicensorCode(sku: string | null | undefined): string | null {
  const match = sku?.trim().toUpperCase().match(/^[A-Z0-9]{5}([A-Z0-9]{2})/);
  return match ? match[1] : null;
}

/** Only successful static reads are retained; asset facts always remain fresh. */
export class PromptCache {
  private entries = new Map<string, { value: unknown; expiresAt: number }>();
  private pending = new Map<string, Promise<unknown>>();
  constructor(private readonly now: () => number = Date.now) {}
  clear(): void { this.entries.clear(); this.pending.clear(); }
  async read<T extends { error?: unknown }>(key: string, load: () => PromiseLike<T>, cacheMissing = false, accept: (value: T) => boolean = () => true): Promise<T> {
    const entry = this.entries.get(key);
    if (entry && entry.expiresAt > this.now()) return entry.value as T;
    const pending = this.pending.get(key);
    if (pending) return pending as Promise<T>;
    const request = Promise.resolve().then(load).then(value => {
      // A clear during an in-flight read must not repopulate the next run.
      if (this.pending.get(key) === request && !value.error && accept(value) && 'data' in value && (cacheMissing || value.data !== null)) {
        this.entries.set(key, { value, expiresAt: this.now() + 300_000 });
      }
      return value;
    }).finally(() => { if (this.pending.get(key) === request) this.pending.delete(key); });
    this.pending.set(key, request);
    return request;
  }
}
const promptCache = new PromptCache();
export function clearPromptCache(): void { promptCache.clear(); }

/** Optional prompt context: a file is still tagged without it, and the log says what was missing. */
function contextUnread(what: string, error: { code?: string } | null): void {
  if (error) logger.warn("ai-tag: prompt context not read", { what, code: error.code });
}

export async function buildImageTaggingPrompt(asset: TaggingPromptAsset, options: TaggingPromptOptions = {}): Promise<string> {
  const client = options.client ?? db();
  // Injected clients never share production cache entries.
  const cache = options.cache ?? (options.client ? new PromptCache() : promptCache);
  const checkedCharacterRead = (error: { code?: string } | null, data: unknown) => { if (options.requireCharacterReadSuccess && (error || !Array.isArray(data))) throw new CharacterCatalogDependencyError(error?.code ?? "catalog_contract"); };
  const checkedQuery = async <T>(query: PromiseLike<T>): Promise<T> => {
    try { return await query; } catch (error) { if (options.requireCharacterReadSuccess) throw new CharacterCatalogDependencyError("transport"); throw error; }
  };

  const cachedCharacterQuery = <T extends { error?: unknown; data?: unknown }>(key: string, load: () => PromiseLike<T>, arrayResult = true): Promise<T> => checkedQuery(cache.read(key, load, false, value => !arrayResult || Array.isArray(value.data)));

  const { data: instrRow } = await cache.read("TAGGING_INSTRUCTIONS", () => client
    .from("admin_config")
    .select("value")
    .eq("key", "TAGGING_INSTRUCTIONS")
    .maybeSingle(), true);
  const customInstructions = typeof instrRow?.value === "string" ? instrRow.value.trim() : null;

  let characters: { id: string; name: string; status?: string | null }[] = options.characters ? [...options.characters] : [];
  const scope = options.characters ? { licensor_id: null, property_id: null, unlicensed: true }
    : await resolveCharacterScope(client, asset, checkedQuery, checkedCharacterRead);

  // Characters come only from the licensor-scraped master list (core.character):
  // the property's linked characters, else the whole licensor list when it is
  // small enough to show. With no licensing context, an unlicensed group, or a
  // large licensor whose property has no links, the model gets no characters:
  // a broad list let it attach Spider-Man to spider webs, Deadpool, etc.
  if (!scope.unlicensed && scope.property_id) {
    const propertyId = scope.property_id;
    const { data: links, error: linksError } = await cachedCharacterQuery(`property:${scope.property_id}:associations`, () => client
      .schema("core")
      .from("property_character_associations")
      .select("character:character_id(id, name, status)")
      .eq("property_id", propertyId)
      .eq("is_current", true));
    checkedCharacterRead(linksError, links);
    characters = ((links ?? []) as unknown as { character: { id: string; name: string } | null }[])
      .map(link => link.character)
      .filter((c): c is { id: string; name: string } => !!c?.id && !!c.name);
    // Scrape asset co-occurrence narrows the list too; it never becomes a canonical link.
    const { data: edges, error: edgesError } = await cachedCharacterQuery(`property:${scope.property_id}:edges`, () => client
      .schema("core")
      .from("property_character_source_edge")
      .select("character:character_id(id, name, status)")
      .eq("property_id", propertyId)
      .eq("evidence_kind", "co_occurrence")
      .eq("is_current", true));
    checkedCharacterRead(edgesError, edges);
    characters = characters.concat(((edges ?? []) as unknown as { character: { id: string; name: string } | null }[])
      .map(edge => edge.character)
      .filter((c): c is { id: string; name: string } => !!c?.id && !!c.name));
    if (!scope.licensor_id && characters.length === 0) {
      const { data: property } = await cachedCharacterQuery(`property:${scope.property_id}:licensor`, () => client.schema("core").from("property").select("licensor_id").eq("id", scope.property_id!).maybeSingle(), false);
      scope.licensor_id = (property as { licensor_id: string | null } | null)?.licensor_id ?? null;
    }
  }
  if (!scope.unlicensed && characters.length === 0 && scope.licensor_id) {
    const licensorId = scope.licensor_id;
    const { data: licensorChars, error: licensorError } = await cachedCharacterQuery(`licensor:${scope.licensor_id}:characters`, () => client
      .schema("core")
      .from("character")
      .select("id, name, status")
      .eq("licensor_id", licensorId)
      .order("name")
      .limit(LICENSOR_CHARACTER_LIST_LIMIT + 1));
    checkedCharacterRead(licensorError, licensorChars);
    const rows = (licensorChars ?? []) as { id: string; name: string }[];
    characters = rows.length <= LICENSOR_CHARACTER_LIST_LIMIT ? rows : [];
  }
  // Licensor-retired labels ("Venom - Do Not Use") and logos must never be offered as characters.
  characters = [...new Map(characters.filter(c => !["archived", "deleted"].includes(c.status ?? "") && !NOT_A_CHARACTER.test(c.name)).map(c => [c.id, c])).values()].sort((a, b) => a.name.localeCompare(b.name));
  if (scope.property_id && characters.length > LICENSOR_CHARACTER_LIST_LIMIT) {
    logger.warn("ai-tag: property character list too large to offer", { property_id: scope.property_id, count: characters.length });
    characters = [];
  }

  if (options.onCharacterCatalog) {
    let ids: string[];
    try { ids = normalizeCharacterIds(characters.map(character => character.id)); } catch { throw new CharacterCatalogDependencyError("catalog_contract"); }
    options.onCharacterCatalog(ids);
  }
  const taxonomyContext = characters.length
    ? `Characters for this product's property/licensor:\n${characters.map((c) => `${c.name} (${c.id})`).join(", ")}`
    : "Characters: none available for this product. Return character_ids as an empty array.";

  let erpDescription: string | null = null;
  let itemDescription: string | null = null;
  if (asset.sku) {
    let erpQuery = canonicalItems(client)
      .select("item_description")
      .eq("style_number", asset.sku)
      .order("division_code", { ascending: true })
      .limit(2);
    if (asset.division_code) erpQuery = erpQuery.eq("division_code", asset.division_code);
    const { data: erpRows, error: erpError } = await erpQuery;
    contextUnread("ERP description", erpError);
    const erpItem = erpRows?.length === 1 ? erpRows[0] : null;
    erpDescription = erpItem?.item_description ?? null;

    const { data: humanDescription, error: humanDescriptionError } = await (client as unknown as DamDescriptions)
      .schema("dam")
      .from("sku_human_description")
      .select("description")
      .eq("sku", asset.sku)
      .maybeSingle();
    itemDescription = humanDescription?.description ?? null;

    if (humanDescriptionError && asset.style_group_id) {
      const { data: styleGroup, error: styleGroupError } = await client
        .from("style_groups")
        .select("sku, item_description")
        .eq("id", asset.style_group_id)
        .maybeSingle();
      contextUnread("group description", styleGroupError);
      // Only this file's own product: a group holding another SKU would hand it
      // a different product's description as "authoritative" context.
      itemDescription = styleGroup?.sku === asset.sku ? styleGroup?.item_description ?? null : null;
    }
  }

  const { data: pdfSample, error: pdfSampleError } = await client
    .from("pdf_text_samples")
    .select("extracted_text")
    .eq("asset_id", asset.id)
    .order("sampled_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  contextUnread("PDF text", pdfSampleError);
  const extractedPdfText = pdfSample?.extracted_text ?? null;
  const sheetFacts = await loadSheetFacts(client, asset);
  const { licensorName, propertyName } = await resolveLicensingNames(client, asset).catch((error: { code?: string }) => {
    if (options.requireCharacterReadSuccess) throw error;
    contextUnread("licensing names", error);
    return { licensorName: null, propertyName: null };
  });
  return buildTaggingSystemPrompt({
    asset,
    licensorName,
    propertyName,
    taxonomyContext,
    erpDescription,
    itemDescription,
    extractedPdfText,
    sheetFacts,
    customInstructions,
  });
}

export interface SheetFacts {
  description?: string | null; product_type?: string | null; materials?: string | null;
  packaging_type?: string | null; retailer?: string | null;
}

/** Fields read from this file's own sheet, else from a sheet for the same SKU. A failed read just means no sheet facts. */
export async function loadSheetFacts(client: ReturnType<typeof db>, asset: Pick<TaggingPromptAsset, "id" | "sku">): Promise<SheetFacts | null> {
  const newest = async (ids: string[]) => rowOrThrow(await client.from("pdf_text_samples").select("extracted_fields").in("asset_id", ids)
    .not("extracted_fields", "is", null).order("sampled_at", { ascending: false }).limit(1).maybeSingle(), "the sheet fields");
  try {
    const own = await newest([asset.id]);
    if (own?.extracted_fields) return own.extracted_fields as SheetFacts;
    if (!asset.sku) return null;
    const sheets = rowOrThrow(await client.from("assets").select("id").eq("sku", asset.sku).eq("file_type", "pdf").eq("is_deleted", false).limit(10), "the sheets of the item");
    if (!sheets?.length) return null;
    const shared = await newest(sheets.map(sheet => sheet.id));
    return (shared?.extracted_fields as SheetFacts | undefined) ?? null;
  } catch (error) {
    logger.warn("ai-tag: sheet facts not read", { error: (error as Error).message });
    return null;
  }
}

export function buildImageTaggingMessages(systemPrompt: string, image: ImageData, userText: string): ChatMessage[] {
  return [
    { role: "system", content: systemPrompt },
    {
      role: "user",
      content: [
        imageContent(image.base64, image.mimeType),
        { type: "text", text: userText },
      ],
    },
  ];
}

export function buildBatchImageTaggingMessages(systemPrompt: string, imageUrl: string, userText: string): ChatMessage[] {
  return [
    { role: "system", content: systemPrompt },
    {
      role: "user",
      content: [
        publicImageContent(imageUrl),
        { type: "text", text: userText },
      ],
    },
  ];
}

export function isRetryableTagTransportError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === "TimeoutError" || error.name === "AbortError" || /(?:timed out|timeout|fetch failed)/i.test(error.message);
}

let lastZaiFallbackLog = 0;
export async function callTagAssetModel(
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  timeoutMs: number,
  maxTokens = 4000,
  provider?: ChatCompletionRequest["provider"],
  characterCatalogIds?: string[],
  /** The Meta key to use, for a caller that notes a refusal against it; `apiKey` may belong to another provider. */
  metaApiKey?: string,
): Promise<TagAssetCompletionResult> {
  const directColab = model.trim().startsWith(COLAB_DIRECT_PREFIX);
  if (directColab) colabModelId(model);
  const zaiCapabilities = () => ({
    modelId: model, imageInput: true, tools: false, toolChoice: false, toolChoiceModes: [], structuredOutputs: false, jsonObject: true,
    prefer: ["json_object" as const], source: "override" as const, fetchedAt: new Date().toISOString(),
  });
  // Only the attempt that passes every check sets droppedTags; a rejected attempt never does.
  let droppedTags: string[] = [];
  const recentlyLogged = (log: Map<string, number>) => { const at = log.get(model); return at !== undefined && Date.now() - at <= 60_000; };
  const keepAccepted = (dropped: string[]) => {
    droppedTags = dropped;
    if (!dropped.length || recentlyLogged(lastRepairLog)) return;
    lastRepairLog.set(model, Date.now());
    logger.info("ai-tag: dropped tags while repairing model answer", { model, dropped_tags: dropped.slice(0, 40) });
  };
  const validateZaiTagData = (raw: Record<string, unknown>) => {
    const dropped: string[] = [];
    const value = normalizeTagAssetData(raw, dropped);
    validateTagAssetData(value, "structured");
    if (characterCatalogIds !== undefined) validateTagCharacterBinding(value.character_ids, characterCatalogIds);
    keepAccepted(dropped);
    return value;
  };
  const toResult = (sub: Awaited<ReturnType<typeof executeStructuredOutput<Record<string, unknown>>>>): TagAssetCompletionResult => ({
    tagData: sub.value, usage: sub.usage as TagAssetCompletionResult["usage"], outputMode: sub.outputMode,
    providerInfo: sub.providerInfo, retryCount: sub.repairCount, attempts: sub.attempts, droppedTags,
  });

  // Owner ruling 2026-11-30: with ZAI_CODING_ONLY=on every z-ai/ GLM call uses the
  // subscription only (waiting for a slot and retrying 429/5xx), never falling back.
  if (isZaiModel(model) && !isHardProviderPin(provider) && await zaiCodingOnly()) {
    return toResult(await executeStructuredOutput({
      apiKey: "", model, messages, schemaName: "tag_asset", schema: tagAssetSchemaForCharacters(characterCatalogIds),
      capabilities: zaiCapabilities(), timeoutMs, maxTokens, budgetMs: TAG_LADDER_BUDGET_MS,
      completion: (_k, req, t) => zaiCodingOnlyCompletion(req, t),
      isTerminalError: () => true, validate: validateZaiTagData,
    }));
  }

  // Owner ruling 2026-12-01 2:46 PM EST: z-ai/ GLM uses the subscription and waits while it
  // is merely busy (slots full, 1302, slow answer); OpenRouter only when it is out of credit,
  // down, refuses the content, or is still busy after BUSY_WAIT_MS.
  // An explicit hard pin (allow_fallbacks: false) must stay on OpenRouter.
  const zaiKey = isHardProviderPin(provider) ? null : await zaiCodingAcquireKey(model);
  if (zaiKey) {
    try {
      return toResult(await executeStructuredOutput({
        apiKey: zaiKey, model, messages, schemaName: "tag_asset", schema: tagAssetSchemaForCharacters(characterCatalogIds),
        capabilities: zaiCapabilities(), timeoutMs, maxTokens, budgetMs: TAG_LADDER_BUDGET_MS,
        completion: zaiCodingBusyAwareCompletion,
        isTerminalError: () => true, validate: validateZaiTagData,
      }));
    } catch (error) {
      if (error instanceof CentralAiKeyUnavailableError || isModelNotInPoolError(error)) throw error;
      if (Date.now() - lastZaiFallbackLog > 60_000) {
        lastZaiFallbackLog = Date.now();
        logger.warn("ai-tag: z.ai subscription failed, falling back to OpenRouter", { model, error: (error instanceof Error ? error.message : String(error)).slice(0, 300) });
      }
    }
  }
  // Pooled anthropic-direct/* models (not in the OpenRouter catalog) call
  // Anthropic directly, like Rich PDF Extraction. The completion checks the pool.
  if (isAnthropicDirectModel(model)) {
    await requirePooledModel(model);
    return toResult(await executeStructuredOutput({
      apiKey: "", model, messages, schemaName: "tag_asset", schema: tagAssetSchemaForCharacters(characterCatalogIds),
      capabilities: anthropicDirectCapabilities(model), timeoutMs, maxTokens, budgetMs: TAG_LADDER_BUDGET_MS,
      completion: anthropicDirectChatCompletion, zaiFirst: false,
      isTerminalError: (error) => isTerminalAnthropicDirectError(error) || isRetryableTagTransportError(error),
      validate: validateZaiTagData,
    }));
  }
  const directMeta = isMetaDirectModel(model);

  let selectedApiKey = apiKey;
  if (directMeta) {
    selectedApiKey = metaApiKey ?? await metaTaggingKey();
    if (!selectedApiKey) throw new Error("Meta Model API key is not configured in Settings");
  } else if (directColab) {
    const colabConfig = await getColabVisionConfig();
    selectedApiKey = colabConfig.apiKey;
    if (!colabConfig.baseUrl || !selectedApiKey) {
      throw new Error("Google Colab vision endpoint is not configured (set COLAB_VISION_CONFIG in admin_config)");
    }
  }
  const capabilities = directMeta ? {
    modelId: model,
    imageInput: true,
    tools: true,
    toolChoice: true,
    toolChoiceModes: ["auto" as const],
    structuredOutputs: true,
    jsonObject: true,
    prefer: ["json_schema" as const, "json_object" as const, "tool_auto" as const],
    source: "override" as const,
    fetchedAt: new Date().toISOString(),
  } : directColab ? {
    modelId: model,
    imageInput: true,
    tools: false,
    toolChoice: false,
    toolChoiceModes: [],
    structuredOutputs: true,
    jsonObject: true,
    prefer: ["json_schema" as const, "json_object" as const],
    source: "override" as const,
    fetchedAt: new Date().toISOString(),
  } : await getRuntimeModelCapabilities(selectedApiKey, model);
  const runOnce = (prov: ChatCompletionRequest["provider"]) => executeStructuredOutput({
    apiKey: selectedApiKey, model, messages, schemaName: "tag_asset", schema: tagAssetSchemaForCharacters(characterCatalogIds),
    capabilities, timeoutMs, maxTokens, provider: directMeta || directColab ? undefined : prov, budgetMs: TAG_LADDER_BUDGET_MS,
    openRouterFirst: !directMeta && !directColab && model.trim().toLowerCase().startsWith("z-ai/"),
    zaiFirst: false, // subscription already tried above
    taskScopes: directMeta || directColab ? undefined : ["vision_tagging", "structured_vision_tagging"],
    completion: directMeta ? metaChatCompletion : directColab ? colabChatCompletion : undefined,
    isTerminalError: directMeta
      ? (error) => isTerminalMetaModelApiError(error) || isTagProviderContentFilterRefusal(error) || isRetryableTagTransportError(error)
      : directColab
        ? (error) => isTerminalColabVisionApiError(error) || isTagProviderContentFilterRefusal(error) || isRetryableTagTransportError(error)
        : undefined,
    validate(raw) {
      const dropped: string[] = [];
      const value = normalizeTagAssetData(raw, dropped);
      try { validateTagAssetData(value, "structured"); } catch (error) {
        if (!recentlyLogged(lastInvalidSampleLog)) {
          lastInvalidSampleLog.set(model, Date.now());
          logger.warn("ai-tag: invalid structured tag sample", { model, asset_tags: String(JSON.stringify(raw.asset_tags)).slice(0, 1200), dropped_tags: dropped.slice(0, 40) });
        }
        throw error;
      }
      if (characterCatalogIds !== undefined) validateTagCharacterBinding(value.character_ids, characterCatalogIds);
      keepAccepted(dropped);
      return value;
    },
  });
  // Owner ruling 2026-11-30 4:34 PM EST: "we don't have sensitive content". When a host
  // refuses an image as sensitive (content filter), retry on other OpenRouter hosts,
  // excluding each refusing one, until one accepts or no new host is left.
  const result = await (async () => {
    const refused: string[] = [];
    for (;;) {
      const ignore = [...(provider?.ignore ?? []), ...refused];
      try {
        return await runOnce(directMeta || directColab || !refused.length ? provider : { ...provider, ignore });
      } catch (error) {
        if (directMeta || directColab || isHardProviderPin(provider) || !isContentFilterError(error) || refused.length >= MAX_CONTENT_FILTER_HOSTS) throw error;
        const attempts = (error as { attempts?: OutputAttempt[] }).attempts ?? [];
        const info = providerInfoFromError(error);
        const host = info?.refusedProvider ?? info?.provider
          ?? [...attempts].reverse()
            .map(at => at.providerInfo?.refusedProvider ?? at.providerInfo?.provider)
            .find(Boolean);
        if (!host || refused.includes(host)) throw error;
        refused.push(host);
        logger.warn("ai-tag: host refused image as sensitive, trying another host", { model, host, refused: refused.length });
      }
    }
  })();
  return { tagData: result.value, usage: result.usage as TagAssetCompletionResult["usage"], outputMode: result.outputMode, providerInfo: result.providerInfo, retryCount: result.repairCount, attempts: result.attempts, droppedTags };
}

const MAX_CONTENT_FILTER_HOSTS = 8;

export function getAiTaggingApiKey(model?: string): Promise<string> {
  if (model && isDirectGeminiBatchModel(model)) return getGoogleAiApiKey();
  if (model?.trim().startsWith(COLAB_DIRECT_PREFIX)) {
    colabModelId(model);
    return getColabVisionApiKey();
  }
  return model && isMetaDirectModel(model) ? metaTaggingKey() : getOpenRouterApiKey();
}
