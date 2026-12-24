/**
 * Applies the AI provider keys delivered in the agent heartbeat (`config.ai`).
 *
 * Keys come ONLY from the POP Admin Portal central store. A current server also sends
 * `key_status` (ok | missing | unseal_failed | no_secret | rpc_failed) per provider: then the
 * delivered value is applied exactly — "" clears the key — so an agent never silently keeps a
 * stale or revoked key, and each unavailable key is logged by name when its status changes.
 * The Meta key is never delivered: agents reach Meta only through agent-api.
 * An older server (no `key_status`) keeps the legacy "only overwrite with a non-empty value" rule.
 */

export interface CentralAiKeys {
  anthropic: string;
  google: string;
  openai: string;
  openrouter: string;
  scaledown: string;
  /** Straitly gateway key: every Luna/Haiku call goes through api.straitly.ai. */
  straitly?: string;
}

export interface HeartbeatAiKeys {
  anthropic_api_key?: string;
  google_ai_api_key?: string;
  openai_api_key?: string;
  openrouter_api_key?: string;
  scaledown_api_key?: string;
  straitly_api_key?: string;
  key_status?: Record<string, string>;
  key_errors?: Record<string, string>;
}

const FIELDS: Array<[keyof CentralAiKeys, keyof HeartbeatAiKeys]> = [
  ["anthropic", "anthropic_api_key"],
  ["google", "google_ai_api_key"],
  ["openai", "openai_api_key"],
  ["openrouter", "openrouter_api_key"],
  ["scaledown", "scaledown_api_key"],
  ["straitly", "straitly_api_key"],
];

const lastStatus = new Map<string, string>();

export function applyCentralAiKeys(
  current: CentralAiKeys,
  ai: HeartbeatAiKeys,
  log: { error: (msg: string, meta?: Record<string, unknown>) => void; info: (msg: string, meta?: Record<string, unknown>) => void },
): CentralAiKeys {
  const next = { ...current };
  const status = ai.key_status && typeof ai.key_status === "object" ? ai.key_status : null;
  for (const [provider, field] of FIELDS) {
    const value = typeof ai[field] === "string" ? (ai[field] as string) : "";
    // An older server never sends straitly_api_key: leave it unset, never log it missing.
    if (provider === "straitly" && !(field in ai)) continue;
    if (!status) {
      if (value) next[provider] = value;
      continue;
    }
    next[provider] = value;
    const st = status[provider] ?? (value ? "ok" : "missing");
    if (lastStatus.get(provider) !== st) {
      lastStatus.set(provider, st);
      if (st === "ok") log.info(`Central AI key available: ${provider}`);
      else log.error(ai.key_errors?.[provider] ?? `CENTRAL_AI_KEY_UNAVAILABLE: ${provider} (${st})`, { provider, status: st });
    }
  }
  return next;
}

/** Test hook. */
export function resetCentralAiKeyStatusForTests(): void {
  lastStatus.clear();
}
