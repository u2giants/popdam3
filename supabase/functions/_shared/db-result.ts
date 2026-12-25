/**
 * The Supabase client does not throw: it returns `{ data, error }`, and code that
 * keeps only `data` sees a failed lookup as "no row" (#2054). Pass the result
 * through one of these instead. corsServe() turns the thrown error into a 500
 * with this message, which agents and the desktop helper report and repeat.
 *
 * `what` names what was read or saved, for the message. Never put row contents
 * in it: the database's own message can hold some, so only its code is shown.
 */

import { ReadableFault } from "./request-error.ts";

interface DbFailure {
  code?: string;
}

function failure(verb: string, what: string, error: DbFailure): Error {
  return new ReadableFault(`Could not ${verb} ${what} (${error.code ? `database error ${error.code}` : "no answer from the database"}).`);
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

/** The number of rows from a `{ count: "exact" }` read. */
export function countOrThrow(result: { count: number | null; error: DbFailure | null }, what: string): number {
  if (result.error) throw failure("read", what, result.error);
  return result.count ?? 0;
}
