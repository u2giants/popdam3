import { type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { call, toastError, role } = vi.hoisted(() => ({
  call: vi.fn(), toastError: vi.fn(), role: { isAdmin: true, isLoading: false },
}));
vi.mock("@/hooks/useIsAdmin", () => ({ useIsAdmin: () => role }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call }) }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

import { createQueryClient } from "@/lib/query-client";
import { CHECK_FAILED_MESSAGE, useOperationLauncher } from "./useOperationLauncher";

const jobs = (ops: Record<string, unknown>) => ({ config: { BULK_OPERATIONS: { value: ops } } });

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
const reads = () => call.mock.calls.filter(([action]) => action === "get-config").length;
/** Answers reach the hook through zero-delay timers, so let those run too. */
const wait = (ms: number) => act(async () => {
  await vi.advanceTimersByTimeAsync(ms);
  await vi.advanceTimersByTimeAsync(1);
});

async function request(opKey: string) {
  const start = vi.fn();
  const queue = vi.fn();
  const { result } = renderHook(() => useOperationLauncher(), { wrapper });
  await act(async () => { await result.current.requestOp(opKey, "New job", start, queue); });
  return { result, start, queue };
}

describe("useOperationLauncher", () => {
  beforeEach(() => {
    client = createQueryClient();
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
    const { result } = renderHook(() => useOperationLauncher(), { wrapper });
    await waitFor(() => expect(result.current.queuedItems.map(([key]) => key))
      .toEqual(["rebuild-style-groups", "embed-dam-search", "erp-classify"]));
  });

  it("follows the queue every three seconds while a job is queued, keeps the list when a read fails, and slows to 30 seconds when none is queued", async () => {
    vi.useFakeTimers();
    call.mockResolvedValueOnce(jobs({ "erp-classify": { status: "queued" } }));
    const { result, unmount } = renderHook(() => useOperationLauncher(), { wrapper });
    await wait(0);
    expect(result.current.queuedItems).toHaveLength(1);

    call.mockRejectedValueOnce(new Error("offline"));
    await wait(3000);
    expect(result.current.queuedItems).toHaveLength(1);

    call.mockResolvedValueOnce(jobs({}));
    await wait(3000);
    expect(result.current.queuedItems).toHaveLength(0);
    expect(reads()).toBe(3);

    await wait(29_000);
    expect(reads()).toBe(3);
    await wait(1000);
    expect(reads()).toBe(4);

    unmount();
    await wait(120_000);
    expect(reads()).toBe(4);
  });

  it("reads again before starting, even when the shared answer is only a second old", async () => {
    vi.useFakeTimers();
    call.mockResolvedValue(jobs({}));
    const { result } = renderHook(() => useOperationLauncher(), { wrapper });
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    const before = reads();

    const start = vi.fn();
    await act(async () => { await result.current.requestOp("ai-tag-all", "New job", start, vi.fn()); });
    expect(reads()).toBe(before + 1);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("does not start when the newer read shows a job running in the lane", async () => {
    vi.useFakeTimers();
    call.mockResolvedValue(jobs({}));
    const { result } = renderHook(() => useOperationLauncher(), { wrapper });
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => vi.advanceTimersByTimeAsync(1000));

    call.mockResolvedValue(jobs({ "ai-tag-untagged": { status: "running" } }));
    const start = vi.fn();
    await act(async () => { await result.current.requestOp("ai-tag-all", "New job", start, vi.fn()); });
    expect(start).not.toHaveBeenCalled();
    expect(result.current.conflictState?.activeOpKey).toBe("ai-tag-untagged");
  });
});
