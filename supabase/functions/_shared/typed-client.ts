/**
 * The service-role client with the generated description of the database, so
 * that a renamed or misspelled column or function stops the type check (#2109).
 *
 * One function folder at a time moves here from ./service-client.ts. The import
 * is of types only: nothing of that file is in the released code.
 */
import type { Database, Json } from "../../../src/integrations/supabase/types.ts";
import { serviceClient } from "./service-client.ts";
import type { SupabaseClient } from "./supabase-js.ts";

export type { Database, Json };
export type TypedClient = SupabaseClient<Database>;

export function typedServiceClient(): TypedClient {
  return serviceClient();
}

/**
 * An empty function argument. Postgres accepts null for every argument, but the
 * generated description cannot say so.
 */
export function orNull<T>(value: T | null): T {
  return value as T;
}

/** A value on its way into a JSON column or argument. The client turns it into JSON. */
export function asJson(value: object): NonNullable<Json> {
  return value as NonNullable<Json>;
}

/** Numbers for a vector argument. They travel as a list; the generated description calls the argument text. */
export function asVector(value: number[] | null): string {
  return value as unknown as string;
}
