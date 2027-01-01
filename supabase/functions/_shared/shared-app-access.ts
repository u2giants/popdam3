/**
 * Single source of truth for PopDAM / PopSG app access: schema `app`
 * (`app.profile`, `app.app_access`, `app.user_role`, `app.role`).
 *
 * Uses a narrow client type for the `app` schema so `src/integrations/supabase/types.ts`
 * (generated strictly for `public,graphql_public,core,api`) does not need to expose `app`.
 */

import { requiredEnv } from "./env.ts";
import { createClient } from "./supabase-js.ts";

export type LegacyAppName = "popdam" | "styleguides";
export type SharedAppName = "dam" | "sg";

export const LEGACY_TO_SHARED_APP: Record<LegacyAppName, SharedAppName> = {
  popdam: "dam",
  styleguides: "sg",
};

export const SHARED_TO_LEGACY_APP: Record<SharedAppName, LegacyAppName> = {
  dam: "popdam",
  sg: "styleguides",
};

type AppSchemaDatabase = {
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  app: {
    Tables: {
      profile: {
        Row: {
          id: string;
          auth_user_id: string | null;
          status: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      app_access: {
        Row: {
          profile_id: string;
          app: string;
          granted_at: string;
          granted_by_profile_id: string | null;
          revoked_at: string | null;
        };
        Insert: {
          profile_id: string;
          app: string;
          granted_at?: string;
          granted_by_profile_id?: string | null;
          revoked_at?: string | null;
        };
        Update: {
          granted_at?: string;
          granted_by_profile_id?: string | null;
          revoked_at?: string | null;
        };
        Relationships: [];
      };
      user_role: {
        Row: {
          profile_id: string;
          role_id: string;
          revoked_at: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      role: {
        Row: {
          id: string;
          slug: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      activity: {
        Row: {
          id: string;
        };
        Insert: {
          target_schema: string;
          target_table: string;
          target_id: string;
          action: string;
          summary: string;
          payload: Record<string, unknown>;
          actor_profile_id: string | null;
          source_system: string;
        };
        Update: never;
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      admin_set_user_app_access: {
        Args: {
          p_profile_id: string;
          p_app: SharedAppName;
          p_grant: boolean;
        };
        Returns: unknown;
      };
    };
    Enums: {
      app_name: SharedAppName;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

const SHARED_APP_VALUES: readonly SharedAppName[] = ["dam", "sg"];

export function appSchemaClient() {
  return createClient<AppSchemaDatabase>(
    requiredEnv("SUPABASE_URL"),
    requiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

export function callerAppSchemaClient(bearerToken: string) {
  return createClient<AppSchemaDatabase>(
    requiredEnv("SUPABASE_URL"),
    requiredEnv("SUPABASE_ANON_KEY"),
    {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: `Bearer ${bearerToken}` } },
    },
  );
}

function mapAdminRpcError(error: { code?: string; message: string }): { ok: false; status: 403 | 404 | 409 | 500; error: string } {
  if (error.code === "42501" || /active administrator role required/i.test(error.message)) {
    return { ok: false, status: 403, error: error.message };
  }
  if (error.code === "P0002") {
    return { ok: false, status: 404, error: error.message };
  }
  if (error.code === "23514") {
    return { ok: false, status: 409, error: error.message };
  }
  return { ok: false, status: 500, error: error.message };
}

export function mapSharedAppsToLegacy(sharedApps: readonly string[], isAdministrator = false): LegacyAppName[] {
  if (isAdministrator) return ["popdam", "styleguides"];
  const mapped = new Set<LegacyAppName>();
  for (const app of sharedApps) {
    if (app === "dam" || app === "sg") {
      mapped.add(SHARED_TO_LEGACY_APP[app]);
    }
  }
  const ordered: LegacyAppName[] = [];
  if (mapped.has("popdam")) ordered.push("popdam");
  if (mapped.has("styleguides")) ordered.push("styleguides");
  return ordered;
}

export function mapLegacyAppsToShared(legacyApps: readonly string[]): SharedAppName[] {
  const mapped = new Set<SharedAppName>();
  for (const app of legacyApps) {
    if (app === "popdam" || app === "styleguides") {
      mapped.add(LEGACY_TO_SHARED_APP[app]);
    }
  }
  const ordered: SharedAppName[] = [];
  if (mapped.has("dam")) ordered.push("dam");
  if (mapped.has("sg")) ordered.push("sg");
  return ordered;
}

export async function getUserAppAccess(
  userId: string,
): Promise<{ ok: true; apps: LegacyAppName[]; isAdministrator: boolean } | { ok: false; error: string }> {
  const client = appSchemaClient();

  const { data: profile, error: profileErr } = await client
    .schema("app")
    .from("profile")
    .select("id, status")
    .eq("auth_user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  if (profileErr) return { ok: false, error: profileErr.message };
  if (!profile) return { ok: true, apps: [], isAdministrator: false };

  const { data: accessRows, error: accessErr } = await client
    .schema("app")
    .from("app_access")
    .select("app")
    .eq("profile_id", profile.id)
    .is("revoked_at", null)
    .in("app", [...SHARED_APP_VALUES]);

  if (accessErr) return { ok: false, error: accessErr.message };

  const { data: roleRows, error: roleErr } = await client
    .schema("app")
    .from("user_role")
    .select("role_id")
    .eq("profile_id", profile.id)
    .is("revoked_at", null);

  if (roleErr) return { ok: false, error: roleErr.message };

  let isAdministrator = false;
  const roleIds = (roleRows ?? []).map((row) => row.role_id);
  if (roleIds.length > 0) {
    const { data: adminRole, error: adminErr } = await client
      .schema("app")
      .from("role")
      .select("id")
      .in("id", roleIds)
      .eq("slug", "administrator")
      .maybeSingle();

    if (adminErr) return { ok: false, error: adminErr.message };
    isAdministrator = Boolean(adminRole);
  }

  const sharedApps = (accessRows ?? []).map((row) => row.app);
  return {
    ok: true,
    apps: mapSharedAppsToLegacy(sharedApps, isAdministrator),
    isAdministrator,
  };
}

export async function listActiveAppsByAuthUserId(): Promise<
  { ok: true; appsByAuthUserId: Map<string, LegacyAppName[]> } | { ok: false; error: string }
> {
  const client = appSchemaClient();

  const { data: profiles, error: profilesErr } = await client
    .schema("app")
    .from("profile")
    .select("id, auth_user_id, status")
    .eq("status", "active")
    .not("auth_user_id", "is", null);

  if (profilesErr) return { ok: false, error: profilesErr.message };

  const { data: accessRows, error: accessErr } = await client
    .schema("app")
    .from("app_access")
    .select("profile_id, app")
    .is("revoked_at", null)
    .in("app", [...SHARED_APP_VALUES]);

  if (accessErr) return { ok: false, error: accessErr.message };

  const sharedByProfileId = new Map<string, string[]>();
  for (const row of accessRows ?? []) {
    const list = sharedByProfileId.get(row.profile_id) ?? [];
    list.push(row.app);
    sharedByProfileId.set(row.profile_id, list);
  }

  const appsByAuthUserId = new Map<string, LegacyAppName[]>();
  for (const profile of profiles ?? []) {
    if (!profile.auth_user_id) continue;
    appsByAuthUserId.set(profile.auth_user_id, mapSharedAppsToLegacy(sharedByProfileId.get(profile.id) ?? []));
  }

  return { ok: true, appsByAuthUserId };
}

export async function setUserAppsByAuthUserId(
  targetUserId: string,
  desiredLegacyApps: readonly LegacyAppName[],
  actorUserId: string,
  actorBearerToken?: string,
): Promise<{ ok: true } | { ok: false; status: 401 | 403 | 404 | 409 | 500; error: string }> {
  if (actorUserId !== "system" && !actorBearerToken) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  const client = appSchemaClient();

  const { data: targetProfile, error: targetErr } = await client
    .schema("app")
    .from("profile")
    .select("id, status")
    .eq("auth_user_id", targetUserId)
    .neq("status", "deleted")
    .maybeSingle();

  if (targetErr) return { ok: false, status: 500, error: targetErr.message };
  if (!targetProfile) return { ok: false, status: 404, error: "User profile not found" };

  const { data: currentRows, error: readErr } = await client
    .schema("app")
    .from("app_access")
    .select("app, revoked_at")
    .eq("profile_id", targetProfile.id)
    .in("app", [...SHARED_APP_VALUES]);

  if (readErr) return { ok: false, status: 500, error: readErr.message };

  const activeHeld = new Set<string>(
    (currentRows ?? []).filter((row) => row.revoked_at === null).map((row) => row.app),
  );
  const desiredShared = mapLegacyAppsToShared(desiredLegacyApps);
  const toGrant = desiredShared.filter((app) => !activeHeld.has(app));
  const toRevoke = [...activeHeld].filter((app) => !desiredShared.includes(app as SharedAppName)) as SharedAppName[];

  // JWT callers MUST go through app.admin_set_user_app_access so active shared
  // administrator checks, the advisory lock, and app.activity audit logging always run.
  if (actorUserId !== "system") {
    const caller = callerAppSchemaClient(actorBearerToken!);
    const ops: Array<{ app: SharedAppName; grant: boolean }> = [
      ...toGrant.map((app) => ({ app, grant: true })),
      ...toRevoke.map((app) => ({ app, grant: false })),
    ];
    // On a no-op, still invoke the RPC once to enforce the active shared administrator check;
    // the RPC skips writing an audit row when nothing changes (20261225160103).
    if (ops.length === 0) {
      ops.push({ app: "dam", grant: activeHeld.has("dam") });
    }
    for (const op of ops) {
      const { error: rpcErr } = await caller
        .schema("app")
        .rpc("admin_set_user_app_access", {
          p_profile_id: targetProfile.id,
          p_app: op.app,
          p_grant: op.grant,
        });
      if (rpcErr) return mapAdminRpcError(rpcErr);
    }
    return { ok: true };
  }

  // Verified service_role caller ("system"): grant or unrevoke first, then soft-revoke
  // removed apps, and record an app.activity audit row for each change.
  const nowIso = new Date().toISOString();
  if (toGrant.length > 0) {
    const rows = toGrant.map((app) => ({
      profile_id: targetProfile.id,
      app,
      granted_at: nowIso,
      granted_by_profile_id: null,
      revoked_at: null,
    }));
    const { error: upsertErr } = await client
      .schema("app")
      .from("app_access")
      .upsert(rows, { onConflict: "profile_id,app" });
    if (upsertErr) return { ok: false, status: 500, error: upsertErr.message };

    for (const app of toGrant) {
      const { error: auditErr } = await client
        .schema("app")
        .from("activity")
        .insert({
          target_schema: "app",
          target_table: "app_access",
          target_id: targetProfile.id,
          action: "admin_grant_app_access",
          summary: `Granted ${app} app access`,
          payload: { profile_id: targetProfile.id, app, grant: true },
          actor_profile_id: null,
          source_system: "popdam_admin_api",
        });
      if (auditErr) return { ok: false, status: 500, error: auditErr.message };
    }
  }

  if (toRevoke.length > 0) {
    const { error: revokeErr } = await client
      .schema("app")
      .from("app_access")
      .update({ revoked_at: nowIso })
      .eq("profile_id", targetProfile.id)
      .in("app", toRevoke)
      .is("revoked_at", null);
    if (revokeErr) return { ok: false, status: 500, error: revokeErr.message };

    for (const app of toRevoke) {
      const { error: auditErr } = await client
        .schema("app")
        .from("activity")
        .insert({
          target_schema: "app",
          target_table: "app_access",
          target_id: targetProfile.id,
          action: "admin_revoke_app_access",
          summary: `Revoked ${app} app access`,
          payload: { profile_id: targetProfile.id, app, grant: false },
          actor_profile_id: null,
          source_system: "popdam_admin_api",
        });
      if (auditErr) return { ok: false, status: 500, error: auditErr.message };
    }
  }

  return { ok: true };
}
