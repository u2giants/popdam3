import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { createQueryClient, LOAD_FAILED_MESSAGE } from "@/lib/query-client";

vi.mock("sonner", () => ({
  toast: { error: vi.fn() },
}));

const failing = (message: string) => () => Promise.reject(new Error(message));

describe("createQueryClient load-failure toast", () => {
  beforeEach(() => {
    vi.mocked(toast.error).mockClear();
  });

  it("shows one toast when a query fails on its first load", async () => {
    const client = createQueryClient();

    await expect(
      client.fetchQuery({ queryKey: ["first-load"], queryFn: failing("network down"), retry: false }),
    ).rejects.toThrow("network down");

    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(LOAD_FAILED_MESSAGE, {
      id: "load-failed",
      description: "network down",
    });
  });

  it("reuses one toast id across repeated failed polls of a never-loaded query", async () => {
    const client = createQueryClient();

    for (let poll = 0; poll < 5; poll += 1) {
      await expect(
        client.fetchQuery({ queryKey: ["polled"], queryFn: failing(`poll ${poll} failed`), retry: false, staleTime: 0 }),
      ).rejects.toThrow();
    }

    expect(toast.error).toHaveBeenCalledTimes(5);
    const ids = vi.mocked(toast.error).mock.calls.map(([, options]) => (options as { id: string }).id);
    expect(new Set(ids).size).toBe(1);
  });

  it("stays quiet when a background refresh fails after data was shown", async () => {
    const client = createQueryClient();

    await client.fetchQuery({ queryKey: ["refreshed"], queryFn: () => Promise.resolve("loaded"), retry: false });
    await expect(
      client.fetchQuery({ queryKey: ["refreshed"], queryFn: failing("refresh failed"), retry: false, staleTime: 0 }),
    ).rejects.toThrow("refresh failed");

    expect(client.getQueryData(["refreshed"])).toBe("loaded");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("stays quiet for a query that opts out because its own screen shows the failure", async () => {
    const client = createQueryClient();

    await expect(
      client.fetchQuery({
        queryKey: ["own-error"],
        queryFn: failing("screen shows this"),
        retry: false,
        meta: { showsOwnError: true },
      }),
    ).rejects.toThrow("screen shows this");

    expect(toast.error).not.toHaveBeenCalled();
  });

  it("shares one toast between different failing queries, so an outage does not stack them", async () => {
    const client = createQueryClient();

    await expect(client.fetchQuery({ queryKey: ["alpha"], queryFn: failing("a"), retry: false })).rejects.toThrow();
    await expect(client.fetchQuery({ queryKey: ["beta"], queryFn: failing("b"), retry: false })).rejects.toThrow();

    const ids = vi.mocked(toast.error).mock.calls.map(([, options]) => (options as { id: string }).id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });
});
