/**
 * OpenRouter client — unified AI gateway for all model calls.
 *
 * Uses the OpenAI-compatible chat completions API.
 * Replaces direct calls to Google Gemini and Anthropic APIs.
 *
 * All models are specified as OpenRouter model IDs, e.g.:
 *   "qwen/qwen3-vl-32b-instruct"
 *   "deepseek/deepseek-v4.1-flash-1017"
 *
 * Provider choice for every OpenRouter call comes from the shared provider
 * registry rule (provider-registry.ts, popcre/shared-db#7499): blocks ignored,
 * fresh validated providers cheapest first, otherwise sort by price.
 */

import { centralKeyErrorMessage, CentralAiKeyUnavailableError, getCentralKeyStatus, getSharedPopdamKey, type CentralKeyStatus, type CentralProviderId } from "./shared-ai-config.js";
import { requirePooledModel } from "./model-pool.js";
import { isModelNotInPoolError } from "./model-pool-core.js";
import { logger } from "./logger.js";
import { classifyOpenRouterError, currentOpenRouterTask, recordOpenRouterCall, recordOpenRouterRetry } from "./openrouter-call-log.js";
import { getDirectOpenAiRouting, getOpenAiRouting, isOpenAiDirectModel, isOpenAiModel, openAiDirectModelId } from "./openai-route.js";
import { isZaiModel, zaiCodingOnly, zaiCodingOnlyCompletion } from "./zai-coding.js";
import { REASONING_TOKEN_RESERVE } from "./meta-model-api.js";
import { getStraitlyApiKey, straitlyRouting } from "./provider-api-key.js";
import { isStraitlyForcedModel, straitlyModelId } from "./straitly-route.js";
import { getModelRoute, hasCentralRoute, isCreditExhaustedError, modelFamily, runOnRoute, type RouteEndpoint } from "./ai-endpoint-route.js";
import { anthropicMessagesCompletion, isAnthropicDirectModel } from "./anthropic-direct.js";
import {
  applyMaxTokensCap,
  buildSafeObservationDetail,
  classifyObservationOutcome,
  ensureBase64ImageMessages,
  extractProviderSlug,
  getProviderRegistryDirective,
  PROVIDER_REGISTRY_UNAVAILABLE,
  inStructuredObservationScope,
  isHardProviderPin,
  mergeProviderWithRegistry,
  reportProviderObservation,
} from "./provider-registry.js";
import { AmbiguousBatchSubmissionError, classifySubmissionHttpFailure, pollTransport, PreSubmissionError } from "./batch-submission-error.js";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const OPENROUTER_BATCH_URL = "https://openrouter.ai/api/beta/batches";
const OPENROUTER_GENERATION_URL = "https://openrouter.ai/api/v1/generation";
const OPENAI_DIRECT_URL = "https://api.openai.com/v1/chat/completions";
const STRAITLY_URL = "https://api.straitly.ai/v1/chat/completions";
const OPENROUTER_LIMIT_COOLDOWN_MS = 5 * 60_000;
let straitlyInFlight = 0;
let openRouterLimitUntil = 0;
let openRouterLimitLoggedUntil = 0;

/**
 * True when OpenRouter rejected the call for key/credit/spend exhaustion
 * (HTTP 402, or HTTP 403 whose body reports a key/credit/spend/daily limit).
 * Invalid-key 403s and policy refusals return false so they still fail loudly.
 */
export function isOpenRouterLimitError(status: number, body: string): boolean {
  if (status === 402) return true;
  if (status !== 403) return false;
  return /\b(key|spend|credit|daily|weekly|monthly|usage)\s+limit\b|\blimit\s+exceeded\b|\binsufficient\s+credits?\b|\bout\s+of\s+credits?\b/i.test(body);
}

export function isOpenRouterLimited(now = Date.now()): boolean {
  return now < openRouterLimitUntil;
}

export function markOpenRouterLimited(status?: number, now = Date.now()): void {
  openRouterLimitUntil = Math.max(openRouterLimitUntil, now + OPENROUTER_LIMIT_COOLDOWN_MS);
  if (now >= openRouterLimitLoggedUntil) {
    openRouterLimitLoggedUntil = openRouterLimitUntil;
    logger.warn("openrouter: key/credit limit reached, routing eligible calls to Straitly", {
      status,
      cooldownMs: OPENROUTER_LIMIT_COOLDOWN_MS,
    });
  }
}

export function resetOpenRouterLimitForTests(): void {
  openRouterLimitUntil = 0;
  openRouterLimitLoggedUntil = 0;
}

/**
 * Owner decision 2026-11-24: every interactive chat model that is not OpenAI
 * or Anthropic (GLM, Gemini, Qwen, MiniMax, …) goes through Straitly's
 * OpenAI-compatible gateway instead of OpenRouter. ScaleDown, Meta and
 * DeepSeek-direct use their own clients and are unaffected. Batch jobs stay on
 * OpenRouter's Batch API (Straitly has none). No silent fallback: a missing
 * key is an error.
 */
export function isStraitlyModel(model: string): boolean {
  if (isStraitlyForcedModel(model)) return true;
  const m = model.trim().toLowerCase();
  return !m.startsWith("openai/") && !m.startsWith("anthropic/") && !isMetaOnOpenRouter(m);
}

/** Meta's own models as OpenRouter names them. Owner ruling 2026-12-25 (Q135): only on hosts that keep no text. */
function isMetaOnOpenRouter(model: string): boolean {
  return /^meta\//i.test(model.trim());
}

/** OpenRouter-shaped request → Straitly request (bare model id, no OpenRouter routing fields). */
export function toStraitlyRequest(request: ChatCompletionRequest): Record<string, unknown> {
  const { provider: _provider, meta_max_output_tokens: _meta, ...rest } = request;
  return { ...rest, model: modelFamily(request.model) ? straitlyModelId(request.model) : baseModelId(request.model) };
}
const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_BATCH_REQUESTS = 100;
/** OpenRouter's batch providers cap each request's custom_id at 64 characters (#1940). */
export const MAX_BATCH_CUSTOM_ID_LENGTH = 64;
const MAX_RETRIES = 2;

export class OpenRouterError extends Error {
  constructor(public status: number, public body: string, public providerInfo?: OpenRouterProviderInfo, label = "OpenRouter") {
    super(`${label} ${status}: ${body.slice(0, 300)}`);
    this.name = "OpenRouterError";
  }
}

/** Error raised by the direct z.ai GLM Coding Plan endpoint; extends OpenRouterError so shared status/body handling works while keeping the message accurate. */
export class ZaiCodingError extends OpenRouterError {
  constructor(status: number, body: string) {
    super(status, body);
    this.name = "ZaiCodingError";
    this.message = `z.ai coding ${status}: ${body.slice(0, 300)}`;
  }
}

// ── Types ────────────────────────────────────────────────────────────────────

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string | ContentPart[];
}

export interface ToolFunction {
  name: string;
  description?: string;
  parameters: Record<string, unknown>;
}

export interface Tool {
  type: "function";
  function: ToolFunction;
}

export interface ChatCompletionRequest {
  model: string;
  messages: ChatMessage[];
  tools?: Tool[];
  tool_choice?: { type: "function"; function: { name: string } } | "required" | "auto";
  provider?: {
    order?: string[];
    only?: string[];
    allow_fallbacks?: boolean;
    require_parameters?: boolean;
    ignore?: string[];
    quantizations?: string[];
    sort?: "price" | "throughput" | "latency";
    /** Only hosts that keep no text. */
    zdr?: boolean;
    data_collection?: "allow" | "deny";
  };
  response_format?: {
    type: "json_object";
  } | {
    type: "json_schema";
    json_schema: {
      name: string;
      strict?: boolean;
      schema: Record<string, unknown>;
    };
  };
  max_tokens?: number;
  /** Meta-only, persisted and bounded output-exhaustion retry budget. */
  meta_max_output_tokens?: 32768;
  temperature?: number;
}

export interface ToolCallResult {
  name: string;
  arguments: Record<string, unknown>;
}

export interface ChatCompletionResult {
  toolCalls?: ToolCallResult[];
  content?: string;
  id?: string;
  model?: string;
  providerInfo?: OpenRouterProviderInfo;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

export interface OpenRouterBatchResultItem {
  custom_id?: string;
  response?: { status_code?: number; body?: unknown };
  error?: unknown;
}

export interface OpenRouterBatchRecord {
  id?: string;
  status?: string;
  results?: OpenRouterBatchResultItem[];
  error?: unknown;
}

export interface OpenRouterBatchSubmission {
  customId: string;
  request: ChatCompletionRequest;
}

export function buildOpenRouterBatchPayload(items: OpenRouterBatchSubmission[]) {
  if (items.length === 0 || items.length > MAX_BATCH_REQUESTS) {
    throw new Error(`OpenRouter batch requires 1-${MAX_BATCH_REQUESTS} requests`);
  }
  const baseModel = baseModelId(items[0].request.model);
  for (const { customId, request } of items) {
    if (!customId || customId.length > MAX_BATCH_CUSTOM_ID_LENGTH) {
      throw new Error(`OpenRouter batch custom_id must be 1-${MAX_BATCH_CUSTOM_ID_LENGTH} characters`);
    }
    assertBatchCompatibleMedia(request.messages);
  }
  return {
    endpoint: "/v1/chat/completions",
    model: baseModel,
    requests: items.map(({ customId, request }) => {
      const body = { ...request, model: baseModel };
      delete body.temperature;
      return { custom_id: customId, body };
    }),
  };
}

function assertBatchCompatibleMedia(messages: ChatMessage[]): void {
  for (const message of messages) {
    if (!Array.isArray(message.content)) continue;
    for (const part of message.content) {
      if (part.type !== "image_url") continue;
      let url: URL;
      try {
        url = new URL(part.image_url.url);
      } catch {
        throw new Error("OpenRouter batch image URLs must be valid public http(s) URLs");
      }
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new Error("OpenRouter batch image URLs must be public http(s) URLs; data URIs are not supported");
      }
    }
  }
}

export interface PreparedOpenRouterBatch {
  provider: "openrouter";
  body: string;
}

export function prepareOpenRouterBatch(items: OpenRouterBatchSubmission[]): PreparedOpenRouterBatch {
  return { provider: "openrouter", body: JSON.stringify(buildOpenRouterBatchPayload(items)) };
}

export async function submitPreparedOpenRouterBatch(apiKey: string, prepared: PreparedOpenRouterBatch): Promise<OpenRouterBatchRecord> {
  if (!apiKey) throw new PreSubmissionError(centralKeyErrorMessage("openrouter", "missing"));
  let response: Response;
  try {
    response = await fetch(OPENROUTER_BATCH_URL, {
      method: "POST",
      headers: openRouterHeaders(apiKey),
      signal: AbortSignal.timeout(30_000),
      body: prepared.body,
    });
  } catch {
    throw new AmbiguousBatchSubmissionError("OpenRouter");
  }
  let text: string;
  try {
    text = await response.text();
  } catch {
    if (response.ok) throw new AmbiguousBatchSubmissionError("OpenRouter");
    throw classifySubmissionHttpFailure("openrouter", response.status, undefined);
  }
  // Only a parsed provider 400/422 is definitive; every other failure keeps
  // the database lease on the ambiguous path.
  if (!response.ok) throw classifySubmissionHttpFailure("openrouter", response.status, text);
  let record: OpenRouterBatchRecord;
  try {
    record = unwrapBatchRecord(parseJsonRecord(text));
  } catch {
    throw new AmbiguousBatchSubmissionError("OpenRouter");
  }
  // A created batch must carry a non-empty string ID; anything else is not a
  // durable pointer, and the POST may still have created a batch.
  if (typeof record.id !== "string" || !record.id.trim()) throw new AmbiguousBatchSubmissionError("OpenRouter");
  return record;
}

export async function submitOpenRouterBatch(apiKey: string, items: OpenRouterBatchSubmission[]): Promise<OpenRouterBatchRecord> {
  return submitPreparedOpenRouterBatch(apiKey, prepareOpenRouterBatch(items));
}

export async function getOpenRouterBatch(apiKey: string, batchId: string): Promise<OpenRouterBatchRecord> {
  const response = await pollTransport("OpenRouter", () => fetch(`${OPENROUTER_BATCH_URL}/${encodeURIComponent(batchId)}`, {
    headers: openRouterHeaders(apiKey),
    signal: AbortSignal.timeout(30_000),
  }));
  const text = await pollTransport("OpenRouter", () => response.text());
  if (!response.ok) throw new OpenRouterError(response.status, text);
  return pollTransport("OpenRouter", () => {
    const parsed = parseJsonRecord(text);
    if (!parsed) throw new Error("unparseable batch status");
    return unwrapBatchRecord(parsed);
  });
}

export async function parseOpenRouterBatchResult(
  apiKey: string,
  item: OpenRouterBatchResultItem,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<ChatCompletionResult> {
  const status = item.response?.status_code ?? 500;
  if (status < 200 || status >= 300 || item.error) {
    throw new OpenRouterError(status, batchErrorText(item.error ?? item.response?.body));
  }
  const body = item.response?.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("OpenRouter batch returned an invalid response body");
  }
  return parseChatCompletionResult(apiKey, body as Record<string, unknown>, new Headers(), timeoutMs, true);
}


/** One upstream endpoint OpenRouter tried, in order. Includes failed legs. */
export interface OpenRouterAttempt {
  provider?: string | null;
  endpoint?: string | null;
  model?: string | null;
  status?: number | null;
  ok: boolean;
}

export interface OpenRouterProviderInfo {
  provider?: string | null;
  endpoint?: string | null;
  tag?: string | null;
  model?: string | null;
  generationId?: string | null;
  upstreamId?: string | null;
  upstreamStatus?: number | null;
  /** Display name of the host that refused, from an error body's error.metadata.provider_name (#1595, #1677).
   *  Kept apart from `provider` so a display name never feeds slug attribution or provider health. */
  refusedProvider?: string | null;
  /** Every endpoint OpenRouter attempted for this call — failed legs included. */
  attempts?: OpenRouterAttempt[];
  routerMetadata?: unknown;
  headers?: Record<string, string>;
  /** The model that answered, when a call moved to another route (meta-refusal.ts). */
  routedModel?: string;
}

type RouterEndpointMetadata = Record<string, unknown>;

function str(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

/** Normalize one raw router attempt/endpoint record into a stable shape. */
function normalizeAttempt(raw: RouterEndpointMetadata): OpenRouterAttempt {
  const status = typeof raw.status === "number" ? raw.status : null;
  return {
    provider: str(raw.provider_name) ?? str(raw.provider),
    endpoint: str(raw.endpoint_name) ?? str(raw.tag) ?? str(raw.slug) ?? str(raw.model),
    model: str(raw.model),
    status,
    ok: typeof status === "number" ? status >= 200 && status < 300 : false,
  };
}

/**
 * Build a `provider` request override that pins a call to specific upstream
 * endpoint(s) and disables silent fallback. Pass one or more OpenRouter
 * provider slugs (e.g. "anthropic", "amazon-bedrock"); an empty/nullish value
 * returns undefined so callers can pass it through unconditionally.
 */
export function buildProviderPin(
  slugs: string | string[] | null | undefined,
): ChatCompletionRequest["provider"] | undefined {
  const list = (Array.isArray(slugs) ? slugs : (slugs ?? "").split(","))
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.length === 0) return undefined;
  return { only: list, allow_fallbacks: false };
}

/** The bare "author/slug" model id, stripped of any ":variant" suffix. */
export function baseModelId(model: string): string {
  return model.split(":")[0].trim();
}

/** True when an upstream provider (e.g. z.ai code 1301) rejected the input via content filtering. */
export function isContentFilterError(error: unknown): boolean {
  const text = error instanceof OpenRouterError
    ? `${error.status} ${error.body}`
    : error instanceof Error
      ? error.message
      : String(error ?? "");
  return /"contentFilter"|content[_ -]?filter|unsafe or sensitive content/i.test(text) ||
    (/\b1301\b/.test(text) && /"error"\s*:|sensitive|filter/i.test(text));
}

export function isTerminalOpenRouterError(error: unknown): boolean {
  if (isModelNotInPoolError(error) || error instanceof CentralAiKeyUnavailableError) return true;
  if (!(error instanceof OpenRouterError)) return false;
  if (isContentFilterError(error)) return true;
  const body = error.body.toLowerCase();
  return error.status === 401 || error.status === 403 || error.status === 429 || error.status >= 500 ||
    /billing|credit|payment|invalid (?:image|media)|content[_ -]?policy|safety|moderation|blocked|refusal/.test(body);
}

export function isToolChoiceCompatibilityError(status: number, body: string): boolean {
  return (status === 400 || status === 404) && body.includes("tool_choice");
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Build an image content part from a base64-encoded image */
export function imageContent(base64: string, mimeType: string): ContentPart {
  return {
    type: "image_url",
    image_url: { url: `data:${mimeType};base64,${base64}` },
  };
}

/** Build an image content part that the Batch API can fetch asynchronously. */
export function publicImageContent(url: string): ContentPart {
  const parsed = new URL(url);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Batch image URL must use public http(s)");
  }
  return { type: "image_url", image_url: { url: parsed.toString() } };
}

/** Build a tool definition from name, description, and JSON Schema parameters */
export function tool(name: string, description: string, parameters: Record<string, unknown>): Tool {
  return {
    type: "function",
    function: { name, description, parameters },
  };
}

function pickHeader(headers: Headers, names: string[]) {
  for (const name of names) {
    const value = headers.get(name);
    if (value) return value;
  }
  return null;
}

export function collectProviderInfo(headers: Headers, body?: Record<string, unknown>): OpenRouterProviderInfo {
  const selectedHeaders: Record<string, string> = {};
  headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (
      lower.startsWith("x-openrouter") ||
      lower === "x-request-id" ||
      lower === "cf-ray"
    ) {
      selectedHeaders[key] = value;
    }
  });

  const routerMetadata = body?.openrouter_metadata;
  const endpointCandidates = Array.isArray((routerMetadata as { endpoints?: { available?: unknown[] } } | undefined)?.endpoints?.available)
    ? (routerMetadata as { endpoints: { available: RouterEndpointMetadata[] } }).endpoints.available
    : [];
  const selectedEndpoint = endpointCandidates.find((endpoint) => endpoint.selected === true) ?? null;

  const rawAttempts = Array.isArray((routerMetadata as { attempts?: unknown[] } | undefined)?.attempts)
    ? (routerMetadata as { attempts: RouterEndpointMetadata[] }).attempts
    : [];
  const attempts = rawAttempts.map(normalizeAttempt);
  const successfulAttempt = rawAttempts.find((attempt) => {
    const status = attempt.status;
    return typeof status === "number" && status >= 200 && status < 300;
  }) ?? null;
  // For attribution, prefer the endpoint that actually served the response; on a
  // pure-failure body there is no 2xx attempt, so fall back to the LAST attempt —
  // that is the endpoint that failed, which is exactly what we want to record.
  const representativeAttempt = successfulAttempt ?? rawAttempts[rawAttempts.length - 1] ?? null;

  return {
    refusedProvider: str((body?.error as { metadata?: { provider_name?: unknown } } | undefined)?.metadata?.provider_name),
    provider: (
      pickHeader(headers, ["x-openrouter-provider", "openrouter-provider"]) ??
      (typeof body?.provider === "string" ? body.provider : null) ??
      (typeof body?.provider_name === "string" ? body.provider_name : null) ??
      (typeof selectedEndpoint?.provider_name === "string" ? selectedEndpoint.provider_name : null) ??
      (typeof selectedEndpoint?.provider === "string" ? selectedEndpoint.provider : null) ??
      str(representativeAttempt?.provider_name) ?? str(representativeAttempt?.provider)
    ),
    endpoint: (
      pickHeader(headers, ["x-openrouter-endpoint", "openrouter-endpoint"]) ??
      (typeof body?.endpoint === "string" ? body.endpoint : null) ??
      (typeof body?.endpoint_name === "string" ? body.endpoint_name : null) ??
      (typeof selectedEndpoint?.endpoint_name === "string" ? selectedEndpoint.endpoint_name : null) ??
      (typeof selectedEndpoint?.tag === "string" ? selectedEndpoint.tag : null) ??
      (typeof selectedEndpoint?.slug === "string" ? selectedEndpoint.slug : null) ??
      str(representativeAttempt?.endpoint_name) ?? str(representativeAttempt?.tag) ??
      str(representativeAttempt?.slug)
    ),
    tag: (
      pickHeader(headers, ["x-openrouter-endpoint-tag", "openrouter-endpoint-tag"]) ??
      str(selectedEndpoint?.tag) ??
      str(representativeAttempt?.tag) ??
      str(body?.endpoint_tag)
    ),
    model: (
      pickHeader(headers, ["x-openrouter-model", "openrouter-model"]) ??
      (typeof body?.model === "string" ? body.model : null) ??
      (typeof selectedEndpoint?.model === "string" ? selectedEndpoint.model : null) ??
      str(representativeAttempt?.model)
    ),
    generationId: pickHeader(headers, ["x-generation-id", "x-openrouter-generation-id"]) ?? (typeof body?.id === "string" ? body.id : null),
    attempts: attempts.length > 0 ? attempts : undefined,
    routerMetadata: routerMetadata ?? undefined,
    headers: Object.keys(selectedHeaders).length > 0 ? selectedHeaders : undefined,
  };
}

function parseJsonRecord(value: string): Record<string, unknown> | undefined {
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

async function enrichProviderInfo(apiKey: string, info: OpenRouterProviderInfo, timeoutMs: number) {
  // Skip the lookup only when both provider and endpoint are already known.
  if (!info.generationId || (info.provider && info.endpoint)) return info;
  try {
    const url = `${OPENROUTER_GENERATION_URL}?id=${encodeURIComponent(info.generationId)}`;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(Math.min(timeoutMs, 10_000)),
    });
    if (!response.ok) return info;
    const payload = await response.json() as { data?: Record<string, unknown> } | Record<string, unknown>;
    const data: Record<string, unknown> = ("data" in payload && payload.data && typeof payload.data === "object")
      ? payload.data as Record<string, unknown>
      : payload as Record<string, unknown>;
    return {
      ...info,
      provider: info.provider ?? (typeof data.provider_name === "string" ? data.provider_name : null),
      endpoint: info.endpoint ?? (typeof data.endpoint_name === "string" ? data.endpoint_name : null),
      tag: info.tag ?? str(data.tag) ?? str(data.endpoint_tag),
      model: info.model ?? (typeof data.model === "string" ? data.model : null),
      upstreamId: typeof data.upstream_id === "string" ? data.upstream_id : info.upstreamId,
      upstreamStatus: typeof data.upstream_status === "number" ? data.upstream_status : info.upstreamStatus,
    };
  } catch {
    return info;
  }
}

function openRouterHeaders(apiKey: string): Record<string, string> {
  return {
    "Authorization": `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    "HTTP-Referer": "https://popdam.com",
    "X-Title": "popdam3",
    "X-OpenRouter-Metadata": "enabled",
  };
}

async function parseChatCompletionResult(
  apiKey: string,
  data: Record<string, unknown>,
  headers: Headers,
  timeoutMs: number,
  malformedToolArgsAsContent = false,
  openAiDirect = false,
  straitly = false,
): Promise<ChatCompletionResult> {
  const choices = data.choices as Array<{
    message?: {
      content?: string;
      tool_calls?: Array<{ function: { name: string; arguments: string } }>;
    };
  }> | undefined;
  const choice = choices?.[0]?.message;
  if (!choice) throw new Error("OpenRouter returned no choices");

  const providerInfo = openAiDirect
    ? { ...collectProviderInfo(headers, data), provider: "openai-direct" }
    : straitly
    ? { ...collectProviderInfo(headers, data), provider: "straitly" }
    : await enrichProviderInfo(apiKey, collectProviderInfo(headers, data), timeoutMs);
  if (choice.tool_calls && choice.tool_calls.length > 0) {
    let toolCalls: ToolCallResult[];
    try {
      toolCalls = choice.tool_calls.map((tc) => ({
        name: tc.function.name,
        arguments: JSON.parse(tc.function.arguments),
      }));
    } catch (error) {
      if (malformedToolArgsAsContent) {
        // Batch results cannot be re-requested; hand the raw arguments to the
        // same-model JSON repair step instead of discarding the answer.
        return {
          id: typeof data.id === "string" ? data.id : undefined,
          model: typeof data.model === "string" ? data.model : undefined,
          content: choice.tool_calls.map((tc) => tc.function?.arguments ?? "").join("\n"),
          providerInfo,
          usage: data.usage as ChatCompletionResult["usage"],
        };
      }
      const message = error instanceof Error ? error.message : String(error);
      const parseError = new Error(`Malformed tool call JSON: ${message}`);
      // The endpoint worked; the model's answer was bad. Never counted as an outage.
      throw Object.assign(parseError, { providerInfo, badAnswer: true });
    }
    return {
      id: typeof data.id === "string" ? data.id : undefined,
      model: typeof data.model === "string" ? data.model : undefined,
      providerInfo,
      toolCalls,
      usage: data.usage as ChatCompletionResult["usage"],
    };
  }

  return {
    id: typeof data.id === "string" ? data.id : undefined,
    model: typeof data.model === "string" ? data.model : undefined,
    content: choice.content || "",
    providerInfo,
    usage: data.usage as ChatCompletionResult["usage"],
  };
}

function unwrapBatchRecord(payload: unknown): OpenRouterBatchRecord {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return {};
  const record = payload as Record<string, unknown>;
  const value = record.data && typeof record.data === "object" && !Array.isArray(record.data)
    ? record.data
    : record;
  return value as OpenRouterBatchRecord;
}

function batchErrorText(value: unknown): string {
  if (typeof value === "string") return value;
  try { return JSON.stringify(value); } catch { return String(value); }
}

interface ChatCallTelemetry {
  ignored?: string[];
  via?: string;
  attemptStarted?: number;
  responseStatus?: number;
  responseProvider?: string | null;
}

function chatCallHost(via?: string, provider?: string | null): string | undefined {
  if (via === "OpenAI") return "openai-direct";
  if (via === "Straitly") return "straitly";
  return provider || via?.toLowerCase();
}

// ── Main call ────────────────────────────────────────────────────────────────

export async function chatCompletion(
  apiKey: string,
  request: ChatCompletionRequest,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  structuredFailover?: { straitlyTimeoutMs?: number },
  endpoint?: RouteEndpoint,
): Promise<ChatCompletionResult> {
  const started = Date.now();
  const task = currentOpenRouterTask();
  const callMeta: ChatCallTelemetry = {};
  // Model Pool enforcement: an unticked model never leaves the worker.
  await requirePooledModel(request.model);
  // Owner ruling 2026-11-30: with ZAI_CODING_ONLY=on every z-ai/ GLM call goes to the
  // z.ai subscription. This is the one choke point, so no path can reach OpenRouter.
  if (isZaiModel(request.model) && await zaiCodingOnly()) return zaiCodingOnlyCompletion(request, timeoutMs);
  try {
    const result = endpoint
      ? await chatCompletionUnlogged(apiKey, request, timeoutMs, callMeta, structuredFailover, endpoint)
      : await routedChatCompletion(apiKey, request, timeoutMs, callMeta, structuredFailover);
    const empty = !result.toolCalls?.length && (typeof result.content === "string" ? !result.content.trim() : !result.content);
    recordOpenRouterCall({
      task,
      model: request.model,
      host: chatCallHost(callMeta.via, result.providerInfo?.provider),
      ok: !empty,
      latencyMs: Date.now() - (callMeta.attemptStarted ?? started),
      httpStatus: callMeta.responseStatus ?? 200,
      errorClass: empty ? "empty" : undefined,
      ignored: callMeta.ignored,
    });
    if (!inStructuredObservationScope() && callMeta.via === "OpenRouter") {
      const slug = extractProviderSlug(result.providerInfo, request.model);
      if (slug) {
        reportProviderObservation({
          modelId: request.model,
          providerSlug: slug,
          taskScope: task || "*",
          outcome: empty ? "other" : "ok",
          detail: buildSafeObservationDetail({ method: "chat", httpStatus: 200, latencyMs: Date.now() - started, errorClass: empty ? "empty" : undefined }),
        });
      }
    }
    return result;
  } catch (error) {
    const errorStatus = (error as { status?: unknown })?.status;
    const status = typeof errorStatus === "number" ? errorStatus : callMeta.responseStatus;
    const providerInfo = (error as { providerInfo?: OpenRouterProviderInfo })?.providerInfo;
    const errorClass = classifyOpenRouterError(error);
    recordOpenRouterCall({
      task,
      model: request.model,
      host: chatCallHost(callMeta.via, providerInfo?.provider ?? callMeta.responseProvider),
      ok: false,
      latencyMs: Date.now() - (callMeta.attemptStarted ?? started),
      httpStatus: status,
      errorClass,
      ignored: callMeta.ignored,
    });
    if (!inStructuredObservationScope() && callMeta.via === "OpenRouter") {
      const slug = extractProviderSlug(providerInfo, request.model);
      if (slug) {
        reportProviderObservation({
          modelId: request.model,
          providerSlug: slug,
          taskScope: task || "*",
          outcome: classifyObservationOutcome({
            ok: false,
            httpStatus: typeof errorStatus === "number" ? errorStatus : undefined,
            errorMessage: error instanceof Error ? error.message : String(error),
          }),
          detail: buildSafeObservationDetail({
            method: "chat",
            httpStatus: typeof errorStatus === "number" ? errorStatus : undefined,
            latencyMs: Date.now() - started,
            errorClass,
          }),
        });
      }
    }
    throw error;
  }
}

/** chatCompletion pinned to OpenRouter: repairs of OpenRouter batches never change provider. */
export function openRouterOnlyCompletion(apiKey: string, request: ChatCompletionRequest, timeoutMs?: number): Promise<ChatCompletionResult> {
  return chatCompletion(apiKey, request, timeoutMs, undefined, "openrouter");
}

/**
 * True when a model follows the central route (ai-endpoint-route.ts). A central
 * row wins over the older OPENAI_ROUTE switch. An `anthropic/*` model without a
 * row, or with a hard pin, stays on OpenRouter.
 */
async function followsCentralRoute(model: string, provider?: ChatCompletionRequest["provider"]): Promise<boolean> {
  if (isStraitlyForcedModel(model)) return true;
  const family = modelFamily(model);
  if (!family || model.trim().endsWith(":batch")) return false;
  if (isAnthropicDirectModel(model)) return true;
  if (family === "anthropic" && isHardProviderPin(provider)) return false;
  return (await getDirectOpenAiRouting(model)) !== null || await hasCentralRoute(model);
}

/** The provider and key a centrally routed model calls first, or null for every other model. */
export async function centralRouteKey(model: string, pin?: ChatCompletionRequest["provider"]): Promise<{ provider: CentralProviderId; apiKey: string } | null> {
  if (!await followsCentralRoute(model, pin)) return null;
  const { primary } = await getModelRoute(model);
  const provider: CentralProviderId = primary !== "direct" ? primary : modelFamily(model) === "anthropic" ? "anthropic" : "openai";
  const apiKey = provider === "straitly" ? await getStraitlyApiKey()
    : provider === "openai" ? (await getOpenAiRouting()).apiKey
    : await getSharedPopdamKey(provider);
  return { provider, apiKey: apiKey ?? "" };
}

/**
 * OpenAI/Anthropic models on the central route (ai-endpoint-route.ts): direct
 * first, Straitly when the direct credit runs out. Other models are unchanged.
 */
async function routedChatCompletion(
  apiKey: string,
  request: ChatCompletionRequest,
  timeoutMs: number,
  callMeta: ChatCallTelemetry,
  structuredFailover?: { straitlyTimeoutMs?: number },
): Promise<ChatCompletionResult> {
  if (!await followsCentralRoute(request.model, request.provider)) return chatCompletionUnlogged(apiKey, request, timeoutMs, callMeta, structuredFailover);
  return runOnRoute(request.model, async (endpoint) => {
    callMeta.via = undefined;
    if (endpoint === "openrouter") {
      const key = await getSharedPopdamKey("openrouter");
      if (!key) throw new CentralAiKeyUnavailableError("openrouter", await getCentralKeyStatus("openrouter"));
      const model = `${modelFamily(request.model)}/${request.model.trim().replace(/^[^/]+\//, "").replace(/:batch$/, "")}`;
      return chatCompletionUnlogged(key, { ...request, model }, timeoutMs, callMeta, structuredFailover, endpoint);
    }
    // Straitly serves `anthropic-direct/*` on its Messages API and other ids on chat completions.
    if (modelFamily(request.model) === "anthropic" && (endpoint === "direct" || isAnthropicDirectModel(request.model))) {
      callMeta.via = endpoint === "direct" ? "Anthropic" : "Straitly";
      callMeta.attemptStarted = Date.now();
      return anthropicMessagesCompletion(request, endpoint, timeoutMs);
    }
    return chatCompletionUnlogged(apiKey, request, timeoutMs, callMeta, structuredFailover, endpoint);
  });
}

async function chatCompletionUnlogged(
  apiKey: string,
  request: ChatCompletionRequest,
  timeoutMs: number,
  callMeta: ChatCallTelemetry,
  structuredFailover?: { straitlyTimeoutMs?: number },
  endpoint?: RouteEndpoint,
): Promise<ChatCompletionResult> {
  const forcedStraitly = endpoint ? endpoint === "straitly" : isStraitlyForcedModel(request.model);
  if (!isStraitlyForcedModel(request.model) && request.model.trim().endsWith(":batch")) {
    throw new Error("Batch-only models require the durable asynchronous Batch API path");
  }
  // Some models don't support the specific-function or "required" tool_choice forms.
  // Fall back through the compatibility ladder when an upstream provider
  // explicitly rejects the requested tool_choice value. Providers return this
  // as either 400 or 404, depending on their OpenAI-compatibility layer.
  const toolChoiceFallbacks: Array<ChatCompletionRequest["tool_choice"]> = [];
  if (request.tool_choice && request.tool_choice !== "auto") {
    if (request.tool_choice !== "required") toolChoiceFallbacks.push("required");
    toolChoiceFallbacks.push("auto");
  }

  // OpenRouter provider choice comes only from the shared registry rule
  // (popcre/shared-db#7499), applied below; a caller hard pin is kept.
  //
  // OpenAI models go to api.openai.com unless the admin switch says
  // OpenRouter (see openai-route.ts). No silent fallback either way.
  // Luna and Haiku always go through Straitly (straitly-route.ts): no OpenAI-direct, no OpenRouter.
  const forceOpenAiDirect = !forcedStraitly && (isOpenAiDirectModel(request.model) || endpoint === "direct");
  const openAiRouting = !forcedStraitly && endpoint !== "openrouter" && (isOpenAiModel(request.model) || endpoint === "direct") ? await getOpenAiRouting() : null;
  const openAiDirect = Boolean(openAiRouting && (forceOpenAiDirect || openAiRouting.route === "direct"));
  const openAiApiKey = openAiRouting?.apiKey ?? "";
  if (openAiDirect) callMeta.via = "OpenAI";
  if (openAiDirect && !openAiApiKey) {
    throw missingKeyError("openai", await getCentralKeyStatus("openai"), " Or switch OpenAI models to OpenRouter.");
  }
  // A structured-output reroute that lists "straitly" in provider.ignore goes to OpenRouter instead.
  const ignored = request.provider?.ignore ?? [];
  const skipStraitly = endpoint === "openrouter" || (!forcedStraitly && ignored.some((host) => host.toLowerCase() === "straitly"));
  if (skipStraitly || forcedStraitly) {
    const rest = ignored.filter((host) => host.toLowerCase() !== "straitly");
    const { ignore: _ignore, ...otherProvider } = request.provider ?? {};
    const provider = rest.length ? { ...otherProvider, ignore: rest } : otherProvider;
    request = { ...request, provider: Object.keys(provider).length ? provider : undefined };
  }
  const hardPin = isHardProviderPin(request.provider);
  const openRouterLimited = isOpenRouterLimited();
  const straitlyMode = forcedStraitly ? { cap: undefined } : !skipStraitly && !hardPin && !openAiRouting && isStraitlyModel(request.model) ? await straitlyRouting() : null;
  // "share:N" fills Straitly up to N requests in flight; the overflow goes to OpenRouter,
  // unless OpenRouter is currently in a key/credit-limit cooldown.
  const straitlyAllowed = straitlyMode !== null && (straitlyMode.cap === undefined || straitlyInFlight < straitlyMode.cap || openRouterLimited);
  const straitlyShare = straitlyAllowed && straitlyMode?.cap !== undefined;
  let straitlyInFlightCounted = straitlyShare;
  if (straitlyInFlightCounted) straitlyInFlight++;
  let label = "OpenRouter";
  callMeta.via ??= label;
  try {
  const straitlyKey = straitlyAllowed ? await getStraitlyApiKey() : null;
  let straitly = straitlyKey !== null;
  if (straitly) {
    label = "Straitly";
    callMeta.via = label;
  }
  if (straitly && !straitlyKey) {
    throw missingKeyError("straitly", await getCentralKeyStatus("straitly"));
  }
  // Reapply mandatory rules at the transport boundary, including a
  // structured retry that changes from a direct provider to OpenRouter.
  if (!openAiDirect && !straitly) {
    const hasImage = request.messages.some((message) => Array.isArray(message.content)
      && message.content.some((part) => part.type === "image_url"));
    const scopes = hasImage ? ["vision_tagging"] : ["text"];
    if (hasImage && (request.response_format || request.tools?.length)) {
      scopes.push("structured_vision_tagging");
    }
    const directive = await getProviderRegistryDirective(request.model, scopes);
    if (!directive.loaded) throw new OpenRouterError(503, PROVIDER_REGISTRY_UNAVAILABLE);
    let mergedProvider = mergeProviderWithRegistry(request.provider, directive);
    if (isMetaOnOpenRouter(request.model)) {
      mergedProvider = { ...mergedProvider, zdr: true, data_collection: "deny" };
      // The model's thinking counts against max_tokens, so leave the same room as the direct call.
      if (request.max_tokens !== undefined) request = { ...request, max_tokens: request.max_tokens + REASONING_TOKEN_RESERVE };
    }
    const tips = directive.requestTips;
    let nextRequest: ChatCompletionRequest = { ...request, provider: mergedProvider };
    if (tips.image_as_base64) {
      nextRequest = { ...nextRequest, messages: await ensureBase64ImageMessages(nextRequest.messages) };
    }
    if (tips.max_tokens_cap && nextRequest.max_tokens !== undefined) {
      nextRequest = { ...nextRequest, max_tokens: applyMaxTokensCap(nextRequest.max_tokens, tips) };
    }
    if (tips.no_strict_schema && nextRequest.response_format?.type === "json_schema") {
      nextRequest = {
        ...nextRequest,
        response_format: {
          type: "json_schema",
          json_schema: { ...nextRequest.response_format.json_schema, strict: false },
        },
      };
    }
    request = nextRequest;
  }
  // require_parameters is a capability filter, not a routing preference: it keeps
  // OpenRouter off endpoints that cannot serve this request's tools/response_format.
  // Registry request_tips cannot express it, so it stays here (not on hard pins).
  let currentRequest: ChatCompletionRequest | Record<string, unknown> = openAiDirect
    ? toOpenAiDirectRequest(request)
    : straitly
    ? toStraitlyRequest(request)
    : isHardProviderPin(request.provider)
    ? { ...request, model: baseModelId(request.model) }
    : request.provider
    ? { ...request, model: baseModelId(request.model), provider: { ...request.provider, require_parameters: request.provider.require_parameters ?? true } }
    : request;
  let url = openAiDirect ? OPENAI_DIRECT_URL : straitly ? STRAITLY_URL : OPENROUTER_URL;
  let headers: Record<string, string> = openAiDirect
    ? { Authorization: `Bearer ${openAiApiKey}`, "Content-Type": "application/json" }
    : straitly
    ? { Authorization: `Bearer ${straitlyKey}`, "Content-Type": "application/json" }
    : openRouterHeaders(apiKey);
  label = openAiDirect ? "OpenAI" : straitly ? "Straitly" : "OpenRouter";
  callMeta.via = label;
  callMeta.ignored = !openAiDirect && !straitly
    ? (currentRequest as { provider?: ChatCompletionRequest["provider"] }).provider?.ignore?.filter((h) => h.toLowerCase() !== "straitly")
    : undefined;
  const recordRetry = (error: unknown) => recordOpenRouterRetry({
    task: currentOpenRouterTask(),
    model: request.model,
    host: chatCallHost(label, callMeta.responseProvider),
    errorClass: classifyOpenRouterError(error),
  });
  let failedOverToStraitly = false;
  let lastError: Error | null = null;
  // Compatibility retries (dropped OpenAI params, tool_choice fallbacks) do not
  // use the error-retry budget, but they are capped so they always end.
  const maxCompatRetries = toolChoiceFallbacks.length + DROPPABLE_OPENAI_PARAMS.length;
  let compatRetries = 0;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const failOverImmediately = straitly && structuredFailover !== undefined;
    const fetchTimeout = failOverImmediately ? Math.min(timeoutMs, structuredFailover.straitlyTimeoutMs ?? timeoutMs) : timeoutMs;
    let response: Response;
    callMeta.attemptStarted = Date.now();
    callMeta.responseStatus = undefined;
    callMeta.responseProvider = undefined;
    try {
      response = await fetch(url, {
        method: "POST",
        headers,
        signal: AbortSignal.timeout(fetchTimeout),
        body: JSON.stringify(currentRequest),
      });
    } catch (e) {
      lastError = e instanceof Error ? e : new Error(String(e));
      if (!failOverImmediately && attempt < MAX_RETRIES) {
        recordRetry(lastError);
        await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
        continue;
      }
      throw lastError;
    }

    callMeta.responseStatus = response.status;
    callMeta.responseProvider = pickHeader(response.headers, ["x-openrouter-provider", "openrouter-provider"]);
    if (response.ok) {
      const data = await response.json() as Record<string, unknown>;
      return parseChatCompletionResult(apiKey, data, response.headers, timeoutMs, false, openAiDirect, straitly);
    }

    if (response.status === 429 && !failOverImmediately) {
      // An exhausted quota is not a rate limit: surface it so the route can fall back.
      const body429 = await response.text().catch(() => "");
      if (isCreditExhaustedError(body429)) throw new OpenRouterError(429, body429, collectProviderInfo(response.headers, parseJsonRecord(body429)), label);
      // Rate limited — wait and retry
      // retry-after may be an HTTP date (NaN) or huge; bound it to 5..60 s so
      // the worker loop neither spins nor sleeps for an hour.
      const parsedRetryAfter = parseInt(response.headers.get("retry-after") || "5", 10);
      const retryAfter = Math.min(Number.isFinite(parsedRetryAfter) && parsedRetryAfter > 0 ? parsedRetryAfter : 5, 60);
      logger.warn("openrouter: rate limited", { attempt, retryAfter, via: label });
      if (attempt < MAX_RETRIES) {
        recordRetry({ status: response.status });
        await new Promise((r) => setTimeout(r, retryAfter * 1000));
        continue;
      }
      throw new OpenRouterError(429, `${label} rate limited after retries`, undefined, label);
    }

    if (!failOverImmediately && response.status >= 500 && attempt < MAX_RETRIES) {
      // Drain the body so the socket is released before retrying.
      await response.text().catch(() => "");
      recordRetry({ status: response.status });
      logger.warn("openrouter: transient error, retrying", { status: response.status, attempt });
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      continue;
    }

    const errBody = await response.text();
    const errJson = parseJsonRecord(errBody);

    if (!openAiDirect && !straitly && !hardPin && !failedOverToStraitly && isOpenRouterLimitError(response.status, errBody) && isStraitlyModel(request.model)) {
      const fallbackMode = await straitlyRouting();
      const fallbackKey = fallbackMode ? await getStraitlyApiKey() : "";
      if (fallbackMode !== null && fallbackKey) {
        markOpenRouterLimited(response.status);
        if (!skipStraitly) {
          recordRetry({ status: response.status });
          failedOverToStraitly = true;
          straitly = true;
          label = "Straitly";
          callMeta.via = label;
          callMeta.ignored = undefined;
          url = STRAITLY_URL;
          headers = { Authorization: `Bearer ${fallbackKey}`, "Content-Type": "application/json" };
          currentRequest = toStraitlyRequest(request);
          if (fallbackMode.cap !== undefined && !straitlyInFlightCounted) {
            straitlyInFlight++;
            straitlyInFlightCounted = true;
          }
          attempt = -1;
          continue;
        }
      }
    }

    // OpenAI direct rejects some parameters on reasoning models (e.g. a
    // non-default temperature). Drop the named parameter once and retry.
    const unsupported = openAiDirect ? unsupportedOpenAiParam(response.status, errBody) : null;
    if (unsupported && unsupported in currentRequest && compatRetries < maxCompatRetries) {
      logger.warn("openai-direct: dropping unsupported parameter", { model: currentRequest.model, param: unsupported });
      const { [unsupported]: _dropped, ...rest } = currentRequest as Record<string, unknown>;
      currentRequest = rest;
      compatRetries++;
      attempt--;
      recordRetry({ status: response.status });
      continue;
    }

    // tool_choice compatibility fallback: if the model rejects our tool_choice
    // value, retry with the next less-strict value in the ladder.
    if (isToolChoiceCompatibilityError(response.status, errBody) && toolChoiceFallbacks.length > 0 && compatRetries < maxCompatRetries) {
      const nextChoice = toolChoiceFallbacks.shift()!;
      logger.warn("openrouter: tool_choice not supported, retrying with fallback", {
        model: currentRequest.model,
        from: currentRequest.tool_choice,
        to: nextChoice,
      });
      currentRequest = { ...currentRequest, tool_choice: nextChoice };
      compatRetries++;
      attempt--; // don't count this against retry budget
      recordRetry({ status: response.status });
      continue;
    }

    throw new OpenRouterError(response.status, errBody, collectProviderInfo(response.headers, errJson), label);
  }

    throw lastError ?? new Error(`${label} request failed after retries`);
  } catch (error) {
    // Record which endpoint failed so callers can tell two different
    // endpoints failing apart from one endpoint failing twice.
    if (error && typeof error === "object" && !("endpoint" in error)) (error as { endpoint?: string }).endpoint = label.toLowerCase();
    throw error;
  } finally {
    if (straitlyInFlightCounted) straitlyInFlight--;
  }
}

/** A 401 naming the unavailable central key; also raises the Teams alert. */
function missingKeyError(provider: "openai" | "straitly", status: CentralKeyStatus, hint = ""): OpenRouterError {
  return new OpenRouterError(401, new CentralAiKeyUnavailableError(provider, status).message + hint, undefined, provider === "openai" ? "OpenAI" : "Straitly");
}

/** OpenRouter-shaped request → OpenAI's own chat completions request. */
export function toOpenAiDirectRequest(request: ChatCompletionRequest): Record<string, unknown> {
  const { provider: _provider, meta_max_output_tokens: _meta, max_tokens, ...rest } = request;
  return {
    ...rest,
    model: openAiDirectModelId(request.model),
    ...(max_tokens !== undefined ? { max_completion_tokens: max_tokens } : {}),
  };
}

/** Sampling knobs that are safe to drop. Anything else (tools, tool_choice,
 * response_format, max_completion_tokens) changes what the call returns, so a
 * rejection of it fails loudly instead of being dropped. */
export const DROPPABLE_OPENAI_PARAMS = ["temperature", "top_p", "presence_penalty", "frequency_penalty", "logprobs", "top_logprobs", "seed", "stop"] as const;

export function unsupportedOpenAiParam(status: number, body: string): string | null {
  if (status !== 400) return null;
  const match = /unsupported (?:parameter|value): '([a-z_]+)'/i.exec(body);
  const name = match?.[1].toLowerCase();
  return name && (DROPPABLE_OPENAI_PARAMS as readonly string[]).includes(name) ? name : null;
}
