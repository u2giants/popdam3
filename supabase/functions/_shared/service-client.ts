/**
 * Shared Supabase service-role client factory.
 *
 * Every edge function that needs a service-role client should import this
 * instead of duplicating the createClient call.
 */

import type { Database } from "../../../src/integrations/supabase/types.ts";
import { createClient } from "./supabase-js.ts";

export function serviceClient() {
  return createClient<Database>(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

export type ServiceClient = ReturnType<typeof serviceClient>;
