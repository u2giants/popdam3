import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown, handler: null as unknown as (req: Request) => Promise<Response> }));
vi.mock("./http-server.ts", () => ({ serve: (handler: (req: Request) => Promise<Response>) => (state.handler = handler) }));
vi.mock("./service-client.ts", () => ({ serviceClient: () => state.db }));
vi.mock("./supabase-js.ts", () => ({ createClient: () => state.db }));
vi.mock("./agent-requests.ts", async (original) => ({ ...await original<Record<string, unknown>>(), heldBy: () => Promise.resolve(null) }));
beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => undefined } });
  await import("../agent-api/index.ts");
}, 60_000);
afterAll(() => {
  vi.unstubAllGlobals();
});

// Runs the actual agent router with the real agent-metadata and scan-history code.
// Only the database client and the lookup of the running scan request are replaced.
function routerFixture() {
  const agentId = "00000000-0000-4000-8000-000000000001";
  const key = "synthetic-agent-key";
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  const writes: string[] = [];
  const rpcCalls: Array<{ name: string; params: Record<string, unknown> }> = [];

  // Every query answers "no rows" except the agent lookup that authenticates the key.
  const table = (name: string) => {
    let keyHash: unknown;
    const query: any = {
      select: () => query,
      eq: (column: string, value: unknown) => {
        if (column === "agent_key_hash") keyHash = value;
        return query;
      },
      maybeSingle: () => query,
      upsert: () => (writes.push(`${name}.upsert`), query),
      update: () => (writes.push(`${name}.update`), query),
      insert: () => (writes.push(`${name}.insert`), query),
      then: (resolve: (value: unknown) => unknown) => {
        const agent = name === "agent_registrations" && keyHash === hash(key) ? { id: agentId, agent_name: "Synthetic", agent_type: "windows-render" } : null;
        return Promise.resolve({ data: agent, error: null }).then(resolve);
      },
    };
    return query;
  };
  state.db = {
    from: table,
    async rpc(name: string, params: Record<string, unknown>) {
      rpcCalls.push({ name, params: JSON.parse(JSON.stringify(params)) });
      return { data: {}, error: null };
    },
  };
  return {
    agentId,
    writes,
    rpcCalls,
    request: (body: Record<string, unknown>) =>
      state.handler(
        new Request("http://localhost/functions/v1/agent-api", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-agent-key": key },
          body: JSON.stringify(body),
        }),
      ),
  };
}

const applyMetadata = (agentId: string, set: Record<string, unknown>) => ({
  name: "agent_registrations_apply_metadata",
  params: { p_agent_id: agentId, p_set: set, p_unset: [], p_heartbeat_at: null },
});

describe("agent router changes only the keys each route owns", () => {
  it("a terminal scan-progress clears only the two stop flags", async () => {
    const fixture = routerFixture();
    const response = await fixture.request({
      action: "scan-progress",
      session_id: "session-1",
      status: "completed",
      counters: { files_checked: 3 },
    });
    expect(response.status).toBe(200);
    expect(fixture.rpcCalls).toEqual([applyMetadata(fixture.agentId, { scan_abort: false, force_stop: false })]);
    expect(fixture.writes.filter((write) => write.startsWith("agent_registrations"))).toEqual([]);
  });
});
