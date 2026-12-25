import { ANTHROPIC_DIRECT_PREFIX, isAnthropicDirectModel } from "../anthropic-direct.js";
import { isOpenAiDirectModel } from "../openai-route.js";
import { isMetaDirectModel } from "../meta-model-api.js";
import { isColabDirectModel, markColabConsumerActive, runColabConsumerPage } from "../colab-vision-api.js";
/**
 * AI tag model bake-off handler.
 *
 * Runs configured vision models against the same assets and stores their
 * outputs in shadow tables. This never writes production asset tags.
 */

import { db } from "../supabase.js";
import { okOrThrow, rowOrThrow } from "../db-result.js";
import { getOpenRouterApiKey } from "../openrouter-key.js";
import { logger } from "../logger.js";
import { OpenRouterError, type OpenRouterProviderInfo } from "../openrouter.js";
import type { BatchResult, OpState } from "../types.js";
import { isScaleDownModel, SCALEDOWN_PRICE_PER_TOKEN, scaleDownTagImage } from "../scaledown.js";
import {
  buildImageTaggingMessages,
  buildImageTaggingPrompt,
  clearPromptCache,
  callTagAssetModel,
  fetchImageData,
} from "./ai-tagging-shared.js";
import { asJson, storedObject, type TableInsert } from "../db-values.js";

const AI_TIMEOUT_MS = 60_000;
// Muse reasons before answering and routinely needs well over a minute.
const META_TIMEOUT_MS = 300_000;
const ASSETS_PER_BATCH = 2;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SLOTS = ["a", "b", "c", "d", "e"] as const;
type Slot = typeof SLOTS[number];

type BakeoffRun = {
  id: string;
  model_a: string;
  model_b: string;
  model_c: string;
  model_d: string | null;
  model_e: string | null;
  asset_ids: string[];
};

type BakeoffAsset = {
  id: string;
  filename: string | null;
  relative_path: string | null;
  file_type: string | null;
  tags: string[] | null;
  thumbnail_url: string | null;
  licensor_id: string | null;
  property_id: string | null;
  sku: string | null;
  division_code: string | null;
};

function validUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

function normalizeTags(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v
    .filter((tag): tag is string => typeof tag === "string")
    .map((tag) => tag.trim().toLowerCase())
    .filter(Boolean))]
    .slice(0, 30);
}

function normalizeName(v: string): string {
  return v.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

function normalizeNameList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v
    .filter((name): name is string => typeof name === "string")
    .map((name) => name.trim())
    .filter(Boolean))]
    .slice(0, 20);
}

function textHasName(text: string, name: string): boolean {
  const normalizedText = ` ${normalizeName(text)} `;
  const normalizedName = normalizeName(name);
  return normalizedName.length > 0 && normalizedText.includes(` ${normalizedName} `);
}

function propertyEvidence(propertyName: string | null, evidenceText: string): boolean {
  if (!propertyName) return false;
  const normalized = normalizeName(propertyName)
    .replace(/\b(classic|asset|franchise|program|literary|series)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return false;
  if (textHasName(evidenceText, propertyName)) return true;
  const tokens = normalized.split(" ").filter((token) => token.length >= 4);
  const matches = tokens.filter((token) => textHasName(evidenceText, token)).length;
  return tokens.length <= 1 ? matches === 1 : matches >= 2;
}

// A shared core.character with the properties it is currently linked to.
type CharacterRow = {
  id: string;
  name: string;
  licensor_id: string | null;
  property_ids: string[];
};

type CoreCharacterRecord = {
  id: string;
  name: string;
  status?: string | null;
  licensor_id: string | null;
  property_character_associations?: Array<{ property_id: string; is_current: boolean | null }> | null;
};

const CORE_CHARACTER_SELECT = "id, name, status, licensor_id, property_character_associations(property_id, is_current)";

// Archived or deleted shared characters are never offered or accepted.
function usableCharacter(row: CoreCharacterRecord | null | undefined): row is CoreCharacterRecord {
  return !!row?.id && !!row.name && !["archived", "deleted"].includes(row.status ?? "");
}

function toCharacterRow(row: CoreCharacterRecord): CharacterRow {
  return {
    id: row.id,
    name: row.name,
    licensor_id: row.licensor_id,
    property_ids: (row.property_character_associations ?? []).filter((a) => a.is_current !== false).map((a) => a.property_id),
  };
}

type ModelPricing = {
  prompt: number | null;
  completion: number | null;
};

// Standard Messages API prices in USD per token.
const ANTHROPIC_PRICE_SOURCE = "https://platform.claude.com/docs/en/about-claude/pricing";
const ANTHROPIC_PRICES = new Map<string, ModelPricing>([
  ["claude-fable-5-2", { prompt: 8e-6, completion: 40e-6 }],
  ["claude-fable-5-1", { prompt: 10e-6, completion: 50e-6 }],
  ["claude-fable-5", { prompt: 10e-6, completion: 50e-6 }],
  ["claude-mythos-5-2", { prompt: 8e-6, completion: 40e-6 }],
  ["claude-mythos-5-1", { prompt: 10e-6, completion: 50e-6 }],
  ["claude-mythos-5", { prompt: 10e-6, completion: 50e-6 }],
  ["claude-opus-5-5", { prompt: 4e-6, completion: 20e-6 }],
  ["claude-sonnet-5-5", { prompt: 2e-6, completion: 10e-6 }],
  ["claude-sonnet-5", { prompt: 2e-6, completion: 10e-6 }],
  ["claude-haiku-5-5", { prompt: 0.1e-6, completion: 0.5e-6 }],
  ["claude-haiku-4-5", { prompt: 1e-6, completion: 5e-6 }],
  ["claude-sonnet-4-5", { prompt: 3e-6, completion: 15e-6 }],
  ["claude-sonnet-4", { prompt: 3e-6, completion: 15e-6 }],
  ["claude-sonnet-4-6", { prompt: 3e-6, completion: 15e-6 }],
  ["claude-opus-5", { prompt: 5e-6, completion: 25e-6 }],
  ["claude-opus-4-8", { prompt: 5e-6, completion: 25e-6 }],
  ["claude-opus-4-7", { prompt: 5e-6, completion: 25e-6 }],
  ["claude-opus-4-6", { prompt: 5e-6, completion: 25e-6 }],
  ["claude-opus-4-5", { prompt: 5e-6, completion: 25e-6 }],
  ["claude-opus-4-1", { prompt: 15e-6, completion: 75e-6 }],
  ["claude-opus-4", { prompt: 15e-6, completion: 75e-6 }],
]);

function anthropicPricing(modelId: string, promptTokens = 0): ModelPricing | undefined {
  const model = modelId.trim().slice(ANTHROPIC_DIRECT_PREFIX.length).trim().replace(/-\d{8}$/, "");
  if (model === "claude-haiku-5-5" && promptTokens > 100_000) {
    return { prompt: 0.5e-6, completion: 2.5e-6 };
  }
  return ANTHROPIC_PRICES.get(model);
}

function providerInfoFromError(error: unknown): OpenRouterProviderInfo | undefined {
  if (error instanceof OpenRouterError) return error.providerInfo;
  const maybe = error as Error & { providerInfo?: OpenRouterProviderInfo };
  return maybe?.providerInfo;
}

let pricingCache: { fetchedAt: number; prices: Map<string, ModelPricing> } | null = null;

function parsePrice(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

async function getOpenRouterPrices(apiKey: string): Promise<Map<string, ModelPricing>> {
  const now = Date.now();
  if (pricingCache && now - pricingCache.fetchedAt < 10 * 60 * 1000) return pricingCache.prices;

  const resp = await fetch("https://openrouter.ai/api/v1/models/user", {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!resp.ok) throw new Error(`OpenRouter model pricing HTTP ${resp.status}: ${(await resp.text()).slice(0, 200)}`);

  const payload = await resp.json() as { data?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>;
  const items = Array.isArray(payload) ? payload : Array.isArray(payload.data) ? payload.data : [];
  const prices = new Map<string, ModelPricing>();
  for (const item of items) {
    const id = typeof item.id === "string" ? item.id : null;
    const pricing = item.pricing as Record<string, unknown> | undefined;
    if (!id || !pricing) continue;
    prices.set(id, {
      prompt: parsePrice(pricing.prompt),
      completion: parsePrice(pricing.completion),
    });
  }

  pricingCache = { fetchedAt: now, prices };
  return prices;
}

function computeCostUsd(usage: { prompt_tokens?: number; completion_tokens?: number } | undefined, pricing: ModelPricing | undefined): number | null {
  const promptTokens = usage?.prompt_tokens;
  const completionTokens = usage?.completion_tokens;
  if (!pricing || typeof promptTokens !== "number" || typeof completionTokens !== "number") return null;
  if (pricing.prompt === null || pricing.completion === null) return null;
  return (promptTokens * pricing.prompt) + (completionTokens * pricing.completion);
}

async function resolveNames(characterIds: string[], propertyId: string | null): Promise<{ characterNames: string[]; propertyName: string | null }> {
  const client = db();
  const [charsRes, propRes] = await Promise.all([
    characterIds.length > 0
      ? client.schema("core").from("character").select("id, name").in("id", characterIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }>, error: null }),
    propertyId
      ? client.schema("core").from("property").select("name").eq("id", propertyId).maybeSingle()
      : Promise.resolve({ data: null as { name: string } | null, error: null }),
  ]);
  return {
    characterNames: (rowOrThrow(charsRes, "the character names") ?? []).map((c: { name: string }) => c.name),
    propertyName: rowOrThrow(propRes, "the property name")?.name ?? null,
  };
}

async function loadProperty(propertyId: string | null): Promise<{ id: string; name: string; licensor_id: string | null } | null> {
  if (!propertyId) return null;
  return rowOrThrow(
    await db().schema("core").from("property").select("id, name, licensor_id").eq("id", propertyId).maybeSingle(),
    "the property",
  );
}

async function loadCharactersByIds(characterIds: string[]): Promise<CharacterRow[]> {
  if (characterIds.length === 0) return [];
  const data = rowOrThrow(
    await db().schema("core").from("character").select(CORE_CHARACTER_SELECT).in("id", characterIds),
    "the characters",
  );
  return ((data ?? []) as unknown as CoreCharacterRecord[]).filter(usableCharacter).map(toCharacterRow);
}

// Resolve names against the shared list (core.character and its aliases),
// scoped to the licensor when one is known.
async function resolveCharacterNameCandidates(names: string[], preferredPropertyId: string | null, licensorId: string | null, collectUnresolved = true): Promise<{
  rows: CharacterRow[];
  unresolved: string[];
}> {
  const client = db();
  const rows: CharacterRow[] = [];
  const unresolved: string[] = [];
  const seenIds = new Set<string>();

  for (const name of names) {
    const trimmed = name.trim();
    if (!trimmed || normalizeName(trimmed).length < 3) continue;

    let byName = client.schema("core").from("character").select(CORE_CHARACTER_SELECT).ilike("name", trimmed);
    if (licensorId) byName = byName.eq("licensor_id", licensorId);
    let byAlias = client.schema("core").from("character_alias").select(`alias, character:character_id(${CORE_CHARACTER_SELECT})`).ilike("alias", trimmed);
    if (licensorId) byAlias = byAlias.eq("licensor_id", licensorId);
    const [namedRes, aliasedRes] = await Promise.all([byName.limit(25), byAlias.limit(25)]);
    const named = rowOrThrow(namedRes, "the characters");
    const aliased = rowOrThrow(aliasedRes, "the character aliases");

    const found = new Map<string, CoreCharacterRecord>();
    for (const row of (named ?? []) as unknown as CoreCharacterRecord[]) {
      if (usableCharacter(row) && normalizeName(row.name) === normalizeName(trimmed)) found.set(row.id, row);
    }
    for (const row of (aliased ?? []) as unknown as Array<{ alias: string; character: CoreCharacterRecord | null }>) {
      if (usableCharacter(row.character) && normalizeName(row.alias) === normalizeName(trimmed)) found.set(row.character.id, row.character);
    }
    const candidates = [...found.values()].map(toCharacterRow);
    const preferred = preferredPropertyId
      ? candidates.filter((candidate) => candidate.property_ids.includes(preferredPropertyId))
      : candidates;
    const usable = preferred.length > 0 ? preferred : candidates;

    if (usable.length === 1) {
      const [match] = usable;
      if (!seenIds.has(match.id)) {
        seenIds.add(match.id);
        rows.push(match);
      }
    } else if (collectUnresolved && usable.length === 0) {
      unresolved.push(trimmed);
    } else if (collectUnresolved) {
      unresolved.push(`${trimmed} (ambiguous)`);
    }
  }

  return { rows, unresolved };
}

async function normalizeModelTaxonomy(asset: BakeoffAsset, output: Record<string, unknown>, tags: string[]) {
  const rawCharacterIds = Array.isArray(output.character_ids)
    ? (output.character_ids as unknown[]).filter(validUuid)
    : [];
  const rawPropertyId = validUuid(output.property_id) ? output.property_id : null;
  const aiDescription = typeof output.ai_description === "string" ? output.ai_description : "";
  const explicitCharacterNames = normalizeNameList(output.character_names);
  const evidenceText = [aiDescription, tags.join(" "), explicitCharacterNames.join(" ")].join(" ");

  const rawProperty = await loadProperty(rawPropertyId);
  const debug: Record<string, unknown> = {};
  let propertyId: string | null = null;

  if (rawPropertyId && rawProperty) {
    if (asset.property_id === rawPropertyId || propertyEvidence(rawProperty.name, evidenceText)) {
      propertyId = rawPropertyId;
    } else {
      debug.rejected_property = { id: rawPropertyId, name: rawProperty.name, reason: "not supported by model text evidence" };
    }
  }

  const idRows = await loadCharactersByIds(rawCharacterIds);
  const acceptedIdRows = idRows.filter((row) => {
    if (propertyId) return row.property_ids.includes(propertyId);
    if (asset.property_id) return row.property_ids.includes(asset.property_id);
    return textHasName(aiDescription, row.name);
  });

  if (rawCharacterIds.length !== acceptedIdRows.length) {
    const acceptedIds = new Set(acceptedIdRows.map((row) => row.id));
    debug.rejected_character_ids = rawCharacterIds.filter((id) => !acceptedIds.has(id));
  }

  const licensorId = asset.licensor_id ?? rawProperty?.licensor_id ?? null;
  const [{ rows: explicitNameRows, unresolved }, { rows: tagNameRows }] = await Promise.all([
    resolveCharacterNameCandidates(explicitCharacterNames, propertyId ?? asset.property_id ?? null, licensorId, true),
    resolveCharacterNameCandidates(tags, propertyId ?? asset.property_id ?? null, licensorId, false),
  ]);
  if (unresolved.length > 0) debug.unresolved_character_names = unresolved;

  const mergedRows: CharacterRow[] = [];
  const seenIds = new Set<string>();
  for (const row of [...acceptedIdRows, ...explicitNameRows, ...tagNameRows]) {
    if (!seenIds.has(row.id)) {
      seenIds.add(row.id);
      mergedRows.push(row);
    }
  }

  if (!propertyId && mergedRows.length > 0) {
    const propertyIds = [...new Set(mergedRows.flatMap((row) => row.property_ids))];
    if (propertyIds.length === 1) propertyId = propertyIds[0];
  }

  return {
    characterIds: mergedRows.map((row) => row.id),
    propertyId,
    debug,
  };
}

async function upsertBakeoffResult(row: TableInsert<"ai_tag_bakeoff_results">) {
  okOrThrow(
    await db().from("ai_tag_bakeoff_results").upsert(row, { onConflict: "run_id,asset_id,model_slot" }),
    "the bake-off answer",
  );
}

/**
 * Pick the highest-resolution rendition available to the cloud worker.
 *
 * For PDFs the render agents upload a 1500px hi-res page image and record its
 * URL on `pdf_text_samples.thumbnail_url` (see windows-agent pdf-backfill).
 * That is the only larger-than-800px rendition reachable from the worker —
 * raster originals live on the on-prem source share and are never uploaded to
 * Spaces, so raster assets fall back to the 800px `assets.thumbnail_url`.
 */
async function resolveBakeoffImageUrl(asset: BakeoffAsset): Promise<{ url: string; rendition: string } | null> {
  const sample = rowOrThrow(
    await db()
      .from("pdf_text_samples")
      .select("thumbnail_url")
      .eq("asset_id", asset.id)
      .not("thumbnail_url", "is", null)
      .order("sampled_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    "the page picture",
  );
  const hires = typeof sample?.thumbnail_url === "string" ? sample.thumbnail_url.trim() : "";
  if (hires) return { url: hires, rendition: "pdf_hires_1500" };
  if (asset.thumbnail_url) return { url: asset.thumbnail_url, rendition: "thumbnail_800" };
  return null;
}

async function runModel(runId: string, asset: BakeoffAsset, slot: Slot, modelId: string, prompt: string, image: { base64: string; mimeType: string }, rendition: string, apiKey: string, prices: Map<string, ModelPricing>) {
  await upsertBakeoffResult({
    run_id: runId,
    asset_id: asset.id,
    model_slot: slot,
    model_id: modelId,
    status: "running",
    prompt_tokens: null,
    completion_tokens: null,
    total_tokens: null,
    cost_usd: null,
    pricing_snapshot: null,
    error_message: null,
    updated_at: new Date().toISOString(),
  });

  const directAnthropic = isAnthropicDirectModel(modelId);
  let pricing = directAnthropic ? anthropicPricing(modelId) : isScaleDownModel(modelId)
    ? { prompt: SCALEDOWN_PRICE_PER_TOKEN, completion: 0 }
    : prices.get(modelId);
  const pricingSnapshot = () => pricing ? {
    source: directAnthropic ? ANTHROPIC_PRICE_SOURCE : "openrouter.models.user",
    fetched_at: new Date(directAnthropic ? Date.now() : pricingCache?.fetchedAt ?? Date.now()).toISOString(),
    prompt_per_token: pricing.prompt,
    completion_per_token: pricing.completion,
  } : null;
  const started = Date.now();
  let answer;
  try {
    answer = isScaleDownModel(modelId)
      ? { ...(await scaleDownTagImage(modelId, prompt, image, AI_TIMEOUT_MS)), outputMode: "scaledown_summary_json", providerInfo: undefined, retryCount: 0, attempts: [], droppedTags: undefined }
      : await callTagAssetModel(
        apiKey,
        modelId,
        buildImageTaggingMessages(prompt, image, "Analyze this design asset image and return structured tags matching the tag_asset schema."),
        isMetaDirectModel(modelId) ? META_TIMEOUT_MS : AI_TIMEOUT_MS,
        4000,
      );
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const providerInfo = providerInfoFromError(e);
    const attempts = (e as { attempts?: unknown[] })?.attempts ?? [];
    logger.warn("ai-tag-bakeoff: model failed", { runId, assetId: asset.id, slot, modelId, error: msg });
    await upsertBakeoffResult({
      run_id: runId,
      asset_id: asset.id,
      model_slot: slot,
      model_id: modelId,
      status: "failed",
      latency_ms: Date.now() - started,
      pricing_snapshot: pricingSnapshot(),
      raw_output: asJson({
        _popdam_provider: providerInfo,
        _popdam_output_attempts: attempts,
        _popdam_failure_stage: "structured_output",
      }),
      error_message: msg.slice(0, 500),
      updated_at: new Date().toISOString(),
    });
    return { ok: false as const, error: msg };
  }

  const { tagData: output, usage, outputMode, providerInfo, retryCount, attempts, droppedTags } = answer;
  if (directAnthropic) pricing = anthropicPricing(modelId, usage?.prompt_tokens);
  const paid = {
    run_id: runId, asset_id: asset.id, model_slot: slot, model_id: modelId,
    raw_output: { ...output, _popdam_output_mode: outputMode, _popdam_output_attempts: attempts, _popdam_provider: providerInfo, _popdam_retry_count: retryCount, _popdam_image_rendition: rendition, ...(droppedTags?.length ? { _popdam_dropped_tags: droppedTags } : {}) },
    latency_ms: Date.now() - started,
    prompt_tokens: usage?.prompt_tokens ?? null,
    completion_tokens: usage?.completion_tokens ?? null,
    total_tokens: usage?.total_tokens ?? null,
    cost_usd: computeCostUsd(usage, pricing),
    pricing_snapshot: pricingSnapshot(),
  };
  try {
    return await finishAnswer(asset, paid);
  } catch (error) {
    // Preserve the paid response for the next tick. A lost acknowledgement
    // must never downgrade a successful write.
    okOrThrow(
      await db().from("ai_tag_bakeoff_results")
        .update({ ...paid, raw_output: asJson({ ...paid.raw_output, _popdam_pending: true }), updated_at: new Date().toISOString() })
        .eq("run_id", runId).eq("asset_id", asset.id).eq("model_slot", slot).eq("status", "running"),
      "the pending bake-off answer",
    );
    throw error;
  }
}

async function finishAnswer(asset: BakeoffAsset, paid: Omit<TableInsert<"ai_tag_bakeoff_results">, "raw_output"> & { raw_output: Record<string, unknown> }) {
  const output = { ...paid.raw_output };
  delete output._popdam_pending;
  const tags = normalizeTags(
    Array.isArray(output.asset_tags)
      ? output.asset_tags.map((item) => item && typeof item === "object" ? (item as Record<string, unknown>).tag : null)
      : [],
  );
  const { characterIds, propertyId, debug } = await normalizeModelTaxonomy(asset, output, tags);
  const { characterNames, propertyName } = await resolveNames(characterIds, propertyId);
  await upsertBakeoffResult({
    ...paid,
    status: "succeeded",
    tags,
    ai_description: typeof output.ai_description === "string" ? output.ai_description : null,
    character_ids: characterIds,
    character_names: characterNames,
    property_id: propertyId,
    property_name: propertyName,
    raw_output: asJson(Object.keys(debug).length ? { ...output, _popdam_debug: debug } : output),
    error_message: null,
    updated_at: new Date().toISOString(),
  });
  return { ok: true as const };
}

async function markStaleRunningResults(runId: string) {
  const cutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { error } = await db()
    .from("ai_tag_bakeoff_results")
    .update({
      status: "failed",
      error_message: "Stale running result: no final result was written within 10 minutes",
      updated_at: new Date().toISOString(),
    })
    .eq("run_id", runId)
    .eq("status", "running")
    .lt("updated_at", cutoff);
  if (error) logger.warn("ai-tag-bakeoff: failed to mark stale running results", { runId, error: error.message });
}

export async function handleAiTagBakeoff(opState: OpState): Promise<BatchResult> {
  const colabConsumerId = `ai-tag-bakeoff:${opState.params?.run_id}`;
  return runColabConsumerPage(colabConsumerId, "ai_tag_bakeoff_completed", () =>
    handleAiTagBakeoffPage(colabConsumerId, opState));
}

async function handleAiTagBakeoffPage(colabConsumerId: string, opState: OpState): Promise<BatchResult> {
  if (!opState.cursor && !opState.external_job) clearPromptCache();
  const client = db();
  const runId = typeof opState.params?.run_id === "string" ? opState.params.run_id : null;
  if (!runId) return { ok: false, done: false, error: "run_id param is required" };

  const { data: run, error: runErr } = await client
    .from("ai_tag_bakeoff_runs")
    .select("id, model_a, model_b, model_c, model_d, model_e, asset_ids")
    .eq("id", runId)
    .single();
  if (runErr || !run) return { ok: false, done: false, error: runErr?.message ?? "Bake-off run not found" };

  const typedRun = run as BakeoffRun;
  const cursor = typeof opState.cursor === "number" ? opState.cursor : 0;
  const assetIds = typedRun.asset_ids ?? [];
  const batchIds = assetIds.slice(cursor, cursor + ASSETS_PER_BATCH);

  // Batch-only variants (OpenRouter or direct Gemini) cannot answer the
  // synchronous bake-off. Refuse the run before it is marked running, and mark
  // the run failed, instead of leaving it "running" or silently dropping a slot.
  const requestedModels = [typedRun.model_a, typedRun.model_b, typedRun.model_c, typedRun.model_d, typedRun.model_e];
  if (requestedModels.some((modelId) => typeof modelId === "string" && modelId.trim().endsWith(":batch"))) {
    const message = "Batch-only models are only supported for production Image Tagging, not bake-offs";
    const marked = await client.from("ai_tag_bakeoff_runs").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", runId);
    return { ok: false, done: false, error: marked.error ? `${message}; the run could not be marked failed: ${marked.error.message}` : message };
  }

  const activeRunModels = requestedModels.filter((m): m is string => typeof m === "string" && m.trim().length > 0);
  const needsOpenRouter = activeRunModels.some((model) => !(
    isAnthropicDirectModel(model) || isOpenAiDirectModel(model) || isMetaDirectModel(model) ||
    isColabDirectModel(model) || isScaleDownModel(model)
  ));
  const apiKey = needsOpenRouter ? await getOpenRouterApiKey() : "";
  if (needsOpenRouter && !apiKey) return { ok: false, done: false, error: "No AI API key configured (set the OpenRouter key in PopDAM Settings \u2192 APIs)" };
  await markStaleRunningResults(runId);

  if (cursor === 0) {
    okOrThrow(
      await client.from("ai_tag_bakeoff_runs").update({ status: "running", updated_at: new Date().toISOString() }).eq("id", runId),
      "the bake-off run",
    );
  }

  const bakeoffUsesColab = activeRunModels.some(isColabDirectModel);
  if (bakeoffUsesColab) markColabConsumerActive(colabConsumerId);

  if (batchIds.length === 0) {
    okOrThrow(
      await client.from("ai_tag_bakeoff_runs").update({
        status: "completed",
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("id", runId),
      "the bake-off run",
    );
    return { ok: true, done: true, total_count: assetIds.length * activeRunModels.length, evaluated: 0, failed: 0, nextOffset: cursor };
  }

  const { data: assets, error: assetErr } = await client
    .from("assets")
    .select("id, filename, relative_path, file_type, tags, thumbnail_url, licensor_id, property_id, sku, division_code, style_group_id")
    .in("id", batchIds);
  if (assetErr) return { ok: false, done: false, error: assetErr.message };

  let evaluated = 0;
  let failed = 0;
  const failureSamples: Array<{ at: string; asset_id: string; filename: string; relative_path: string; error: string }> = [];
  const models: Array<[Slot, string]> = SLOTS
    .map((slot, index): [Slot, string | null] => [slot, requestedModels[index] ?? null])
    .filter((entry): entry is [Slot, string] => typeof entry[1] === "string" && entry[1].trim().length > 0);
  let prices = new Map<string, ModelPricing>();
  if (apiKey) {
    try {
      prices = await getOpenRouterPrices(apiKey);
    } catch (e) {
      logger.warn("ai-tag-bakeoff: failed to fetch current OpenRouter pricing", { error: e instanceof Error ? e.message : String(e) });
    }
  }

  // A re-queued run only fills in answers that have not succeeded yet, so a
  // retry never re-pays for (or overwrites) a model's existing answer.
  const savedRows = rowOrThrow(
    await client
      .from("ai_tag_bakeoff_results")
      .select("run_id, asset_id, model_slot, model_id, raw_output, latency_ms, prompt_tokens, completion_tokens, total_tokens, cost_usd, pricing_snapshot")
      .eq("run_id", runId)
      .or("status.eq.succeeded,raw_output->>_popdam_pending.eq.true")
      .in("asset_id", batchIds),
    "the answers this run already has",
  );
  for (const asset of (assets ?? []) as BakeoffAsset[]) {
    const pending = models.filter(([slot]) => !savedRows?.some(row => row.asset_id === asset.id && row.model_slot === slot));
    for (const row of savedRows ?? []) {
      const rawOutput = storedObject(row.raw_output);
      if (row.asset_id === asset.id && rawOutput?._popdam_pending) await finishAnswer(asset, { ...row, raw_output: rawOutput });
    }
    evaluated += models.length - pending.length;
    if (pending.length === 0) continue;
    const source = await resolveBakeoffImageUrl(asset);
    if (!source) {
      failed += pending.length;
      failureSamples.push({ at: new Date().toISOString(), asset_id: asset.id, filename: asset.filename ?? "", relative_path: asset.relative_path ?? "", error: "No image URL" });
      continue;
    }
    let prompt, image;
    try {
      [prompt, image] = await Promise.all([buildImageTaggingPrompt(asset), fetchImageData(source.url)]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      failed += pending.length;
      failureSamples.push({ at: new Date().toISOString(), asset_id: asset.id, filename: asset.filename ?? "", relative_path: asset.relative_path ?? "", error: msg.slice(0, 500) });
      continue;
    }
    for (const [slot, modelId] of pending) {
      const result = await runModel(runId, asset, slot, modelId, prompt, image, source.rendition, apiKey, prices);
      if (result.ok) evaluated++;
      else {
        failed++;
        failureSamples.push({ at: new Date().toISOString(), asset_id: asset.id, filename: asset.filename ?? "", relative_path: asset.relative_path ?? "", error: result.error?.slice(0, 500) ?? "AI call failed" });
      }
    }
  }

  const nextOffset = cursor + batchIds.length;
  const done = nextOffset >= assetIds.length;
  if (done) {
    okOrThrow(
      await client.from("ai_tag_bakeoff_runs").update({
        status: failed > 0 && evaluated === 0 ? "failed" : "completed",
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("id", runId),
      "the bake-off run",
    );
  }

  return {
    ok: true,
    done,
    evaluated,
    failed,
    failure_samples: failureSamples.slice(-50),
    total_count: assetIds.length * models.length,
    nextOffset,
  };
}
