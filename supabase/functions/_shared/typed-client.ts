/**
 * The service-role client with the generated description of the database, so
 * that a renamed or misspelled column or function stops the type check (#2109).
 *
 * One function folder at a time moves here from ./service-client.ts. The import
 * is of types only: nothing of that file is in the released code.
 */
import type { Database } from "../../../src/integrations/supabase/types.ts";
import { serviceClient } from "./service-client.ts";
import type { SupabaseClient } from "./supabase-js.ts";

export type { Database };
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
