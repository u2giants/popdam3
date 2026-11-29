// z.ai GLM Coding Plan (owner's subscription) as the main provider for z-ai/ GLM
// tagging. Owner decision 2026-11-29: "we are using this subscription."
// Any failure (quota, rate limit, outage, bad answer) falls back to the normal
// OpenRouter/Straitly path in the caller. Images must be base64 data URLs
// (remote image URLs fail with code 1210). `reasoning_content` is ignored.
import { logger } from "./logger.js";
import { resolveDirectProviderApiKey } from "./provider-api-key.js";
import { OpenRouterError, type ChatCompletionRequest, type ChatCompletionResult } from "./openrouter.js";

export const ZAI_CODING_URL = "https://api.z.ai/api/coding/paas/v4/chat/completions";
const COOLDOWN_MS = 5 * 60_000;
const RATE_COOLDOWN_MS = 10_000;
let limitedUntil = 0;
let inFlight = 0;

let keyOverride: string | null = null;
let capOverride: number | null = null;
export function setZaiCodingForTests(key: string | null, cap: number | null = null): void { keyOverride = key; capOverride = cap; }

/** admin_config.ZAI_CODING_API_KEY (env ZAI_CODING_API_KEY as fallback). */
export async function getZaiCodingApiKey(): Promise<string> {
  if (keyOverride !== null) return keyOverride;
  return (await resolveDirectProviderApiKey("ZAI_CODING_API_KEY", process.env.ZAI_CODING_API_KEY ?? "")).trim();
}

/** admin_config.ZAI_CODING_CONCURRENCY: starting cap on concurrent subscription calls. 0 disables. */
export async function zaiCodingCap(): Promise<number> {
  if (capOverride !== null) return capOverride;
  const raw = Number(await resolveDirectProviderApiKey("ZAI_CODING_CONCURRENCY", process.env.ZAI_CODING_CONCURRENCY ?? "") || "6");
  return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 6;
}

/** admin_config.ZAI_CODING_ONLY = "on": owner ruling 2026-11-29, no OpenRouter fallback; wait for the subscription instead. */
export async function zaiCodingOnly(): Promise<boolean> {
  if (onlyOverride !== null) return onlyOverride;
  return (await resolveDirectProviderApiKey("ZAI_CODING_ONLY", "").catch(() => "")).toLowerCase() === "on";
}
let onlyOverride: boolean | null = null;
export function setZaiCodingOnlyForTests(v: boolean | null): void { onlyOverride = v; }

// Self-tuning cap (owner ask 2026-11-29: keep probing above 6). Starts at the
// configured cap; after PROBE_MS with no rate-limit it tries one more; a rate
// limit (1302) steps back down by one. Never above MAX_CAP.
const PROBE_MS = 10 * 60_000;
const MAX_CAP = 32;
let tunedCap: number | null = null;
let lastStepAt = 0;
async function effectiveCap(now = Date.now()): Promise<number> {
  const base = await zaiCodingCap().catch(() => 0);
  if (base === 0) return 0;
  if (tunedCap === null) { tunedCap = base; lastStepAt = now; }
  if (now - lastStepAt >= PROBE_MS && now >= limitedUntil && tunedCap < MAX_CAP) {
    tunedCap++; lastStepAt = now;
    logger.info("zai-coding: probing higher concurrency", { cap: tunedCap });
  }
  return tunedCap;
}
function onRateLimited(now = Date.now()): void {
  if (tunedCap !== null && tunedCap > 1) { tunedCap--; logger.info("zai-coding: rate limited, cap lowered", { cap: tunedCap }); }
  lastStepAt = now;
}
export function zaiCodingTunedCapForTests(): number | null { return tunedCap; }

/** Returns the key when a z-ai/ model should try the subscription first right now, else null. */
export async function zaiCodingKeyIfAvailable(model: string, now = Date.now()): Promise<string | null> {
  if (!model.trim().toLowerCase().startsWith("z-ai/") || now < limitedUntil) return null;
  const key = await getZaiCodingApiKey().catch(() => "");
  if (!key || inFlight >= await effectiveCap(now)) return null;
  return key;
}

/** Subscription-only mode: wait (up to 10 min) for a free slot instead of falling back. */
export async function zaiCodingWaitForSlot(model: string, sleepMs = 500): Promise<string | null> {
  const deadline = Date.now() + 10 * 60_000;
  while (Date.now() < deadline) {
    const key = await zaiCodingKeyIfAvailable(model);
    if (key) return key;
    await new Promise(r => setTimeout(r, sleepMs + Math.random() * sleepMs));
  }
  return null;
}

/** Quota, plan-limit or rate-limit answers put the subscription on a short cooldown. */
export function isZaiLimitError(status: number, body: string): boolean {
  if (status === 429 || status === 402) return true;
  return /\b(1113|1302|1303|1304|1305|1308|1310)\b|quota|limit|insufficient|balance/i.test(body) && status >= 400 && status < 500 && status !== 400;
}

export function resetZaiCodingForTests(): void { limitedUntil = 0; inFlight = 0; keyOverride = null; capOverride = null; onlyOverride = null; tunedCap = null; lastStepAt = 0; }

export async function zaiCodingChatCompletion(apiKey: string, request: ChatCompletionRequest, timeoutMs = 60_000): Promise<ChatCompletionResult> {
  const { provider: _p, meta_max_output_tokens: _m, model, ...rest } = request;
  const body = { ...rest, model: model.replace(/^z-ai\//i, ""), thinking: { type: "disabled" } };
  inFlight++;
  try {
    const res = await fetch(ZAI_CODING_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    if (!res.ok) {
      if (isZaiLimitError(res.status, text)) {
        if (Date.now() >= limitedUntil) logger.warn("zai-coding: subscription limited, using OpenRouter", { status: res.status, body: text.slice(0, 200) });
        // 1302 = per-request rate limit (short pause); anything else = plan quota.
        const rate = /\b1302\b/.test(text);
        if (rate) onRateLimited();
        limitedUntil = Date.now() + (rate ? RATE_COOLDOWN_MS : COOLDOWN_MS);
      }
      throw Object.assign(new OpenRouterError(res.status, text.slice(0, 500)), { endpoint: "zai-coding" });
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
