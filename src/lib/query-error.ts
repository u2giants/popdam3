/** Keep the server message when a query returns a structured error object. */
export function queryError(cause: unknown): Error {
  if (cause instanceof Error) return cause;
  const message = (cause as { message?: unknown } | null)?.message;
  return Object.assign(new Error(typeof message === "string" ? message : String(cause)), { cause });
}
