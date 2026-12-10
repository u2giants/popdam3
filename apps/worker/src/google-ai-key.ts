/**
 * Google AI key, read ONLY from the POP Admin Portal central sealed store (no admin_config or env
 * fallback). Missing → "" and callers fail with a named error.
 */
import { getSharedPopdamKey } from "./shared-ai-config.js";

export async function getGoogleAiApiKey(): Promise<string> {
  return (await getSharedPopdamKey("google")) ?? "";
}
