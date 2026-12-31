import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Runs the real sign-in library with really signed tokens; only the network is replaced,
// so the tests see the errors the library makes from each kind of answer.
vi.mock("./supabase-js.ts", () => import("@supabase/supabase-js"));
vi.mock("./service-client.ts", () => ({
  serviceClient: () => {
    throw new Error("not used here");
  },
}));

import { authenticateUser } from "./admin-auth.ts";

const URL_BASE = "https://example.invalid";
const SERVICE_KEY = "service-key-for-tests";
const OPTS = { parseMode: "strict", allowServiceRole: true, allowClaimsFallback: true } as const;
const CURVE = { name: "ECDSA", namedCurve: "P-256" };

let keys: CryptoKeyPair;
let publicKeys: { keys: JsonWebKey[] };
let userAnswer: () => Response | Promise<Response>;
let calls: string[];

const newKeys = () => crypto.subtle.generateKey(CURVE, true, ["sign", "verify"]) as Promise<CryptoKeyPair>;
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

async function token(expiresInSeconds = 600, signer = keys.privateKey) {
  const head = encode({ alg: "ES256", typ: "JWT", kid: "k1" });
  const body = encode({ sub: "u1", exp: Math.floor(Date.now() / 1000) + expiresInSeconds });
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signer, Buffer.from(`${head}.${body}`));
  return `${head}.${body}.${Buffer.from(signature).toString("base64url")}`;
}

const json = (status: number, body: unknown) => () => Response.json(body, { status });
const page = (status: number) => () => new Response("<!DOCTYPE html><title>error</title>", { status });

const signIn = (authorization: string | null, opts: Parameters<typeof authenticateUser>[1] = OPTS) =>
  authenticateUser(new Request(URL_BASE, { headers: authorization === null ? {} : { Authorization: authorization } }), opts);

const ACCEPTED = { ok: true, userId: "u1", via: "jwt" };
const REJECTED = { ok: false, status: 401, reason: "invalid_token" };

describe("authenticateUser", () => {
  beforeAll(async () => {
    keys = await newKeys();
    const jwk = await crypto.subtle.exportKey("jwk", keys.publicKey);
    publicKeys = { keys: [{ ...jwk, kid: "k1", alg: "ES256" } as JsonWebKey] };
  });

  beforeEach(() => {
    calls = [];
    userAnswer = json(200, { id: "u1" });
    const env: Record<string, string> = {
      SUPABASE_URL: URL_BASE,
      SUPABASE_ANON_KEY: "anon-key-for-tests",
      SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
    };
    vi.stubGlobal("Deno", { env: { get: (name: string) => env[name] } });
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      calls.push(path);
      if (path === "/auth/v1/user") return await userAnswer();
      if (path === "/auth/v1/.well-known/jwks.json") return Response.json(publicKeys);
      throw new Error(`unexpected request to ${path}`);
    });
    for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("accepts a valid token without the fallback", async () => {
    await expect(signIn(`Bearer ${await token()}`)).resolves.toEqual(ACCEPTED);
    expect(calls).toEqual(["/auth/v1/user"]);
  });

  it("rejects a missing header and an empty token without asking the service", async () => {
    await expect(signIn(null)).resolves.toEqual({ ok: false, status: 401, reason: "missing_header" });
    await expect(signIn("Bearer ")).resolves.toMatchObject({ ok: false, status: 401 });
    expect(calls).toEqual([]);
  });

  it("accepts the service key only where the caller allows it", async () => {
    await expect(signIn(`Bearer ${SERVICE_KEY}`)).resolves.toEqual({ ok: true, userId: "system", via: "service_role" });
    expect(calls).toEqual([]);
    userAnswer = json(403, { code: "bad_jwt", message: "invalid JWT" });
    await expect(signIn(`Bearer ${SERVICE_KEY}`, { parseMode: "strict" })).resolves.toEqual(REJECTED);
  });

  it.each([401, 403])("does not fall back when the user is rejected (%i)", async (status) => {
    userAnswer = json(status, { code: "bad_jwt", message: "invalid JWT" });
    await expect(signIn(`Bearer ${await token()}`)).resolves.toEqual(REJECTED);
    expect(calls).toEqual(["/auth/v1/user"]);
  });

  it.each(["session_not_found", "user_not_found", "user_banned"])("does not fall back for a missing session (%s)", async (code) => {
    userAnswer = json(403, { code, message: "refused" });
    await expect(signIn(`Bearer ${await token()}`)).resolves.toEqual(REJECTED);
    // The older answer format of the sign-in service.
    userAnswer = json(403, { code: 403, error_code: code, msg: "refused" });
    await expect(signIn(`Bearer ${await token()}`)).resolves.toEqual(REJECTED);
  });

  it("rejects an unknown auth error", async () => {
    userAnswer = page(403);
    await expect(signIn(`Bearer ${await token()}`)).resolves.toEqual(REJECTED);
    userAnswer = json(200, {}); // no error, but no user either
    await expect(signIn(`Bearer ${await token()}`)).resolves.toEqual(REJECTED);
  });

  it.each([
    ["500", json(500, { code: "unexpected_failure", message: "failure" })],
    ["503", json(503, { message: "unavailable" })],
    ["429", json(429, { code: "over_request_rate_limit", message: "slow down" })],
    // Seen in production on December 26, 2026: a web page, which the library reports without a status.
    ["521 as a web page", page(521)],
    ["522 as a web page", page(522)],
  ])("falls back when the auth service is unavailable (%s)", async (_name, answer) => {
    userAnswer = answer;
    await expect(signIn(`Bearer ${await token()}`)).resolves.toEqual(ACCEPTED);
  });

  it("falls back on a network error", async () => {
    userAnswer = () => Promise.reject(new TypeError("fetch failed"));
    await expect(signIn(`Bearer ${await token()}`)).resolves.toEqual(ACCEPTED);
  });

  it("an expired token fails even in fallback", async () => {
    userAnswer = json(503, { message: "unavailable" });
    await expect(signIn(`Bearer ${await token(-60)}`)).resolves.toEqual(REJECTED);
  });

  it("a token signed by someone else fails even in fallback", async () => {
    userAnswer = json(503, { message: "unavailable" });
    const other = await newKeys();
    await expect(signIn(`Bearer ${await token(600, other.privateKey)}`)).resolves.toEqual(REJECTED);
  });

  it("never falls back where the caller did not ask for it", async () => {
    userAnswer = json(503, { message: "unavailable" });
    await expect(signIn(`Bearer ${await token()}`, { parseMode: "strict" })).resolves.toEqual(REJECTED);
  });

  it("does not log the token", async () => {
    const secret = await token();
    for (const answer of [json(403, { code: "bad_jwt" }), json(503, {}), page(522)]) {
      userAnswer = answer;
      await signIn(`Bearer ${secret}`);
    }
    const logged = [console.log, console.warn, console.error].flatMap((fn) => vi.mocked(fn).mock.calls.flat().map(String));
    expect(logged.length).toBeGreaterThan(0);
    expect(logged.join("\n")).not.toContain(secret);
  });
});
