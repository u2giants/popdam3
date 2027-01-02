import { beforeEach, describe, expect, it, vi } from "vitest";

const prepareCheckin = vi.fn();
const startCheckout = vi.fn();
const discardCheckout = vi.fn();
const requeueFailed = vi.fn();
const hasJob = vi.fn();
const enqueue = vi.fn();
const removeJob = vi.fn();
let serverStatus = "checkin_queued";

vi.mock("electron", () => ({ shell: { openPath: vi.fn(), showItemInFolder: vi.fn() } }));
vi.mock("chokidar", () => ({ default: { watch: vi.fn() } }));
vi.mock("./logger", () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
const waitForFileStable = vi.fn();
vi.mock("fs", async (orig) => ({ ...(await orig<typeof import("fs")>()), existsSync: () => true }));
vi.mock("./fileOps", () => ({
  resolveAssetPath: vi.fn(), copyToWorkspace: vi.fn(), writeCheckoutMeta: vi.fn(),
  waitForFileStable, createSnapshot: vi.fn(), checkoutDir: vi.fn(),
}));
vi.mock("./hash", () => ({ sha256File: vi.fn() }));
vi.mock("./damClient", () => ({
  startCheckout, prepareCheckin, discardCheckout, redrive: vi.fn(),
  getOpenCheckouts: async () => ({
    checkouts: [{ id: "co1", status: serverStatus, checked_out_at: new Date().toISOString(),
      source_hash: "h", source_size: 1, assets: { id: "a", filename: "f.ai", relative_path: "x/f.ai" } }],
  }),
}));
vi.mock("./uploadQueue", () => ({ enqueue, getQueueHealth: () => ({ ok: true }), requeueFailed, hasJob, removeJob }));
vi.mock("./config", () => ({ getConfig: () => ({ workspacePath: "C:/nowhere-ws", rootMappings: [], preferredProvider: "synology" }) }));
vi.mock("./rootValidator", () => ({ validateRoot: vi.fn() }));
vi.mock("./seafileAdapter", () => ({
  detectSeaDriveRootAsync: vi.fn(), getSeafileHealthAsync: vi.fn(), resolveSeafileTarget: vi.fn(),
  ensureHydrated: vi.fn(), getSeafileObjId: vi.fn(),
}));

async function load() {
  vi.resetModules();
  const m = await import("./checkoutManager");
  await m.loadActiveCheckouts();
  return m;
}

beforeEach(() => {
  vi.clearAllMocks();
  serverStatus = "checkin_queued";
});

it("releases the claimed lock if completing the checkout fails", async () => {
  startCheckout.mockResolvedValueOnce({
    checkout_id: "co2",
    asset: { relative_path: "x/f.ai" },
    root_mappings: [],
  });
  discardCheckout.mockResolvedValueOnce(undefined);
  const m = await import("./checkoutManager");

  const claim = await m.claimCheckout("token");

  expect(discardCheckout).not.toHaveBeenCalled();
  await expect(m.completeCheckout(claim)).rejects.toThrow();
  expect(discardCheckout).toHaveBeenCalledExactlyOnceWith("co2");
});

describe("discard (#2528)", () => {
  it("drops the upload, so discarded edits are never sent later", async () => {
    const m = await load();
    await m.discard("co1");
    expect(removeJob).toHaveBeenCalledExactlyOnceWith("co1");
    expect(m.getActiveCheckouts()).toEqual([]);
  });

  it("keeps the upload when the server refuses the discard", async () => {
    discardCheckout.mockRejectedValueOnce(new Error("no answer"));
    const m = await load();
    await expect(m.discard("co1")).rejects.toThrow("no answer");
    expect(removeJob).not.toHaveBeenCalled();
  });

  it("still discards when the upload list cannot be read", async () => {
    removeJob.mockImplementationOnce(() => { throw new Error("unreadable"); });
    const m = await load();
    await m.discard("co1");
    expect(m.getActiveCheckouts()).toEqual([]);
  });
});

describe("checkin retry of a failed upload (#1401)", () => {
  it("re-queues the failed job instead of calling prepare-checkin", async () => {
    requeueFailed.mockReturnValue(["co1"]);
    const m = await load();
    await m.checkin("co1");
    expect(requeueFailed).toHaveBeenCalledWith("co1");
    expect(prepareCheckin).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
    expect(m.getActiveCheckouts()[0].status).toBe("uploading");
  });

  it("does not call prepare-checkin when the server is checkin_queued and a job exists", async () => {
    requeueFailed.mockReturnValue([]);
    hasJob.mockReturnValue(true);
    const m = await load();
    await m.checkin("co1");
    expect(prepareCheckin).not.toHaveBeenCalled();
    expect(m.getActiveCheckouts()[0].status).toBe("uploading");
  });

  it("retryFailedUploads moves re-queued checkouts back to uploading and clears the error", async () => {
    requeueFailed.mockReturnValue(["co1"]);
    const m = await load();
    m.markUploadFailed("co1", "boom");
    expect(m.retryFailedUploads()).toBe(1);
    const rec = m.getActiveCheckouts()[0];
    expect(rec.status).toBe("uploading");
    expect(rec.errorMessage).toBeNull();
  });

  it("rejects with a clear error when the server is checkin_queued but the upload is lost", async () => {
    requeueFailed.mockReturnValue([]);
    hasJob.mockReturnValue(false);
    const m = await load();
    await expect(m.checkin("co1")).rejects.toThrow(/upload for this check-in was lost/);
    expect(prepareCheckin).not.toHaveBeenCalled();
    expect(m.getActiveCheckouts()[0].errorMessage).toMatch(/Discard this checkout/);
  });

  it("a second check-in while the first is still preparing does not report a lost upload", async () => {
    serverStatus = "active";
    requeueFailed.mockReturnValue([]);
    hasJob.mockReturnValue(false);
    let release!: () => void;
    waitForFileStable.mockReturnValue(new Promise<void>((r) => { release = r; }));
    const m = await load();
    const first = m.checkin("co1").catch(() => undefined);
    await m.checkin("co1");
    expect(m.getActiveCheckouts()[0].errorMessage ?? null).toBeNull();
    release();
    await first;
  });
});
