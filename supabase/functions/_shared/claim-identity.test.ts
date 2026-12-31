import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown, handler: null as unknown as (req: Request) => Promise<Response> }));
vi.mock("./http-server.ts", () => ({ serve: (handler: (req: Request) => Promise<Response>) => (state.handler = handler) }));
vi.mock("./service-client.ts", () => ({ serviceClient: () => state.db }));
vi.mock("./supabase-js.ts", () => ({ createClient: () => state.db }));
beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => undefined } });
  await import("../agent-api/index.ts");
}, 60_000);
afterAll(() => {
  vi.unstubAllGlobals();
});

// Execute the actual edge router, authentication and claim handler. Only module
// boundaries are replaced: no network, server listener, or real job can exist.
function routerFixture() {
  const action = "claim-tiff-job";
  const pairedId = "00000000-0000-4000-8000-000000000001";
  const key = "synthetic-agent-key";
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  const claims: Array<Record<string, unknown>> = [];
  state.db = {
    from(table: string) {
      if (table === "tiff_optimization_queue") {
        const empty = { select: () => empty, eq: () => empty, limit: () => empty, maybeSingle: async () => ({ data: null, error: null }) };
        return empty;
      }
      if (table !== "agent_registrations") throw new Error(`Unexpected table ${table}`);
      let suppliedHash: unknown;
      return {
        select(columns: string) {
          expect(columns).toBe("id, agent_name, agent_type");
          return this;
        },
        eq(column: string, value: unknown) {
          expect(column).toBe("agent_key_hash");
          suppliedHash = value;
          return this;
        },
        async maybeSingle() {
          return { data: suppliedHash === hash(key) ? { id: pairedId, agent_name: "Synthetic", agent_type: "bridge" } : null, error: null };
        },
      };
    },
    async rpc(name: string, params: Record<string, unknown>) {
      expect(name).toBe("claim_tiff_jobs");
      claims.push(params);
      return { data: [], error: null };
    },
  };
  return {
    pairedId,
    claims,
    request: (body: Record<string, unknown>, agentKey: string | null = key) => {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (agentKey !== null) headers["x-agent-key"] = agentKey;
      return state.handler(
        new Request("http://localhost/functions/v1/agent-api", { method: "POST", headers, body: JSON.stringify({ action, ...body }) }),
      );
    },
  };
}

describe("actual agent router claim identity", () => {
  it.each([
    ["mismatched", { agent_id: "00000000-0000-4000-8000-000000000002" }],
    ["missing", {}],
    ["malformed", { agent_id: { untrusted: true } }],
  ])("uses authenticated registration for %s body identity", async (_label, body) => {
    const fixture = routerFixture();
    const response = await fixture.request(body);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, jobs: [] });
    expect(fixture.claims).toEqual([{ p_agent_id: fixture.pairedId, p_batch_size: 1 }]);
  });
  it.each([null, "invalid-synthetic-key"])("refuses unauthenticated claims without touching the queue (%s)", async (key) => {
    const fixture = routerFixture();
    const response = await fixture.request({ agent_id: fixture.pairedId }, key);
    expect(response.status).toBe(401);
    expect(fixture.claims).toEqual([]);
  });
});
