/**
 * SubQ Savant client (OpenAI-compatible Chat Completions, https://docs.subq.ai).
 *
 * Savant has a 4M-token context window at a flat $0.10 per 1M input tokens
 * ($0.01 cached) and $0.50 per 1M output. It is slow (minutes per large call),
 * so it is used only for batch work — currently ERP product-category sorting,
 * where the whole history of past decisions is sent as examples.
 *
 * Model ids selected in admin_config use the `subq-direct/` prefix, e.g.
 * `subq-direct/subq-savant-1.4`. The prefix is stripped before the call and
 * the id is never sent to OpenRouter.
 *
 * The request streams so response headers arrive at once; a non-streaming
 * call can sit silent for longer than undici's 300 s header timeout.
 */
import { requirePooledModel } from "./model-pool.js";
import { centralKeyErrorMessage, getCentralKeyStatus } from "./shared-ai-config.js";

export const SUBQ_MODEL_PREFIX = "subq-direct/";
const SUBQ_URL = "https://api.subq.ai/v1/chat/completions";

export function isSubqDirectModel(model: string | null | undefined): boolean {
  return typeof model === "string" && model.startsWith(SUBQ_MODEL_PREFIX);
}

export function subqProviderModelId(model: string): string {
  return isSubqDirectModel(model) ? model.slice(SUBQ_MODEL_PREFIX.length) : model;
}

export class SubqError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly reason?: "rate_limited" | "gateway_timeout" | "connection_error" | "dependency_timeout",
  ) {
    super(message);
    this.name = "SubqError";
  }
}

export interface SubqUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
  completion_tokens_details?: { reasoning_tokens?: number };
}

export interface SubqChatOptions {
  apiKey: string;
  model: string;
  /** Stable prefix (instructions + examples): sent first so SubQ can cache it. */
  system: string;
  user: string;
  reasoningEffort?: "low" | "high" | "max";
  timeoutMs?: number;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
}

/** Collects the text and usage from an OpenAI-style server-sent-event stream. */
export function parseSubqStream(raw: string): { content: string; usage: SubqUsage } {
  let content = "";
  let usage: SubqUsage = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const data = trimmed.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    let chunk: { usage?: SubqUsage; choices?: Array<{ delta?: { content?: string | null } }>; error?: { message?: string } };
    try {
      chunk = JSON.parse(data);
    } catch {
      continue;
    }
    if (chunk.error) throw new SubqError("SubQ reported a stream error");
    if (chunk.usage) usage = chunk.usage;
    for (const choice of chunk.choices ?? []) content += choice.delta?.content ?? "";
  }
  return { content, usage };
}

export async function subqChat(opts: SubqChatOptions): Promise<{ content: string; usage: SubqUsage }> {
  const {
    apiKey,
    model,
    system,
    user,
    reasoningEffort = "low",
    timeoutMs = 7 * 60_000,
    maxRetries = 2,
    fetchImpl = fetch,
  } = opts;
  await requirePooledModel(model);
  if (!apiKey) throw new SubqError(centralKeyErrorMessage("subq", await getCentralKeyStatus("subq")));

  const body = JSON.stringify({
    model: subqProviderModelId(model),
    reasoning_effort: reasoningEffort,
    stream: true,
    stream_options: { include_usage: true },
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  });

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(SUBQ_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body,
        signal: controller.signal,
      });
      if (!response.ok) {
        const { status } = response;
        const reason = status === 429 ? "rate_limited" : status >= 500 ? "gateway_timeout" : undefined;
        throw new SubqError(`SubQ returned HTTP ${status}`, status, reason);
      }
      const parsed = parseSubqStream(await response.text());
      if (!parsed.content.trim()) throw new SubqError("SubQ returned empty content");
      return parsed;
    } catch (err) {
      const error = err instanceof SubqError ? err
        : controller.signal.aborted ? new SubqError("SubQ request timed out", undefined, "dependency_timeout")
        : err instanceof TypeError ? new SubqError("SubQ network request failed", undefined, "connection_error")
        : new SubqError("SubQ request failed");
      // Leave timed-out calls to the operation's checkpoint retry.
      if (!error.reason || error.reason === "dependency_timeout" || attempt === maxRetries) throw error;
    } finally {
      clearTimeout(timer);
      // Release the response even if we intentionally left its error body unread.
      controller.abort();
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000 * 2 ** attempt));
  }
  throw new SubqError("SubQ request failed after retries");
}
