/**
 * Direct Anthropic calls for pooled `anthropic-direct/*` models outside Rich PDF
 * Extraction (e.g. the vision bake-off). Claude models are not in the
 * OpenRouter catalog, so these never go through OpenRouter capability lookup.
 * Uses the same key as Rich PDF Extraction: the central `anthropic` key from the
 * POP Admin Portal sealed store (no env or admin_config fallback).
 */
import Anthropic from "@anthropic-ai/sdk";
import { CentralAiKeyUnavailableError, getCentralKeyStatus, getSharedPopdamKey } from "./shared-ai-config.js";
import { getStraitlyApiKey } from "./provider-api-key.js";
import { straitlyModelId, STRAITLY_ORIGIN } from "./straitly-route.js";
import type { RouteEndpoint } from "./ai-endpoint-route.js";
import type { ModelCapabilities } from "./model-capabilities.js";
import { chatCompletion, type ChatCompletionRequest, type ChatCompletionResult, type ContentPart } from "./openrouter.js";

/** The endpoints that speak Anthropic's Messages API. */
export type AnthropicEndpoint = Exclude<RouteEndpoint, "openrouter">;

export const ANTHROPIC_DIRECT_PREFIX = "anthropic-direct/";

export function isAnthropicDirectModel(model: string): boolean {
  return model.trim().startsWith(ANTHROPIC_DIRECT_PREFIX);
}

export function anthropicDirectModelId(model: string): string {
  // ":batch" is PopDAM's marker for a batch job; Anthropic and Straitly do not know it.
  const bare = model.trim().slice(ANTHROPIC_DIRECT_PREFIX.length).replace(/:batch$/, "").trim();
  if (!bare) throw new Error(`Anthropic direct model "${model}" is missing a model name`);
  return bare;
}

/** Central key for one endpoint of the route: the Anthropic key direct, the Straitly key on Straitly. */
export async function anthropicKeyFor(endpoint: AnthropicEndpoint): Promise<string> {
  return endpoint === "straitly" ? getStraitlyApiKey() : (await getSharedPopdamKey("anthropic")) ?? "";
}

/** Messages API client: Anthropic direct, or Straitly's Anthropic-compatible endpoint. */
export function anthropicClientFor(endpoint: AnthropicEndpoint, apiKey: string, options: { maxRetries?: number; timeout?: number } = {}): Anthropic {
  return new Anthropic({ apiKey, ...options, ...(endpoint === "straitly" ? { baseURL: STRAITLY_ORIGIN } : {}) });
}

class AnthropicDirectTerminalError extends Error {}

export function isTerminalAnthropicDirectError(error: unknown): boolean {
  // The SDK handles request retries. The output ladder handles invalid answers.
  return error instanceof AnthropicDirectTerminalError || error instanceof CentralAiKeyUnavailableError || error instanceof Anthropic.APIError;
}

export function anthropicDirectCapabilities(model: string): ModelCapabilities {
  return {
    modelId: model, imageInput: true, tools: true, toolChoice: true, toolChoiceModes: ["named"],
    structuredOutputs: false, jsonObject: true, prefer: ["tool_named", "json_object"],
    source: "override", fetchedAt: new Date().toISOString(),
  };
}

type Block = Anthropic.TextBlockParam | Anthropic.ImageBlockParam;

function toBlocks(content: string | ContentPart[]): Block[] {
  if (typeof content === "string") return [{ type: "text", text: content }];
  return content.map((part): Block => {
    if (part.type === "text") return { type: "text", text: part.text };
    const m = /^data:([^;]+);base64,(.*)$/s.exec(part.image_url.url);
    if (!m) return { type: "image", source: { type: "url", url: part.image_url.url } };
    return { type: "image", source: { type: "base64", media_type: m[1] as Anthropic.Base64ImageSource["media_type"], data: m[2] } };
  });
}

/** Builds the Messages API body from an OpenAI-style chat request. */
export function buildAnthropicDirectParams(request: ChatCompletionRequest, endpoint: AnthropicEndpoint = "direct"): Anthropic.MessageCreateParamsNonStreaming {
  const system = request.messages.filter((m) => m.role === "system")
    .map((m) => typeof m.content === "string" ? m.content : m.content.map((p) => p.type === "text" ? p.text : "").join("")).join("\n\n");
  const jsonOnly = !request.tools?.length && request.response_format;
  const messages: Anthropic.MessageParam[] = request.messages.filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role as "user" | "assistant", content: toBlocks(m.content) }));
  const model = isAnthropicDirectModel(request.model) ? anthropicDirectModelId(request.model) : straitlyModelId(request.model);
  const params: Anthropic.MessageCreateParamsNonStreaming = {
    // Anthropic's own ids use dashes (claude-haiku-4-5); OpenRouter-style ids use dots.
    model: endpoint === "direct" ? model.replace(/(\d)\.(\d)/g, "$1-$2") : model,
    max_tokens: request.max_tokens ?? 4000,
    messages,
    ...(system || jsonOnly ? { system: [system, jsonOnly ? "Respond with a single JSON object only, no prose or code fences." : ""].filter(Boolean).join("\n\n") } : {}),
    ...(typeof request.temperature === "number" ? { temperature: request.temperature } : {}),
  };
  if (request.tools?.length) {
    params.tools = request.tools.map((t) => ({
      name: t.function.name, description: t.function.description, input_schema: t.function.parameters as Anthropic.Tool.InputSchema,
    }));
    const choice = request.tool_choice;
    params.tool_choice = typeof choice === "object" ? { type: "tool", name: choice.function.name } : choice === "required" ? { type: "any" } : { type: "auto" };
  }
  return params;
}

function stripFences(text: string): string {
  const m = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/.exec(text);
  return m ? m[1] : text;
}

/**
 * A StructuredCompletion for `anthropic-direct/*`. chatCompletion checks the Model Pool
 * and follows the central route, which may name OpenRouter.
 */
export async function anthropicDirectChatCompletion(_apiKey: string, request: ChatCompletionRequest, timeoutMs = 60_000): Promise<ChatCompletionResult> {
  return chatCompletion("", request, timeoutMs);
}

/** One Messages API call on one endpoint (no pool check, no fallback). */
export async function anthropicMessagesCompletion(request: ChatCompletionRequest, endpoint: AnthropicEndpoint, timeoutMs = 60_000): Promise<ChatCompletionResult> {
  const apiKey = await anthropicKeyFor(endpoint);
  if (!apiKey) {
    const provider = endpoint === "straitly" ? "straitly" : "anthropic";
    throw new CentralAiKeyUnavailableError(provider, await getCentralKeyStatus(provider));
  }
  const client = anthropicClientFor(endpoint, apiKey, { maxRetries: 2, timeout: timeoutMs });
  const message = await client.messages.create(buildAnthropicDirectParams(request, endpoint));
  if (message.stop_reason === "refusal") throw new AnthropicDirectTerminalError("Anthropic model refused");
  if (message.stop_reason === "max_tokens") throw new Error("Anthropic reply cut off at max_tokens");
  const text = message.content.filter((b) => b.type === "text").map((b) => (b as Anthropic.TextBlock).text).join("");
  const toolCalls = message.content.filter((b) => b.type === "tool_use")
    .map((b) => ({ name: (b as Anthropic.ToolUseBlock).name, arguments: (b as Anthropic.ToolUseBlock).input as Record<string, unknown> }));
  const input = message.usage.input_tokens + (message.usage.cache_read_input_tokens ?? 0) + (message.usage.cache_creation_input_tokens ?? 0);
  return {
    id: message.id,
    model: message.model,
    content: text ? stripFences(text) : undefined,
    toolCalls: toolCalls.length ? toolCalls : undefined,
    usage: { prompt_tokens: input, completion_tokens: message.usage.output_tokens, total_tokens: input + message.usage.output_tokens },
    providerInfo: { provider: endpoint === "straitly" ? "straitly" : "anthropic", endpoint: "direct", model: message.model, generationId: message.id },
  };
}
