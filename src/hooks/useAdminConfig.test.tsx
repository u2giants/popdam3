import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call }) }));

import { useAdminConfig, type AdminConfigState } from "./useAdminConfig";

const SPEC = { SCAN_ROOTS: "list", IMAGE_OUTPUT: "object", NAS_HOST_PATH: "string", DO_SPACES_KEY: "secret" } as const;

function load() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, ...renderHook(() => useAdminConfig(SPEC), { wrapper }) };
}

function ready(state: AdminConfigState<typeof SPEC>) {
  if (state.status !== "ready") throw new Error(`expected ready, got ${state.status}`);
  return state;
}

describe("useAdminConfig", () => {
  beforeEach(() => { call.mockReset(); });

  it("is loading, with no values, until the answer arrives", () => {
    call.mockReturnValue(new Promise(() => {}));
    expect(load().result.current).toEqual({ status: "loading" });
  });

  it("reads stored values and their times", async () => {
    call.mockResolvedValue({
      ok: true,
      config: {
        SCAN_ROOTS: { value: ["/a", "/b"], updated_at: "2026-12-24T10:00:00+00:00" },
        DO_SPACES_KEY: { value: "", configured: true, updated_at: "2026-12-24T11:00:00+00:00" },
      },
    });
    const { result } = load();
    await waitFor(() => expect(result.current.status).toBe("ready"));
    const config = ready(result.current);
    expect(config.value("SCAN_ROOTS")).toEqual(["/a", "/b"]);
    expect(config.updatedAt("SCAN_ROOTS")).toBe("2026-12-24T10:00:00+00:00");
    expect(config.configured("DO_SPACES_KEY")).toBe(true);
    expect(call).toHaveBeenCalledWith("get-config", { keys: Object.keys(SPEC) });
  });

  it("is ready, with no value, when a setting was never set", async () => {
    call.mockResolvedValue({ ok: true, config: { IMAGE_OUTPUT: { value: null, updated_at: "t" } } });
    const { result } = load();
    await waitFor(() => expect(result.current.status).toBe("ready"));
    const config = ready(result.current);
    expect(config.value("SCAN_ROOTS")).toBeUndefined();
    expect(config.updatedAt("SCAN_ROOTS")).toBeNull();
    expect(config.value("IMAGE_OUTPUT")).toBeUndefined();
  });

  it("reports a failure, then recovers on retry", async () => {
    call.mockRejectedValueOnce(new Error("[502] Bad gateway"));
    const { result } = load();
    await waitFor(() => expect(result.current.status).toBe("failed"));
    const failed = result.current;
    if (failed.status !== "failed") throw new Error("not failed");
    expect(failed.error.message).toBe("[502] Bad gateway");

    call.mockResolvedValue({ ok: true, config: { NAS_HOST_PATH: { value: "/v", updated_at: "t" } } });
    act(() => failed.retry());
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(ready(result.current).value("NAS_HOST_PATH")).toBe("/v");
  });

  it.each([
    ["a list that is text", { config: { SCAN_ROOTS: { value: "/a" } } }],
    ["a list holding a non-text item", { config: { SCAN_ROOTS: { value: ["/a", 3] } } }],
    ["an object that is a list", { config: { IMAGE_OUTPUT: { value: [] } } }],
    ["text that is a number", { config: { NAS_HOST_PATH: { value: 7 } } }],
    ["an entry without its envelope", { config: { NAS_HOST_PATH: "/v" } }],
    ["no settings at all", {}],
    ["a web page", "<!doctype html><html></html>"],
  ])("fails, rather than using a default, on %s", async (_name, answer) => {
    call.mockResolvedValue(answer);
    const { result } = load();
    await waitFor(() => expect(result.current.status).toBe("failed"));
  });

  it("keeps good values when a background refresh fails", async () => {
    call.mockResolvedValueOnce({ ok: true, config: { NAS_HOST_PATH: { value: "/v", updated_at: "t" } } });
    const { result, client } = load();
    await waitFor(() => expect(result.current.status).toBe("ready"));
    call.mockRejectedValue(new Error("down"));
    await act(() => client.refetchQueries());
    expect(ready(result.current).value("NAS_HOST_PATH")).toBe("/v");
  });
});
