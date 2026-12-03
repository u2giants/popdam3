import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let storedSession: { accessToken: string; refreshToken: string } | null = null;
const fetchMock = vi.fn();
const storeSession = vi.fn();
const handlers = new Map<string, (...args: unknown[]) => unknown>();

vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, listener: (...args: unknown[]) => unknown) => {
      handlers.set(channel, listener);
    },
  },
  dialog: { showOpenDialog: vi.fn() },
  app: { isPackaged: false, getPath: () => "/tmp" },
  safeStorage: {},
  shell: { openExternal: vi.fn(), openPath: vi.fn() },
}));
vi.mock("./logger", () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock("./config", () => ({
  getConfig: () => ({ supabaseUrl: "https://sb.example", supabaseAnonKey: "anon" }),
  saveConfig: vi.fn(),
}));
vi.mock("./credentials", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./credentials")>()),
  loadSession: () => storedSession,
  storeSession,
  clearSession: () => { storedSession = null; },
}));
vi.mock("./checkoutManager", () => ({
  getActiveCheckouts: vi.fn(),
  checkin: vi.fn(),
  discard: vi.fn(),
  revealFile: vi.fn(),
  openFile: vi.fn(),
  resetUploadingCheckouts: vi.fn(),
  retryFailedUploads: vi.fn(),
}));
vi.mock("./uploadQueue", () => ({ getPendingJobs: vi.fn(), getQueueError: vi.fn(), repairQueue: vi.fn() }));
vi.mock("./damClient", () => ({ fetchConfig: vi.fn(), discoverSupabaseConfig: vi.fn() }));
vi.mock("./rootValidator", () => ({ validateRoot: vi.fn() }));
vi.mock("./seafileAdapter", () => ({ getSeafileHealthAsync: vi.fn(), testSeafileMapping: vi.fn() }));
vi.mock("./oauth", () => ({ startMicrosoftOAuth: vi.fn() }));
vi.mock("./editorToken", () => ({ stagePhotoshopPlugin: vi.fn() }));

function makeJwt(payload: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `h.${encoded}.s`;
}

let getAuthState: () => unknown;

beforeEach(async () => {
  vi.resetModules();
  handlers.clear();
  storedSession = null;
  fetchMock.mockReset();
  storeSession.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  const { registerIpcHandlers } = await import("./ipc");
  registerIpcHandlers();
  getAuthState = handlers.get("get-auth-state")!;
});

afterEach(() => vi.unstubAllGlobals());

describe("get-auth-state IPC handler (#1412)", () => {
  it("returns logged-out state when no session is stored", async () => {
    expect(await getAuthState()).toEqual({
      ok: true,
      data: { loggedIn: false, userId: null, email: null, accessToken: null },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("decodes userId and email from a valid non-expired token without refreshing", async () => {
    const token = makeJwt({
      sub: "user-1",
      email: "user@example.com",
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    storedSession = { accessToken: token, refreshToken: "r1" };
    expect(await getAuthState()).toEqual({
      ok: true,
      data: {
        loggedIn: true,
        userId: "user-1",
        email: "user@example.com",
        accessToken: token,
      },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("re-decodes userId and email from the refreshed JWT when the stored token is expired", async () => {
    const expiredToken = makeJwt({
      sub: "old-user",
      email: "old@example.com",
      exp: Math.floor(Date.now() / 1000) - 60,
    });
    const freshToken = makeJwt({
      sub: "new-user",
      email: "new@example.com",
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    storedSession = { accessToken: expiredToken, refreshToken: "r1" };
    fetchMock.mockResolvedValueOnce(Response.json({ access_token: freshToken, refresh_token: "r2" }));

    expect(await getAuthState()).toEqual({
      ok: true,
      data: {
        loggedIn: true,
        userId: "new-user",
        email: "new@example.com",
        accessToken: freshToken,
      },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not keep stale userId or email if the refreshed JWT omits them", async () => {
    const expiredToken = makeJwt({
      sub: "old-user",
      email: "old@example.com",
      exp: Math.floor(Date.now() / 1000) - 60,
    });
    const freshToken = makeJwt({
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    storedSession = { accessToken: expiredToken, refreshToken: "r1" };
    fetchMock.mockResolvedValueOnce(Response.json({ access_token: freshToken, refresh_token: "r2" }));

    expect(await getAuthState()).toEqual({
      ok: true,
      data: {
        loggedIn: true,
        userId: null,
        email: null,
        accessToken: freshToken,
      },
    });
  });

  it("returns logged-out state when the refresh token is rejected", async () => {
    const expiredToken = makeJwt({
      sub: "old-user",
      email: "old@example.com",
      exp: Math.floor(Date.now() / 1000) - 60,
    });
    storedSession = { accessToken: expiredToken, refreshToken: "bad" };
    fetchMock.mockResolvedValueOnce(Response.json({ error: "invalid_grant" }, { status: 400 }));

    expect(await getAuthState()).toEqual({
      ok: true,
      data: { loggedIn: false, userId: null, email: null, accessToken: null },
    });
    expect(storedSession).toBeNull();
  });

  it("keeps the stored identity during a temporary refresh failure", async () => {
    storedSession = {
      accessToken: makeJwt({ sub: "user-1", email: "user@example.com", exp: 1 }),
      refreshToken: "r1",
    };
    fetchMock.mockResolvedValueOnce(Response.json({}, { status: 503 }));

    expect(await getAuthState()).toEqual({
      ok: true,
      data: { loggedIn: true, userId: "user-1", email: "user@example.com", accessToken: null },
    });
    expect(storedSession?.refreshToken).toBe("r1");
  });

  it("rejects unexpected refresh errors through the registered handler", async () => {
    storedSession = { accessToken: makeJwt({ exp: 1 }), refreshToken: "r1" };
    const error = new Error("unexpected write failure");
    storeSession.mockImplementationOnce(() => { throw error; });
    fetchMock.mockResolvedValueOnce(Response.json({ access_token: "new", refresh_token: "r2" }));

    await expect(getAuthState()).rejects.toBe(error);
  });

  it("handles malformed stored JWT gracefully without crashing", async () => {
    storedSession = { accessToken: "not-a-jwt", refreshToken: "r1" };
    expect(await getAuthState()).toEqual({
      ok: true,
      data: { loggedIn: true, userId: null, email: null, accessToken: "not-a-jwt" },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
