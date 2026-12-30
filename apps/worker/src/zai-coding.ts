// z.ai GLM Coding Plan (owner's subscription) as the main provider for z-ai/ GLM
// tagging. Owner decision 2026-11-29: "we are using this subscription."
// Owner ruling 2026-12-01 2:46 PM EST: "turn off the openrouter fallback when the
// glm subscription is fine, just a little busy. if there's a problem with GLM or our
// subscription is out of credit then it's ok to move to openrouter."
// So: busy (all slots in use, or a 1302 rate limit) => wait for the subscription.
// Out of credit / plan limit, outage (5xx, network), or a slot not free after
// BUSY_WAIT_MS => the caller's normal OpenRouter path. Images must be base64 data URLs
// (remote image URLs fail with code 1210). `reasoning_content` is ignored.
import { requirePooledModel } from "./model-pool.js";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { resolveDirectProviderApiKey } from "./provider-api-key.js";
import { CentralAiKeyUnavailableError, getCentralKeyStatus, getSharedPopdamKey } from "./shared-ai-config.js";
import { baseModelId, ZaiCodingError, type ChatCompletionRequest, type ChatCompletionResult } from "./openrouter.js";

export { ZaiCodingError };
export const ZAI_CODING_URL = "https://api.z.ai/api/coding/paas/v4/chat/completions";
const COOLDOWN_MS = 5 * 60_000;
const RATE_COOLDOWN_MS = 10_000;
let limitedUntil = 0;
/** Set by out-of-credit/plan-limit answers and outages: OpenRouter is used until then. */
let outUntil = 0;
const OUTAGE_COOLDOWN_MS = 60_000;
/** Longest a call waits for a busy subscription before that counts as a GLM problem. */
export const BUSY_WAIT_MS = 10 * 60_000;
let inFlight = 0;

let keyOverride: string | null = null;
let capOverride: number | null = null;
export function setZaiCodingForTests(key: string | null, cap: number | null = null): void { keyOverride = key; capOverride = cap; }

/** Central-only: the POP Admin Portal's Z.ai Coding key for PopDAM ("" when unavailable). */
export async function getZaiCodingApiKey(): Promise<string> {
  if (keyOverride !== null) return keyOverride;
  return ((await getSharedPopdamKey("zai")) ?? "").trim();
}

/** admin_config.ZAI_CODING_CONCURRENCY: starting cap on concurrent subscription calls. 0 disables. */
export async function zaiCodingCap(): Promise<number> {
  if (capOverride !== null) return capOverride;
  const raw = Number(await resolveDirectProviderApiKey("ZAI_CODING_CONCURRENCY", String(config.zaiCodingConcurrency)) || "6");
  return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 6;
}

// Self-tuning cap (owner ask 2026-11-29: keep probing above 6). Starts at the
// configured base cap. A 1302 burst fails every in-flight call at once, so one
// burst lowers the cap once (later 1302s within DECREASE_HOLD_MS are ignored),
// multiplicatively and never below MIN_CAP. Below base it climbs back +1 every
// RECOVER_MS without a limit; at/above base it probes +1 every PROBE_MS up to MAX_CAP.
const RECOVER_MS = 2 * 60_000;
const PROBE_MS = 10 * 60_000;
const DECREASE_HOLD_MS = 30_000;
const MIN_CAP = 3;
const MAX_CAP = 32;
let tunedCap: number | null = null;
let lastStepAt = 0;
let lastDecreaseAt = -Infinity;
async function effectiveCap(now = Date.now()): Promise<number> {
  const base = await zaiCodingCap().catch(() => 0);
  if (base === 0) return 0;
  if (tunedCap === null) { tunedCap = base; lastStepAt = now; }
  const recovering = tunedCap < base;
  if (now - lastStepAt >= (recovering ? RECOVER_MS : PROBE_MS) && now >= limitedUntil && tunedCap < MAX_CAP) {
    tunedCap++; lastStepAt = now;
    logger.info(recovering ? "zai-coding: cap recovering toward base" : "zai-coding: probing higher concurrency", { cap: tunedCap, base, reason: recovering ? "no rate limit for 2 min" : "no rate limit for 10 min" });
  }
  return tunedCap;
}
function onRateLimited(now = Date.now()): void {
  if (tunedCap === null || now - lastDecreaseAt < DECREASE_HOLD_MS) return; // same burst
  const next = Math.max(Math.min(MIN_CAP, tunedCap), Math.floor(tunedCap * 0.75));
  lastDecreaseAt = now; lastStepAt = now;
  if (next < tunedCap) {
    logger.info("zai-coding: rate limited, cap lowered", { from: tunedCap, cap: next, reason: "1302 rate limit" });
    tunedCap = next;
  }
}
export function zaiCodingTunedCapForTests(): number | null { return tunedCap; }

/** Returns the key when a z-ai/ model should try the subscription first right now, else null. */
export async function zaiCodingKeyIfAvailable(model: string, now = Date.now()): Promise<string | null> {
  if (!model.trim().toLowerCase().startsWith("z-ai/") || now < limitedUntil) return null;
  const key = await getZaiCodingApiKey().catch(() => "");
  if (!key || inFlight >= await effectiveCap(now)) return null;
  return key;
}

/** Subscription-only mode is retired (2026-11-30). Since 2026-12-01 a merely busy plan is waited
 * for (zaiCodingAcquireKey); OpenRouter only on no credit or a GLM problem. ZAI_CODING_ONLY is ignored;
 * the override exists only so tests can still exercise the subscription-only path. */
let onlyOverride: boolean | null = null;
export function setZaiCodingOnlyForTests(v: boolean | null): void { onlyOverride = v; }
let warnedOnlyFlag = false;
export async function zaiCodingOnly(): Promise<boolean> {
  if (onlyOverride !== null) return onlyOverride;
  // Retired flag: say so once if it is still set, so nobody thinks it is in force (#1593).
  if (!warnedOnlyFlag) {
    warnedOnlyFlag = true;
    // Env only: no network read on the chat hot path.
    if (/^(on|true|1|yes)$/i.test(config.zaiCodingOnly.trim())) logger.warn("zai-coding: ZAI_CODING_ONLY is retired and ignored; busy GLM waits, OpenRouter on no credit or a GLM problem");
  }
  return false;
}
export function isZaiModel(model: string): boolean { return model.trim().toLowerCase().startsWith("z-ai/"); }

/** Wait (up to maxWaitMs) for a free subscription slot. */
export async function zaiCodingWaitForSlot(model: string, maxWaitMs = 10 * 60_000, sleepMs = 500): Promise<string | null> {
  const deadline = Date.now() + maxWaitMs;
  for (;;) {
    const key = await zaiCodingKeyIfAvailable(model);
    if (key || Date.now() >= deadline) return key;
    await new Promise(r => setTimeout(r, sleepMs + Math.random() * sleepMs));
  }
}

/** Subscription-only call: waits for a slot and retries rate limits; never touches OpenRouter.
 * The whole call (all slot waits and retries) is bounded by maxWaitMs, and a missing key or
 * zero concurrency fails at once instead of waiting (#1538, #1576). */
export async function zaiCodingOnlyCompletion(request: ChatCompletionRequest, timeoutMs = 60_000, maxWaitMs = timeoutMs): Promise<ChatCompletionResult> {
  const { ensureBase64ImageMessages } = await import("./provider-registry.js");
  const endpointError = (msg: string) => Object.assign(new Error(msg), { endpoint: "zai-coding" });
  if (!await getZaiCodingApiKey().catch(() => "")) throw endpointError("z.ai subscription key is not configured (subscription-only mode)");
  if (await effectiveCap().catch(() => 0) === 0) throw endpointError("z.ai subscription is disabled (ZAI_CODING_CONCURRENCY=0)");
  const messages = await ensureBase64ImageMessages(request.messages);
  const deadline = Date.now() + maxWaitMs;
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    const key = await zaiCodingWaitForSlot(request.model, Math.max(0, deadline - Date.now()));
    if (!key) break;
    try { return await zaiCodingChatCompletion(key, { ...request, messages }, timeoutMs); }
    catch (error) {
      const status = (error as { status?: number }).status;
      if (!(status === 429 || (status !== undefined && status >= 500))) throw error;
      lastError = error instanceof Error
        ? error
        : Object.assign(new Error(String(error), { cause: error }), error);
      if (Date.now() >= deadline) break;
    }
  }
  throw lastError ?? endpointError("z.ai subscription busy or limited (subscription-only mode, OpenRouter not used)");
}

/** True for "busy" answers: a 1302 rate limit, or a plain 429 that names no credit/plan limit. */
export function isZaiBusyError(status: number, body: string): boolean {
  if (/\b1302\b/.test(body)) return true;
  return status === 429 && !/\b(1113|1304|1308|1310)\b|quota|insufficient|balance|credit/i.test(body);
}

/** The subscription is out of credit, at its plan limit, or down: use OpenRouter. */
export function zaiCodingUnavailable(now = Date.now()): boolean { return now < outUntil; }

/**
 * Key for a z-ai/ call that should use the subscription. Waits while it is merely busy.
 * Null (use OpenRouter) when: not a GLM model, disabled (cap 0), out of
 * credit / down, or still busy after maxWaitMs. An unavailable key throws.
 */
export async function zaiCodingAcquireKey(model: string, maxWaitMs = BUSY_WAIT_MS, sleepMs = 500): Promise<string | null> {
  if (!isZaiModel(model) || zaiCodingUnavailable()) return null;
  const deadline = Date.now() + maxWaitMs;
  for (;;) {
    const now = Date.now();
    const cap = await effectiveCap(now);
    if (cap === 0 || zaiCodingUnavailable()) return null;
    const key = await getZaiCodingApiKey();
    if (!key) throw new CentralAiKeyUnavailableError("zai", await getCentralKeyStatus("zai"));
    if (Date.now() >= limitedUntil && inFlight < cap) return key;
    if (Date.now() >= deadline) {
      logger.warn("zai-coding: still busy after waiting; using OpenRouter", { waited_ms: maxWaitMs });
      return null;
    }
    await new Promise(r => setTimeout(r, sleepMs + Math.random() * sleepMs));
  }
}

/**
 * Subscription call that rides out "busy": a 1302/429 or a request timeout waits for a
 * free slot and retries on the subscription, until maxWaitMs. Any other failure (no credit, outage, bad answer)
 * is thrown so the caller can use OpenRouter.
 */
export async function zaiCodingBusyAwareCompletion(apiKey: string, request: ChatCompletionRequest, timeoutMs = 60_000, maxWaitMs = BUSY_WAIT_MS): Promise<ChatCompletionResult> {
  const deadline = Date.now() + maxWaitMs;
  let key = apiKey;
  for (;;) {
    // Several waiters can be handed a key for the same free slot. The slot is taken
    // in the same tick as this check, so only as many as fit go out (#1535).
    if (tunedCap !== null && inFlight >= tunedCap) {
      const next = await zaiCodingAcquireKey(request.model, Math.max(0, deadline - Date.now()));
      if (!next) throw Object.assign(new ZaiCodingError(429, "subscription still busy"), { endpoint: "zai-coding" });
      key = next;
      continue;
    }
    try { return await zaiCodingChatCompletion(key, request, timeoutMs); }
    catch (error) {
      // A request timeout means slow, not broken: ride it out like a 1302 (review #1618).
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      const busy = timedOut || (error instanceof ZaiCodingError && isZaiBusyError(error.status, error.body ?? error.message));
      if (!busy) throw error;
      // Out of time: stop here so the caller can use OpenRouter (review #1648).
      if (Date.now() >= deadline) throw error;
      const next = await zaiCodingAcquireKey(request.model, Math.max(0, deadline - Date.now()));
      if (!next) throw error;
      key = next;
    }
  }
}

/** Quota, plan-limit or rate-limit answers put the subscription on a short cooldown. */
export function isZaiLimitError(status: number, body: string): boolean {
  if (status === 429 || status === 402) return true;
  return /\b(1113|1302|1303|1304|1305|1308|1310)\b|quota|limit|insufficient|balance/i.test(body) && status >= 400 && status < 500 && status !== 400;
}

export function resetZaiCodingForTests(): void { onlyOverride = null; warnedOnlyFlag = false; limitedUntil = 0; outUntil = 0; inFlight = 0; keyOverride = null; capOverride = null; tunedCap = null; lastStepAt = 0; lastDecreaseAt = -Infinity; }

export async function zaiCodingChatCompletion(apiKey: string, request: ChatCompletionRequest, timeoutMs = 60_000): Promise<ChatCompletionResult> {
  const { provider: _p, meta_max_output_tokens: _m, model, ...rest } = request;
  const body = { ...rest, model: baseModelId(model).replace(/^z-ai\//i, ""), thinking: { type: "disabled" } };
  inFlight++;
  try {
    // The one place every subscription call passes, so an unticked model never runs.
    await requirePooledModel(model);
    const res = await fetch(ZAI_CODING_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    if (!res.ok) {
      if (isZaiLimitError(res.status, text)) {
        // Busy (1302 / plain 429) = short pause, then the subscription again.
        // Anything else = out of credit or plan limit: OpenRouter for a while.
        const busy = isZaiBusyError(res.status, text);
        if (busy) {
          if (Date.now() >= limitedUntil) logger.warn("zai-coding: subscription busy; waiting for it", { status: res.status, body: text.slice(0, 200) });
          onRateLimited();
          limitedUntil = Date.now() + RATE_COOLDOWN_MS;
        } else {
          if (Date.now() >= outUntil) logger.warn("zai-coding: subscription out of credit or at its limit; using OpenRouter", { status: res.status, body: text.slice(0, 200) });
          limitedUntil = Date.now() + COOLDOWN_MS;
          outUntil = limitedUntil;
        }
      } else if (res.status >= 500) {
        if (Date.now() >= outUntil) logger.warn("zai-coding: subscription error; using OpenRouter", { status: res.status, body: text.slice(0, 200) });
        outUntil = Date.now() + OUTAGE_COOLDOWN_MS;
      }
      throw Object.assign(new ZaiCodingError(res.status, text.slice(0, 500)), { endpoint: "zai-coding" });
    }
    const data = JSON.parse(text) as { id?: string; model?: string; usage?: ChatCompletionResult["usage"]; choices?: Array<{ message?: { content?: string; tool_calls?: Array<{ function: { name: string; arguments: string } }> } }> };
    const msg = data.choices?.[0]?.message;
    if (!msg) throw Object.assign(new Error("z.ai returned no choices"), { endpoint: "zai-coding" });
    const providerInfo = { provider: "zai-coding" } as ChatCompletionResult["providerInfo"];
    if (msg.tool_calls?.length) {
      return { id: data.id, model: data.model, providerInfo, usage: data.usage,
        toolCalls: msg.tool_calls.map(tc => ({ name: tc.function.name, arguments: JSON.parse(tc.function.arguments) })) };
    }
    return { id: data.id, model: data.model, providerInfo, usage: data.usage, content: msg.content ?? "" };
  } finally {
    inFlight--;
  }
}
