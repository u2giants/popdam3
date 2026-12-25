/**
 * The worker's copy of supabase/functions/_shared/db-result.ts (#2054): its image
 * is built without that folder. The Supabase client does not throw, so pass its
 * result through one of these, or a failed lookup reads as "no row".
 */

interface DbFailure {
  code?: string;
  message?: string;
}

function failure(verb: string, what: string, error: DbFailure): Error {
  // Keep only trusted retry signals. Database messages can contain row values.
  const code = error.code;
  const message = error.message ?? "";
  const gateway = message.match(/\b(?:502|503|504|bad gateway)\b/i);
  let reason = code ? `database error ${code}` : "no answer from the database";
  if (code === "53300" || /too many connections/i.test(message)) reason += ": too many connections";
  else if (/^(08...|57P0[123]|PGRST00[0-3]|ECONNREFUSED|ECONNRESET)$/i.test(code ?? "") ||
    /connection refused|fetch failed|ECONNREFUSED|ECONNRESET/i.test(message)) reason += ": connection refused";
  else if (code !== "57014" && /(?:statement|lock) timeout/i.test(message)) reason += ": statement timeout";
  else if (gateway) reason += `: ${gateway[0]}`;
  return new Error(`Could not ${verb} ${what} (${reason}).`);
}

/**
 * The row or rows read, or null when there are none. Read one row with
 * `.maybeSingle()`: `.single()` reports a missing row as an error.
 */
export function rowOrThrow<R extends { data: unknown; error: DbFailure | null }>(result: R, what: string): R["data"] | null {
  if (result.error) throw failure("read", what, result.error);
  return result.data;
}

/** The same check for a write. Returns the result, for its `count` or `data`. */
export function okOrThrow<R extends { error: DbFailure | null }>(result: R, what: string): R {
  if (result.error) throw failure("save", what, result.error);
  return result;
}
