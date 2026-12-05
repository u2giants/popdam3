import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { supabase } from "@/integrations/supabase/client";
import { useNasConfig, useStrictNasConfig } from "@/hooks/useNasConfig";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: vi.fn() },
}));

const from = vi.mocked(supabase.from);

function setConfig(rows: Record<string, unknown>[], error: unknown = null) {
  from.mockClear();
  from.mockReturnValue({
    select: vi.fn(() => ({
      in: vi.fn(async () => ({ data: rows, error })),
    })),
  } as never);
}

function wrapper(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
}

const complete = [
  { key: "NAS_HOST", value: "nas-a" },
  { key: "NAS_IP", value: "10.0.0.8" },
  { key: "NAS_SHARE", value: "art" },
];

describe("shared NAS configuration hook", () => {
  it("defaults view fills nas / 0.0.0.0 / share for missing keys", async () => {
    setConfig([{ key: "NAS_HOST", value: "stored-nas" }]);
    const { result } = renderHook(() => useNasConfig(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current).toEqual({ NAS_HOST: "stored-nas", NAS_IP: "0.0.0.0", NAS_SHARE: "share" }));
  });

  it("strict view is null when any key is missing", async () => {
    setConfig([{ key: "NAS_HOST", value: "stored-nas" }, { key: "NAS_IP", value: "10.0.0.8" }]);
    const { result } = renderHook(() => ({ defaults: useNasConfig(), strict: useStrictNasConfig() }), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.defaults).toBeDefined());
    expect(result.current.strict).toBeNull();
  });

  it("both views return stored values when all keys exist", async () => {
    setConfig(complete);
    const { result } = renderHook(() => ({ defaults: useNasConfig(), strict: useStrictNasConfig() }), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.defaults).toEqual({ NAS_HOST: "nas-a", NAS_IP: "10.0.0.8", NAS_SHARE: "art" }));
    expect(result.current.strict).toEqual(result.current.defaults);
  });

  it("both views read one cached query regardless of mount order", async () => {
    setConfig(complete);
    const first = renderHook(() => ({ strict: useStrictNasConfig(), defaults: useNasConfig() }), { wrapper: wrapper() });
    await waitFor(() => expect(first.result.current.defaults).toBeDefined());
    expect(from).toHaveBeenCalledOnce();
    first.unmount();

    from.mockClear();
    const second = renderHook(() => ({ defaults: useNasConfig(), strict: useStrictNasConfig() }), { wrapper: wrapper() });
    await waitFor(() => expect(second.result.current.defaults).toBeDefined());
    expect(from).toHaveBeenCalledOnce();
  });

  it("a read error yields undefined (defaults view) and null (strict view), never placeholder paths", async () => {
    setConfig([], { message: "read failed" });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => ({ defaults: useNasConfig(), strict: useStrictNasConfig() }), { wrapper: wrapper(client) });
    await waitFor(() => expect(client.getQueryState(["nas-config"])?.status).toBe("error"));
    expect(result.current.strict).toBeNull();
    expect(result.current.defaults).toBeUndefined();
  });
});
