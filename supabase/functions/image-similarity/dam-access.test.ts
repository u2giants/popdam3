import { beforeEach, describe, expect, it, vi } from "vitest";

// Runs the real handler; only the network edges are replaced.
const state = vi.hoisted(() => ({
  handler: undefined as unknown as (req: Request) => Promise<Response>,
  gate: (() => Promise.resolve({ userId: "u1" })) as () => Promise<{ userId: string } | Response>,
  job: null as Record<string, unknown> | null,
  rpcs: [] as Array<{ name: string; args: unknown }>,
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
vi.mock("../_shared/supabase-js.ts", () => ({
  createClient: () => ({ rpc: async () => ({ data: [], error: null }) }),
}));
vi.mock("../_shared/image-similarity-config.ts", async (original) => ({
  ...await original<Record<string, unknown>>(),
  IMAGE_SIM_POLL_INTERVAL_MS: 0,
  validateUploadPayload: () => ({ ok: true }),
}));
vi.mock("../_shared/service-client.ts", () => ({
  serviceClient: () => ({
    from: (table: string) => {
      state.tables.push(table);
      return { select: () => ({ in: async () => ({ data: [{ key: "IMAGE_SIM_ENABLED", value: true }], error: null }) }) };
    },
    rpc: async (name: string, args: unknown) => {
      state.rpcs.push({ name, args });
      if (name === "image_embed_status") return { data: { workers_fresh: true }, error: null };
      if (name === "image_embed_enqueue_query") return { data: "job-1", error: null };
      return { data: state.job, error: null };
    },
  }),
}));

await import("./index.ts");

const call = (body: unknown) =>
  state.handler(
    new Request("https://example.invalid/image-similarity", {
      method: "POST",
      headers: { Authorization: "Bearer user-token" },
      body: JSON.stringify(body),
    }),
  );
const done = (createdBy: string | null) => ({ status: "done", reason: null, dino: "[1]", siglip: "[1]", created_by: createdBy });

describe("image-similarity PopDAM access", () => {
  beforeEach(() => {
    vi.stubGlobal("Deno", { env: { get: (name: string) => name } });
    state.gate = async () => ({ userId: "u1" });
    state.job = null;
    state.rpcs = [];
    state.tables = [];
  });

  it.each([401, 403, 503])("returns the gate's %s before reading anything", async (status) => {
    state.gate = async () => Response.json({ ok: false }, { status });
    expect((await call({ action: "query-status", query_job_id: "job-1" })).status).toBe(status);
    expect((await call({ action: "search", image_base64: "AA==" })).status).toBe(status);
    expect(state.rpcs).toEqual([]);
    expect(state.tables).toEqual([]);
  });

  it("query-status returns the caller's own job", async () => {
    state.job = done("u1");
    const response = await call({ action: "query-status", query_job_id: "job-1" });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok", query_job_id: "job-1" });
  });

  it.each(["u2", null])("query-status hides another user's job (creator %s)", async (createdBy) => {
    const missing = await call({ action: "query-status", query_job_id: "job-1" });
    state.job = done(createdBy);
    const hidden = await call({ action: "query-status", query_job_id: "job-1" });
    expect(hidden.status).toBe(404);
    expect(await hidden.text()).toBe(await missing.text());
  });

  it("records who started a search", async () => {
    state.job = done("u1");
    expect((await call({ action: "search", image_base64: "AA==" })).status).toBe(200);
    expect(state.rpcs.find((r) => r.name === "image_embed_enqueue_query")?.args)
      .toEqual({ p_payload: "\\x00", p_created_by: "u1" });
  });
});
