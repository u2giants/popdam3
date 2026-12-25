/**
 * Structured logger for the edge functions (#2191).
 *
 * One JSON object per line, in the same form as apps/worker/src/logger.ts, plus
 * the function, request id and action. Search the logs for one request id to see
 * the whole story of a request.
 *
 * Every text is masked, but do not pass request contents, search words or file
 * contents: masking cannot recognise them.
 */

import { redactLogText } from "./log-redact.ts";
import { requestContext } from "./request-context.ts";

type LogLevel = "info" | "warn" | "error";

const MAX_TEXT = 2_000;
const MAX_DEPTH = 5;
const SECRET_KEY = /token|secret|password|authorization|cookie|(api|agent)[_-]?key/i;

/**
 * Cut before masking, because masking a very long text is slow. The cut falls on
 * a space, so half an address or key, which no mask recognises, is never written.
 */
function cleanText(text: string): string {
  if (text.length <= MAX_TEXT) return redactLogText(text);
  const cut = text.lastIndexOf(" ", MAX_TEXT);
  return `${redactLogText(text.slice(0, Math.max(cut, 0)))}... <${text.length} characters>`;
}

/**
 * An Error, or a database error, which is a plain object. Its `details` and
 * `hint` are left out: they repeat the values of the row.
 */
export function describeError(error: unknown): Record<string, unknown> {
  if (error === null || typeof error !== "object") return { message: cleanText(String(error)) };
  const { name, message, code, stack } = error as Record<string, unknown>;
  const frames = typeof stack === "string" ? stack.split("\n").filter((line) => /^\s+at /.test(line)).slice(0, 8).join("\n") : "";
  return {
    ...(typeof name === "string" ? { name } : {}),
    message: cleanText(typeof message === "string" ? message : "no message"),
    ...(typeof code === "string" || typeof code === "number" ? { code } : {}),
    ...(frames ? { stack: cleanText(frames) } : {}),
  };
}

function clean(value: unknown, seen: object[]): unknown {
  if (typeof value === "string") return cleanText(value);
  if (typeof value === "bigint") return String(value);
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Error) return describeError(value);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (seen.includes(value)) return "<circular>";
  if (seen.length >= MAX_DEPTH) return "<nested>";
  const path = [...seen, value];
  if (Array.isArray(value)) return value.map((item) => clean(item, path));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, typeof item === "string" && SECRET_KEY.test(key) ? "<hidden>" : clean(item, path)]),
  );
}

function log(level: LogLevel, msg: string, meta: Record<string, unknown> = {}) {
  const context = requestContext();
  const { error, ...rest } = meta;
  const fixed = {
    ts: new Date().toISOString(),
    level,
    msg: cleanText(msg),
    ...(context ? { fn: context.fn, request_id: context.requestId, action: context.action } : {}),
  };
  // Twice: the first puts these at the start of the line, the last stops meta from replacing them.
  const line = JSON.stringify({
    ...fixed,
    ...clean(rest, []) as Record<string, unknown>,
    ...(error === undefined ? {} : { error: describeError(error) }),
    ...fixed,
  });
  console[level](line);
}

/** Pass a caught error as `meta.error`; it is written with its message, code and place. */
export const logger = {
  info: (msg: string, meta?: Record<string, unknown>) => log("info", msg, meta),
  warn: (msg: string, meta?: Record<string, unknown>) => log("warn", msg, meta),
  error: (msg: string, meta?: Record<string, unknown>) => log("error", msg, meta),
};
