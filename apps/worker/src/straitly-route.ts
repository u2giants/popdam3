/**
 * Luna (OpenAI) and Haiku (Anthropic) calls follow the central route
 * (ai-endpoint-route.ts, owner ruling 2026-12-11): direct provider first, the
 * Straitly gateway (api.straitly.ai) when the direct credit runs out. Straitly speaks OpenAI chat/responses and Anthropic
 * messages, so callers keep their request shape and swap host + key.
 * Batches never use Straitly: they always go to Anthropic direct (owner ruling 2026-12-12).
 */
export const STRAITLY_ORIGIN = "https://api.straitly.ai";

export function isStraitlyForcedModel(model: string): boolean {
  return /(^|[/-])(luna|haiku)([-.:]|$)/i.test(model.trim());
}

/** "openai/gpt-6-luna:exacto" → "gpt-6-luna"; "anthropic/claude-haiku-4.5" → "claude-haiku-4.5". */
export function straitlyModelId(model: string): string {
  return model.trim().split(":")[0].replace(/^[^/]+\//, "");
}
