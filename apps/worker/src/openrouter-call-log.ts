import { AsyncLocalStorage } from "node:async_hooks";
import { logger } from "./logger.js";

const taskStore = new AsyncLocalStorage<string>();
/** Runs fn with a caller/task name attached to every model call it makes. */
export function withOpenRouterTask<T>(task: string, fn: () => T): T { return taskStore.run(task, fn); }
export function currentOpenRouterTask(): string | undefined { return taskStore.getStore(); }

/**
 * Per-minute tally of completed calls and retried requests through chatCompletion, keyed by
 * (task, model, host). Logged as one `openrouter-call` JSON line per minute
 * (issue #1493). Query it in the worker's Railway logs: `"openrouter-call"`.
 */
export type OpenRouterErrorClass = "timeout" | "network" | "http_429" | "http_4xx" | "http_5xx" | "invalid_json" | "schema_invalid" | "empty" | "other";

interface Row {
  task: string; model: string; host: string;
  ok: number; failed: number; schema_ok: number; schema_failed: number;
  errors: Partial<Record<OpenRouterErrorClass, number>>;
  schemaErrors: Partial<Record<OpenRouterErrorClass, number>>;
  retryErrors: Partial<Record<OpenRouterErrorClass, number>>;
  http_status: Record<string, number>;
  latencies: number[];
  ignored: Set<string>;
}

const tally = new Map<string, Row>();
const WINDOW_MS = 60_000;
let windowStart: number | undefined;
let flushTimer: ReturnType<typeof setTimeout> | undefined;

export function classifyOpenRouterError(error: unknown): OpenRouterErrorClass {
  const status = (error as { status?: unknown })?.status;
  if (typeof status === "number") {
    if (status === 429) return "http_429";
    if (status === 408) return "timeout";
    if (status >= 500) return "http_5xx";
    if (status >= 400) return "http_4xx";
  }
  const name = (error as { name?: unknown })?.name;
  const msg = error instanceof Error ? error.message : String(error);
  if (name === "TimeoutError" || name === "AbortError" || /timeout|timed out|aborted/i.test(msg)) return "timeout";
  if (error instanceof TypeError && /fetch failed|terminated|network|socket|ECONN|EAI_AGAIN|ENOTFOUND|TLS/i.test(msg)) return "network";
  if (error instanceof SyntaxError || /^(malformed tool call json|invalid response json)/i.test(msg)) return "invalid_json";
  if (/no choices|empty/i.test(msg)) return "empty";
  return "other";
}

function row(task: string, model: string, host: string | null | undefined): Row {
  const h = host || "unknown";
  const key = `${task}\u0000${model}\u0000${h}`;
  let r = tally.get(key);
  if (!r) { r = { task, model, host: h, ok: 0, failed: 0, schema_ok: 0, schema_failed: 0, errors: {}, schemaErrors: {}, retryErrors: {}, http_status: {}, latencies: [], ignored: new Set() }; tally.set(key, r); }
  return r;
}

function pct(sorted: number[], p: number): number | null {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
}

export function flushOpenRouterCallLog(now = Date.now(), force = false): Record<string, unknown>[] | null {
  if (!force && (windowStart === undefined || now - windowStart < WINDOW_MS)) return null;
  const calls = [...tally.values()].map((r) => {
    const sorted = [...r.latencies].sort((a, b) => a - b);
    return { task: r.task, model: r.model, host: r.host, ok: r.ok, failed: r.failed, schema_ok: r.schema_ok, schema_failed: r.schema_failed,
      error_class: r.errors, schema_error_class: r.schemaErrors, retry_error_class: r.retryErrors, http_status: r.http_status, p50_latency_ms: pct(sorted, 0.5), p95_latency_ms: pct(sorted, 0.95),
      ...(r.ignored.size ? { ignored: [...r.ignored].sort() } : {}) };
  });
  tally.clear();
  if (flushTimer !== undefined) clearTimeout(flushTimer);
  flushTimer = undefined;
  if (calls.length && windowStart !== undefined) {
    logger.info("openrouter-call", {
      window_s: (now - windowStart) / 1000,
      window_start: new Date(windowStart).toISOString(),
      window_end: new Date(now).toISOString(),
      calls,
    });
  }
  windowStart = undefined;
  return calls;
}

function beginWindow(now: number): void {
  flushOpenRouterCallLog(now);
  if (windowStart !== undefined) return;
  windowStart = now;
  flushTimer = setTimeout(() => flushOpenRouterCallLog(Date.now(), true), WINDOW_MS);
  flushTimer.unref();
}

/** One failed HTTP request that the caller retried. */
export function recordOpenRouterRetry(input: { task?: string; model: string; host?: string | null; errorClass: OpenRouterErrorClass }, now = Date.now()): void {
  beginWindow(now);
  const r = row(input.task || "unknown", input.model, input.host);
  r.retryErrors[input.errorClass] = (r.retryErrors[input.errorClass] ?? 0) + 1;
}

/** One transport-level call outcome (success or failure). */
export function recordOpenRouterCall(input: { task?: string; model: string; host?: string | null; ok: boolean; latencyMs: number; httpStatus?: number; errorClass?: OpenRouterErrorClass; ignored?: string[] }, now = Date.now()): void {
  beginWindow(now);
  const r = row(input.task || "unknown", input.model, input.host);
  if (input.ok) r.ok++; else r.failed++;
  if (!input.ok) r.errors[input.errorClass ?? "other"] = (r.errors[input.errorClass ?? "other"] ?? 0) + 1;
  const status = String(input.httpStatus ?? (input.ok ? 200 : "none"));
  r.http_status[status] = (r.http_status[status] ?? 0) + 1;
  r.latencies.push(Math.max(0, Math.round(input.latencyMs)));
  for (const slug of input.ignored ?? []) if (slug) r.ignored.add(slug);
}

/** Whether a structured-output caller could parse and validate the answer. */
export function recordOpenRouterSchema(input: { task?: string; model: string; host?: string | null; ok: boolean; errorClass?: OpenRouterErrorClass }, now = Date.now()): void {
  beginWindow(now);
  const r = row(input.task || "unknown", input.model, input.host);
  if (input.ok) r.schema_ok++; else {
    r.schema_failed++;
    const c = input.errorClass ?? "schema_invalid";
    r.schemaErrors[c] = (r.schemaErrors[c] ?? 0) + 1;
  }
}
