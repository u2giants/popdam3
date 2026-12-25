/**
 * Shared Supabase service-role client factory.
 *
 * Every edge function that needs a service-role client should import this
 * instead of duplicating the createClient call.
 */

import { requiredEnv } from "./env.ts";
import type { Database } from "../../../src/integrations/supabase/types.ts";
import { createClient } from "./supabase-js.ts";

export function serviceClient() {
  return createClient<Database>(
    requiredEnv("SUPABASE_URL"),
    requiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
  );
}

export type ServiceClient = ReturnType<typeof serviceClient>;
