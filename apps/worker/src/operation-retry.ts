import { canResumeFrom, OPERATIONS } from "../../../supabase/functions/_shared/operation-policy.js";

const AUTO_RESUME_DELAYS_MS = [15_000, 30_000, 60_000, 120_000, 300_000] as const;
const TRANSIENT_REASONS = new Set([
  "statement_timeout",
  "gateway_timeout",
  "connection_error",
  "rate_limited",
  "stale_run",
  "dependency_timeout",
  // Written by the database when it releases a submission whose outcome is unknown.
  "lost_submission",
]);

export function isTransientInterruption(reason?: string): boolean {
  return reason !== undefined && TRANSIENT_REASONS.has(reason);
}

/** Whether the worker continues an interrupted run by itself; the browser uses the same canResumeFrom. */
export function isValidAutoResumeCursor(opKey: string, cursor: unknown, params?: Record<string, unknown>): boolean {
  if (typeof cursor === "string" && OPERATIONS[opKey]?.resume) return false;
  return canResumeFrom(opKey, cursor, params);
}

export function getAutoResumeDelayMs(attempts: number, random = Math.random): number {
  const base = AUTO_RESUME_DELAYS_MS[Math.min(Math.max(attempts, 0), AUTO_RESUME_DELAYS_MS.length - 1)];
  const jitter = 0.9 + Math.min(1, Math.max(0, random())) * 0.2;
  return Math.round(base * jitter);
}

export function getNextAutoResumeAt(nowMs: number, attempts: number, random = Math.random): string {
  return new Date(nowMs + getAutoResumeDelayMs(attempts, random)).toISOString();
}

export function getAiRetryPageSize(defaultSize: number, completedResumeAttempts: number): number {
  if (completedResumeAttempts <= 0) return defaultSize;
  if (completedResumeAttempts === 1) return Math.max(10, Math.ceil(defaultSize / 2));
  return Math.min(defaultSize, 10);
}
