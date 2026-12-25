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

export { asJson, asVector, orNull } from "./db-values.ts";
export type { Database, Json };
export type TypedClient = SupabaseClient<Database>;

export function typedServiceClient(): TypedClient {
  return serviceClient();
}
