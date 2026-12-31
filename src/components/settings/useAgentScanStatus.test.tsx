import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call }) }));

import { useAgentScanStatus } from "./useAgentScanStatus";

const START = new Date("2026-01-01T12:00:00Z").getTime();
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const answer = (request: unknown) => call.mockResolvedValue({ request });

async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const refreshResults = vi.fn();
  const view = renderHook(() => useAgentScanStatus("TIFF_SCAN", refreshResults), { wrapper });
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
    ["claimed", { status: "claimed" }, true],
    ["completed", { status: "completed" }, false],
    ["cancelled", { status: "cancelled" }, false],
    ["never requested", null, false],
  ])("scanning while pending or claimed: %s", async (_name, value, scanning) => {
    answer(value);
    const { result } = await open();
    expect(result.current).toMatchObject({ isScanning: scanning, status: value?.status });
  });

  it("asks for its own kind of scan and passes its error on", async () => {
    answer({ status: "error", error: "No access" });
    const { result } = await open();
    expect(call).toHaveBeenCalledWith("get-scan-request", { kind: "TIFF_SCAN" });
    expect(result.current).toMatchObject({ isScanning: false, status: "error", error: "No access" });
  });

  it("keeps looking at a long scan, also when its agent stopped and it waits again", async () => {
    answer({ status: "claimed" });
    const { result } = await open();
    await wait(60 * 60_000);
    expect(result.current.isScanning).toBe(true);
    answer({ status: "pending" });
    await wait(5_010);
    expect(result.current).toMatchObject({ isScanning: true, status: "pending" });
  });

  it("refreshes once when the scan ends", async () => {
    answer({ status: "claimed" });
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
    await wait(5_010);
    expect(result.current.isScanning).toBe(false);
  });
});
