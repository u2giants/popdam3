import { conflictsFor } from "./operation-policy.js";
export { conflictsFor as getConflicts, getOperationLane as getLane, OP_CONFLICTS, OP_LANES, OP_NAMES } from "./operation-policy.js";

// ── Interruption reason codes ───────────────────────────────────────

export function classifyInterruptionReason(
  statusCode: number | null,
  errorMsg: string,
): string {
  if (!errorMsg && !statusCode) return "unknown";
  const msg = (errorMsg || "").toLowerCase();
  if (statusCode === 429 || msg.includes("rate limit exceeded")) return "rate_limited";
  if (statusCode && [502, 503, 504].includes(statusCode)) return "gateway_timeout";
  if (msg.includes("57014") || msg.includes("statement timeout") || msg.includes("lock timeout")) return "statement_timeout";
  if (msg.includes("user_stop") || msg.includes("stopped by user")) return "user_stop";
  if (msg.includes("connection reset") || msg.includes("connection error")) return "connection_error";
  return "unknown";
}

/**
 * Returns the first currently-running op that conflicts with `opKey`,
 * or null if there are no conflicts.
 */
export function findRunningConflict(
  opKey: string,
  allOps: Record<string, { status: string }>,
): string | null {
  if (opKey === "ai-tag-parallel") {
    for (const [key, op] of Object.entries(allOps)) if (key.startsWith("ai-tag-single-") && op.status === "running") return key;
  }
  for (const conflictKey of conflictsFor(opKey)) {
    if (allOps[conflictKey]?.status === "running") return conflictKey;
  }
  return null;
}
