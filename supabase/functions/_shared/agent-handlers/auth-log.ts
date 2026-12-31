/**
 * The log line for a refused sign-in or pairing code. Never records a key or a code.
 */

// ── Agent auth via x-agent-key ──────────────────────────────────────

/** Log a 401 without ever recording keys, pairing codes, or deploy keys. */
export function logAuth401(
  reason: string,
  action: string,
  body: Record<string, unknown> | null,
  extra: Record<string, unknown> = {},
): void {
  const b = body ?? {};
  console.warn("[agent-api 401]", {
    reason,
    action,
    agent_id: typeof b.agent_id === "string" ? b.agent_id : undefined,
    agent_name: typeof b.agent_name === "string" ? b.agent_name : undefined,
    ...extra,
  });
}
