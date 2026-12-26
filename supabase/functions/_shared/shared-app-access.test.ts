import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

interface RecordedOp {
  op: "select" | "upsert" | "update" | "insert" | "rpc";
  schema: string;
  table: string;
  payload?: unknown;
  options?: unknown;
  filters: Record<string, unknown>;
  bearer?: string;
}

const state = vi.hoisted(() => ({
  profiles: [] as Record<string, unknown>[],
  appAccess: [] as Record<string, unknown>[],
  userRoles: [] as Record<string, unknown>[],
  roles: [] as Record<string, unknown>[],
  activity: [] as Record<string, unknown>[],
  ops: [] as RecordedOp[],
  failOn: null as null | { table: string; op: string; message: string; code?: string },
  rpcError: null as null | { code?: string; message: string },
}));

function makeQuery(schema: string, table: string, bearer?: string) {
  const filters: Record<string, unknown> = {};
  const notNullCols: string[] = [];
  const inFilters: Record<string, unknown[]> = {};
  const neqFilters: Record<string, unknown> = {};
  let mode: "select" | "upsert" | "update" | "insert" = "select";
  let payload: unknown;
  let options: unknown;

  const getRows = () => {
    if (table === "profile") return state.profiles;
    if (table === "app_access") return state.appAccess;
    if (table === "user_role") return state.userRoles;
    if (table === "role") return state.roles;
    if (table === "activity") return state.activity;
    return [];
  };

  const matchRow = (row: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(filters)) {
      if (row[k] !== v) return false;
    }
    for (const k of notNullCols) {
      if (row[k] === null || row[k] === undefined) return false;
    }
    for (const [k, vals] of Object.entries(inFilters)) {
      if (!vals.includes(row[k])) return false;
    }
    for (const [k, v] of Object.entries(neqFilters)) {
      if (row[k] === v) return false;
    }
    return true;
  };

  const execute = () => {
    state.ops.push({ op: mode, schema, table, payload, options, filters: { ...filters }, bearer });
    if (state.failOn && state.failOn.table === table && state.failOn.op === mode) {
      return Promise.resolve({ data: null, error: { code: state.failOn.code, message: state.failOn.message } });
    }
    if (mode === "select") {
      return Promise.resolve({ data: getRows().filter(matchRow), error: null });
    }
    if (mode === "insert") {
      const incoming = payload as Record<string, unknown>;
      getRows().push({ ...incoming });
      return Promise.resolve({ data: incoming, error: null });
    }
    if (mode === "upsert") {
      const incoming = payload as Record<string, unknown>[];
      const rows = getRows();
      for (const item of incoming) {
        const idx = rows.findIndex((r) => r.profile_id === item.profile_id && r.app === item.app);
        if (idx >= 0) {
          rows[idx] = { ...rows[idx], ...item };
        } else {
          rows.push({ ...item });
        }
      }
      return Promise.resolve({ data: incoming, error: null });
    }
    const rows = getRows();
    for (const row of rows) {
      if (matchRow(row)) {
        Object.assign(row, payload as Record<string, unknown>);
      }
    }
    return Promise.resolve({ data: null, error: null });
  };

  const chain = {
    select: () => {
      if (mode !== "upsert" && mode !== "update" && mode !== "insert") mode = "select";
      return chain;
    },
    insert: (val: unknown) => {
      mode = "insert";
      payload = val;
      return execute();
    },
    upsert: (vals: unknown, opts?: unknown) => {
      mode = "upsert";
      payload = vals;
      options = opts;
      return execute();
    },
    update: (vals: unknown) => {
      mode = "update";
      payload = vals;
      return chain;
    },
    eq: (col: string, val: unknown) => {
      filters[col] = val;
      return chain;
    },
    neq: (col: string, val: unknown) => {
      neqFilters[col] = val;
      return chain;
    },
    is: (col: string, val: unknown) => {
      filters[col] = val;
      return chain;
    },
    not: (col: string, op: string, val: unknown) => {
      if (op === "is" && val === null) notNullCols.push(col);
      return chain;
    },
    in: (col: string, vals: unknown[]) => {
      inFilters[col] = vals;
      return chain;
    },
    maybeSingle: async () => {
      const res = await execute();
      if (res.error) return res;
      const rows = (res.data as Record<string, unknown>[]) ?? [];
      return { data: rows[0] ?? null, error: null };
    },
    then: (resolve: (value: unknown) => unknown, reject: (reason?: unknown) => unknown) => execute().then(resolve, reject),
  };
  return chain;
}

vi.mock("./supabase-js.ts", () => ({
  createClient: (_url: string, _key: string, opts?: { global?: { headers?: { Authorization?: string } } }) => {
    const bearer = opts?.global?.headers?.Authorization;
    return {
      schema: (schema: string) => ({
        from: (table: string) => makeQuery(schema, table, bearer),
        rpc: (name: string, args: Record<string, unknown>) => {
          state.ops.push({ op: "rpc", schema, table: name, payload: args, filters: {}, bearer });
          if (state.rpcError) {
            return Promise.resolve({ data: null, error: state.rpcError });
          }
          return Promise.resolve({ data: { ok: true }, error: null });
        },
      }),
    };
  },
}));

import { getUserAppAccess, listActiveAppsByAuthUserId, mapLegacyAppsToShared, mapSharedAppsToLegacy, setUserAppsByAuthUserId } from "./shared-app-access.ts";

beforeAll(() => {
  vi.stubGlobal("Deno", { env: { get: () => "synthetic" } });
});

beforeEach(() => {
  state.profiles = [
    { id: "p-dam", auth_user_id: "u-dam", status: "active" },
    { id: "p-sg", auth_user_id: "u-sg", status: "active" },
    { id: "p-both", auth_user_id: "u-both", status: "active" },
    { id: "p-revoked", auth_user_id: "u-revoked", status: "active" },
    { id: "p-inactive", auth_user_id: "u-inactive", status: "inactive" },
    { id: "p-admin", auth_user_id: "u-admin", status: "active" },
    { id: "p-actor", auth_user_id: "u-actor", status: "active" },
  ];
  state.appAccess = [
    { profile_id: "p-dam", app: "dam", revoked_at: null, granted_by_profile_id: null },
    { profile_id: "p-sg", app: "sg", revoked_at: null, granted_by_profile_id: null },
    { profile_id: "p-both", app: "dam", revoked_at: null, granted_by_profile_id: null },
    { profile_id: "p-both", app: "sg", revoked_at: null, granted_by_profile_id: null },
    { profile_id: "p-revoked", app: "sg", revoked_at: "2026-11-30T00:00:00Z", granted_by_profile_id: null },
    { profile_id: "p-inactive", app: "sg", revoked_at: null, granted_by_profile_id: null },
  ];
  state.roles = [{ id: "r-admin", slug: "administrator" }, { id: "r-viewer", slug: "viewer" }];
  state.userRoles = [{ profile_id: "p-admin", role_id: "r-admin", revoked_at: null }];
  state.activity = [];
  state.ops = [];
  state.failOn = null;
  state.rpcError = null;
});

describe("shared-app-access mapping", () => {
  it("maps shared dam/sg to legacy popdam/styleguides deterministically", () => {
    expect(mapSharedAppsToLegacy(["sg", "crm", "dam", "sg"])).toEqual(["popdam", "styleguides"]);
    expect(mapSharedAppsToLegacy([], true)).toEqual(["popdam", "styleguides"]);
    expect(mapLegacyAppsToShared(["styleguides", "other", "popdam", "styleguides"])).toEqual(["dam", "sg"]);
  });
});

describe("getUserAppAccess", () => {
  it("handles active dam, active sg, revoked, inactive, and active administrator", async () => {
    expect(await getUserAppAccess("u-dam")).toEqual({ ok: true, apps: ["popdam"], isAdministrator: false });
    expect(await getUserAppAccess("u-sg")).toEqual({ ok: true, apps: ["styleguides"], isAdministrator: false });
    expect(await getUserAppAccess("u-both")).toEqual({ ok: true, apps: ["popdam", "styleguides"], isAdministrator: false });
    expect(await getUserAppAccess("u-revoked")).toEqual({ ok: true, apps: [], isAdministrator: false });
    expect(await getUserAppAccess("u-inactive")).toEqual({ ok: true, apps: [], isAdministrator: false });
    expect(await getUserAppAccess("u-admin")).toEqual({ ok: true, apps: ["popdam", "styleguides"], isAdministrator: true });
    expect(await getUserAppAccess("u-missing")).toEqual({ ok: true, apps: [], isAdministrator: false });
  });
});

describe("listActiveAppsByAuthUserId", () => {
  it("returns active mapped apps for active profiles only", async () => {
    const res = await listActiveAppsByAuthUserId();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.appsByAuthUserId.get("u-dam")).toEqual(["popdam"]);
    expect(res.appsByAuthUserId.get("u-both")).toEqual(["popdam", "styleguides"]);
    expect(res.appsByAuthUserId.get("u-revoked")).toEqual([]);
    expect(res.appsByAuthUserId.has("u-inactive")).toBe(false);
  });
});

describe("setUserAppsByAuthUserId", () => {
  it("routes JWT callers through app.admin_set_user_app_access grant-first then revoke", async () => {
    const res = await setUserAppsByAuthUserId("u-dam", ["styleguides"], "u-actor", "jwt-token");
    expect(res).toEqual({ ok: true });

    const directWrites = state.ops.filter((op) => op.table === "app_access" && op.op !== "select");
    expect(directWrites).toHaveLength(0);

    const rpcs = state.ops.filter((op) => op.op === "rpc");
    expect(rpcs).toEqual([
      expect.objectContaining({
        schema: "app",
        table: "admin_set_user_app_access",
        bearer: "Bearer jwt-token",
        payload: { p_profile_id: "p-dam", p_app: "sg", p_grant: true },
      }),
      expect.objectContaining({
        schema: "app",
        table: "admin_set_user_app_access",
        bearer: "Bearer jwt-token",
        payload: { p_profile_id: "p-dam", p_app: "dam", p_grant: false },
      }),
    ]);
  });

  it("denies legacy-only admins on both mutating and no-op calls with 403 and zero writes", async () => {
    state.rpcError = { code: "42501", message: "admin: active administrator role required" };

    const mutating = await setUserAppsByAuthUserId("u-dam", ["styleguides"], "u-actor", "legacy-jwt");
    expect(mutating).toEqual({ ok: false, status: 403, error: "admin: active administrator role required" });

    const noop = await setUserAppsByAuthUserId("u-dam", ["popdam"], "u-actor", "legacy-jwt");
    expect(noop).toEqual({ ok: false, status: 403, error: "admin: active administrator role required" });

    expect(state.ops.filter((op) => op.table === "app_access" && op.op !== "select")).toHaveLength(0);
    expect(state.ops.filter((op) => op.op === "rpc")).toHaveLength(2);
  });

  it("requires a bearer token for JWT callers", async () => {
    expect(await setUserAppsByAuthUserId("u-dam", ["styleguides"], "u-actor")).toEqual({
      ok: false,
      status: 401,
      error: "Unauthorized",
    });
  });

  it("for system callers grants/unrevokes first, soft-revokes removed apps, stores null actor, and logs app.activity", async () => {
    const res = await setUserAppsByAuthUserId("u-dam", ["styleguides"], "system");
    expect(res).toEqual({ ok: true });

    const mutations = state.ops.filter((op) => op.table === "app_access" && op.op !== "select");
    expect(mutations.map((m) => m.op)).toEqual(["upsert", "update"]);
    expect(mutations[0].payload).toEqual([
      expect.objectContaining({ profile_id: "p-dam", app: "sg", granted_by_profile_id: null, revoked_at: null }),
    ]);
    expect(mutations[0].options).toEqual({ onConflict: "profile_id,app" });

    const damRow = state.appAccess.find((r) => r.profile_id === "p-dam" && r.app === "dam");
    const sgRow = state.appAccess.find((r) => r.profile_id === "p-dam" && r.app === "sg");
    expect(damRow?.revoked_at).toBeTruthy();
    expect(sgRow?.revoked_at).toBeNull();

    expect(state.activity).toEqual([
      expect.objectContaining({
        target_schema: "app",
        target_table: "app_access",
        target_id: "p-dam",
        action: "admin_grant_app_access",
        actor_profile_id: null,
        source_system: "popdam_admin_api",
        payload: { profile_id: "p-dam", app: "sg", grant: true },
      }),
      expect.objectContaining({
        target_schema: "app",
        target_table: "app_access",
        target_id: "p-dam",
        action: "admin_revoke_app_access",
        actor_profile_id: null,
        source_system: "popdam_admin_api",
        payload: { profile_id: "p-dam", app: "dam", grant: false },
      }),
    ]);
  });

  it("returns 404 when no app.profile exists for the target auth user", async () => {
    expect(await setUserAppsByAuthUserId("u-missing", ["popdam"], "system")).toEqual({
      ok: false,
      status: 404,
      error: "User profile not found",
    });
  });

  it("stops before revoking if granting fails", async () => {
    state.failOn = { table: "app_access", op: "upsert", message: "boom" };
    expect(await setUserAppsByAuthUserId("u-dam", ["styleguides"], "system")).toEqual({
      ok: false,
      status: 500,
      error: "boom",
    });
    expect(state.appAccess.find((r) => r.profile_id === "p-dam" && r.app === "dam")?.revoked_at).toBeNull();
    expect(state.activity).toHaveLength(0);
  });
});

describe("supabase/functions source contract", () => {
  function walk(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) out.push(full);
    }
    return out;
  }

  it("has zero references to public.app_access or un-schema'd app_access queries", () => {
    const files = walk("supabase/functions");
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      expect(src, file).not.toMatch(/public\.app_access/);
      expect(src, file).not.toMatch(/app_access\(app\)/);
      const matches = [...src.matchAll(/\.from\(\s*["']app_access["']\s*\)/g)];
      for (const m of matches) {
        const prefix = src.slice(Math.max(0, (m.index ?? 0) - 40), m.index ?? 0);
        expect(prefix, file).toMatch(/\.schema\(\s*["']app["']\s*\)\s*$/);
      }
    }
  });
});
