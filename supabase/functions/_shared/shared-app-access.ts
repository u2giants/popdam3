/**
 * Single source of truth for PopDAM / PopSG app access: schema `app`
 * (`app.profile`, `app.app_access`, `app.user_role`, `app.role`).
 *
 * Uses a narrow client type for the `app` schema so `src/integrations/supabase/types.ts`
 * (generated strictly for `public,graphql_public,core,api`) does not need to expose `app`.
 */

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
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      [_ in never]: never;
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
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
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
): Promise<{ ok: true } | { ok: false; status: 404 | 500; error: string }> {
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

  let grantedByProfileId: string | null = null;
  if (actorUserId !== "system") {
    const { data: actorProfile, error: actorErr } = await client
      .schema("app")
      .from("profile")
      .select("id")
      .eq("auth_user_id", actorUserId)
      .maybeSingle();
    if (actorErr) return { ok: false, status: 500, error: actorErr.message };
    grantedByProfileId = actorProfile?.id ?? null;
  }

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
  const nowIso = new Date().toISOString();

  // Grant or unrevoke first, then soft-revoke removed apps, so a failed write
  // can never leave the user without access.
  const toGrant = desiredShared.filter((app) => !activeHeld.has(app));
  if (toGrant.length > 0) {
    const rows = toGrant.map((app) => ({
      profile_id: targetProfile.id,
      app,
      granted_at: nowIso,
      granted_by_profile_id: grantedByProfileId,
      revoked_at: null,
    }));
    const { error: upsertErr } = await client
      .schema("app")
      .from("app_access")
      .upsert(rows, { onConflict: "profile_id,app" });
    if (upsertErr) return { ok: false, status: 500, error: upsertErr.message };
  }

  const toRevoke = [...activeHeld].filter((app) => !desiredShared.includes(app as SharedAppName));
  if (toRevoke.length > 0) {
    const { error: revokeErr } = await client
      .schema("app")
      .from("app_access")
      .update({ revoked_at: nowIso })
      .eq("profile_id", targetProfile.id)
      .in("app", toRevoke)
      .is("revoked_at", null);
    if (revokeErr) return { ok: false, status: 500, error: revokeErr.message };
  }

  return { ok: true };
}
