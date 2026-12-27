/**
 * Style Group profile pass (op key: "ai-tag-group-profiles").
 *
 * Builds ONE bounded, evidence-backed artwork profile per Style Group from a
 * diverse set of representative member files. Group rows stay physically on the
 * Style Group — nothing here writes asset rows, asset tags, or `assets.tags`.
 *
 * Scope rules (locked by plan_style_group_scoped_ai_metadata.md):
 *   - only GROUP_TAG_CATEGORIES are accepted; file-only categories are rejected;
 *   - authoritative derived facts are written as `active` with source
 *     "authoritative" and never depend on the model;
 *   - AI terms are `active` only at confidence >= 0.85 with evidence from at
 *     least two distinct member assets, otherwise `candidate`;
 *   - manual rows and rejected tombstones survive every rerun — that is
 *     enforced by the governed RPC `replace_style_group_ai_profile`, which is
 *     the ONLY writer this handler uses.
 */

import { db } from "../supabase.js";
import { logger } from "../logger.js";
import {
  buildProviderPin,
  centralRouteKey,
  imageContent,
  publicImageContent,
  OpenRouterError,
  type ChatCompletionRequest,
  type ChatMessage,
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
import { buildStructuredOutputPlan, getRuntimeModelCapabilities, type StructuredOutputMethod } from "../model-capabilities.js";
import { applyMaxTokensCap, batchRepairProvider, getProviderRegistryDirective, mergeProviderWithRegistry, PROVIDER_REGISTRY_UNAVAILABLE } from "../provider-registry.js";
import { executeStructuredOutput } from "../structured-output.js";
import {
  isMetaDirectModel,
  isTerminalMetaModelApiError,
  metaChatCompletion,
} from "../meta-model-api.js";
import { CentralAiKeyUnavailableError, getCentralKeyStatus } from "../shared-ai-config.js";
import type { BatchResult, OpenRouterBatchJobState, OpState } from "../types.js";
import {
  AUTHORITATIVE_TAG_MODEL,
  AUTHORITATIVE_TAG_SOURCE,
  deriveAuthoritativeGroupTags,
  GROUP_TAG_CATEGORIES,
  groupAiStatus,
  normalizeMetadataTag,
} from "../tagging-metadata-policy.js";
import { TAG_STYLE_GROUP_SCHEMA, buildStyleGroupTaggingPrompt } from "../tag-style-group-contract.js";
import {
  selectStyleGroupRepresentatives,
  type StyleGroupRepresentativeCandidate,
} from "../style-group-representatives.js";
import { fetchImageData, getAiTaggingApiKey, parseJsonObject, type ImageData } from "./ai-tagging-shared.js";
import { ApplyWriteError, clearRequestJob, MAX_APPLY_WRITE_ATTEMPTS, indexBatchResults, nextBatchAction, pollBoundProviderBatch, transientPollDelayMs } from "./ai-tagging-batch-state.js";
import { callAlongTaggingRoute, TaggingRefusedError, withMetaRefusalNoted } from "../meta-refusal.js";
import { assignedVisionModels, getVisionModels, isProviderRulesUnavailable, PROVIDER_RULES_PAUSE_ERROR } from "./ai-tagging.js";

const AI_TIMEOUT_MS = 90_000;
// Small pages keep progress flowing while Muse Contributor retries (10-minute stale guard).
const DEFAULT_GROUP_PAGE_SIZE = 4;
/** Hard ceiling on the ACTUAL downloaded thumbnail bytes for one group. */
export const MAX_GROUP_IMAGE_BYTES = 12 * 1024 * 1024;
/** No single thumbnail may consume more than this share of the group ceiling. */
export const MAX_SINGLE_IMAGE_SHARE = 0.25;
const MEMBER_CANDIDATE_LIMIT = 200;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SCHEMA_NAME = "tag_style_group";
/** Groups applied per dispatch before their outcomes are checkpointed on the job. */
export const GROUP_APPLY_CHECKPOINT_ITEMS = 2;

export const GROUP_PROFILE_SOURCE = "group_ai";
export { AUTHORITATIVE_TAG_SOURCE as AUTHORITATIVE_SOURCE, AUTHORITATIVE_TAG_MODEL as AUTHORITATIVE_MODEL };

// ── Shapes ───────────────────────────────────────────────────────────────────

export type StyleGroupProfileRow = {
  id: string;
  sku: string | null;
  item_description: string | null;
  licensor_name: string | null;
  property_name: string | null;
  product_category: string | null;
  rich_metadata: unknown;
  primary_asset_id: string | null;
  group_ai_description: string | null;
  group_ai_description_source?: string | null;
};

export type StyleGroupProfileData = {
  group_ai_description: string;
  group_tags: Array<{
    tag: string;
    category: string;
    confidence: number;
    evidence_asset_ids: string[];
  }>;
};

export type GroupTagWrite = {
  tag: string;
  category: string;
  status: "active" | "candidate";
  confidence: number;
  evidence: Record<string, unknown>;
};

export interface GroupProfileRpcClient {
  rpc: (
    name: string,
    params: Record<string, unknown>,
  ) => PromiseLike<{ data?: unknown; error: null | { message: string; code?: string } }>;
}

export interface StyleGroupProfileDependencies {
  client?: GroupProfileRpcClient;
  fetchGroups?: (options: { cursor: string | null; limit: number; force: boolean; groupIds: string[] | null }) => Promise<StyleGroupProfileRow[]>;
  fetchMembers?: (groupId: string) => Promise<StyleGroupRepresentativeCandidate[]>;
  fetchImages?: (representatives: StyleGroupRepresentativeCandidate[]) => Promise<PreparedGroupImages>;
  callModel?: (
    group: StyleGroupProfileRow,
    representatives: StyleGroupRepresentativeCandidate[],
    images: ImageData[],
    model: string,
  ) => Promise<StyleGroupProfileData>;
  batchSize?: number;
  maxImageBytes?: number;
  /** Test seams only — production always reads admin_config. */
  models?: { primary: string; fallback: string | null; providerPin: string | null };
  apiKey?: string;
}

export type PreparedGroupImages = {
  representatives: StyleGroupRepresentativeCandidate[];
  images: ImageData[];
  droppedForBudget: number;
  unavailable: number;
};

// ── Validation ───────────────────────────────────────────────────────────────

export function validateStyleGroupProfileData(value: Record<string, unknown>, mode: string): StyleGroupProfileData {
  const errors: string[] = [];
  if (typeof value.group_ai_description !== "string" || !value.group_ai_description.trim()) {
    errors.push("group_ai_description must be a non-empty string");
  }
  const rawTags = value.group_tags;
  if (!Array.isArray(rawTags)) {
    errors.push("group_tags must be an array");
  } else {
    if (rawTags.length > 18) errors.push("group_tags must contain at most 18 items");
    const normalized: string[] = [];
    for (const item of rawTags as Array<Record<string, unknown>>) {
      if (!item || typeof item !== "object") {
        errors.push("every group tag must be an object");
        continue;
      }
      const tag = normalizeMetadataTag(item.tag);
      if (!tag) errors.push("every group tag must have a non-empty tag");
      else normalized.push(tag);
      if (typeof item.category !== "string" || !GROUP_TAG_CATEGORIES.includes(item.category)) {
        errors.push("group tags must use a group-only category");
      }
      if (typeof item.confidence !== "number" || item.confidence < 0 || item.confidence > 1) {
        errors.push("every group tag confidence must be between 0 and 1");
      }
      if (
        !Array.isArray(item.evidence_asset_ids) ||
        item.evidence_asset_ids.length === 0 ||
        item.evidence_asset_ids.some((entry) => typeof entry !== "string" || !UUID_RE.test(entry))
      ) {
        errors.push("every group tag must cite representative asset UUIDs");
      }
    }
    if (new Set(normalized).size !== normalized.length) errors.push("group tags must be distinct");
  }
  if (errors.length > 0) throw new BatchSchemaValidationError(`${mode} group profile`, errors);
  return value as unknown as StyleGroupProfileData;
}

// ── Row construction ─────────────────────────────────────────────────────────

/**
 * Convert one validated model profile into database rows.
 *
 * Evidence UUIDs outside the group's own membership are dropped before the RPC
 * is called: the database also fails closed, but a single foreign ID would
 * otherwise abort the whole group write.
 */
export function buildGroupProfileWrites(input: {
  group: StyleGroupProfileRow;
  memberAssetIds: readonly string[];
  profile: StyleGroupProfileData;
}): {
  description: string | null;
  authoritativeTags: GroupTagWrite[];
  aiTags: GroupTagWrite[];
  evidenceAssetIds: string[];
} {
  const members = new Set(input.memberAssetIds);
  const authoritativeTags = deriveAuthoritativeGroupTags(
    input.group as unknown as Record<string, unknown>,
  ).map((row) => ({
    tag: row.tag as string,
    category: row.category as string,
    status: "active" as const,
    confidence: 1,
    evidence: row.evidence as Record<string, unknown>,
  }));
  const authoritativeTagText = new Set(authoritativeTags.map((row) => row.tag));

  const aiTags: GroupTagWrite[] = [];
  const seen = new Set<string>();
  const evidence = new Set<string>();
  for (const item of input.profile.group_tags) {
    const tag = normalizeMetadataTag(item.tag);
    if (!tag || seen.has(tag)) continue;
    // Authoritative business facts outrank AI; never emit a competing AI row.
    if (authoritativeTagText.has(tag)) continue;
    const validEvidence = Array.from(new Set(item.evidence_asset_ids.filter((id) => members.has(id))));
    if (validEvidence.length === 0) continue;
    seen.add(tag);
    for (const id of validEvidence) evidence.add(id);
    aiTags.push({
      tag,
      category: item.category,
      status: groupAiStatus(item.confidence, validEvidence),
      confidence: item.confidence,
      evidence: { asset_ids: validEvidence },
    });
  }

  return {
    description: input.profile.group_ai_description.trim() || input.group.group_ai_description,
    authoritativeTags,
    aiTags,
    evidenceAssetIds: Array.from(evidence),
  };
}

/**
 * Atomic write. `replace_style_group_ai_profile` is called once per source so
 * authoritative rows and AI rows keep their own provenance; the authoritative
 * call runs first so the final description/model on `style_groups` belongs to
 * the AI pass. Both calls carry the SAME final description, so a failure
 * between them can never blank an existing group description.
 */
export async function writeStyleGroupProfile(
  client: GroupProfileRpcClient,
  input: {
    groupId: string;
    model: string;
    description: string | null;
    authoritativeTags: GroupTagWrite[];
    aiTags: GroupTagWrite[];
    evidenceAssetIds: string[];
  },
): Promise<void> {
  if (input.authoritativeTags.length > 0) {
    const authoritative = await client.rpc("replace_style_group_ai_profile", {
      p_style_group_id: input.groupId,
      p_source: AUTHORITATIVE_TAG_SOURCE,
      p_model: AUTHORITATIVE_TAG_MODEL,
      p_description: input.description,
      p_tags: input.authoritativeTags,
      p_evidence_asset_ids: input.evidenceAssetIds,
    });
    if (authoritative.error) throw new Error(`Authoritative group write failed: ${authoritative.error.message}`);
  }
  const profile = await client.rpc("replace_style_group_ai_profile", {
    p_style_group_id: input.groupId,
    p_source: GROUP_PROFILE_SOURCE,
    p_model: input.model,
    p_description: input.description,
    p_tags: input.aiTags,
    p_evidence_asset_ids: input.evidenceAssetIds,
  });
  if (profile.error) throw new Error(`Atomic group profile write failed: ${profile.error.message}`);
}

// ── Default data access ──────────────────────────────────────────────────────

const GROUP_COLUMNS =
  "id, sku, item_description, licensor_name, property_name, product_category, rich_metadata, primary_asset_id, " +
  "group_ai_description, group_ai_description_source";
const MEMBER_COLUMNS =
  "id, filename, relative_path, file_type, content_type, file_size, thumbnail_url";

async function defaultFetchGroups(options: { cursor: string | null; limit: number; force: boolean; groupIds: string[] | null }): Promise<StyleGroupProfileRow[]> {
  const client = db();
  let query = client.from("style_groups").select(GROUP_COLUMNS).order("id", { ascending: true }).limit(options.limit);
  if (options.groupIds?.length) query = query.in("id", options.groupIds);
  // "Not yet profiled" must be decided by PROVENANCE, not by group_ai_tagged_at.
  // The governed RPC stamps that timestamp on every write, including the safe
  // group-metadata refresh (Step 6) — so keying off it would let one bulk refresh
  // silently exclude most of the library from ever being profiled.
  else if (!options.force) query = query.or(`group_ai_description_source.is.null,group_ai_description_source.neq.${GROUP_PROFILE_SOURCE}`);
  if (options.cursor) query = query.gt("id", options.cursor);
  const { data, error } = await query;
  if (error) throw new Error(`Style group candidate fetch failed: ${error.message}`);
  return (data ?? []) as unknown as StyleGroupProfileRow[];
}

async function defaultFetchMembers(groupId: string): Promise<StyleGroupRepresentativeCandidate[]> {
  const client = db();
  const { data, error } = await client
    .from("assets")
    .select(MEMBER_COLUMNS)
    .eq("style_group_id", groupId)
    // A soft-deleted file keeps its thumbnail in Spaces, so without this filter a
    // deleted member could be shown to the model and counted as group evidence.
    .eq("is_deleted", false)
    .limit(MEMBER_CANDIDATE_LIMIT);
  if (error) throw new Error(`Style group member fetch failed: ${error.message}`);
  return (data ?? []) as unknown as StyleGroupRepresentativeCandidate[];
}

/** Downloads selected thumbnails and enforces the ACTUAL byte ceiling. */
export async function prepareGroupImages(
  representatives: StyleGroupRepresentativeCandidate[],
  maxBytes = MAX_GROUP_IMAGE_BYTES,
): Promise<PreparedGroupImages> {
  const kept: StyleGroupRepresentativeCandidate[] = [];
  const images: ImageData[] = [];
  let bytes = 0;
  let droppedForBudget = 0;
  let unavailable = 0;
  for (const representative of representatives) {
    if (!representative.thumbnail_url) {
      unavailable++;
      continue;
    }
    let image: ImageData;
    try {
      image = await fetchImageData(representative.thumbnail_url);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/Thumbnail fetch HTTP (403|404)\b/.test(message)) {
        unavailable++;
        continue;
      }
      // Timeouts, network drops, 429 and 5xx are temporary: surface them under
      // the resumable dependency-timeout classification, not as terminal.
      const name = error instanceof Error ? error.name : "";
      if (name === "TimeoutError" || name === "AbortError" || name === "TypeError"
        || /Thumbnail fetch HTTP (429|5\d\d)\b/.test(message)) {
        throw new Error("Style group thumbnail fetch temporarily failed before submission");
      }
      throw error;
    }
    // base64 inflates by 4/3; measure the decoded payload we actually hold.
    const actualBytes = Math.ceil((image.base64.length * 3) / 4);
    // A single oversized or corrupt object must never enter the payload, even as
    // the first representative — otherwise one bad thumbnail defeats the ceiling.
    if (actualBytes > maxBytes * MAX_SINGLE_IMAGE_SHARE) {
      droppedForBudget++;
      continue;
    }
    if (kept.length > 0 && bytes + actualBytes > maxBytes) {
      droppedForBudget++;
      continue;
    }
    bytes += actualBytes;
    kept.push(representative);
    images.push(image);
  }
  return { representatives: kept, images, droppedForBudget, unavailable };
}

export function buildGroupProfileMessages(
  group: StyleGroupProfileRow,
  representatives: StyleGroupRepresentativeCandidate[],
  images: ImageData[],
  publicImages = false,
): ChatMessage[] {
  const prompt = buildStyleGroupTaggingPrompt({
    styleGroup: group as unknown as Record<string, unknown>,
    representativeAssets: representatives.map((representative) => ({
      id: representative.id,
      content_type: representative.content_type ?? undefined,
      descriptor: representative.file_type ?? undefined,
    })),
    richMetadata: group.rich_metadata ?? null,
  });
  return [
    { role: "system", content: prompt },
    {
      role: "user",
      content: [
        ...(publicImages
          ? representatives.map((representative) => publicImageContent(representative.thumbnail_url!))
          : images.map((image) => imageContent(image.base64, image.mimeType))),
        {
          type: "text" as const,
          text:
            "These images are the representative files of ONE Style Group, in the same order as the representative asset IDs above. " +
            "Return group_ai_description and group_tags describing only what the whole group shares.",
        },
      ],
    },
  ];
}

export async function callStyleGroupModel(
  group: StyleGroupProfileRow,
  representatives: StyleGroupRepresentativeCandidate[],
  images: ImageData[],
  model: string,
): Promise<StyleGroupProfileData> {
  const directMeta = isMetaDirectModel(model);
  // The chat transport loads a centrally routed key. Catalog requests receive only an OpenRouter key.
  const models = directMeta ? null : await getVisionModels();
  const provider = directMeta ? undefined : buildProviderPin(models?.providerPin ?? null);
  const routed = await centralRouteKey(model, provider);
  const apiKey = routed ? "" : await getAiTaggingApiKey(model);
  if (!(routed ? routed.apiKey : apiKey)) {
    const keyProvider = routed?.provider ?? (directMeta ? "meta" : "openrouter");
    throw new CentralAiKeyUnavailableError(keyProvider, await getCentralKeyStatus(keyProvider));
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
  } : await getRuntimeModelCapabilities(apiKey, model);
  const call = () => executeStructuredOutput({
    apiKey,
    model,
    messages: buildGroupProfileMessages(group, representatives, images),
    schemaName: SCHEMA_NAME,
    schema: TAG_STYLE_GROUP_SCHEMA as Record<string, unknown>,
    capabilities,
    timeoutMs: AI_TIMEOUT_MS,
    maxTokens: 3000,
    provider,
    taskScopes: directMeta ? undefined : ["vision_tagging", "structured_vision_tagging"],
    completion: directMeta ? metaChatCompletion : undefined,
    isTerminalError: directMeta ? isTerminalMetaModelApiError : undefined,
    validate: (value) => validateStyleGroupProfileData(value, "structured"),
  });
  return (directMeta ? await withMetaRefusalNoted(apiKey, call) : await call()).value;
}

// ── One group ────────────────────────────────────────────────────────────────

export type GroupOutcome =
  | { outcome: "profiled" | "visual_analysis_unavailable" }
  | { outcome: "failed"; error: string };

export async function profileOneStyleGroup(
  group: StyleGroupProfileRow,
  model: string,
  dependencies: StyleGroupProfileDependencies,
): Promise<GroupOutcome> {
  const client = dependencies.client ?? (db() as unknown as GroupProfileRpcClient);
  const fetchMembers = dependencies.fetchMembers ?? defaultFetchMembers;
  const fetchImages = dependencies.fetchImages ??
    ((representatives: StyleGroupRepresentativeCandidate[]) =>
      prepareGroupImages(representatives, dependencies.maxImageBytes ?? MAX_GROUP_IMAGE_BYTES));
  const callModel = dependencies.callModel ?? callStyleGroupModel;

  const members = await fetchMembers(group.id);
  const memberIds = members.map((member) => member.id);
  const representatives = selectStyleGroupRepresentatives(
    members.map((member) => ({ ...member, is_primary: member.id === group.primary_asset_id })),
  );

  if (representatives.length === 0) return { outcome: "visual_analysis_unavailable" };
  const prepared = await fetchImages(representatives);
  // Nothing analyzable this cycle. Deliberately write NOTHING: the governed RPC
  // stamps group_ai_tagged_at unconditionally, so a write here would mark the
  // group profiled and exclude it from every later default run — a group whose
  // thumbnails were temporarily missing would never be profiled once they
  // recover. Leaving it untouched keeps it eligible. (Authoritative-only refresh
  // for permanently unanalyzable groups is Step 6's group-refresh pass.)
  if (prepared.images.length === 0) return { outcome: "visual_analysis_unavailable" };

  const profile = await callModel(group, prepared.representatives, prepared.images, model);
  const writes = buildGroupProfileWrites({ group, memberAssetIds: memberIds, profile });
  await writeStyleGroupProfile(client, {
    groupId: group.id,
    model,
    description: writes.description,
    authoritativeTags: writes.authoritativeTags,
    aiTags: writes.aiTags,
    evidenceAssetIds: writes.evidenceAssetIds,
  });
  return { outcome: "profiled" };
}

// ── Durable provider-batch path ──────────────────────────────────────────────

type GroupJobItem = {
  style_group_id: string;
  custom_id: string;
  status: "prepared" | "submitted" | "applied" | "failed_terminal";
  sku?: string | null;
  error?: string;
};

/** Per-page counts for groups dropped before submission. */
interface GroupPageAccounting {
  skipped: number;
  failed: number;
  image_unusable: number;
  failure_samples: Array<Record<string, unknown>>;
}

const NO_GROUP_ACCOUNTING: GroupPageAccounting = { skipped: 0, failed: 0, image_unusable: 0, failure_samples: [] };

interface PreparedGroupBatchSubmission {
  batch: PreparedProviderBatch;
  submittedIds: string[];
  /** Groups dropped while building this payload; recorded when it is submitted. */
  accounting: GroupPageAccounting;
  /** prepared_at of the job this payload was built for (reuse guard). */
  preparedAt?: string;
}

function groupPageAccounting(unusable: ReadonlyArray<{ item: GroupJobItem; reason: string }>, missing: number): GroupPageAccounting {
  const at = new Date().toISOString();
  return {
    skipped: missing,
    failed: unusable.length,
    image_unusable: unusable.length,
    failure_samples: unusable.map((entry) => ({
      at,
      style_group_id: entry.item.style_group_id,
      sku: entry.item.sku ?? "",
      error: `No usable representative image: ${entry.reason}`,
      reason_category: IMAGE_UNUSABLE_CATEGORY,
    })),
  };
}

/** Failure-sample category for groups with no analyzable representative image. */
export const IMAGE_UNUSABLE_CATEGORY = "image_unusable";

/**
 * Build provider requests for a page of groups and filter out groups with no
 * usable representative image. Runs before any external_job is created (and
 * again, in memory, right before the submission claim). Transient image
 * failures propagate as resumable errors.
 */
async function prepareGroupSubmissions(
  targets: ReadonlyArray<{ item: GroupJobItem; group: StyleGroupProfileRow }>,
  options: {
    model: string;
    batchProvider: DurableBatchProvider;
    providerPin: ChatCompletionRequest["provider"];
    maxTokens?: number;
    outputMethod: Exclude<StructuredOutputMethod, "json_repair">;
    fetchMembers: (groupId: string) => Promise<StyleGroupRepresentativeCandidate[]>;
    fetchImages: (representatives: StyleGroupRepresentativeCandidate[]) => Promise<PreparedGroupImages>;
  },
): Promise<{ preparedBatch?: PreparedProviderBatch; included: string[]; unusable: Array<{ item: GroupJobItem; reason: string }> }> {
  const submissions = [];
  const unusable: Array<{ item: GroupJobItem; reason: string }> = [];
  for (const { item, group } of targets) {
    const members = await options.fetchMembers(group.id);
    const representatives = selectStyleGroupRepresentatives(
      members.map((member) => ({ ...member, is_primary: member.id === group.primary_asset_id })),
    );
    if (!representatives.length) {
      unusable.push({ item, reason: "no representative files" });
      continue;
    }
    const prepared = await options.fetchImages(representatives);
    if (!prepared.images.length) {
      unusable.push({ item, reason: "no representative thumbnail could be used" });
      continue;
    }
    const request: ChatCompletionRequest = {
      model: options.model,
      messages: buildGroupProfileMessages(group, prepared.representatives, prepared.images, options.batchProvider === "openrouter"),
      max_tokens: options.maxTokens ?? 3000,
      provider: options.providerPin,
    };
    applyStructuredOutputMethod(request, options.outputMethod);
    submissions.push({ customId: item.custom_id, request });
  }
  // Direct Gemini drops items whose image it cannot use (download, type, size).
  const preparedBatch = submissions.length ? await prepareProviderBatch(options.batchProvider, submissions) : undefined;
  const excluded = new Set(preparedBatch && "excludedCustomIds" in preparedBatch ? preparedBatch.excludedCustomIds : []);
  for (const target of targets) {
    if (excluded.has(target.item.custom_id)) unusable.push({ item: target.item, reason: "image rejected during provider preparation" });
  }
  const included = submissions.map((submission) => submission.customId).filter((customId) => !excluded.has(customId));
  return { preparedBatch: included.length ? preparedBatch : undefined, included, unusable };
}

function groupItems(job: OpenRouterBatchJobState): GroupJobItem[] {
  return Array.isArray(job.group_items) ? job.group_items as GroupJobItem[] : [];
}

async function handleDurableGroupProfiles(
  opState: OpState,
  force: boolean,
  dependencies: StyleGroupProfileDependencies,
  batchSize: number,
): Promise<BatchResult> {
  const models = dependencies.models ?? await getVisionModels();
  // Once a job exists, its saved provider/model/routing identity is
  // authoritative; current Settings only choose the identity of a NEW job.
  const job = opState.external_job;
  const identity = batchJobIdentity(job, models);
  const { model, batchProvider } = identity;
  const apiKey = dependencies.apiKey ?? await getBatchProviderApiKey(batchProvider);
  if (!apiKey) {
    // With a held receipt nothing was sent yet: fail through the governed
    // never-submitted reset instead of an ordinary error that would strand it.
    if (job?.lease_token && job.phase === "submitting" && !job.provider_batch_id) {
      throw new PreSubmissionError("No batch provider API key configured", true);
    }
    return { ok: false, done: false, error: "No batch provider API key configured" };
  }
  const canSubmit = !job || job.phase === "prepared" || (job.phase === "submitting" && !job.provider_batch_id);
  const registryDirective = batchProvider === "openrouter" && canSubmit
    ? await getProviderRegistryDirective(model, ["vision_tagging", "structured_vision_tagging"])
    : null;
  if (registryDirective && !registryDirective.loaded) {
    if (job?.phase === "submitting" && job.lease_token) throw new PreSubmissionError(PROVIDER_REGISTRY_UNAVAILABLE);
    return { ok: true, done: false, nextOffset: job?.page_cursor ?? opState.cursor ?? 0, state_transition: "yield_without_save" };
  }
  const providerPin = registryDirective
    ? mergeProviderWithRegistry(buildProviderPin(identity.providerPin), registryDirective)
    : undefined;
  // The apply-phase JSON repair must keep the saved pin even after submission.
  const repairProviderPin = batchRepairProvider(batchProvider, providerPin, identity.providerPin);
  const maxTokens = applyMaxTokensCap(3000, registryDirective?.requestTips);
  const fetchGroups = dependencies.fetchGroups ?? defaultFetchGroups;
  const fetchMembers = dependencies.fetchMembers ?? defaultFetchMembers;
  const fetchImages = dependencies.fetchImages ??
    ((representatives: StyleGroupRepresentativeCandidate[]) =>
      prepareGroupImages(representatives, dependencies.maxImageBytes ?? MAX_GROUP_IMAGE_BYTES));
  const client = dependencies.client ?? (db() as unknown as GroupProfileRpcClient);

  if (!job) {
    const capabilities = await getRuntimeModelCapabilities(apiKey, model);
    const outputMethod = buildStructuredOutputPlan(capabilities)
      .find((method): method is Exclude<StructuredOutputMethod, "json_repair"> => method !== "json_repair");
    if (!outputMethod) return { ok: false, done: false, error: `Model ${model} has no supported structured-output method` };
    const groupIds = Array.isArray(opState.params?.group_ids) ? opState.params.group_ids as string[] : null;
    const cursor = typeof opState.cursor === "string" && opState.cursor ? opState.cursor : null;
    const pageLimit = Math.min(batchSize, providerBatchPageLimit(batchProvider, "style_group"));
    const groupOffset = groupIds && typeof opState.cursor === "number" ? opState.cursor : 0;
    const selectedGroupIds = groupIds?.slice(groupOffset, groupOffset + pageLimit) ?? null;
    const groups = await fetchGroups({ cursor, limit: pageLimit, force, groupIds: selectedGroupIds });
    const requestedCount = selectedGroupIds?.length ?? groups.length;
    const nextExplicitOffset = groupOffset + requestedCount;
    if (!groups.length) {
      return groupIds
        ? { ok: true, done: nextExplicitOffset >= groupIds.length, profiled: 0, skipped: requestedCount, failed: 0, nextOffset: nextExplicitOffset }
        : { ok: true, done: true, profiled: 0, skipped: 0, failed: 0, nextOffset: opState.cursor ?? 0 };
    }
    const draftItems: GroupJobItem[] = groups.map((group) => ({
      style_group_id: group.id,
      custom_id: `g:${group.id}:${outputMethod}`,
      status: "prepared",
      sku: group.sku,
    }));
    const nextCursor = groupIds ? nextExplicitOffset : groups[groups.length - 1].id;
    const operationDoneAfterPage = Boolean(groupIds?.length && nextExplicitOffset >= groupIds.length);
    // Image preparation and usability filtering run BEFORE any external_job
    // exists: a prepared job is protected by the shared-db guarded writer and
    // can never be dropped, so a page with no usable image must never create one.
    const preparation = await prepareGroupSubmissions(
      draftItems.map((item, index) => ({ item, group: groups[index] })),
      { model, batchProvider, providerPin, maxTokens, outputMethod, fetchMembers, fetchImages },
    );
    const pageCounts = { profiled: 0, ...groupPageAccounting(preparation.unusable, Math.max(0, requestedCount - groups.length)) };
    if (!preparation.included.length) {
      // Record the page as per-item failures and advance; no provider job.
      return { ok: true, done: operationDoneAfterPage, nextOffset: nextCursor, ...pageCounts, last_stage: "state_persist" };
    }
    const included = new Set(preparation.included);
    const preparedAt = new Date().toISOString();
    // The payload just built is handed to the submission claim in memory, so
    // the normal path never rebuilds (and never re-checks images) between
    // creating the protected job and submitting it.
    const payload: PreparedGroupBatchSubmission = {
      batch: preparation.preparedBatch!,
      submittedIds: preparation.included,
      accounting: NO_GROUP_ACCOUNTING,
      preparedAt,
    };
    return {
      ok: true,
      done: false,
      nextOffset: opState.cursor ?? 0,
      transient_prepared_batch: payload,
      external_job: {
        version: 1,
        phase: "prepared",
        provider: batchProvider,
        model,
        provider_pin: identity.providerPin,
        output_method: outputMethod,
        prepared_at: preparedAt,
        page_cursor: opState.cursor ?? 0,
        next_cursor: nextCursor,
        operation_done_after_clear: operationDoneAfterPage,
        scope: "style_group",
        group_items: draftItems.filter((item) => included.has(item.custom_id)),
        items: [],
      },
      ...pageCounts,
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
    const cached = opState.transient_prepared_batch as PreparedGroupBatchSubmission | undefined;
    if (action.type === "claim" && cached && cached.preparedAt === job.prepared_at && cached.batch.provider === batchProvider) {
      return { ok: true, done: false, nextOffset: job.page_cursor ?? opState.cursor ?? 0, state_transition: "claim_submission", transient_prepared_batch: cached };
    }
    const outputMethod = job.output_method ?? "json_schema";
    const targets: Array<{ item: GroupJobItem; group: StyleGroupProfileRow }> = [];
    let missingGroups = 0;
    for (const item of groupItems(job)) {
      const groups = await fetchGroups({ cursor: null, limit: 1, force: true, groupIds: [item.style_group_id] });
      if (groups[0]) targets.push({ item, group: groups[0] });
      else missingGroups++;
    }
    const preparation = await prepareGroupSubmissions(targets, { model, batchProvider, providerPin, maxTokens, outputMethod, fetchMembers, fetchImages });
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
        skipped: groupItems(job).length,
        visual_analysis_unavailable: visualAnalysisUnavailable,
      };
    }
    const transientPreparedBatch: PreparedGroupBatchSubmission = {
      batch: preparedBatch,
      submittedIds: includedSubmissions,
      // Groups dropped by this rebuild are recorded when the payload is submitted.
      accounting: groupPageAccounting(preparation.unusable, missingGroups),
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
      profiled: 0,
      skipped: 0,
      failed: 0,
      external_job: clearRequestJob(job, action.leaseToken),
      last_stage: "state_persist",
    };
  }

  if (action.type === "submit") {
    const preparedSubmission = opState.transient_prepared_batch as PreparedGroupBatchSubmission | undefined;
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
        group_items: groupItems(job)
          .filter((item) => submittedIds.has(item.custom_id))
          .map((item) => ({ ...item, status: "submitted" as const })),
      },
      ...(preparedSubmission.accounting ?? NO_GROUP_ACCOUNTING),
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
    // Record every unapplied group as a per-item failure and finish the job, so
    // the receipt-proven clear advances past it. (Failing the operation instead
    // would strand it: the database never lets a live pointer be dropped.)
    const reason = providerBatchTerminalReason(record);
    const at = new Date().toISOString();
    const pendingItems = groupItems(job).filter((item) => item.status !== "applied" && item.status !== "failed_terminal");
    return {
      ok: true, done: false, profiled: 0, skipped: 0, failed: pendingItems.length,
      failure_samples: pendingItems.map((item) => ({ at, style_group_id: item.style_group_id, sku: item.sku ?? "", error: reason, reason_category: "provider_batch_terminal" })),
      nextOffset: job.next_cursor ?? job.page_cursor ?? opState.cursor ?? 0,
      external_job: {
        ...job,
        phase: "completed",
        provider_status: record.status,
        lease_token: job.lease_token,
        group_items: groupItems(job).map((item) => item.status === "applied" || item.status === "failed_terminal" ? item : { ...item, status: "failed_terminal" as const, error: reason }),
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
      external_job: { ...job, phase: "applying", lease_token: job.lease_token, last_checked_at: new Date().toISOString(), next_poll_at: undefined },
      last_stage: "state_persist",
    };
  }

  const expectedResultIds = groupItems(job).map((item) => item.custom_id);
  const providerResults = (record.results ?? []) as ProviderBatchResultItem[];
  // Results are matched only by their echoed custom_id, never by array
  // position (Gemini inline responses can arrive out of order); a result
  // without its ID fails closed.
  const results = indexBatchResults(expectedResultIds, providerResults);
  // Per-item checkpoints: each group's outcome is saved on the job, so a crash
  // or a paused repair resumes after the last saved group instead of
  // re-applying (and re-repairing) the whole batch.
  const items = groupItems(job).map((item) => ({ ...item }));
  let profiled = 0, failed = 0, processed = 0;
  const failureSamples: Array<Record<string, unknown>> = [];
  let writeFailures = typeof job.apply_write_failures === "number" ? job.apply_write_failures : 0;
  const checkpoint = (extra: Record<string, unknown> = {}) => ({
    ...job, group_items: items, phase: "applying" as const, lease_token: job.lease_token, apply_write_failures: writeFailures, last_checked_at: new Date().toISOString(), ...extra,
  });
  for (const item of items) {
    if (item.status === "applied" || item.status === "failed_terminal") continue;
    if (processed >= GROUP_APPLY_CHECKPOINT_ITEMS) {
      return {
        ok: true, done: false, profiled, failed, skipped: 0, failure_samples: failureSamples,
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
      const { value: profile } = await structuredBatchResult({
        apiKey,
        model,
        result: completion,
        toolName: SCHEMA_NAME,
        schema: TAG_STYLE_GROUP_SCHEMA as Record<string, unknown>,
        validate: (value) => validateStyleGroupProfileData(value, "batch"),
        provider: repairProviderPin,
      });
      let group: StyleGroupProfileRow | undefined;
      try {
        group = (await fetchGroups({ cursor: null, limit: 1, force: true, groupIds: [item.style_group_id] }))[0];
        if (group) {
          const members = await fetchMembers(group.id);
          const writes = buildGroupProfileWrites({ group, memberAssetIds: members.map((member) => member.id), profile });
          // Both governed writes carry the same final description, so a retry
          // after a failure between them rewrites both consistently.
          await writeStyleGroupProfile(client, {
            groupId: group.id,
            model,
            description: writes.description,
            authoritativeTags: writes.authoritativeTags,
            aiTags: writes.aiTags,
            evidenceAssetIds: writes.evidenceAssetIds,
          });
        }
      } catch (writeError) {
        throw new ApplyWriteError(writeError);
      }
      if (!group) throw new Error(`Style group not found: ${item.style_group_id}`);
      item.status = "applied";
      writeFailures = 0;
      profiled++;
    } catch (error) {
      if (error instanceof ApplyWriteError) {
        // Our own lookup/write failed, not the model's answer. Retry the group
        // later (a bounded number of times) instead of consuming its result.
        writeFailures++;
        if (writeFailures < MAX_APPLY_WRITE_ATTEMPTS) {
          return {
            ok: true, done: false, profiled, failed, skipped: 0, failure_samples: failureSamples,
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
        // Stop immediately; applied groups stay recorded, the rest stay
        // applicable after resume.
        return {
          ok: false,
          done: false,
          error: error.message,
          error_code: "repair_not_authorized",
          profiled, failed, failure_samples: failureSamples,
          external_job: checkpoint(),
        };
      }
      if (error instanceof RepairUnavailableError) {
        // Pause and retry the remaining saved results later; groups already
        // applied in this pass are checkpointed and counted now.
        const failures = (job.transient_poll_failures ?? 0) + 1;
        return {
          ok: true,
          done: false,
          profiled, failed, skipped: 0, failure_samples: failureSamples,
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
      failureSamples.push({ at: new Date().toISOString(), style_group_id: item.style_group_id, sku: item.sku ?? "", error: reason });
    }
  }
  return {
    ok: true, done: false, profiled, failed, skipped: 0,
    failure_samples: failureSamples,
    nextOffset: job.next_cursor ?? job.page_cursor ?? opState.cursor ?? 0,
    external_job: { ...job, group_items: items, phase: "completed", lease_token: job.lease_token, transient_poll_failures: undefined, next_poll_at: undefined, last_checked_at: new Date().toISOString() },
    last_stage: "tag_write",
  };
}

function applyStructuredOutputMethod(
  request: ChatCompletionRequest,
  method: Exclude<StructuredOutputMethod, "json_repair">,
): void {
  if (method === "json_schema") {
    request.response_format = {
      type: "json_schema",
      json_schema: { name: SCHEMA_NAME, strict: false, schema: TAG_STYLE_GROUP_SCHEMA as Record<string, unknown> },
    };
  } else if (method === "json_object") {
    request.response_format = { type: "json_object" };
  } else {
    request.tools = [{
      type: "function",
      function: {
        name: SCHEMA_NAME,
        description: "Return the structured artwork profile for this Style Group.",
        parameters: TAG_STYLE_GROUP_SCHEMA as Record<string, unknown>,
      },
    }];
    request.tool_choice = method === "tool_named"
      ? { type: "function", function: { name: SCHEMA_NAME } }
      : method === "tool_required" ? "required" : "auto";
  }
}

// ── Batch handler (called from operation-loop) ───────────────────────────────

export async function handleStyleGroupProfiles(
  opState: OpState,
  dependencies: StyleGroupProfileDependencies = {},
): Promise<BatchResult> {
  const batchSize = Math.max(1, dependencies.batchSize ?? DEFAULT_GROUP_PAGE_SIZE);
  const force = opState.params?.force === true;
  const models = dependencies.models ?? await getVisionModels();
  if (opState.external_job || models.primary.trim().endsWith(":batch")) {
    return handleDurableGroupProfiles(opState, force, dependencies, batchSize);
  }
  const assigned = dependencies.models ?? await assignedVisionModels();

  const fetchGroups = dependencies.fetchGroups ?? defaultFetchGroups;
  const groupIds = Array.isArray(opState.params?.group_ids) ? opState.params.group_ids as string[] : null;
  const cursor = typeof opState.cursor === "string" && opState.cursor ? opState.cursor : null;
  const stageStartedAt = new Date().toISOString();

  let groups: StyleGroupProfileRow[];
  try {
    groups = await fetchGroups({ cursor, limit: batchSize, force, groupIds });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, done: false, error: message, error_stage: "candidate_fetch", last_stage_started_at: stageStartedAt };
  }

  if (!groups.length) {
    return {
      ok: true, done: true, profiled: 0, skipped: 0, failed: 0,
      failure_samples: [], nextOffset: opState.cursor ?? 0,
      last_stage: "candidate_fetch", last_stage_started_at: stageStartedAt,
    };
  }

  let profiled = 0, failed = 0, visualAnalysisUnavailable = 0;
  const failureSamples: Array<Record<string, unknown>> = [];
  for (const group of groups) {
    try {
      const result = await callAlongTaggingRoute(assigned, model => profileOneStyleGroup(group, model, dependencies), e => !isProviderRulesUnavailable(e));
      if (result.outcome === "profiled") profiled++;
      else if (result.outcome === "visual_analysis_unavailable") visualAnalysisUnavailable++;
    } catch (error) {
      if (isProviderRulesUnavailable(error)) {
        // #1598 follow-up: pause the page (cursor unchanged) instead of failing
        // groups; already-profiled groups on this page are re-profiled on retry.
        logger.warn("ai-style-group-profile: provider rules unavailable; pausing page for retry", { styleGroupId: group.id });
        return { ok: false, done: false, error: PROVIDER_RULES_PAUSE_ERROR, error_stage: "tag_write", last_stage_started_at: stageStartedAt };
      }
      // Nothing was sent: the group waits and this page is tried again.
      if (error instanceof TaggingRefusedError) return { ok: false, done: false, error: error.message, error_stage: "tag_write", last_stage_started_at: stageStartedAt };
      failed++;
      const message = error instanceof Error ? error.message : String(error);
      logger.warn("ai-style-group-profile: group failed", { styleGroupId: group.id, error: message.slice(0, 300) });
      failureSamples.push({ at: new Date().toISOString(), style_group_id: group.id, sku: group.sku ?? "", error: message.slice(0, 500) });
    }
  }

  return {
    ok: true,
    // Confirm completion with an empty page so concurrent inserts cannot end a run early.
    done: false,
    profiled,
    skipped: 0,
    failed,
    visual_analysis_unavailable: visualAnalysisUnavailable,
    failure_samples: failureSamples.slice(-200),
    nextOffset: groups[groups.length - 1].id,
    last_stage: "tag_write",
    last_stage_started_at: stageStartedAt,
  };
}
