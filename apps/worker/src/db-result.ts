/**
 * The worker's copy of supabase/functions/_shared/db-result.ts (#2054): its image
 * is built without that folder. The Supabase client does not throw, so pass its
 * result through one of these, or a failed lookup reads as "no row".
 */

interface DbFailure {
  code?: string;
}

function failure(verb: string, what: string, error: DbFailure): Error {
  return new Error(`Could not ${verb} ${what} (${error.code ? `database error ${error.code}` : "no answer from the database"}).`);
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
