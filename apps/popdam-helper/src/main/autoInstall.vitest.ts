import { describe, it, expect, vi } from "vitest";
import { createAutoInstaller, hasOutstandingCheckouts, UPDATE_RETRY_MS } from "./autoInstall";

describe("hasOutstandingCheckouts", () => {
  it("ignores complete and discarded", () => {
    expect(hasOutstandingCheckouts([{ status: "complete" }, { status: "discarded" }])).toBe(false);
    expect(hasOutstandingCheckouts([{ status: "active" }])).toBe(true);
    expect(hasOutstandingCheckouts([{ status: "uploading" }])).toBe(true);
  });
});

describe("createAutoInstaller", () => {
  function setup(checkouts: { status: string }[]) {
    const install = vi.fn();
    const ai = createAutoInstaller({ getCheckouts: () => checkouts, install, log: () => {} });
    return { ai, install, checkouts };
  }

  it("installs immediately when nothing is checked out", () => {
    const { ai, install } = setup([]);
    expect(ai.onUpdateDownloaded("1.4.24")).toBe(true);
    expect(install).toHaveBeenCalledTimes(1);
  });

  it("waits for checkouts, then installs once they finish", () => {
    const { ai, install, checkouts } = setup([{ status: "active" }]);
    expect(ai.onUpdateDownloaded("1.4.24")).toBe(false);
    expect(install).not.toHaveBeenCalled();
    checkouts[0].status = "complete";
    expect(ai.onCheckoutsChanged()).toBe(true);
    expect(install).toHaveBeenCalledTimes(1);
  });

  it("does nothing on checkout changes before a download", () => {
    const { ai, install } = setup([]);
    expect(ai.onCheckoutsChanged()).toBe(false);
    expect(install).not.toHaveBeenCalled();
  });

  it("installs only once", () => {
    const { ai, install } = setup([]);
    ai.onUpdateDownloaded("1.4.24");
    ai.onCheckoutsChanged();
    ai.onUpdateDownloaded("1.4.24");
    expect(install).toHaveBeenCalledTimes(1);
  });

  it("retries after discard and after verifying -> complete", () => {
    const { ai, install, checkouts } = setup([{ status: "active" }, { status: "verifying" }]);
    ai.onUpdateDownloaded("1.4.24");
    checkouts[0].status = "discarded";
    expect(ai.onCheckoutsChanged()).toBe(false);
    checkouts[1].status = "complete";
    expect(ai.onCheckoutsChanged()).toBe(true);
    expect(install).toHaveBeenCalledTimes(1);
  });

  it("error and conflict checkouts block install", () => {
    const { ai, install } = setup([{ status: "error" }, { status: "conflict" }]);
    expect(ai.onUpdateDownloaded("1.4.24")).toBe(false);
    expect(install).not.toHaveBeenCalled();
  });

  it("allows a retry after install throws", () => {
    const { ai, install } = setup([]);
    install.mockImplementationOnce(() => { throw new Error("boom"); });
    expect(ai.onUpdateDownloaded("1.4.24")).toBe(false);
    expect(ai.onCheckoutsChanged()).toBe(true);
    expect(install).toHaveBeenCalledTimes(2);
  });

  it("allows a retry after the restart is cancelled", () => {
    const { ai, install } = setup([]);
    ai.onUpdateDownloaded("1.4.24");
    ai.onInstallAborted();
    expect(ai.onCheckoutsChanged()).toBe(true);
    expect(install).toHaveBeenCalledTimes(2);
  });

  it("waits after a failed update, then tries again by itself", () => {
    vi.useFakeTimers();
    try {
      const install = vi.fn();
      const ai = createAutoInstaller({ getCheckouts: () => [], install, log: () => {}, retryDelayMs: UPDATE_RETRY_MS });
      expect(ai.onUpdateDownloaded("1.4.31")).toBe(false);
      expect(ai.onCheckoutsChanged()).toBe(false);
      vi.advanceTimersByTime(UPDATE_RETRY_MS - 1);
      expect(install).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(install).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("still holds the retry while a file is checked out", () => {
    vi.useFakeTimers();
    try {
      const checkouts = [{ status: "active" }];
      const install = vi.fn();
      const ai = createAutoInstaller({ getCheckouts: () => checkouts, install, log: () => {}, retryDelayMs: UPDATE_RETRY_MS });
      ai.onUpdateDownloaded("1.4.31");
      vi.advanceTimersByTime(UPDATE_RETRY_MS);
      expect(install).not.toHaveBeenCalled();
      checkouts[0].status = "complete";
      expect(ai.onCheckoutsChanged()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
