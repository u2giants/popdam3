/**
 * Worker Luna (OpenAI) and Haiku (Anthropic) calls honor the central route
 * (ai-endpoint-route.ts), which can put Straitly first. The default uses the
 * direct provider first and falls back to Straitly on credit exhaustion.
 * Rich PDF Claude batches use Anthropic's Message Batches API. Recovery reads
 * for those batches use individual Anthropic Messages requests.
 */
export const STRAITLY_ORIGIN = "https://api.straitly.ai";

export function isStraitlyForcedModel(model: string): boolean {
  return /(^|[/-])(luna|haiku)([-.:]|$)/i.test(model.trim());
}

/** "openai/gpt-6-luna:exacto" → "gpt-6-luna"; "anthropic/claude-haiku-4.5" → "claude-haiku-4.5". */
export function straitlyModelId(model: string): string {
  return model.trim().split(":")[0].replace(/^[^/]+\//, "");
}
