// `ai-tag-popsg`: AI image tagging for PopSG style-guide files, reusing the
// PopDAM tagger's model call (Straitly share route, OpenRouter fallback,
// missing-tag host retry, 60 s ladder budget — KNOWN_QUIRKS #83). Results go to
// style_guide_file_tags (source `vision_ai`) and style_guide_tagging_state
// (pipeline `vision`). Settings live in admin_config.AI_TAG_POPSG_RUN, shaped
// like AI_TAG_PARALLEL_RUN; its run_id must equal the operation's run_id.
import { db } from "../supabase.js";
import { logger } from "../logger.js";
import { isCreditExhaustedError } from "../ai-endpoint-route.js";
import { isOpenRouterLimitError, OpenRouterError, ZaiCodingError } from "../openrouter.js";
import { isMetaDirectModel, MetaModelApiError } from "../meta-model-api.js";
import { ColabVisionApiError } from "../colab-vision-api.js";
import type { OutputAttempt } from "../structured-output.js";
import type { BatchResult, OpState } from "../types.js";
import { isValidAutoResumeCursor } from "../operation-retry.js";
import { rowOrThrow } from "../db-result.js";
import { parallelModel, type ParallelTagRun } from "./ai-tag-parallel.js";
import { callAlongTaggingRoute, TaggingRefusedError, withMetaRefusalNoted, type VisionModels } from "../meta-refusal.js";
import { assignedVisionModels, isProviderRulesUnavailable, settledPool, isRetryableStructuredOutputError } from "./ai-tagging.js";
import {
  buildImageTaggingMessages, callTagAssetModel, fetchImageData,
  getAiTaggingApiKey, isTagProviderContentFilterRefusal, TAG_LADDER_BUDGET_MS,
} from "./ai-tagging-shared.js";
import { normalizePopSGTag, type PopSGTagFacet } from "./popsg-tags.js";
import { cachedLoader, loadPopSGCatalog, loadPopSGFileScrapeCharacters, readAll, resolvePopSGGuide, type PopSGGuide } from "./popsg-catalog-guide.js";
import {
  buildPopSGTaggingSystemPrompt, isApprovedPopSGVisualCollisionTag, POPSG_TAG_SCHEMA_NAME,
  popSGTagSchemaForCharacters, validatePopSGTagData,
} from "./popsg-tag-contract.js";
import { asJson } from "../db-values.js";

export const POPSG_VISION_RULE_VERSION = "vision-v2";
export const POPSG_AI_TAG_CONFIG_KEY = "AI_TAG_POPSG_RUN";
export const TERMINAL_ERROR_CODES = new Set(["content_filtered", "image_unavailable"]);
const AI_TIMEOUT_MS = 60_000;
const MAX_ATTEMPTS = 3;
const PAGE_MULTIPLIER = 4;
const SAMPLE_ID_LIMIT = 300;
// Keep each ID predicate within the worker's database URL limit.
const SAMPLE_QUERY_ID_LIMIT = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PopSGVisionFile {
  id: string; filename: string; relative_path: string; file_extension: string | null;
  licensor_name: string | null; property_folder: string | null; style_guide_folder: string | null; thumbnail_url: string;
}
export type PopSGTagOutcome = { outcome: "tagged" | "failed" | "unavailable" | "refused"; error?: string };

const FACETS: Record<string, PopSGTagFacet> = { file_type: "asset_type", color: "color", technique: "style", scene: "theme" };

export interface LicensedNameCatalog {
  licensors: ReadonlySet<string>;
  properties: ReadonlySet<string>;
  multiWordCharacters: ReadonlySet<string>;
  singleWordCharacters: ReadonlySet<string>;
}

const emptyCatalog: LicensedNameCatalog = {
  licensors: new Set(), properties: new Set(), multiWordCharacters: new Set(), singleWordCharacters: new Set(),
};

/** True when `tag` contains `name` as whole words. */
function containsName(tag: string, name: string): boolean {
  return tag === name || ` ${tag} `.includes(` ${name} `);
}

/** Map catalog selections and filtered visual terms onto PopSG tag rows. */
export function popsgVisionTags(tagData: Record<string, unknown>, model: string, licensedNames: LicensedNameCatalog | ReadonlySet<string> = emptyCatalog,
  guide: Pick<PopSGGuide, "characters"> & Partial<Pick<PopSGGuide, "allowedNames">> = { characters: [] },
  brandNames: ReadonlySet<string> = emptyCatalog.licensors) {
  let blockedNames: string[];
  let singleWordCharacters: string[];
  if ("licensors" in licensedNames) {
    blockedNames = [...licensedNames.licensors, ...licensedNames.properties, ...licensedNames.multiWordCharacters];
    singleWordCharacters = [...licensedNames.singleWordCharacters];
  } else {
    blockedNames = [...brandNames];
    singleWordCharacters = [];
    for (const name of licensedNames) {
      if (brandNames.has(name)) continue;
      (name.includes(" ") ? blockedNames : singleWordCharacters).push(name);
    }
  }
  const seen = new Set<string>();
  const rows: Array<{ normalized: string; display_name: string; facet: PopSGTagFacet; confidence: number; evidence: Record<string, unknown> }> = [];
  const byId = new Map(guide.characters.map(c => [c.id.toLowerCase(), c]));
  for (const id of (Array.isArray(tagData.character_ids) ? tagData.character_ids : []) as unknown[]) {
    const c = typeof id === "string" ? byId.get(id.toLowerCase()) : undefined;
    const normalized = c ? normalizePopSGTag(c.name) : "";
    if (!c || !normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    rows.push({ normalized, display_name: c.name.slice(0, 200), facet: "character", confidence: 0.9, evidence: { character_id: c.id, source: "catalog_candidate", model } });
  }
  for (const item of (Array.isArray(tagData.asset_tags) ? tagData.asset_tags : []) as Array<Record<string, unknown>>) {
    const display = typeof item?.tag === "string" ? item.tag.trim() : "";
    const normalized = normalizePopSGTag(display);
    if (!normalized || seen.has(normalized)) continue;
    if (blockedNames.some(name => containsName(normalized, name))) continue;
    if (!isApprovedPopSGVisualCollisionTag(item.category, normalized)
      && singleWordCharacters.some(name => containsName(normalized, name))) continue;
    seen.add(normalized);
    const c = Number(item.confidence);
    rows.push({
      normalized, display_name: display.slice(0, 200), facet: FACETS[String(item.category)] ?? "other",
      confidence: Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0.8,
      evidence: { category: item.category ?? null, evidence: item.evidence ?? null, model },
    });
  }
  return rows;
}

export async function loadLicensedNamesFromClient(client: ReturnType<typeof db> = db()): Promise<LicensedNameCatalog> {
  const core = client.schema("core");
  const licensorRows = await readAll<{ name: string }>(
    (from, to) => core.from("licensor").select("name").order("id").range(from, to), "licensor names");
  const propertyRows = await readAll<{ name: string; short_name: string | null; nickname: string | null; submission_property_name: string | null }>(
    (from, to) => core.from("property").select("name, short_name, nickname, submission_property_name").order("id").range(from, to), "property names");
  const characterRows = await readAll<{ name: string }>(
    (from, to) => core.from("character").select("name").order("id").range(from, to), "character names");
  const aliasRows = await readAll<{ alias: string }>(
    (from, to) => core.from("character_alias").select("alias").order("id").range(from, to), "character aliases");

  const normalizeNames = (names: Array<string | null>) => names.map(name => normalizePopSGTag(name ?? "")).filter(name => name.length >= 3);
  const licensors = new Set(normalizeNames(licensorRows.map(row => row.name)));
  const properties = new Set(normalizeNames(propertyRows.flatMap(row => [row.name, row.short_name, row.nickname, row.submission_property_name])));
  const multiWordCharacters = new Set<string>();
  const singleWordCharacters = new Set<string>();
  for (const name of normalizeNames([...characterRows.map(row => row.name), ...aliasRows.map(row => row.alias)])) {
    (name.includes(" ") ? multiWordCharacters : singleWordCharacters).add(name);
  }
  return { licensors, properties, multiWordCharacters, singleWordCharacters };
}

export const loadLicensedNames = cachedLoader("licensed names", () => loadLicensedNamesFromClient());

async function saveTags(file: PopSGVisionFile, tagData: Record<string, unknown>, model: string, attempts: number, guide: PopSGGuide) {
  const client = db();
  const rows = popsgVisionTags(tagData, model, await loadLicensedNames(), guide);
  if (!rows.length) throw new Error("No usable tags");
  const names = rows.map(r => r.normalized);
  const inserted = await client.from("style_guide_tags").upsert(
    rows.map(r => ({ tag: r.normalized, normalized_tag: r.normalized, display_name: r.display_name, facet: r.facet })),
    { onConflict: "normalized_tag", ignoreDuplicates: true });
  if (inserted.error) throw new Error(`tag upsert: ${inserted.error.message}`);
  const found = await client.from("style_guide_tags").select("id, normalized_tag").in("normalized_tag", names);
  if (found.error) throw new Error(`tag lookup: ${found.error.message}`);
  const ids = new Map((found.data ?? []).map(t => [t.normalized_tag as string, t.id as string]));
  if (names.some(name => !ids.get(name))) throw new Error("Incomplete tag lookup");
  const links = rows.map(r => ({
    style_guide_file_id: file.id, tag_id: ids.get(r.normalized)!, source: "vision_ai", facet: r.facet,
    confidence: r.confidence, status: "accepted", evidence: asJson(r.evidence), inherited: false, rule_version: POPSG_VISION_RULE_VERSION,
  }));
  const saved = await client.from("style_guide_file_tags").upsert(links, { onConflict: "style_guide_file_id,tag_id,source,rule_version" });
  if (saved.error) throw new Error(`file tag insert: ${saved.error.message}`);
  const removed = await client.from("style_guide_file_tags").delete()
    .eq("style_guide_file_id", file.id).eq("source", "vision_ai")
    .or(`rule_version.neq.${POPSG_VISION_RULE_VERSION},tag_id.not.in.(${links.map(link => link.tag_id).join(",")})`);
  if (removed.error) throw new Error(`old tag delete: ${removed.error.message}`);
  await writeState(file.id, { status: "completed", candidate_count: rows.length, accepted_count: links.length, attempt_count: attempts, error_code: null, error_detail: null, completed_at: new Date().toISOString() });
}

async function writeState(fileId: string, fields: Record<string, unknown>) {
  const now = new Date().toISOString();
  const { error } = await db().from("style_guide_tagging_state").upsert({
    style_guide_file_id: fileId, pipeline: "vision", rule_version: POPSG_VISION_RULE_VERSION, started_at: now, updated_at: now, ...fields,
  }, { onConflict: "style_guide_file_id,pipeline" });
  if (error) throw new Error(`state write: ${error.message}`);
}

/** Per-host success/failure tally for overflow routing proof; logged at most once a minute. */
const hostTally = new Map<string, { ok: number; failed: number }>();
let hostTallyLoggedAt = Date.now();
export function resetPopSGHostTallyForTests(now = Date.now()): void {
  hostTally.clear();
  hostTallyLoggedAt = now;
}
export function recordPopSGHost(provider: string | null | undefined, ok: boolean, now = Date.now()): void {
  const key = provider || "unknown";
  const row = hostTally.get(key) ?? { ok: 0, failed: 0 };
  if (ok) row.ok++; else row.failed++;
  hostTally.set(key, row);
  if (now - hostTallyLoggedAt < 60_000) return;
  logger.info("ai-tag-popsg: hosts served", {
    hosts: Object.fromEntries(hostTally),
    window_ms: now - hostTallyLoggedAt,
    since: new Date(hostTallyLoggedAt).toISOString(),
  });
  hostTally.clear();
  hostTallyLoggedAt = now;
}

type HostInfo = { provider?: string | null; refusedProvider?: string | null; endpoint?: string | null };

function hostFromProviderInfo(info?: HostInfo | null): string | undefined {
  const host = info?.provider || info?.refusedProvider || info?.endpoint;
  return typeof host === "string" && host ? host : undefined;
}

function resolveHost(endpoint: unknown, info?: HostInfo | null): string | undefined {
  const ep = typeof endpoint === "string" && endpoint ? endpoint : undefined;
  if (ep && ep !== "openrouter") return ep;
  return hostFromProviderInfo(info) ?? ep;
}

function hostFromAttempt(attempt: OutputAttempt, fallbackHost?: string): string | undefined {
  return resolveHost(attempt.endpoint, attempt.providerInfo) ?? fallbackHost;
}

function hostFromError(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const err = error as { endpoint?: unknown; providerInfo?: HostInfo | null; name?: unknown };
  const resolved = resolveHost(err.endpoint, err.providerInfo);
  if (resolved) return resolved;
  if (error instanceof ZaiCodingError || err.name === "ZaiCodingError") return "zai-coding";
  if (error instanceof MetaModelApiError || err.name === "MetaModelApiError") return "meta-model-api";
  if (error instanceof ColabVisionApiError || err.name === "ColabVisionApiError") return "google-colab";
  return undefined;
}

function recordPopSGModelResult(result: { providerInfo?: HostInfo | null; attempts?: readonly OutputAttempt[] }): void {
  for (const attempt of result.attempts ?? []) {
    if (attempt.status === "failed") recordPopSGHost(hostFromAttempt(attempt), false);
  }
  const successAttempt = [...(result.attempts ?? [])].reverse().find(a => a.status === "success");
  const host = hostFromProviderInfo(result.providerInfo) ?? (successAttempt ? hostFromAttempt(successAttempt) : undefined);
  recordPopSGHost(host, true);
}

function recordPopSGModelError(error: unknown): void {
  const outerHost = hostFromError(error);
  const rawAttempts = error && typeof error === "object" ? (error as { attempts?: unknown }).attempts : undefined;
  const failedAttempts = Array.isArray(rawAttempts)
    ? (rawAttempts as OutputAttempt[]).filter(a => a && a.status !== "success")
    : [];
  if (failedAttempts.length > 0) {
    for (const attempt of failedAttempts) {
      recordPopSGHost(hostFromAttempt(attempt, outerHost), false);
    }
    return;
  }
  recordPopSGHost(outerHost, false);
}

export interface PopSGTagFileDeps {
  fetchImageData?: typeof fetchImageData;
  loadScrapeCharacters?: typeof loadPopSGFileScrapeCharacters;
  loadCatalog?: typeof loadPopSGCatalog;
  buildPrompt?: (context: Parameters<typeof buildPopSGTaggingSystemPrompt>[0]) => string | Promise<string>;
  getApiKey?: typeof getAiTaggingApiKey;
  callModel?: typeof callTagAssetModel;
  saveTags?: typeof saveTags;
  writeState?: typeof writeState;
}

export async function tagPopSGFile(
  file: PopSGVisionFile,
  model: string,
  attempts: number,
  scrapeCharacterIds?: readonly string[],
  deps: PopSGTagFileDeps = {},
  /** An automatic run's assigned models: the file then follows the ruled order when Meta refuses (#2312). */
  assigned?: VisionModels,
): Promise<PopSGTagOutcome> {
  const persistState = deps.writeState ?? writeState;
  let guide: PopSGGuide;
  let messages: ReturnType<typeof buildImageTaggingMessages>;
  let apiKey: Awaited<ReturnType<typeof getAiTaggingApiKey>>;
  let stage = "thumbnail_fetch";
  try {
    const image = await (deps.fetchImageData ?? fetchImageData)(file.thumbnail_url);
    stage = "tag_setup";
    const extraCharIds = scrapeCharacterIds ?? (await (deps.loadScrapeCharacters ?? loadPopSGFileScrapeCharacters)([file.id])).get(file.id) ?? [];
    guide = resolvePopSGGuide(file, await (deps.loadCatalog ?? loadPopSGCatalog)(), extraCharIds);
    const prompt = await (deps.buildPrompt ?? buildPopSGTaggingSystemPrompt)({
      filename: file.filename, fileExtension: file.file_extension, characters: guide.characters,
    });
    messages = buildImageTaggingMessages(prompt, image,
      "Analyze this style-guide artwork image and return structured tags matching the popsg_tag_asset schema.");
    apiKey = await (deps.getApiKey ?? getAiTaggingApiKey)(model);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const unavailable = stage === "thumbnail_fetch" && /HTTP (403|404)/.test(msg);
    await persistState(file.id, { status: "failed", attempt_count: attempts, error_code: unavailable ? "image_unavailable" : stage, error_detail: msg.slice(0, 300) });
    return { outcome: unavailable ? "unavailable" : "failed", error: msg.slice(0, 300) };
  }
  const started = Date.now();
  let lastError = "AI call failed";
  let contentFiltered = false;
  let tagResult: { tagData: Record<string, unknown> } | null = null;
  let usedModel = model;
  const catalogIds = guide.characters.map(c => c.id.toLowerCase());
  const callModel = (key: string, m: string) => {
    usedModel = m;
    return (deps.callModel ?? callTagAssetModel)(key, m, messages, AI_TIMEOUT_MS, 4000, undefined, catalogIds, isMetaDirectModel(m) ? key : undefined, {
      schemaName: POPSG_TAG_SCHEMA_NAME,
      schema: popSGTagSchemaForCharacters(catalogIds),
      validate(raw, droppedOut) {
        const { value, dropped } = validatePopSGTagData(raw, catalogIds);
        droppedOut.push(...dropped);
        return value;
      },
    });
  };
  // Administrator runs share Meta key retries but keep their selected model (#2312).
  const route = assigned ?? (isMetaDirectModel(model) ? { primary: model, fallback: null, providerPin: null } : undefined);
  const callRouted = async (m: string) => {
    if (!assigned && m !== model) throw new TaggingRefusedError();
    const key = await (deps.getApiKey ?? getAiTaggingApiKey)(m);
    return withMetaRefusalNoted(key, () => callModel(key, m));
  };
  for (let retry = 0; retry <= 1; retry++) {
    try {
      const result = route
        ? await callAlongTaggingRoute(route, callRouted, e => !isProviderRulesUnavailable(e))
        : await callModel(apiKey, model);
      recordPopSGModelResult(result);
      tagResult = result;
      break;
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      // The route has already tried any available backup. A final billing refusal costs no attempt.
      const creditRefused = assigned && isMetaDirectModel(assigned.primary) && e instanceof OpenRouterError
        && !isTagProviderContentFilterRefusal(e) && (isOpenRouterLimitError(e.status, e.body) || isCreditExhaustedError(e));
      if (e instanceof TaggingRefusedError || creditRefused) return { outcome: "refused", error: lastError };
      recordPopSGModelError(e);
      // Require a provider error so generic errors stay eligible for later passes (#1584).
      if (isTagProviderContentFilterRefusal(e)) {
        contentFiltered = true;
        break;
      }
      if (retry === 0 && Date.now() - started < TAG_LADDER_BUDGET_MS && isRetryableStructuredOutputError(lastError)) continue;
      break;
    }
  }
  if (tagResult) {
    try {
      await (deps.saveTags ?? saveTags)(file, tagResult.tagData, usedModel, attempts, guide);
      return { outcome: "tagged" };
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
    }
  }
  if (contentFiltered) {
    await persistState(file.id, { status: "failed", attempt_count: attempts, error_code: "content_filtered", error_detail: lastError.slice(0, 300) });
    return { outcome: "unavailable", error: `Content filter refusal: ${lastError.slice(0, 200)}` };
  }
  await persistState(file.id, { status: "failed", attempt_count: attempts, error_code: "ai_call", error_detail: lastError.slice(0, 300) });
  return { outcome: "failed", error: `AI call error: ${lastError.slice(0, 300)}` };
}

type PopSGVisionState = { status: string; attempt_count: number; rule_version?: string | null; error_code?: string | null };

/** The automatic check and the tagging pass must agree on which files still need work. */
export function popSGVisionDone(st: PopSGVisionState | undefined): boolean {
  if (!st || (st.rule_version ?? POPSG_VISION_RULE_VERSION) !== POPSG_VISION_RULE_VERSION) return false;
  return st.status === "completed" || (st.status === "failed" && (st.attempt_count >= MAX_ATTEMPTS || TERMINAL_ERROR_CODES.has(st.error_code ?? "")));
}

export interface PopSGAiTagDeps {
  config?: unknown;
  fetchPage?: (afterId: string | null, limit: number, createdSince?: string) => Promise<PopSGVisionFile[]>;
  fetchSamplePage?: (ids: string[]) => Promise<PopSGVisionFile[]>;
  doneStates?: (ids: string[]) => Promise<Map<string, PopSGVisionState>>;
  loadScrapeCharacters?: (ids: string[]) => Promise<Map<string, string[]>>;
  tagFile?: (file: PopSGVisionFile, model: string, attempts: number, scrapeCharacterIds?: readonly string[]) => Promise<PopSGTagOutcome>;
}

/** The start of an automatic run's window (#2199), or undefined for the whole library. A damaged value is refused, never widened. */
function createdSinceParam(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  const at = typeof value === "string" ? new Date(value) : null;
  if (!at || !Number.isFinite(at.getTime()) || at.toISOString() !== value) throw new Error("PopSG tagging: created_since is not a valid date");
  return value as string;
}

async function fetchPageDefault(afterId: string | null, limit: number, createdSince?: string): Promise<PopSGVisionFile[]> {
  let q = db().from("style_guide_files").select("id, filename, relative_path, file_extension, licensor_name, property_folder, style_guide_folder, thumbnail_url")
    .eq("is_active", true).not("thumbnail_url", "is", null).order("id").limit(limit);
  if (afterId) q = q.gt("id", afterId);
  if (createdSince) q = q.gte("created_at", createdSince);
  const { data, error } = await q;
  if (error) throw new Error(`candidate fetch: ${error.message}`);
  return (data ?? []) as PopSGVisionFile[];
}

async function fetchSamplePageDefault(ids: string[]): Promise<PopSGVisionFile[]> {
  if (!ids.length) return [];
  const result = await db().from("style_guide_files").select("id, filename, relative_path, file_extension, licensor_name, property_folder, style_guide_folder, thumbnail_url")
    .eq("is_active", true).not("thumbnail_url", "is", null).in("id", ids).order("id");
  const files = (rowOrThrow(result, "PopSG sample candidates") ?? []) as PopSGVisionFile[];
  const idSet = new Set(ids);
  return files.filter(f => idSet.has(f.id.toLowerCase()));
}

export async function loadPopSGVisionStates(ids: string[]) {
  const { data, error } = await db().from("style_guide_tagging_state").select("style_guide_file_id, status, attempt_count, rule_version, error_code").eq("pipeline", "vision").in("style_guide_file_id", ids);
  if (error) throw new Error(`state fetch: ${error.message}`);
  return new Map((data ?? []).map(r => [r.style_guide_file_id as string, { status: r.status as string, attempt_count: Number(r.attempt_count) || 0, rule_version: (r.rule_version as string | null) ?? null, error_code: (r.error_code as string | null) ?? null }]));
}

interface PopSGTagRun extends ParallelTagRun {
  sample_file_ids?: string[];
}

export function isPopSGSampleConfig(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const config = value as Record<string, unknown>;
  return config.mode === "sample" || config.sample_file_ids !== undefined;
}

export function popsgTagRun(value: unknown, runId: string | undefined, centralPrimary?: string): PopSGTagRun | null {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid PopSG tagging configuration");
  const config = value as Record<string, unknown>;
  const sample = isPopSGSampleConfig(config);
  if (config.mode !== undefined && config.mode !== (sample ? "sample" : "discover")) {
    throw new Error("Invalid PopSG tagging mode");
  }
  let sampleIds: string[] | undefined;
  if (sample) {
    if (typeof runId !== "string" || !runId || config.run_id !== runId) throw new Error("PopSG sample mode requires the operation's run_id");
    if (config.discover === true) throw new Error("PopSG sample mode refuses discover:true");
    if (centralPrimary !== undefined) throw new Error("PopSG sample mode refuses automatic discovery runs");
    if (config.untagged_only === true) throw new Error("PopSG sample mode refuses untagged_only:true");
    const rawIds = config.sample_file_ids;
    const invalidIds = "PopSG sample mode requires 1 to 300 unique UUIDs in sample_file_ids";
    if (!Array.isArray(rawIds) || !rawIds.length || rawIds.length > SAMPLE_ID_LIMIT) throw new Error(invalidIds);
    const normalized = new Set<string>();
    for (const id of rawIds) {
      if (typeof id !== "string" || !UUID.test(id)) throw new Error(invalidIds);
      normalized.add(id.toLowerCase());
    }
    if (normalized.size !== rawIds.length) throw new Error(invalidIds);
    sampleIds = [...normalized].sort();
    if (config.enabled === false) return null;
  } else {
    if (config.enabled === false || config.run_id !== runId) return null;
    if (config.discover !== true || typeof runId !== "string" || !runId) {
      throw new Error("PopSG tagging requires discover:true and the operation's run_id");
    }
  }
  if (config.max_cursor !== undefined) throw new Error(sample ? "A PopSG sample run does not take a trial cursor" : "A whole-library run does not take a trial cursor");
  if (typeof config.concurrency !== "number" || !Number.isInteger(config.concurrency) || config.concurrency < 2 || config.concurrency > 48) {
    throw new Error("PopSG tagging concurrency must be between two and forty-eight");
  }
  if (config.force !== undefined && typeof config.force !== "boolean") throw new Error("Invalid PopSG tagging force flag");
  if (config.untagged_only !== undefined && typeof config.untagged_only !== "boolean") throw new Error("Invalid PopSG tagging untagged_only flag");
  if (config.force && config.untagged_only) throw new Error("PopSG tagging cannot combine force with untagged_only");

  const models = centralPrimary === undefined ? config.models : [centralPrimary];
  if (centralPrimary === undefined && (!Array.isArray(models) || models.length < 1 || models.length > 4
    || new Set(models).size !== models.length || models.some(model => typeof model !== "string" || !(
      /^colab-direct\/[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)?$/.test(model)
      || (/^[a-z0-9.-]+\/[a-zA-Z0-9._-]+$/.test(model) && !/^(google-direct|scaledown)\//.test(model))
    )))) {
    throw new Error("PopSG tagging requires one to four distinct synchronous OpenRouter, meta-direct, or colab-direct models");
  }
  return {
    run_id: runId, models: models as string[], concurrency: config.concurrency,
    ...(sampleIds ? { sample_file_ids: sampleIds } : { discover: true }),
    ...(config.force === true ? { force: true } : {}),
    ...(config.untagged_only === true ? { untagged_only: true } : {}),
  };
}

export async function handlePopSGAiTag(opState: OpState, deps: PopSGAiTagDeps = {}): Promise<BatchResult> {
  let setting = deps.config;
  if (setting === undefined) {
    const { data, error } = await db().from("admin_config").select("value").eq("key", POPSG_AI_TAG_CONFIG_KEY).maybeSingle();
    if (error) return { ok: false, done: false, error: "PopSG tagging config unavailable" };
    setting = data?.value;
  }
  let run: PopSGTagRun | null;
  let assigned: VisionModels | undefined;
  try {
    if (isPopSGSampleConfig(setting)) {
      if (opState.params?.automatic === true) throw new Error("PopSG sample mode refuses automatic discovery runs");
      if (opState.params?.discover === true) throw new Error("PopSG sample mode refuses discover:true");
      if (opState.params?.created_since !== undefined) throw new Error("PopSG sample mode refuses created_since");
    }
    if (opState.params?.automatic === true) assigned = await assignedVisionModels();
    run = popsgTagRun(setting, opState.run_id, assigned?.primary);
  }
  catch (error) { return { ok: false, done: false, error: String(error), error_stage: "candidate_fetch" }; }
  if (!run) return { ok: false, done: false, error: `PopSG tagging requires an enabled ${POPSG_AI_TAG_CONFIG_KEY} with the operation's run_id`, error_stage: "candidate_fetch" };
  const cursor = typeof opState.cursor === "string" && isValidAutoResumeCursor("ai-tag-popsg", opState.cursor) ? opState.cursor : null;
  const sampleCursor = cursor?.toLowerCase();
  const remainingIds = run.sample_file_ids?.filter(id => !sampleCursor || id > sampleCursor);
  const pageSize = run.concurrency * PAGE_MULTIPLIER;
  const pageIds = remainingIds?.slice(0, Math.min(pageSize, SAMPLE_QUERY_ID_LIMIT));
  if (pageIds && !pageIds.length) {
    return { ok: true, done: true, tagged: 0, skipped: 0, failed: 0, failure_samples: [], skip_samples: [], nextOffset: cursor ?? 0 };
  }
  let createdSince: string | undefined;
  try { createdSince = createdSinceParam(opState.params?.created_since); }
  catch (error) { return { ok: false, done: false, error: String(error), error_stage: "candidate_fetch" }; }
  let files: PopSGVisionFile[];
  let states = new Map<string, PopSGVisionState>();
  try {
    if (pageIds) {
      const rows = await (deps.fetchSamplePage ?? fetchSamplePageDefault)(pageIds);
      const byId = new Map(rows.map(f => [f.id.toLowerCase(), f]));
      // Resolve only the requested IDs, once each and in cursor order.
      files = pageIds.flatMap(id => {
        const file = byId.get(id);
        return file ? [file] : [];
      });
    } else {
      files = await (deps.fetchPage ?? fetchPageDefault)(cursor, pageSize, createdSince);
      if (files.length) states = await (deps.doneStates ?? loadPopSGVisionStates)(files.map(f => f.id));
    }
  } catch (error) { return { ok: false, done: false, error: String(error), error_stage: "candidate_fetch" }; }
  if (!pageIds && !files.length) {
    // The pass reached the end. A full pass counts only when the rule version it
    // was queued with is still current: a pass split by a rule change is not whole.
    const fullPass = cursor && !createdSince && opState.params?.rule_version === POPSG_VISION_RULE_VERSION
      ? { full_pass: { finished_at: new Date().toISOString(), rule_version: POPSG_VISION_RULE_VERSION } } : {};
    // Start the next pass only when a failure of this one may be tried again
    // (#2199) and the last hour still tagged something; otherwise the run is done.
    // A run saved before the count existed has none, and gets its next pass.
    const retryable = opState.progress?.pass_retryable_failures;
    if (cursor && (retryable === undefined || Number(retryable) > 0) && Number(opState.progress?.pass_last_tagged_at) > Date.now() - 3_600_000) {
      logger.info("ai-tag-popsg: pass finished; starting the next pass");
      return { ok: true, done: false, tagged: 0, skipped: 0, failed: 0, failure_samples: [], skip_samples: [], nextOffset: 0, ...fullPass };
    }
    return { ok: true, done: true, tagged: 0, skipped: 0, failed: 0, failure_samples: [], skip_samples: [], nextOffset: cursor ?? 0, ...fullPass };
  }
  const todo = pageIds ? files : files.filter(f => !popSGVisionDone(states.get(f.id)));
  const skipped = (pageIds?.length ?? files.length) - todo.length;
  // Undefined when the batch lookup is skipped, so tagPopSGFile does its own (#1532).
  let scrapeChars: Map<string, string[]> | undefined;
  if (todo.length && (deps.loadScrapeCharacters || !deps.tagFile)) {
    try { scrapeChars = await (deps.loadScrapeCharacters ?? loadPopSGFileScrapeCharacters)(todo.map(f => f.id)); }
    catch (error) { return { ok: false, done: false, error: String(error), error_stage: "candidate_fetch" }; }
  }
  const tagFile: NonNullable<PopSGAiTagDeps["tagFile"]> = deps.tagFile ?? ((f, model, attempts, chars) => tagPopSGFile(f, model, attempts, chars, {}, assigned));
  const attemptOf = (id: string) => {
    const state = states.get(id);
    return (state?.rule_version && state.rule_version !== POPSG_VISION_RULE_VERSION ? 0 : state?.attempt_count ?? 0) + 1;
  };
  const results = await settledPool(todo, run.concurrency, f =>
    tagFile(f, parallelModel(run, f.id), attemptOf(f.id), scrapeChars && (scrapeChars.get(f.id) ?? [])));
  let tagged = 0, failed = 0, unavailable = 0, refused = 0, retryable = 0;
  const failureSamples: Array<{ at: string; asset_id: string; filename: string; relative_path: string; error: string }> = [];
  results.forEach((r, i) => {
    const v = r.status === "fulfilled" ? r.value : { outcome: "failed" as const, error: String(r.reason).slice(0, 300) };
    if (v.outcome === "tagged") tagged++;
    else if (v.outcome === "unavailable") unavailable++;
    else if (v.outcome === "refused") refused++;
    else { failed++; if (attemptOf(todo[i].id) < MAX_ATTEMPTS) retryable++; failureSamples.push({ at: new Date().toISOString(), asset_id: todo[i].id, filename: todo[i].filename, relative_path: todo[i].relative_path, error: v.error ?? "AI call failed" }); }
  });
  const counts = { tagged, skipped, failed, retryable_failures: retryable, visual_analysis_unavailable: unavailable, failure_samples: failureSamples, skip_samples: [] };
  // Walking on would only be refused again. The run stops here; the next automatic check queues a new one.
  if (refused) return { ok: false, done: false, ...counts, error: `PopSG tagging stopped: every approved tagging service refuses the account. ${refused} files wait and keep their attempts`, error_stage: "model_inference" };
  if (pageIds) return { ok: true, done: remainingIds?.length === pageIds.length, ...counts, nextOffset: pageIds[pageIds.length - 1] };
  return { ok: true, done: false, ...counts, nextOffset: files[files.length - 1].id };
}
