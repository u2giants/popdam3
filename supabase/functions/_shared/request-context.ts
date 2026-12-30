/**
 * What the current request is, for log lines and error answers (#2191).
 *
 * corsServe() starts one context per request. Shared helpers read it here, so
 * the request id does not have to be passed through every function.
 */

import { AsyncLocalStorage } from "node:async_hooks";

export interface RequestContext {
  requestId: string;
  /** The function's own name, from the address it was called at. */
  fn: string;
  action?: string;
  /** Why an error answer was given, for the log line corsServe writes. */
  failure?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** The id is always made here. An id sent by the caller is ignored. */
export function newRequestContext(url: string): RequestContext {
  const parts = new URL(url).pathname.split("/").filter(Boolean);
  const name = parts[0] === "functions" ? parts[2] : parts[0];
  return { requestId: crypto.randomUUID(), fn: safeName(name) };
}

export function runWithRequestContext<T>(context: RequestContext, run: () => T): T {
  return storage.run(context, run);
}

export function requestContext(): RequestContext | undefined {
  return storage.getStore();
}

/** Name the action once it is known, so every later log line carries it. */
export function setRequestAction(action: unknown): void {
  const context = storage.getStore();
  if (context) context.action = safeName(action);
}

/** Callers choose these texts, so only plain name characters reach a log. */
function safeName(value: unknown): string {
  return typeof value === "string" && /^[\w./-]{1,64}$/.test(value) ? value : "unknown";
}
