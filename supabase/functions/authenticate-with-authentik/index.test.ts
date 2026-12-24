import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type User = { id: string; email: string; app_metadata: Record<string, unknown> };

const state = vi.hoisted(() => ({
  handler: null as null | ((req: Request) => Promise<Response>),
  env: {} as Record<string, string>,
  users: [] as unknown[],
  jwtVerify: vi.fn(),
  createClient: vi.fn(),
  listUsers: vi.fn(),
  createUser: vi.fn(),
  generateLink: vi.fn(),
}));

vi.mock("../_shared/http-server.ts", () => ({
  serve: (handler: (req: Request) => Promise<Response>) => {
    state.handler = handler;
  },
}));
vi.mock("../_shared/supabase-js.ts", () => ({ createClient: state.createClient }));
vi.mock("npm:jose@5.10.0", () => ({ createRemoteJWKSet: vi.fn(), jwtVerify: state.jwtVerify }));

const NONCE = "raw-nonce";
const NONCE_HASH = createHash("sha256").update(NONCE).digest("base64url");
const claims = (over: Record<string, unknown> = {}) => ({
  sub: "subject-1",
  email: "person@example.test",
  email_verified: true,
  name: "Fixture Person",
  nonce: NONCE_HASH,
  ...over,
});
const user = (over: Partial<User> = {}): User => ({ id: "u1", email: "person@example.test", app_metadata: { authentik_sub: "subject-1" }, ...over });
const call = (body: unknown = { id_token: "token", nonce: NONCE }) =>
  state.handler!(new Request("https://fixture.test/", { method: "POST", body: JSON.stringify(body) }));
const signIn = (over: Record<string, unknown> = {}) => {
  state.jwtVerify.mockResolvedValue({ payload: claims(over) });
  return call();
};
const expectNoToken = async (res: Response, status: number) => {
  expect(res.status).toBe(status);
  expect(await res.json()).not.toHaveProperty("token_hash");
  expect(state.generateLink).not.toHaveBeenCalled();
};

beforeEach(async () => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.users = [];
  state.env = { SUPABASE_URL: "https://fixture.test", SUPABASE_SERVICE_ROLE_KEY: "fixture", AUTHENTIK_LOGIN_ENABLED: "true" };
  state.createClient.mockReturnValue({
    auth: { admin: { listUsers: state.listUsers, createUser: state.createUser, generateLink: state.generateLink } },
  });
  state.listUsers.mockImplementation(({ page, perPage }: { page: number; perPage: number }) =>
    Promise.resolve({ data: { users: state.users.slice((page - 1) * perPage, page * perPage) }, error: null })
  );
  // Like the real service, a link is made for whichever account holds the address.
  state.generateLink.mockImplementation(({ email }: { email: string }) => {
    const match = (state.users as User[]).find((u) => u.email.trim().toLowerCase() === email);
    return Promise.resolve({ data: { properties: { hashed_token: "hash" }, user: { id: match?.id ?? "created" } }, error: null });
  });
  state.createUser.mockResolvedValue({ data: { user: { id: "created" } }, error: null });
  vi.stubGlobal("Deno", { env: { get: (name: string) => state.env[name] } });
  await import("./index.ts");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("authenticate-with-authentik", () => {
  it.each([undefined, "", "false", "TRUE", "1"])("disabled endpoint returns 403 and makes no admin call (setting: %s)", async (value) => {
    if (value === undefined) delete state.env.AUTHENTIK_LOGIN_ENABLED;
    else state.env.AUTHENTIK_LOGIN_ENABLED = value;
    const res = await call();
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("Authentik sign-in is turned off.");
    expect(state.jwtVerify).not.toHaveBeenCalled();
    expect(state.createClient).not.toHaveBeenCalled();
  });

  it("signs in the account linked to the subject", async () => {
    state.users = [user({ id: "other", email: "other@example.test", app_metadata: {} }), user()];
    const res = await signIn();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ token_hash: "hash" });
    expect(state.createUser).not.toHaveBeenCalled();
  });

  it("rejects an invalid token", async () => {
    state.jwtVerify.mockRejectedValue(new Error("signature verification failed"));
    await expectNoToken(await call(), 401);
    expect(state.createClient).not.toHaveBeenCalled();
    expect(state.jwtVerify.mock.calls[0][2]).toEqual({
      issuer: "https://auth.designflow.app/application/o/popdam/",
      audience: expect.any(String),
    });
  });

  it.each([undefined, "", "wrong", 5, NONCE_HASH])("rejects a missing or wrong nonce (%s)", async (nonce) => {
    state.users = [user()];
    state.jwtVerify.mockResolvedValue({ payload: claims() });
    await expectNoToken(await call({ id_token: "token", nonce }), 401);
    expect(state.createClient).not.toHaveBeenCalled();
  });

  it("rejects a token that carries no nonce", async () => {
    await expectNoToken(await signIn({ nonce: undefined }), 401);
  });

  it.each([undefined, false, "true", 1])("rejects an unverified email (%s)", async (email_verified) => {
    state.users = [user()];
    await expectNoToken(await signIn({ email_verified }), 403);
    expect(state.createClient).not.toHaveBeenCalled();
  });

  it("does not use upn as an email", async () => {
    state.users = [user()];
    await expectNoToken(await signIn({ email: undefined, upn: "person@example.test" }), 400);
    expect(state.createClient).not.toHaveBeenCalled();
  });

  it("requires a subject", async () => {
    state.users = [user({ app_metadata: {} })];
    await expectNoToken(await signIn({ sub: undefined }), 403);
  });

  it("refuses an unlinked existing account", async () => {
    state.users = [user({ app_metadata: { provider: "azure" } })];
    await expectNoToken(await signIn(), 403);
    expect(state.createUser).not.toHaveBeenCalled();
  });

  it("refuses an unlinked administrator", async () => {
    state.users = [user({ app_metadata: { provider: "email", role: "admin" } })];
    await expectNoToken(await signIn(), 403);
  });

  it("refuses a different subject", async () => {
    state.users = [user()];
    await expectNoToken(await signIn({ sub: "subject-2" }), 403);
    expect(state.createUser).not.toHaveBeenCalled();
  });

  it.each(["renamed@example.test", "second@example.test"])("refuses a linked subject that arrives with another email (%s)", async (email) => {
    state.users = [user(), user({ id: "u2", email: "second@example.test", app_metadata: {} })];
    await expectNoToken(await signIn({ email }), 403);
    expect(state.createUser).not.toHaveBeenCalled();
  });

  it("normalizes email before comparing", async () => {
    state.users = [user({ email: "Person@Example.test" })];
    expect((await signIn({ email: "  PERSON@example.TEST " })).status).toBe(200);
    expect(state.generateLink).toHaveBeenCalledWith({ type: "magiclink", email: "person@example.test" });
    expect(state.createUser).not.toHaveBeenCalled();
  });

  it("ignores a lookup result with another email", async () => {
    state.users = [user({ id: "other", email: "other@example.test", app_metadata: {} })];
    expect((await signIn()).status).toBe(200);
    expect(state.createUser).toHaveBeenCalledOnce();
  });

  it("finds an account beyond the first page", async () => {
    const others = Array.from({ length: 1000 }, (_, i) => user({ id: `x${i}`, email: `x${i}@example.test`, app_metadata: {} }));
    state.users = [...others, user({ app_metadata: {} })];
    await expectNoToken(await signIn(), 403);
    expect(state.listUsers).toHaveBeenCalledTimes(2);
  });

  it("creates a new account linked to the subject, leaving the invitation check on", async () => {
    expect((await signIn()).status).toBe(200);
    const created = state.createUser.mock.calls[0][0];
    // The sign-up trigger skips the invitation check when provider is "authentik".
    expect(created.app_metadata).toEqual({ authentik_sub: "subject-1" });
    expect(created.email).toBe("person@example.test");
  });

  it("refuses a new person without an invitation", async () => {
    state.createUser.mockResolvedValue({ data: { user: null }, error: { message: "Database error creating new user" } });
    await expectNoToken(await signIn(), 403);
  });

  it("stops when the account lookup fails", async () => {
    state.listUsers.mockResolvedValue({ data: { users: [] }, error: { message: "down" } });
    await expectNoToken(await signIn(), 500);
    expect(state.createUser).not.toHaveBeenCalled();
  });

  it("returns no token when the link is for a different account", async () => {
    state.users = [user()];
    state.generateLink.mockResolvedValue({ data: { properties: { hashed_token: "hash" }, user: { id: "someone-else" } }, error: null });
    const res = await signIn();
    expect(res.status).toBe(403);
    expect(await res.json()).not.toHaveProperty("token_hash");
  });

  it("gives every refusal the same text", async () => {
    state.users = [user({ app_metadata: {} })];
    const unlinked = await (await signIn()).json();
    state.users = [];
    state.createUser.mockResolvedValue({ data: { user: null }, error: { message: "no invitation" } });
    expect(await (await signIn()).json()).toEqual(unlinked);
  });
});
