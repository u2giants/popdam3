import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  user: {} as Record<string, unknown>,
  access: (() => Promise.resolve({ data: true, error: null })) as () => Promise<unknown>,
  clients: [] as Array<{ key: string; authorization?: string }>,
  rpcs: [] as string[],
}));

vi.mock("./admin-auth.ts", () => ({ authenticateUser: () => Promise.resolve(state.user) }));
vi.mock("./http.ts", () => ({
  err: (error: string, status = 400) => Response.json({ ok: false, error }, { status }),
}));
vi.mock("./supabase-js.ts", () => ({
  createClient: (_url: string, key: string, opts?: { global?: { headers?: { Authorization?: string } } }) => {
    state.clients.push({ key, authorization: opts?.global?.headers?.Authorization });
    return { rpc: (name: string) => (state.rpcs.push(name), { abortSignal: () => state.access() }) };
  },
}));

import { damAccessRefusal, requireDamCaller } from "./dam-gate.ts";

const request = (authorization: string | null = "Bearer user-token") =>
  new Request("https://example.invalid/", { headers: authorization ? { Authorization: authorization } : {} });

async function refused(result: unknown, status: number) {
  expect(result).toBeInstanceOf(Response);
  const response = result as Response;
  expect(response.status).toBe(status);
  expect((await response.json()).ok).toBe(false);
}

describe("dam gate", () => {
  beforeEach(() => {
    vi.stubGlobal("Deno", { env: { get: (name: string) => name } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    state.user = { ok: true, userId: "u1", via: "jwt" };
    state.access = () => Promise.resolve({ data: true, error: null });
    state.clients = [];
    state.rpcs = [];
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // Administrators pass inside require_dam_access itself, so they take this same path.
  it("dam gate allows an administrator or a user with access, asking with their own token", async () => {
    await expect(requireDamCaller(request())).resolves.toEqual({ userId: "u1" });
    expect(state.rpcs).toEqual(["require_dam_access"]);
    expect(state.clients).toEqual([{ key: "SUPABASE_ANON_KEY", authorization: "Bearer user-token" }]);
  });

  it.each([null, "Bearer ", "Basic abc"])("dam gate rejects a missing token (%s)", async (header) => {
    state.user = { ok: false, status: 401, reason: "missing_header" };
    await refused(await requireDamCaller(request(header)), 401);
    await refused(await damAccessRefusal(request(header)), 401);
    expect(state.rpcs).toEqual([]);
  });

  it("dam gate refuses a style-guide-only user", async () => {
    state.access = () => Promise.resolve({ data: null, error: { code: "42501", message: "DAM access is required" } });
    const response = await requireDamCaller(request()) as Response;
    expect(await response.clone().text()).toContain("Sign in with your company account, or ask an administrator");
    await refused(response, 403);
  });

  it("refuses when the check does not answer yes", async () => {
    state.access = () => Promise.resolve({ data: false, error: null });
    await refused(await requireDamCaller(request()), 403);
  });

  it("answers 401 when the database finds the token expired", async () => {
    state.access = () => Promise.resolve({ data: null, error: { code: "PGRST301" } });
    await refused(await requireDamCaller(request()), 401);
  });

  it.each([
    ["a database error", () => Promise.resolve({ data: null, error: { code: "57014" } })],
    ["a timeout", () => Promise.reject(new DOMException("timed out", "TimeoutError"))],
  ])("dam gate fails closed on %s", async (_name, access) => {
    state.access = access;
    await refused(await requireDamCaller(request()), 503);
  });
});
