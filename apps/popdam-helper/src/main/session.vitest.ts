import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let stored: { accessToken: string; refreshToken: string } | null = null;
let storeSessionError: Error | null = null;
let clearSessionError: Error | null = null;

const logWarn = vi.fn();
vi.mock("./logger", () => ({ log: { info: vi.fn(), warn: logWarn, error: vi.fn(), debug: vi.fn() } }));
vi.mock("./config", () => ({
  getConfig: () => ({ supabaseUrl: "https://sb.example", supabaseAnonKey: "anon", damUrl: "https://dam.example" }),
}));
vi.mock("electron", () => ({ app: { getPath: () => "/tmp" }, safeStorage: {} }));
vi.mock("./credentials", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./credentials")>()),
  loadSession: () => stored,
  storeSession: (accessToken: string, refreshToken: string) => {
    if (storeSessionError) throw storeSessionError;
    stored = { accessToken, refreshToken };
  },
  clearSession: () => {
    if (clearSessionError) throw clearSessionError;
    stored = null;
  },
}));

function jwt(expSecondsFromNow: number): string {
  const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + expSecondsFromNow })).toString("base64url");
  return `h.${payload}.s`;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const fetchMock = vi.fn();
beforeEach(() => {
  vi.resetModules();
  fetchMock.mockReset();
  logWarn.mockReset();
  storeSessionError = null;
  clearSessionError = null;
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("session refresh (#1396)", () => {
  it("uses a fresh token without refreshing", async () => {
    stored = { accessToken: jwt(3600), refreshToken: "r1" };
    const { getValidAccessToken } = await import("./session");
    expect(await getValidAccessToken()).toBe(stored.accessToken);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refreshes an expiring token and stores the new pair", async () => {
    stored = { accessToken: jwt(30), refreshToken: "r1" };
    const next = jwt(3600);
    fetchMock.mockResolvedValueOnce(json(200, { access_token: next, refresh_token: "r2" }));
    const { getValidAccessToken } = await import("./session");
    expect(await getValidAccessToken()).toBe(next);
    expect(stored).toEqual({ accessToken: next, refreshToken: "r2" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://sb.example/auth/v1/token?grant_type=refresh_token");
    expect(JSON.parse(init.body)).toEqual({ refresh_token: "r1" });
  });

  it("shares one refresh between concurrent callers", async () => {
    stored = { accessToken: jwt(-10), refreshToken: "r1" };
    fetchMock.mockResolvedValueOnce(json(200, { access_token: jwt(3600), refresh_token: "r2" }));
    const { refreshSession, refreshSessionWithStatus } = await import("./session");
    const [token, result] = await Promise.all([refreshSession(), refreshSessionWithStatus()]);
    expect(result).toEqual({ status: "refreshed", accessToken: token });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("signs out when the refresh token is rejected", async () => {
    stored = { accessToken: jwt(-10), refreshToken: "bad" };
    fetchMock.mockResolvedValueOnce(json(400, { error: "invalid_grant" }));
    const { refreshSession } = await import("./session");
    expect(await refreshSession()).toBeNull();
    expect(stored).toBeNull();
  });

  it("keeps the session on a network failure", async () => {
    stored = { accessToken: jwt(-10), refreshToken: "r1" };
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    const { refreshSession } = await import("./session");
    expect(await refreshSession()).toBeNull();
    expect(stored).not.toBeNull();
  });
});

it("retries the identical preparation once when its reply times out", async () => {
  stored = { accessToken: jwt(3600), refreshToken: "r1" };
  const { NO_ANSWER_MESSAGE } = await import("./http");
  const { prepareCheckin } = await import("./damClient");
  const params = { checkout_id: "co-1", snapshot_hash: "hash", snapshot_size: 9 };
  const reply = { ok: true, checkout_id: "co-1", upload_instructions: { filename: "a.ai" } };
  fetchMock.mockRejectedValueOnce(new Error(NO_ANSWER_MESSAGE)).mockResolvedValueOnce(json(200, reply));
  expect(await prepareCheckin(params)).toEqual(reply);
  expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([params, params]);
});

describe("damClient 401 retry (#1396)", () => {
  it("refreshes once and retries the call after a 401", async () => {
    stored = { accessToken: jwt(3600), refreshToken: "r1" };
    const next = jwt(3600);
    fetchMock
      .mockResolvedValueOnce(json(401, { error: "expired" }))
      .mockResolvedValueOnce(json(200, { access_token: next, refresh_token: "r2" }))
      .mockResolvedValueOnce(json(200, { ok: true }));
    const { heartbeat } = await import("./damClient");
    expect(await heartbeat({ device_id: "d" })).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe(`Bearer ${next}`);
  });

  it("does not loop when the refresh fails", async () => {
    stored = { accessToken: jwt(3600), refreshToken: "bad" };
    fetchMock
      .mockResolvedValueOnce(json(401, { error: "expired" }))
      .mockResolvedValueOnce(json(400, { error: "invalid_grant" }));
    const { fetchConfig } = await import("./damClient");
    await expect(fetchConfig()).rejects.toThrow("401");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(stored).toBeNull();
  });
});

describe("session refresh hardening (#1412)", () => {
  it("clears session on HTTP 401", async () => {
    stored = { accessToken: jwt(-10), refreshToken: "r1" };
    fetchMock.mockResolvedValueOnce(json(401, { message: "Unauthorized" }));
    const { refreshSession } = await import("./session");
    expect(await refreshSession()).toBeNull();
    expect(stored).toBeNull();
  });

  it.each([
    { error_code: "refresh_token_not_found", msg: "Invalid Refresh Token: Refresh Token Not Found" },
    { error_code: "refresh_token_already_used", msg: "Invalid Refresh Token: Already Used" },
    { msg: "Invalid Refresh Token: expired" },
  ])("clears session on HTTP 400 refresh-token rejection %j", async (body) => {
    stored = { accessToken: jwt(-10), refreshToken: "r1" };
    fetchMock.mockResolvedValueOnce(json(400, body));
    const { refreshSession } = await import("./session");
    expect(await refreshSession()).toBeNull();
    expect(stored).toBeNull();
  });

  it.each([403, 404, 408, 409, 422, 429, 500, 503])(
    "keeps stored session on HTTP %i so transient/config errors do not force re-login",
    async (status) => {
      stored = { accessToken: jwt(-10), refreshToken: "r1" };
      fetchMock.mockResolvedValueOnce(json(status, { error: "not_token_revocation" }));
      const { refreshSession } = await import("./session");
      expect(await refreshSession()).toBeNull();
      expect(stored).toEqual({ accessToken: expect.any(String), refreshToken: "r1" });
    },
  );

  it.each([
    { error: "invalid_request", error_description: "missing parameter" },
    {},
    null,
  ])("keeps stored session on non-revocation HTTP 400 body %j", async (body) => {
    stored = { accessToken: jwt(-10), refreshToken: "r1" };
    fetchMock.mockResolvedValueOnce(json(400, body));
    const { refreshSession } = await import("./session");
    expect(await refreshSession()).toBeNull();
    expect(stored).not.toBeNull();
  });

  it("reports sign-out when clearing a rejected session fails", async () => {
    const { CredentialStoreError } = await import("./credentials");
    clearSessionError = new CredentialStoreError("disk full");
    stored = { accessToken: jwt(-10), refreshToken: "bad" };
    fetchMock.mockResolvedValueOnce(json(400, { error: "invalid_grant" }));
    const { refreshSessionWithStatus, getValidAccessToken } = await import("./session");
    await expect(refreshSessionWithStatus()).resolves.toEqual({ status: "signed-out" });
    expect(logWarn).toHaveBeenCalledWith(
      "Could not clear rejected session from credential store:",
      "disk full",
    );

    fetchMock.mockResolvedValueOnce(json(401, { error: "expired" }));
    await expect(getValidAccessToken()).resolves.toBeNull();
  });

  it("catches CredentialStoreError from storeSession and returns null without rejecting", async () => {
    const { CredentialStoreError } = await import("./credentials");
    storeSessionError = new CredentialStoreError("keychain locked");
    const aboutToExpire = jwt(30);
    stored = { accessToken: aboutToExpire, refreshToken: "r1" };
    const next = jwt(3600);
    fetchMock
      .mockResolvedValueOnce(json(200, { access_token: next, refresh_token: "r2" }))
      .mockResolvedValueOnce(json(200, { access_token: next, refresh_token: "r2" }));
    const { refreshSession, getValidAccessToken } = await import("./session");
    await expect(refreshSession()).resolves.toBeNull();
    expect(logWarn).toHaveBeenCalledWith(
      "Could not save refreshed session to credential store:",
      "keychain locked",
    );
    // Token still has ~30s left so getValidAccessToken falls back cleanly without rejecting
    await expect(getValidAccessToken()).resolves.toBe(aboutToExpire);
  });

  it("recognizes a credential-store error by name", async () => {
    stored = { accessToken: jwt(-10), refreshToken: "r1" };
    storeSessionError = new Error("read-only store");
    storeSessionError.name = "CredentialStoreError";
    fetchMock.mockResolvedValueOnce(json(200, { access_token: jwt(3600), refresh_token: "r2" }));

    const { refreshSessionWithStatus } = await import("./session");
    await expect(refreshSessionWithStatus()).resolves.toEqual({ status: "unavailable" });
  });

  it("propagates unexpected errors from clearSession", async () => {
    stored = { accessToken: jwt(-10), refreshToken: "bad" };
    clearSessionError = new Error("unexpected clear failure");
    fetchMock.mockResolvedValueOnce(json(401, {}));

    const { refreshSessionWithStatus } = await import("./session");
    await expect(refreshSessionWithStatus()).rejects.toBe(clearSessionError);
  });

  it("damClient 401 retry does not reject with CredentialStoreError when storeSession fails", async () => {
    const { CredentialStoreError } = await import("./credentials");
    storeSessionError = new CredentialStoreError("read-only store");
    stored = { accessToken: jwt(3600), refreshToken: "r1" };
    fetchMock
      .mockResolvedValueOnce(json(401, { error: "expired" }))
      .mockResolvedValueOnce(json(200, { access_token: jwt(3600), refresh_token: "r2" }));
    const { fetchConfig } = await import("./damClient");
    await expect(fetchConfig()).rejects.toThrow("401");
  });
});
