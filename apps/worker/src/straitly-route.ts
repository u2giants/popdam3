/**
 * Owner decision 2026-12-11: every Luna (OpenAI) and Haiku (Anthropic) call in
 * PopDAM goes through the Straitly gateway (api.straitly.ai), whatever prefix
 * the model id carries. Straitly speaks OpenAI chat/responses and Anthropic
 * messages, so callers keep their request shape and swap host + key.
 * Straitly has no batch API: batch callers read synchronously instead.
 */
export const STRAITLY_ORIGIN = "https://api.straitly.ai";

export function isStraitlyForcedModel(model: string): boolean {
  return /(^|[/-])(luna|haiku)([-.:]|$)/i.test(model.trim());
}

/** "openai/gpt-6-luna:exacto" → "gpt-6-luna"; "anthropic/claude-haiku-4.5" → "claude-haiku-4.5". */
export function straitlyModelId(model: string): string {
  return model.trim().split(":")[0].replace(/^[^/]+\//, "");
}
