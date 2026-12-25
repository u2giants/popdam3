import { beforeEach, describe, expect, it, vi } from "vitest";

// Runs the real router; only the network edges are replaced.
const state = vi.hoisted(() => ({
  handler: undefined as unknown as (req: Request) => Promise<Response>,
  gate: (() => Promise.resolve({ userId: "u1" })) as () => Promise<{ userId: string } | Response>,
  tables: [] as string[],
}));

vi.mock("../_shared/http.ts", () => {
  const json = (data: unknown, status = 200) => Response.json(data, { status });
  return {
    json,
    err: (error: string, status = 400) => json({ ok: false, error }, status),
    corsServe: (handler: typeof state.handler) => (state.handler = handler),
  };
});
vi.mock("../_shared/dam-gate.ts", () => ({ requireDamCaller: () => state.gate() }));
vi.mock("../_shared/admin-auth.ts", () => ({ requireAdmin: async () => ({ ok: false, reason: "not_admin" }) }));
vi.mock("../_shared/service-client.ts", () => ({
  serviceClient: () => ({
    from: (table: string) => {
      state.tables.push(table);
      const query: Record<string, unknown> = {
        then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(resolve),
      };
      for (const name of ["select", "update", "insert", "eq", "in", "is", "order", "single", "maybeSingle"]) {
        query[name] = () => query;
      }
      return query;
    },
  }),
}));

await import("./index.ts");

const call = (method: string, path: string) =>
  state.handler(
    new Request(`https://example.invalid/helper-api${path}`, {
      method,
      body: method === "POST" ? JSON.stringify({ action: "checkout", asset_id: "a1", checkout_id: "c1", token: "t1" }) : undefined,
    }),
  );

const GATED = [
  ["POST", "/register-device"],
  ["POST", "/tokens"],
  ["POST", "/checkouts/start"],
  ["POST", "/checkouts/prepare-checkin"],
  ["POST", "/checkouts/complete-checkin"],
  ["POST", "/checkouts/redrive"],
  ["POST", "/checkouts/redrive-complete"],
  ["POST", "/checkouts/discard"],
  ["POST", "/checkouts/heartbeat"],
  ["GET", "/checkouts/open"],
] as const;

describe("helper-api PopDAM access", () => {
  beforeEach(() => {
    state.tables = [];
    state.gate = async () => ({ userId: "u1" });
  });

  it.each(GATED)("checkout checks access first: %s %s", async (method, path) => {
    for (const status of [401, 403, 503]) {
      state.gate = async () => Response.json({ ok: false }, { status });
      expect((await call(method, path)).status).toBe(status);
    }
    expect(state.tables).toEqual([]);
  });

  it("lets a user with access through to the asset lookup", async () => {
    expect((await call("POST", "/tokens")).status).toBe(400); // the stand-in database has no such asset
    expect(state.tables).toEqual(["assets"]);
  });

  it("keeps GET /config open", async () => {
    state.gate = async () => Response.json({ ok: false }, { status: 403 });
    expect((await call("GET", "/config")).status).toBe(200);
  });
});
