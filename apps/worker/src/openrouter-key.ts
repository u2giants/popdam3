/**
 * Single source of truth for the OpenRouter API key: the POP Admin Portal central sealed store
 * (`core.ai_app_provider_key`, read through shared-ai-config). There is no admin_config or Railway
 * env fallback — a missing or undecryptable key returns "" and callers fail with a named error
 * (CENTRAL_AI_KEY_UNAVAILABLE). A rotation in the portal lands within the shared-config refresh window.
 */
import { getSharedPopdamKey, refreshSharedAiConfig } from "./shared-ai-config.js";

export async function getOpenRouterApiKey(): Promise<string> {
  return (await getSharedPopdamKey("openrouter")) ?? "";
}

/** Rotation hook — forces a fresh read of the central store. */
export async function resetOpenRouterKeyCache(): Promise<void> {
  await refreshSharedAiConfig();
}
