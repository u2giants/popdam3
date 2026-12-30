import { format } from "date-fns";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

afterEach(() => { vi.useRealTimers(); });

const admin = { isAdmin: false };
vi.mock("@/hooks/useIsAdmin", () => ({ useIsAdmin: () => ({ isAdmin: admin.isAdmin, isRealAdmin: admin.isAdmin, isLoading: false }) }));
const api = { call: vi.fn() };
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => api }));
vi.mock("@/hooks/useAgentStatus", () => ({ useAgentStatus: () => ({ bridgeStatus: "online" }) }));

import OlderCopiesSection from "./OlderCopiesSection";

describe("Older copies section (popdam3#963)", () => {
  it("does not render for a non-admin", () => {
    admin.isAdmin = false;
    const { container } = render(<OlderCopiesSection assetId="a" relativePath="x/y.psd" />);
    expect(container.innerHTML).toBe("");
  });
  it("renders the find button for an admin", () => {
    admin.isAdmin = true;
    render(<OlderCopiesSection assetId="a" relativePath="x/y.psd" />);
    expect(screen.getByText("Find older copies")).toBeTruthy();
  });
});

import { mergeVersions, type SnapshotVersion } from "./OlderCopiesSection";

const v = (path: string, first: string, last: string, mtime = "2025-09-22T18:14:00Z", size = 572_000): SnapshotVersion => ({
  source_path: path, size, mtime, first_snapshot: first, last_snapshot: last,
  first_taken_at: `${first}T12:00:00Z`, last_taken_at: `${last}T12:00:00Z`, snapshot_count: 1,
});

describe("mergeVersions", () => {
  it("treats a folder move of the same file as one version", () => {
    const versions = [
      v("New/a.psd", "2026-11-20", "2026-11-24"),
      v("Old/Long Folder/a.psd", "2026-08-31", "2026-11-19"),
      v("New/a.psd", "2026-11-21", "2026-11-22"),
    ];
    const original = structuredClone(versions);
    const out = mergeVersions(versions);
    expect(versions).toEqual(original);
    expect(out[0].last_snapshot).toBe("2026-11-24");
    expect(out).toHaveLength(1);
    expect(out[0].first_taken_at).toBe("2026-08-31T12:00:00Z");
    expect(out[0].source_path).toBe("New/a.psd");
    expect(out[0].folders).toEqual(["Old/Long Folder", "New"]);
  });
  it("keeps genuinely different saves apart", () => {
    const out = mergeVersions([
      v("a/x.psd", "2026-09-01", "2026-09-10", "2026-08-01T00:00:00Z"),
      v("a/x.psd", "2026-09-11", "2026-11-24", "2026-09-10T00:00:00Z"),
    ]);
    expect(out).toHaveLength(2);
  });
});

describe("Older copies list wording", () => {
  it("shows an unchanged, moved file as one version matching the current file", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    admin.isAdmin = true;
    api.call = vi.fn(async (action: string) =>
      action === "request-snapshot-versions"
        ? { request_id: "r1" }
        : { result: { ok: true, versions: [
            v("Old/Long Folder/a.psd", "2026-08-31", "2026-11-24"),
            v("New/a.psd", "2026-11-24", "2026-11-24"),
          ] } });
    render(<OlderCopiesSection assetId="a" relativePath="New/a.psd" fileSize={572_000} modifiedAt="2025-09-22T18:14:00Z" />);
    fireEvent.click(screen.getByText("Find older copies"));
    await vi.advanceTimersByTimeAsync(2500);
    await waitFor(() => screen.getByText("The snapshots hold only one version of this file."));
    const first = format(new Date("2026-08-31T12:00:00Z"), "MMM d, yyyy");
    const last = format(new Date("2026-11-24T12:00:00Z"), "MMM d, yyyy");
    expect(screen.getByText(`Kept in snapshots from ${first} to ${last}`)).toBeTruthy();
    expect(screen.getByText(/matches the last scanned size and saved time/)).toBeTruthy();
    expect(screen.getByText("was in: Old/Long Folder")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Restore beside current file" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("offers to restore a different save kept in a single snapshot", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    admin.isAdmin = true;
    const version = v("New/a.psd", "2026-11-24", "2026-11-24");
    api.call = vi.fn(async (action: string) => {
      if (action === "request-snapshot-versions") return { request_id: "r1" };
      if (action === "get-saved-by") return { versions: [] };
      return { result: { ok: true, versions: [version] } };
    });
    render(<OlderCopiesSection assetId="a" relativePath="New/a.psd" fileSize={1} modifiedAt={version.mtime} />);
    fireEvent.click(screen.getByText("Find older copies"));
    await vi.advanceTimersByTimeAsync(2500);
    const day = format(new Date(version.first_taken_at), "MMM d, yyyy");
    await waitFor(() => screen.getByText(`Kept in the snapshot of ${day}`));
    fireEvent.click(screen.getByRole("button", { name: "Restore beside current file" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("Older copies timeout (#1674)", () => {
  it.each([
    [11, { ok: true, versions: [] }, /No older copies/],
    [33, { ok: false, error: "Agent stopped before finishing" }, /Agent stopped before finishing/],
  ] as const)("can read the original search after %i minutes", async (minutes, result, message) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    admin.isAdmin = true;
    const readyAt = Date.now() + minutes * 60_000;
    api.call = vi.fn(async (action: string) => {
      if (action === "request-snapshot-versions") return { request_id: "r1" };
      if (action === "get-saved-by") return { versions: [] };
      return { result: Date.now() >= readyAt ? result : null };
    });
    render(<OlderCopiesSection assetId="a" relativePath="a/x.psd" fileSize={1} modifiedAt="2020-01-01T00:00:00Z" />);
    fireEvent.click(screen.getByText("Find older copies"));
    await vi.advanceTimersByTimeAsync(95_000);
    await waitFor(() => screen.getByText(/did not answer within 90 seconds/));
    vi.setSystemTime(readyAt);
    fireEvent.click(screen.getByText("Check this search again"));
    await vi.advanceTimersByTimeAsync(2500);
    await waitFor(() => screen.getByText(message));
    expect(api.call.mock.calls.filter(([action]) => action === "request-snapshot-versions")).toHaveLength(1);
    expect(api.call).toHaveBeenCalledWith("get-snapshot-versions-result", { request_id: "r1" });
  });
});

describe("Older copies saved-by line (popdam3#1357)", () => {
  async function show(nas: Record<string, unknown>, seafile: Promise<unknown>) {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    admin.isAdmin = true;
    api.call = vi.fn(async (action: string) => {
      if (action === "request-snapshot-versions") return { request_id: "r1" };
      if (action === "get-saved-by") return seafile;
      return { result: { ok: true, versions: [{ ...v("a/x.psd", "2026-09-01", "2026-09-10"), saved_by_nas: nas }] } };
    });
    render(<OlderCopiesSection assetId="a" relativePath="a/x.psd" fileSize={1} modifiedAt="2020-01-01T00:00:00Z" />);
    fireEvent.click(screen.getByText("Find older copies"));
    await vi.advanceTimersByTimeAsync(2500);
    await waitFor(() => screen.getByText(/Kept in snapshots/));
  }
  const key = { source_path: "a/x.psd", size: 572_000, mtime: "2025-09-22T18:14:00Z" };

  it("a transfer is worded as a transfer when Seafile has no person", async () => {
    await show({ name: "dmoreno", via: "smb", kind: "transfer" }, Promise.resolve({ versions: [{ ...key, via: null, name: null }] }));
    await waitFor(() => screen.getByText(/Transferred in by dmoreno \(office network drive\)/));
  });

  it("a person's Seafile save beats a NAS transfer, and no label shows before the lookup settles", async () => {
    let settle: (x: unknown) => void = () => {};
    await show({ name: "dmoreno", via: "smb", kind: "transfer" }, new Promise((r) => { settle = r; }));
    expect(screen.queryByText(/Transferred in by/)).toBeNull();
    expect(screen.queryByText(/Saved by/)).toBeNull();
    settle({ versions: [{ ...key, via: "seafile", name: "João" }] });
    await waitFor(() => screen.getByText("Saved by João (Seafile)"));
    expect(screen.queryByText(/Transferred in by/)).toBeNull();
  });

  it("a failed lookup still shows the NAS name", async () => {
    const failed = Promise.reject(new Error("down"));
    failed.catch(() => {});
    await show({ name: "asilva", via: "drive", kind: "save" }, failed);
    await waitFor(() => screen.getByText("Saved by asilva (Synology Drive)"));
  });
});

describe("Older copies Seafile lookup (popdam3#1344)", () => {
  const key = { source_path: "a/x.psd", size: 572_000, mtime: "2025-09-22T18:14:00Z" };
  function mock(seafile: (body: unknown) => Promise<unknown>) {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    admin.isAdmin = true;
    api.call = vi.fn(async (action: string, body: unknown) => {
      if (action === "request-snapshot-versions") return { request_id: "r1" };
      if (action === "get-saved-by") return seafile(body);
      return { result: { ok: true, versions: [v("a/x.psd", "2026-09-01", "2026-09-10")] } };
    });
  }
  async function find() {
    fireEvent.click(screen.getByText("Find older copies"));
    await vi.advanceTimersByTimeAsync(2500);
    await waitFor(() => screen.getByText(/Kept in snapshots/));
  }

  it("asks for saved-by with each version and shows the Seafile name", async () => {
    mock(async () => ({ versions: [{ ...key, via: "seafile", name: "João" }] }));
    render(<OlderCopiesSection assetId="a" relativePath="a/x.psd" />);
    await find();
    await waitFor(() => screen.getByText("Saved by João (Seafile)"));
    expect(api.call).toHaveBeenCalledWith("get-saved-by", { asset_id: "a", versions: [key] });
  });

  it("shows a NAS save", async () => {
    mock(async () => ({ versions: [{ ...key, via: "nas", name: null }] }));
    render(<OlderCopiesSection assetId="a" relativePath="a/x.psd" />);
    await find();
    await waitFor(() => screen.getByText("Saved on the office NAS"));
  });

  it("a failed lookup keeps the version list", async () => {
    mock(async () => { throw new Error("down"); });
    render(<OlderCopiesSection assetId="a" relativePath="a/x.psd" />);
    await find();
    await vi.advanceTimersByTimeAsync(10);
    expect(screen.getByText("The snapshots hold only one version of this file.")).toBeTruthy();
    expect(screen.queryByText(/Saved by/)).toBeNull();
  });

  it("a slow answer for a previous asset never shows on the new one", async () => {
    let settle: (x: unknown) => void = () => {};
    mock(() => new Promise((r) => { settle = r; }));
    const { rerender } = render(<OlderCopiesSection assetId="a" relativePath="a/x.psd" />);
    await find();
    rerender(<OlderCopiesSection assetId="b" relativePath="a/x.psd" />);
    expect(screen.queryByText(/Kept in snapshots/)).toBeNull();
    settle({ versions: [{ ...key, via: "seafile", name: "Stale" }] });
    await vi.advanceTimersByTimeAsync(10);
    expect(screen.queryByText(/Stale/)).toBeNull();
  });
});
