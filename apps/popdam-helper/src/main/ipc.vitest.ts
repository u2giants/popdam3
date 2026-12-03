import { beforeEach, describe, expect, it, vi } from "vitest";

let storedSession: { accessToken: string; refreshToken: string } | null = null;
const refreshSessionMock = vi.fn<() => Promise<string | null>>();
const handlers = new Map<string, (...args: unknown[]) => unknown>();

vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, listener: (...args: unknown[]) => unknown) => {
      handlers.set(channel, listener);
    },
  },
  dialog: { showOpenDialog: vi.fn() },
  app: { isPackaged: false, getPath: () => "/tmp" },
  shell: { openExternal: vi.fn(), openPath: vi.fn() },
}));
vi.mock("./logger", () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock("./config", () => ({ getConfig: vi.fn(), saveConfig: vi.fn() }));
vi.mock("./session", () => ({ refreshSession: refreshSessionMock }));
vi.mock("./credentials", () => ({
  loadSession: () => storedSession,
  storeSession: vi.fn(),
  clearSession: vi.fn(),
  storeToken: vi.fn(),
  loadToken: vi.fn(),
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

beforeEach(() => {
  vi.resetModules();
  handlers.clear();
  storedSession = null;
  refreshSessionMock.mockReset();
});

describe("get-auth-state IPC handler (#1412)", () => {
  it("returns logged-out state when no session is stored", async () => {
    const { registerIpcHandlers } = await import("./ipc");
    registerIpcHandlers();
    const handler = handlers.get("get-auth-state")!;
    expect(await handler()).toEqual({
      ok: true,
      data: { loggedIn: false, userId: null, email: null, accessToken: null },
    });
    expect(refreshSessionMock).not.toHaveBeenCalled();
  });

  it("decodes userId and email from a valid non-expired token without refreshing", async () => {
    const token = makeJwt({
      sub: "user-1",
      email: "user@example.com",
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    storedSession = { accessToken: token, refreshToken: "r1" };
    const { getAuthState } = await import("./ipc");
    expect(await getAuthState()).toEqual({
      ok: true,
      data: {
        loggedIn: true,
        userId: "user-1",
        email: "user@example.com",
        accessToken: token,
      },
    });
    expect(refreshSessionMock).not.toHaveBeenCalled();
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
    refreshSessionMock.mockResolvedValueOnce(freshToken);

    const { registerIpcHandlers } = await import("./ipc");
    registerIpcHandlers();
    const handler = handlers.get("get-auth-state")!;
    expect(await handler()).toEqual({
      ok: true,
      data: {
        loggedIn: true,
        userId: "new-user",
        email: "new@example.com",
        accessToken: freshToken,
      },
    });
    expect(refreshSessionMock).toHaveBeenCalledTimes(1);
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
    refreshSessionMock.mockResolvedValueOnce(freshToken);

    const { getAuthState } = await import("./ipc");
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

  it("returns logged-out state when refreshSession returns null for an expired token", async () => {
    const expiredToken = makeJwt({
      sub: "old-user",
      email: "old@example.com",
      exp: Math.floor(Date.now() / 1000) - 60,
    });
    storedSession = { accessToken: expiredToken, refreshToken: "bad" };
    refreshSessionMock.mockResolvedValueOnce(null);

    const { getAuthState } = await import("./ipc");
    expect(await getAuthState()).toEqual({
      ok: true,
      data: { loggedIn: false, userId: null, email: null, accessToken: null },
    });
  });

  it("handles malformed stored JWT gracefully without crashing", async () => {
    storedSession = { accessToken: "not-a-jwt", refreshToken: "r1" };
    const { getAuthState } = await import("./ipc");
    expect(await getAuthState()).toEqual({
      ok: true,
      data: { loggedIn: true, userId: null, email: null, accessToken: "not-a-jwt" },
    });
    expect(refreshSessionMock).not.toHaveBeenCalled();
  });
});
