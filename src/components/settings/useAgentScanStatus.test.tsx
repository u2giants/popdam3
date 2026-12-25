import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call }) }));

import { useAgentScanStatus } from "./useAgentScanStatus";

const KEY = "TEST_SCAN_REQUEST";
const START = new Date("2026-01-01T12:00:00Z").getTime();
const at = (minutes: number) => new Date(START + minutes * 60_000).toISOString();
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function answer(value: unknown, wrapped = true) {
  call.mockResolvedValue({ config: value === undefined ? {} : { [KEY]: wrapped ? { value } : value } });
}

async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const refreshResults = vi.fn();
  const view = renderHook(() => useAgentScanStatus(KEY, refreshResults), { wrapper });
  await wait(1);
  return { ...view, refreshResults };
}

describe("useAgentScanStatus", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
    call.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it.each([
    ["pending", { status: "pending" }, true],
    ["claimed", { status: "claimed", claimed_at: at(0) }, true],
    ["completed", { status: "completed" }, false],
    ["cancelled", { status: "cancelled" }, false],
    ["never requested", undefined, false],
  ])("scanning while pending or claimed: %s", async (_name, value, scanning) => {
    answer(value);
    const { result } = await open();
    expect(result.current).toMatchObject({ isScanning: scanning, isStale: false, status: value?.status });
  });

  it("reads the setting as a plain value too, with its error", async () => {
    answer({ status: "error", error: "No access" }, false);
    const { result } = await open();
    expect(result.current).toMatchObject({ isScanning: false, status: "error", error: "No access" });
  });

  it("stale thirty minutes after a claim, while the screen stays open", async () => {
    answer({ status: "claimed", claimed_at: at(0) });
    const { result } = await open();
    await wait(29.9 * 60_000);
    expect(result.current).toMatchObject({ isScanning: true, isStale: false });
    await wait(12_000);
    expect(result.current).toMatchObject({ isScanning: false, isStale: true });
  });

  it("goes stale even when the server stops answering", async () => {
    answer({ status: "claimed", claimed_at: at(0) });
    const { result } = await open();
    call.mockRejectedValue(new Error("offline"));
    await wait(30 * 60_000 + 6_000);
    expect(result.current).toMatchObject({ isScanning: false, isStale: true });
  });

  it("does not call a long scan stale while the agent still reports progress", async () => {
    answer({ status: "claimed", claimed_at: at(-120), updated_at: at(-1) });
    const { result } = await open();
    expect(result.current).toMatchObject({ isScanning: true, isStale: false });
  });

  it("recovers by itself when a quiet scan reports again", async () => {
    answer({ status: "claimed", claimed_at: at(-31) });
    const { result } = await open();
    expect(result.current).toMatchObject({ isScanning: false, isStale: true });
    answer({ status: "claimed", claimed_at: at(1) });
    await wait(61_000);
    expect(result.current).toMatchObject({ isScanning: true, isStale: false });
  });

  it("a new scan can start after a stale one", async () => {
    answer({ status: "claimed", claimed_at: at(-60) });
    const { result } = await open();
    expect(result.current.isStale).toBe(true);
    answer({ status: "pending" });
    act(() => result.current.markStarted());
    expect(result.current).toMatchObject({ isScanning: true, isStale: false });
    await wait(1);
    expect(result.current).toMatchObject({ isScanning: true, isStale: false, status: "pending" });
  });

  it("refreshes once when the scan ends", async () => {
    answer({ status: "claimed", claimed_at: at(0) });
    const { result, refreshResults } = await open();
    await wait(5_000);
    expect(refreshResults).toHaveBeenCalledTimes(1);
    answer({ status: "completed" });
    await wait(5_000);
    expect(result.current.isScanning).toBe(false);
    // One for the tick that found the end, one for the end itself.
    expect(refreshResults).toHaveBeenCalledTimes(3);
    const asked = call.mock.calls.length;
    await wait(60_000);
    expect(refreshResults).toHaveBeenCalledTimes(3);
    expect(call).toHaveBeenCalledTimes(asked);
  });

  it("stops asking after the screen closes", async () => {
    answer({ status: "pending" });
    const { unmount, refreshResults } = await open();
    unmount();
    const asked = call.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(call).toHaveBeenCalledTimes(asked);
    expect(refreshResults).not.toHaveBeenCalled();
  });

  it("clears the local mark when the server reports an end", async () => {
    answer({ status: "completed" });
    const { result } = await open();
    call.mockRejectedValue(new Error("offline"));
    act(() => result.current.markStarted());
    await wait(5_000);
    // The old "completed" answer is about the previous scan.
    expect(result.current.isScanning).toBe(true);
    answer({ status: "completed" });
    await wait(5_000);
    expect(result.current.isScanning).toBe(false);
  });
});
