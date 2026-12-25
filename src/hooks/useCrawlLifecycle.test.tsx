import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { toastMock, callMock } = vi.hoisted(() => {
  const fn = vi.fn() as ReturnType<typeof vi.fn> & {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };
  fn.success = vi.fn();
  fn.error = vi.fn();
  return { toastMock: fn, callMock: vi.fn() };
});

vi.mock("sonner", () => ({ toast: toastMock }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call: callMock }) }));

import { useCrawlLifecycle } from "@/hooks/useCrawlLifecycle";
import type { CrawlProgress } from "@/hooks/useCrawlProgress";

function setup(initial: CrawlProgress) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidateSpy = vi.spyOn(client, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const rendered = renderHook(
    ({ progress }: { progress: CrawlProgress }) => useCrawlLifecycle(progress, "trigger-style-guide-crawl"),
    { wrapper, initialProps: { progress: initial } },
  );
  return { ...rendered, invalidateSpy };
}

describe("useCrawlLifecycle (#2355)", () => {
  beforeEach(() => {
    toastMock.mockReset();
    toastMock.success.mockReset();
    toastMock.error.mockReset();
    callMock.mockReset();
  });

  it("shows no notice when status goes from failed load (idle) to completed", () => {
    const { rerender, invalidateSpy } = setup({ status: "idle" });
    rerender({ progress: { status: "completed", filesFound: 42 } });

    expect(toastMock.success).not.toHaveBeenCalled();
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it("shows no notice when completed briefly fails to load (idle) and recovers to completed", () => {
    const { rerender, invalidateSpy } = setup({ status: "completed", filesFound: 42 });
    rerender({ progress: { status: "idle" } });
    rerender({ progress: { status: "completed", filesFound: 42 } });

    expect(toastMock.success).not.toHaveBeenCalled();
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it("shows no notice when status goes from failed load (idle) to failed", () => {
    const { rerender } = setup({ status: "idle" });
    rerender({ progress: { status: "failed", error: "old error" } });

    expect(toastMock.error).not.toHaveBeenCalled();
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it("shows no notice when failed briefly fails to load (idle) and recovers to failed", () => {
    const { rerender } = setup({ status: "failed", error: "old error" });
    rerender({ progress: { status: "idle" } });
    rerender({ progress: { status: "failed", error: "old error" } });

    expect(toastMock.error).not.toHaveBeenCalled();
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it("shows one Crawl complete notice and refreshes queries when running transitions to completed", () => {
    const { rerender, invalidateSpy } = setup({ status: "idle" });
    rerender({ progress: { status: "running" } });
    rerender({ progress: { status: "completed", filesFound: 1234 } });

    expect(toastMock).toHaveBeenCalledTimes(1);
    expect(toastMock).toHaveBeenCalledWith("Crawl started", expect.any(Object));
    expect(toastMock.success).toHaveBeenCalledTimes(1);
    expect(toastMock.success).toHaveBeenCalledWith("Crawl complete", { description: "1,234 files indexed" });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["popsg", "files"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["popsg", "tree"] });
  });

  it("shows one Crawl complete notice when mounted during a running crawl that finishes", () => {
    const { rerender, invalidateSpy } = setup({ status: "running" });
    rerender({ progress: { status: "completed", filesFound: 5 } });

    expect(toastMock).not.toHaveBeenCalled();
    expect(toastMock.success).toHaveBeenCalledTimes(1);
    expect(toastMock.success).toHaveBeenCalledWith("Crawl complete", { description: "5 files indexed" });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["popsg", "files"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["popsg", "tree"] });
  });

  it("shows one Crawl complete notice when queued transitions directly to completed", () => {
    const { rerender, invalidateSpy } = setup({ status: "idle" });
    rerender({ progress: { status: "queued" } });
    rerender({ progress: { status: "completed" } });

    expect(toastMock.success).toHaveBeenCalledTimes(1);
    expect(toastMock.success).toHaveBeenCalledWith("Crawl complete", { description: "Library updated" });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["popsg", "files"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["popsg", "tree"] });
  });

  it("shows one Crawl failed notice when running or queued transitions to failed", () => {
    const { rerender } = setup({ status: "running" });
    rerender({ progress: { status: "failed", error: "Bridge offline" } });

    expect(toastMock.error).toHaveBeenCalledTimes(1);
    expect(toastMock.error).toHaveBeenCalledWith("Crawl failed", { description: "Bridge offline" });
  });

  it("still shows one Crawl complete notice after a failed load in the middle of a running crawl", () => {
    const { rerender, invalidateSpy } = setup({ status: "idle" });
    rerender({ progress: { status: "running" } });
    rerender({ progress: { status: "idle" } });
    rerender({ progress: { status: "completed", filesFound: 99 } });

    expect(toastMock).toHaveBeenCalledTimes(1);
    expect(toastMock.success).toHaveBeenCalledTimes(1);
    expect(toastMock.success).toHaveBeenCalledWith("Crawl complete", { description: "99 files indexed" });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["popsg", "files"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["popsg", "tree"] });
  });

  it("still shows one Crawl complete notice after a failed load in the middle of a queued crawl", () => {
    const { rerender } = setup({ status: "idle" });
    rerender({ progress: { status: "queued" } });
    rerender({ progress: { status: "idle" } });
    rerender({ progress: { status: "completed", filesFound: 10 } });

    expect(toastMock.success).toHaveBeenCalledTimes(1);
    expect(toastMock.success).toHaveBeenCalledWith("Crawl complete", { description: "10 files indexed" });
  });

  it("still shows one Crawl failed notice after a failed load in the middle of a crawl", () => {
    const { rerender } = setup({ status: "running" });
    rerender({ progress: { status: "idle" } });
    rerender({ progress: { status: "failed", error: "Disk error" } });

    expect(toastMock.error).toHaveBeenCalledTimes(1);
    expect(toastMock.error).toHaveBeenCalledWith("Crawl failed", { description: "Disk error" });
  });

  it("does not duplicate Crawl started after a failed load in the middle of a running crawl", () => {
    const { rerender } = setup({ status: "idle" });
    rerender({ progress: { status: "running" } });
    rerender({ progress: { status: "idle" } });
    rerender({ progress: { status: "running" } });
    rerender({ progress: { status: "completed", filesFound: 7 } });

    expect(toastMock).toHaveBeenCalledTimes(1);
    expect(toastMock.success).toHaveBeenCalledTimes(1);
  });

  it("does not repeat a completed notice after a later failed load, yet notifies on the next real crawl", () => {
    const { rerender } = setup({ status: "running" });
    rerender({ progress: { status: "completed", filesFound: 5 } });
    expect(toastMock.success).toHaveBeenCalledTimes(1);

    rerender({ progress: { status: "idle" } });
    rerender({ progress: { status: "completed", filesFound: 5 } });
    expect(toastMock.success).toHaveBeenCalledTimes(1);

    rerender({ progress: { status: "queued" } });
    rerender({ progress: { status: "running" } });
    rerender({ progress: { status: "completed", filesFound: 8 } });
    expect(toastMock).toHaveBeenCalledTimes(1);
    expect(toastMock.success).toHaveBeenCalledTimes(2);
    expect(toastMock.success).toHaveBeenLastCalledWith("Crawl complete", { description: "8 files indexed" });
  });
});
