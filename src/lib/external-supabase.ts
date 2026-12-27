/**
 * Single Supabase client for ALL operations — auth, data queries, and edge functions.
 * Both PopDAM and PopSG use the same Supabase project (PopDAM). PopSG is a workspace
 * within that project, not a separate Supabase instance.
 *
 * The address and key come from app-mode.ts: production, unless a build sets both
 * VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.
 */
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { CURRENT_APP } from "./app-mode";

export const AUTH_STORAGE_KEY = "sb-popdam-auth-token";

export const externalSupabase = createClient<Database>(
  CURRENT_APP.supabaseUrl,
  CURRENT_APP.supabaseAnonKey,
  {
    auth: {
      storage: localStorage,
      persistSession: true,
      autoRefreshToken: true,
      storageKey: AUTH_STORAGE_KEY,
    },
  },
);
