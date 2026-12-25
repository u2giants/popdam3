import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { call, toastError } = vi.hoisted(() => ({ call: vi.fn(), toastError: vi.fn() }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call }) }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

import { CHECK_FAILED_MESSAGE, useOperationLauncher } from "./useOperationLauncher";

const jobs = (ops: Record<string, unknown>) => ({ config: { BULK_OPERATIONS: { value: ops } } });

async function request(opKey: string) {
  const start = vi.fn();
  const queue = vi.fn();
  const { result } = renderHook(() => useOperationLauncher());
  await act(async () => { await result.current.requestOp(opKey, "New job", start, queue); });
  return { result, start, queue };
}

describe("useOperationLauncher", () => {
  beforeEach(() => {
    call.mockReset();
    toastError.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("starts when nothing conflicts", async () => {
    call.mockResolvedValue(jobs({
      "ai-tag-untagged": { status: "completed" },
      "embed-dam-search": { status: "running" },
    }));
    const { result, start } = await request("ai-tag-all");
    expect(start).toHaveBeenCalledTimes(1);
    expect(result.current.conflictState).toBeNull();
  });

  it("starts when no job has ever run", async () => {
    call.mockResolvedValue({ config: {} });
    const { start } = await request("ai-tag-all");
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("reads the setting as a plain value too", async () => {
    call.mockResolvedValue({ config: { BULK_OPERATIONS: { "ai-tag-untagged": { status: "running" } } } });
    const { result, start } = await request("ai-tag-all");
    expect(start).not.toHaveBeenCalled();
    expect(result.current.conflictState?.activeOpKey).toBe("ai-tag-untagged");
  });

  it("asks when the same lane is busy", async () => {
    call.mockResolvedValue(jobs({ "ai-tag-untagged": { status: "running" } }));
    const { result, start, queue } = await request("ai-tag-all");
    expect(start).not.toHaveBeenCalled();
    expect(result.current.conflictState).toMatchObject({
      isOpen: true,
      newOpKey: "ai-tag-all",
      newOpName: "New job",
      activeOpKey: "ai-tag-untagged",
      activeOpName: "AI Tag Untagged",
      onStart: start,
      onQueue: queue,
    });
  });

  it("asks when a conflicting lane is queued", async () => {
    call.mockResolvedValue(jobs({ "rebuild-style-groups": { status: "queued" } }));
    const { result, start } = await request("ai-tag-untagged");
    expect(start).not.toHaveBeenCalled();
    expect(result.current.conflictState?.activeOpKey).toBe("rebuild-style-groups");
  });

  it.each([
    ["the request fails", () => Promise.reject(new Error("offline"))],
    ["the answer is empty", () => Promise.resolve(undefined)],
    ["the answer has no settings", () => Promise.resolve({ ok: true })],
  ])("does not start when the check fails: %s", async (_name, answer) => {
    call.mockImplementation(answer);
    const { result, start, queue } = await request("ai-tag-all");
    expect(start).not.toHaveBeenCalled();
    expect(queue).not.toHaveBeenCalled();
    expect(result.current.conflictState).toBeNull();
    expect(toastError).toHaveBeenCalledExactlyOnceWith(CHECK_FAILED_MESSAGE);
  });

  it("sorts queued jobs by position", async () => {
    call.mockResolvedValue(jobs({
      "erp-classify": { status: "queued", queue_position: 30 },
      "ai-tag-all": { status: "running" },
      "rebuild-style-groups": { status: "queued", queue_position: 10 },
      "embed-dam-search": { status: "queued", queue_position: 20 },
    }));
    const { result } = renderHook(() => useOperationLauncher());
    await waitFor(() => expect(result.current.queuedItems.map(([key]) => key))
      .toEqual(["rebuild-style-groups", "embed-dam-search", "erp-classify"]));
  });

  it("refreshes the queue every five seconds, keeps it when a refresh fails, and stops when closed", async () => {
    vi.useFakeTimers();
    call.mockResolvedValueOnce(jobs({ "erp-classify": { status: "queued" } }));
    const { result, unmount } = renderHook(() => useOperationLauncher());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.queuedItems).toHaveLength(1);

    call.mockRejectedValueOnce(new Error("offline"));
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(result.current.queuedItems).toHaveLength(1);

    call.mockResolvedValueOnce(jobs({}));
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(result.current.queuedItems).toHaveLength(0);
    expect(call).toHaveBeenCalledTimes(3);

    unmount();
    await vi.advanceTimersByTimeAsync(20000);
    expect(call).toHaveBeenCalledTimes(3);
  });
});
