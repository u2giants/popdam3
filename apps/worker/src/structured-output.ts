import { CentralAiKeyUnavailableError } from "./shared-ai-config.js";
import { baseModelId, chatCompletion, isOpenRouterLimitError, isOpenRouterLimited, isStraitlyModel, isTerminalOpenRouterError, OpenRouterError, openRouterOnlyCompletion, tool, type ChatCompletionRequest, type ChatCompletionResult, type ChatMessage, type OpenRouterProviderInfo } from "./openrouter.js";
import { recordOpenRouterSchema, withOpenRouterTask } from "./openrouter-call-log.js";
import { buildStructuredOutputPlan, type CapabilityOverride, type ModelCapabilities, type StructuredOutputMethod } from "./model-capabilities.js";
import { recordProviderAttempt } from "./provider-health.js";
import { zaiCodingAcquireKey, zaiCodingBusyAwareCompletion } from "./zai-coding.js";
import { logger } from "./logger.js";
import { isModelNotInPoolError } from "./model-pool-core.js";
import {
  applyMaxTokensCap,
  buildSafeObservationDetail,
  classifyObservationOutcome,
  ensureBase64ImageMessages,
  extractProviderSlug,
  getProviderRegistryDirective,
  isHardProviderPin,
  mergeProviderWithRegistry,
  reportProviderObservation,
  withStructuredObservationScope,
  type AiProviderRequestTips,
} from "./provider-registry.js";

export interface OutputAttempt { method: StructuredOutputMethod; status: "success" | "failed"; latencyMs: number; requestedForm?: string; httpStatus?: number; error?: string; parse?: "ok" | "failed"; validation?: "ok" | "failed"; usage?: unknown; providerInfo?: OpenRouterProviderInfo; /** Endpoint that served or failed this call (e.g. straitly, openrouter). */ endpoint?: string; /** True when the endpoint itself failed (outage, overload, timeout), not the answer. */ endpointFailure?: boolean; }
/** A provider call used in place of chatCompletion; only the first three arguments are passed. */
export type StructuredCompletion = (apiKey: string, request: ChatCompletionRequest, timeoutMs?: number) => Promise<ChatCompletionResult>;
export interface ExecuteStructuredOutputOptions<T> { apiKey: string; model: string; messages: ChatMessage[]; schemaName: string; schema: Record<string, unknown>; validate: (value: Record<string, unknown>) => T; capabilities: ModelCapabilities; override?: CapabilityOverride; timeoutMs?: number; maxTokens?: number; provider?: ChatCompletionRequest["provider"]; completion?: StructuredCompletion; isTerminalError?: (error: unknown) => boolean; /** Stop starting new methods once this many ms have passed. */ budgetMs?: number; /** Send to OpenRouter first; Straitly only as the backup on an endpoint error. */ openRouterFirst?: boolean; /** Registry task scopes (e.g. ["vision_tagging", "structured_vision_tagging"] or ["text"]). */ taskScopes?: string[]; /** Optional registry request_tips override. */ requestTips?: AiProviderRequestTips; /** z-ai/ GLM on the normal chat path tries the owner's z.ai subscription first (default true). */ zaiFirst?: boolean; }

export function parseStructuredJson(content?: string): Record<string, unknown> | null {
  if (typeof content !== "string" || !content.trim()) return null;
  const candidates = [content.trim(), content.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1], content.match(/\{[\s\S]*\}/)?.[0]];
  for (const candidate of candidates) try { const value = JSON.parse(candidate ?? ""); if (value && typeof value === "object" && !Array.isArray(value)) return value; } catch { /* next */ }
  return null;
}
/**
 * True when an endpoint (not the model's answer) failed: no reply, a timeout,
 * or an overload/outage status. Account, request and content errors are not
 * endpoint failures. Only errors tagged with the endpoint that raised them count.
 */
export function isEndpointFailure(error: unknown): boolean {
  if (!error || typeof error !== "object" || typeof (error as { endpoint?: unknown }).endpoint !== "string") return false;
  if ((error as { badAnswer?: unknown }).badAnswer) return false;
  const status = (error as { status?: unknown }).status;
  if (typeof status !== "number") return true;
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

/** Distinct endpoints whose own failure (see isEndpointFailure) ended an attempt. */
export function failedEndpoints(attempts: readonly OutputAttempt[] | undefined): string[] {
  return [...new Set((attempts ?? []).filter((a) => a.endpointFailure && a.endpoint).map((a) => a.endpoint as string))];
}

function schemaLogHost(usesOpenRouter: boolean, provider?: string | null): string | undefined {
  if (!usesOpenRouter || provider === "zai-coding") return undefined;
  return provider || "openrouter";
}

function safe(error: unknown) { return (error instanceof Error ? error.message : String(error)).replace(/data:[^;]+;base64,[A-Za-z0-9+/=]+/g, "[image removed]").slice(0, 500); }

/** OpenAI strict schemas require every declared property at every object level. */
export function isStrictCompatibleSchema(schema: Record<string, unknown>): boolean {
  if (schema.type === "object") {
    const properties = schema.properties && typeof schema.properties === "object"
      ? schema.properties as Record<string, Record<string, unknown>>
      : {};
    const required = Array.isArray(schema.required) ? schema.required : [];
    if (Object.keys(properties).some((key) => !required.includes(key))) return false;
    return Object.values(properties).every(isStrictCompatibleSchema);
  }
  if (schema.type === "array" && schema.items && typeof schema.items === "object") {
    return isStrictCompatibleSchema(schema.items as Record<string, unknown>);
  }
  return true;
}

export function buildStructuredOutputRequest(options: Pick<ExecuteStructuredOutputOptions<unknown>, "model" | "messages" | "maxTokens" | "provider" | "schema" | "schemaName" | "requestTips">, method: StructuredOutputMethod): ChatCompletionRequest {
  const maxTokens = applyMaxTokensCap(options.maxTokens ?? 1500, options.requestTips);
  const request: ChatCompletionRequest = { model: options.model, messages: options.messages, max_tokens: maxTokens, provider: options.provider };
  if (method.startsWith("tool_")) {
    request.tools = [tool(options.schemaName, `Return structured ${options.schemaName} data.`, options.schema)];
    request.tool_choice = method === "tool_named" ? { type: "function", function: { name: options.schemaName } } : method === "tool_required" ? "required" : "auto";
  } else {
    request.messages = [...options.messages, { role: "user", content: `Return only one valid JSON object matching this JSON Schema: ${JSON.stringify(options.schema)}. No markdown or commentary.` }];
    const strict = options.requestTips?.no_strict_schema ? false : isStrictCompatibleSchema(options.schema);
    request.response_format = method === "json_schema" ? { type: "json_schema", json_schema: { name: options.schemaName, strict, schema: options.schema } } : { type: "json_object" };
  }
  return request;
}

/** Adds hosts to skip to a request's provider preferences. */
export function withIgnoredProviders(provider: ChatCompletionRequest["provider"], ignored: string[]): ChatCompletionRequest["provider"] {
  if (ignored.length === 0) return provider;
  return { ...(provider ?? {}), ignore: [...new Set([...(provider?.ignore ?? []), ...ignored])] };
}

// After any z.ai-first failure (5xx, timeout, bad answer), skip the z.ai-first
// attempt for a short window so an outage does not add delay and a warning to
// every structured call. Limit errors already have their own cooldown in zai-coding.
export const ZAI_FIRST_FAILURE_COOLDOWN_MS = 60_000;
let zaiFirstSkipUntil = 0;
export function resetZaiFirstCooldownForTests(): void { zaiFirstSkipUntil = 0; }
export function zaiFirstCoolingDown(now = Date.now()): boolean { return now < zaiFirstSkipUntil; }

export async function executeStructuredOutput<T>(options: ExecuteStructuredOutputOptions<T>): Promise<{ value: T; outputMode: StructuredOutputMethod; attempts: OutputAttempt[]; usage?: unknown; providerInfo?: OpenRouterProviderInfo; repairCount: number }> {
  // Owner ruling 2026-11-30: every z-ai/ GLM feature uses the z.ai GLM Coding Plan
  // subscription first; OpenRouter/Straitly only when it is busy, limited or fails.
  if (!options.completion && options.zaiFirst !== false && !isHardProviderPin(options.provider) && !zaiFirstCoolingDown()) {
    const zaiKey = await zaiCodingAcquireKey(options.model);
    if (zaiKey) {
      try {
        return await executeStructuredOutput({
          ...options, apiKey: zaiKey, completion: zaiCodingBusyAwareCompletion, zaiFirst: false, openRouterFirst: false,
          isTerminalError: () => true, taskScopes: undefined, override: undefined,
          requestTips: { ...(options.requestTips ?? {}), image_as_base64: true },
          capabilities: { ...options.capabilities, tools: false, toolChoice: false, toolChoiceModes: [], structuredOutputs: false, jsonObject: true, prefer: ["json_object"], source: "override" },
        });
      } catch (error) {
        if (error instanceof CentralAiKeyUnavailableError || isModelNotInPoolError(error)) throw error;
        zaiFirstSkipUntil = Date.now() + ZAI_FIRST_FAILURE_COOLDOWN_MS;
        logger.warn("structured-output: z.ai subscription failed, falling back to OpenRouter", { model: options.model, task: options.schemaName, error: safe(error).slice(0, 300) });
      }
    }
  }
  const completion = options.completion ?? chatCompletion;
  const usesOpenRouter = completion === chatCompletion;
  const isTerminalError = options.isTerminalError ?? isTerminalOpenRouterError;
  const attempts: OutputAttempt[] = [];
  let repairSource: string | null = null;
  let jsonMethodFailed = false;
  const directive = usesOpenRouter ? await getProviderRegistryDirective(options.model, options.taskScopes ?? []) : null;
  const baseProvider = directive ? mergeProviderWithRegistry(options.provider, directive) : options.provider;
  const requestTips = directive ? { ...directive.requestTips, ...(options.requestTips ?? {}) } : options.requestTips;
  const messages = requestTips?.image_as_base64 ? await ensureBase64ImageMessages(options.messages) : options.messages;
  const observationScope = options.taskScopes?.[options.taskScopes.length - 1] ?? "*";
  const hardPin = isHardProviderPin(baseProvider);
  // A host that returns well-formed but invalid output (e.g. tag items with no
  // "tag") is skipped for the rest of this call, and the same method is tried
  // once more elsewhere, so one bad host does not walk the whole ladder.
  // Owner ruling 2026-11-27: GLM tagging goes to OpenRouter first, Straitly is the backup.
  // Skip OpenRouter while its key/credit-limit cooldown is active so calls go straight to Straitly.
  // Hard pins (allow_fallbacks: false) never fall through to Straitly.
  const tryOpenRouterFirst = hardPin || Boolean(options.openRouterFirst && (options.completion || !isOpenRouterLimited()));
  const ignored: string[] = tryOpenRouterFirst ? ["straitly"] : [];
  let straitlyBackupUsed = hardPin || Boolean(options.openRouterFirst && !tryOpenRouterFirst);
  const ladderStarted = Date.now();
  const withinBudget = () => options.budgetMs === undefined || Date.now() - ladderStarted < options.budgetMs;
  const retriedAfterBadAnswer = new Set<StructuredOutputMethod>();
  const plan = buildStructuredOutputPlan(options.capabilities, options.override);
  for (let index = 0; index < plan.length; index++) {
    const method = plan[index];
    if (index > 0 && !withinBudget()) break;
    const started = Date.now();
    let servedBy: string | null = null;
    let logHost: string | undefined;
    let servedInfo: OpenRouterProviderInfo | undefined;
    const requestedForm = method === "tool_named" ? "tool_choice:named" : method === "tool_required" ? "tool_choice:required" : method === "tool_auto" ? "tool_choice:auto" : `response_format:${method}`;
    let stage: "transport" | "parse" | "validation" = "transport";
    try {
      const request = buildStructuredOutputRequest({ ...options, messages, requestTips, provider: withIgnoredProviders(baseProvider, ignored) }, method);
      // Leave time for the alternate endpoint when the first Straitly fetch stalls.
      const remainingMs = options.budgetMs === undefined ? undefined : options.budgetMs - (started - ladderStarted);
      const straitlyTimeoutMs = remainingMs === undefined ? undefined : Math.max(1, Math.floor(remainingMs / 2));
      const result = await withStructuredObservationScope(() => withOpenRouterTask(options.schemaName, () =>
        usesOpenRouter
          ? chatCompletion(options.apiKey, request, options.timeoutMs, { straitlyTimeoutMs })
          : completion(options.apiKey, request, options.timeoutMs)));
      servedBy = result.providerInfo?.provider ?? null;
      logHost = schemaLogHost(usesOpenRouter, servedBy);
      servedInfo = result.providerInfo;
      stage = "parse";
      const candidate = result.toolCalls?.[0]?.arguments ?? parseStructuredJson(result.content);
      if (!candidate) throw new Error("No parsable structured output");
      stage = "validation";
      const value = options.validate(candidate);
      const latencyMs = Date.now() - started;
      if (logHost) recordOpenRouterSchema({ task: options.schemaName, model: options.model, host: logHost, ok: true });
      attempts.push({ method, status: "success", latencyMs, requestedForm, parse: "ok", validation: "ok", usage: result.usage, providerInfo: result.providerInfo });
      recordProviderAttempt(options.model, attempts[attempts.length - 1]);
      if (usesOpenRouter) {
        const slug = extractProviderSlug(result.providerInfo, options.model);
        if (slug) {
          reportProviderObservation({
            modelId: baseModelId(options.model),
            providerSlug: slug,
            taskScope: observationScope,
            outcome: "ok",
            detail: buildSafeObservationDetail({ method, httpStatus: 200, latencyMs }),
          });
        }
      }
      return { value, outputMode: method, attempts, usage: result.usage, providerInfo: result.providerInfo, repairCount: 0 };
    } catch (error) {
      // Malformed tool-call JSON is the model's answer, not a failed call.
      if ((error as { badAnswer?: unknown })?.badAnswer) {
        stage = "parse";
        servedBy = (error as { providerInfo?: OpenRouterProviderInfo }).providerInfo?.provider ?? null;
      }
      const endpoint = (error as { endpoint?: unknown })?.endpoint;
      const endpointFailure = stage === "transport" && isEndpointFailure(error);
      const latencyMs = Date.now() - started;
      const httpStatus = (error as { status?: number })?.status;
      const errProviderInfo = (error as { providerInfo?: OpenRouterProviderInfo })?.providerInfo ?? servedInfo;
      if (logHost && stage !== "transport") recordOpenRouterSchema({ task: options.schemaName, model: options.model, host: logHost, ok: false, errorClass: stage === "parse" ? "invalid_json" : "schema_invalid" });
      attempts.push({ method, status: "failed", latencyMs, requestedForm, httpStatus, error: safe(error), parse: stage === "parse" ? "failed" : undefined, validation: stage === "validation" ? "failed" : undefined, providerInfo: errProviderInfo, endpoint: typeof endpoint === "string" ? endpoint : undefined, endpointFailure: endpointFailure || undefined });
      recordProviderAttempt(options.model, attempts[attempts.length - 1]);
      if (usesOpenRouter) {
        const slug = extractProviderSlug(errProviderInfo, options.model);
        if (slug) {
          reportProviderObservation({
            modelId: baseModelId(options.model),
            providerSlug: slug,
            taskScope: observationScope,
            outcome: classifyObservationOutcome({ ok: false, stage, httpStatus, errorMessage: error instanceof Error ? error.message : String(error) }),
            detail: buildSafeObservationDetail({ method, stage, httpStatus, latencyMs }),
          });
        }
      }
      const openRouterLimit = error instanceof OpenRouterError && isOpenRouterLimitError(error.status, error.body);
      // Owner ruling 2026-11-27: an endpoint outage on Straitly is retried on
      // the second endpoint (OpenRouter) before the call gives up, even when
      // the error is otherwise terminal (429/5xx). Never bypass a hard pin.
      if (options.openRouterFirst && endpoint === "openrouter" && isStraitlyModel(options.model) && !hardPin && stage === "transport" && !straitlyBackupUsed && ignored.includes("straitly") && (endpointFailure || openRouterLimit || !isTerminalError(error))) {
        straitlyBackupUsed = true;
        ignored.splice(ignored.indexOf("straitly"), 1);
        plan.splice(index + 1, 0, method);
        continue;
      }
      if (endpointFailure && endpoint === "straitly" && !ignored.includes("straitly")) {
        ignored.push("straitly");
        plan.splice(index + 1, 0, method);
        continue;
      }
      if (isTerminalError(error)) throw Object.assign(error as Error, { attempts });
      repairSource = safe(error);
      if (method === "json_schema" || method === "json_object") jsonMethodFailed = true;
      // Owner ruling 2026-11-27: a bad answer is retried right away on the other
      // provider, so unreadable JSON from Straitly moves to OpenRouter too.
      const badAnswer = stage === "validation" || (stage === "parse" && usesOpenRouter && servedBy === "straitly");
      if (!hardPin && badAnswer && servedBy && !ignored.includes(servedBy)) {
        ignored.push(servedBy);
        if (!retriedAfterBadAnswer.has(method)) {
          retriedAfterBadAnswer.add(method);
          plan.splice(index + 1, 0, method);
        }
      }
    }
  }
  if (withinBudget() && repairSource && jsonMethodFailed && options.capabilities.jsonObject !== false) {
    let repaired: Awaited<ReturnType<typeof runJsonRepair<T>>>;
    try {
      repaired = await runJsonRepair({ ...options, messages, requestTips, taskScope: observationScope, provider: withIgnoredProviders(baseProvider, ignored), completion, isTerminalError, repairSource });
    } catch (error) {
      const repairAttempts = (error as { attempts?: OutputAttempt[] }).attempts ?? [];
      throw Object.assign(error as Error, { attempts: [...attempts, ...repairAttempts] });
    }
    attempts.push(repaired.attempt);
    if (repaired.ok) return { value: repaired.value as T, outputMode: "json_repair", attempts, usage: repaired.usage, providerInfo: repaired.providerInfo, repairCount: 1 };
  }
  throw Object.assign(new Error(`Structured output failed: ${attempts.map((a) => `${a.method}: ${a.error}`).join("; ")}`), { attempts });
}

export interface JsonRepairOptions<T> {
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  repairSource: string;
  schema?: Record<string, unknown>;
  validate: (value: Record<string, unknown>) => T;
  maxTokens?: number;
  timeoutMs?: number;
  provider?: ChatCompletionRequest["provider"];
  requestTips?: AiProviderRequestTips;
  taskScope?: string;
  completion?: StructuredCompletion;
  isTerminalError?: (error: unknown) => boolean;
}

export function buildJsonRepairRequest(options: Omit<JsonRepairOptions<unknown>, "validate">): ChatCompletionRequest {
  const maxTokens = applyMaxTokensCap(options.maxTokens ?? 1500, options.requestTips);
  return { model: options.model, messages: [...options.messages, { role: "user", content: `A previous response failed validation: ${safe(options.repairSource)}. Return corrected JSON only.${options.schema ? ` Match this JSON Schema exactly: ${JSON.stringify(options.schema)}.` : ""}` }], response_format: { type: "json_object" }, max_tokens: maxTokens, temperature: 0, provider: options.provider };
}

/**
 * The single JSON-repair step: one json_object request on the SAME model,
 * parsed and validated. Shared by the synchronous ladder and the batch apply
 * paths. Terminal provider errors are rethrown with the attempt attached.
 */
export async function runJsonRepair<T>(options: JsonRepairOptions<T>): Promise<
  | { ok: true; value: T; attempt: OutputAttempt; usage?: unknown; providerInfo?: OpenRouterProviderInfo }
  | { ok: false; attempt: OutputAttempt }
> {
  const completion = options.completion ?? chatCompletion;
  const usesOpenRouter = completion === chatCompletion || completion === openRouterOnlyCompletion;
  const isTerminalError = options.isTerminalError ?? isTerminalOpenRouterError;
  const method: StructuredOutputMethod = "json_repair"; const started = Date.now();
  let stage: "transport" | "parse" | "validation" = "transport";
  let servedInfo: OpenRouterProviderInfo | undefined;
  let logHost: string | undefined;
  try {
    const result = await withStructuredObservationScope(() => withOpenRouterTask("json_repair", () => completion(options.apiKey, buildJsonRepairRequest(options), options.timeoutMs)));
    servedInfo = result.providerInfo;
    logHost = schemaLogHost(usesOpenRouter, servedInfo?.provider);
    stage = "parse"; const candidate = parseStructuredJson(result.content); if (!candidate) throw new Error("No parsable JSON after repair");
    stage = "validation";
    const value = options.validate(candidate);
    const latencyMs = Date.now() - started;
    if (logHost) recordOpenRouterSchema({ task: method, model: options.model, host: logHost, ok: true });
    if (usesOpenRouter) {
      const slug = extractProviderSlug(result.providerInfo, options.model);
      if (slug) {
        reportProviderObservation({
          modelId: baseModelId(options.model),
          providerSlug: slug,
          taskScope: options.taskScope ?? "*",
          outcome: "ok",
          detail: buildSafeObservationDetail({ method, httpStatus: 200, latencyMs }),
        });
      }
    }
    const okAttempt: OutputAttempt = { method, status: "success", latencyMs, requestedForm: "response_format:json_object", parse: "ok", validation: "ok", usage: result.usage, providerInfo: result.providerInfo };
    recordProviderAttempt(options.model, okAttempt);
    return { ok: true, value, usage: result.usage, providerInfo: result.providerInfo, attempt: okAttempt };
  } catch (error) {
    const latencyMs = Date.now() - started;
    const httpStatus = (error as { status?: number })?.status;
    const errProviderInfo = (error as { providerInfo?: OpenRouterProviderInfo })?.providerInfo ?? servedInfo;
    if (logHost && stage !== "transport") {
      recordOpenRouterSchema({ task: method, model: options.model, host: logHost, ok: false, errorClass: stage === "parse" ? "invalid_json" : "schema_invalid" });
    }
    if (usesOpenRouter) {
      const slug = extractProviderSlug(errProviderInfo, options.model);
      if (slug) {
        reportProviderObservation({
          modelId: baseModelId(options.model),
          providerSlug: slug,
          taskScope: options.taskScope ?? "*",
          outcome: classifyObservationOutcome({ ok: false, stage, httpStatus, errorMessage: error instanceof Error ? error.message : String(error) }),
          detail: buildSafeObservationDetail({ method, stage, httpStatus, latencyMs }),
        });
      }
    }
    const attempt: OutputAttempt = { method, status: "failed", latencyMs, requestedForm: "response_format:json_object", httpStatus, error: safe(error), parse: stage === "parse" ? "failed" : undefined, validation: stage === "validation" ? "failed" : undefined, providerInfo: errProviderInfo, endpoint: typeof (error as { endpoint?: unknown })?.endpoint === "string" ? (error as { endpoint: string }).endpoint : undefined, endpointFailure: (stage === "transport" && isEndpointFailure(error)) || undefined };
    recordProviderAttempt(options.model, attempt);
    if (isTerminalError(error)) throw Object.assign(error as Error, { attempts: [attempt] });
    return { ok: false, attempt };
  }
}
