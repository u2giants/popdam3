import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { DbWriteResult } from "./sg-render-completion.ts";

// Runs the actual route through the real router against an in-memory Supabase query interface.
const state = vi.hoisted(() => ({ db: null as unknown, handler: null as unknown as (req: Request) => Promise<Response> }));
vi.mock("./http-server.ts", () => ({ serve: (handler: (req: Request) => Promise<Response>) => (state.handler = handler) }));
vi.mock("./service-client.ts", () => ({ serviceClient: () => state.db }));
vi.mock("./supabase-js.ts", () => ({ createClient: () => state.db }));
vi.mock("./sg-render-completion.ts", async (original) => {
  const real = await original<typeof import("./sg-render-completion.ts")>();
  return { ...real, writeWithRetry: (write: Parameters<typeof real.writeWithRetry>[0]) => real.writeWithRetry(write, { sleep: async () => {} }) };
});
const KEY = "synthetic-agent-key";
const agent = { id: "agent-1", agent_name: "Synthetic", agent_type: "windows-render" };
const keyHash = createHash("sha256").update(KEY).digest("hex");
beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => undefined } });
  await import("../agent-api/index.ts");
}, 60_000);
afterAll(() => {
  vi.unstubAllGlobals();
});
async function run(
  results: Array<DbWriteResult | Error>,
  body: Record<string, unknown> = {
    asset_id: "exact-asset",
    thumbnail_url: "https://example.invalid/original.jpg",
    thumbnail_error: null,
    relative_path: "must-not-write",
  },
) {
  const writes: unknown[] = [];
  state.db = {
    from: (table: string) => ({
      select: () => ({ eq: (_field: string, hash: string) => ({ maybeSingle: async () => ({ data: hash === keyHash ? agent : null, error: null }) }) }),
      update: (updates: unknown) => ({
        eq: async (field: string, id: string) => {
          writes.push({ table, updates, field, id });
          const result = results[Math.min(writes.length - 1, results.length - 1)];
          if (result instanceof Error) throw result;
          return result;
        },
      }),
    }),
  };
  const answer = await state.handler(
    new Request("http://localhost/functions/v1/agent-api", {
      method: "POST",
      headers: { "x-agent-key": KEY },
      body: JSON.stringify({ action: "update-asset", ...body }),
    }),
  );
  return { response: { status: answer.status, body: await answer.json() }, writes };
}
describe("agent update-asset real handler retry", () => {
  it("retries a statement timeout and saves only allowed fields on the exact asset", async () => {
    const { response, writes } = await run([{ error: { code: "57014", message: "canceling statement due to statement timeout" } }, { error: null }]);
    expect(response).toEqual({ status: 200, body: { ok: true, asset_id: "exact-asset" } });
    expect(writes).toEqual(
      Array(2).fill({
        table: "assets",
        updates: { thumbnail_url: "https://example.invalid/original.jpg", thumbnail_error: null },
        field: "id",
        id: "exact-asset",
      }),
    );
  });
  it("reports the actual timeout after the bounded five attempts", async () => {
    const { response, writes } = await run([{ error: { code: "57014", message: "statement timeout" } }]);
    expect(response).toEqual({ status: 500, body: { ok: false, error: "statement timeout" } });
    expect(writes).toHaveLength(5);
  });
  it("never retries a permanent constraint error", async () => {
    const { response, writes } = await run([{ error: { code: "23514", message: "constraint failure" } }]);
    expect(response).toEqual({ status: 500, body: { ok: false, error: "constraint failure" } });
    expect(writes).toHaveLength(1);
  });
  it("recovers a thrown connection failure", async () => {
    const { response, writes } = await run([new Error("connection reset"), { error: null }]);
    expect(response.status).toBe(200);
    expect(writes).toHaveLength(2);
  });
  it("still rejects requests without allowed fields before any write", async () => {
    const { response, writes } = await run([{ error: null }], { asset_id: "exact-asset", relative_path: "ignored" });
    expect(response).toEqual({ status: 400, body: { ok: false, error: "No valid fields to update" } });
    expect(writes).toEqual([]);
  });
});
