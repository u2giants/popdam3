import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  handler: null as null | ((req: Request) => Promise<Response>),
  env: {} as Record<string, string>,
  jwtVerify: vi.fn(),
  createClient: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("../_shared/http-server.ts", () => ({
  serve: (handler: (req: Request) => Promise<Response>) => {
    state.handler = handler;
  },
}));
vi.mock("../_shared/supabase-js.ts", () => ({ createClient: state.createClient }));
vi.mock("npm:jose@5.10.0", () => ({ createRemoteJWKSet: vi.fn(), jwtVerify: state.jwtVerify }));

const call = (body: unknown) => state.handler!(new Request("https://fixture.test/", { method: "POST", body: JSON.stringify(body) }));

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  state.env = { SUPABASE_URL: "https://fixture.test", SUPABASE_SERVICE_ROLE_KEY: "fixture", AUTHENTIK_LOGIN_ENABLED: "true" };
  vi.stubGlobal("Deno", { env: { get: (name: string) => state.env[name] } });
  vi.stubGlobal("fetch", state.fetch);
  await import("./index.ts");
});
afterEach(() => vi.unstubAllGlobals());

describe("authenticate-with-authentik", () => {
  it.each([undefined, "", "false", "TRUE", "1"])("disabled endpoint returns 403 and makes no admin call (setting: %s)", async (value) => {
    if (value === undefined) delete state.env.AUTHENTIK_LOGIN_ENABLED;
    else state.env.AUTHENTIK_LOGIN_ENABLED = value;
    const res = await call({ id_token: "token" });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("Authentik sign-in is turned off.");
    expect(state.jwtVerify).not.toHaveBeenCalled();
    expect(state.createClient).not.toHaveBeenCalled();
    expect(state.fetch).not.toHaveBeenCalled();
  });

  it("an enabled endpoint goes on to check the token", async () => {
    state.jwtVerify.mockRejectedValue(new Error("bad signature"));
    expect((await call({ id_token: "token" })).status).toBe(401);
    expect(state.createClient).not.toHaveBeenCalled();
  });
});
