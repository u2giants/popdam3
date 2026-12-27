/**
 * Supabase service role client — single shared instance.
 */

import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { config } from "./config.js";
import type { Database } from "./database.types.js";
import { fetchRepeatingDeadlocks } from "./deadlock-retry.js";
import type { RpcName } from "./db-values.js";

export type DB = SupabaseClient<Database>;

let _client: DB | null = null;

export function db(): DB {
  if (!_client) {
    _client = createClient<Database>(config.supabaseUrl, config.supabaseServiceRoleKey, {
      auth: { persistSession: false },
      global: { fetch: fetchRepeatingDeadlocks },
    });
  }
  return _client;
}

/**
 * For code that receives the database call as a parameter, so that a test can
 * replace it. The name is checked here. The caller checks the arguments with
 * `satisfies RpcArgs<...>`.
 */
export function callRpc(fn: RpcName, params: Record<string, unknown>) {
  return db().rpc(fn, params as never);
}

export function isDummyTestSupabase(): boolean {
  return config.supabaseUrl === "http://localhost" && config.supabaseServiceRoleKey === "test";
}
