import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { lookup, role } = vi.hoisted(() => ({
  lookup: vi.fn(),
  role: { impersonated: null as "member" | null },
}));
vi.mock("@/integrations/supabase/client", () => {
  const query = { select: () => query, eq: () => query, maybeSingle: () => lookup() };
  return { supabase: { from: () => query } };
});
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, loading: false }) }));
vi.mock("@/hooks/useImpersonation", () => ({ useImpersonation: () => ({ impersonatedRole: role.impersonated }) }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call: vi.fn(async () => ({ ok: true, config: {} })) }) }));

import AiTaggingFailuresPage from "@/pages/AiTaggingFailuresPage";
import { useIsAdmin } from "./useIsAdmin";

const failure = { data: null, error: { message: "database unavailable" } };
const admin = { data: { id: "r1" }, error: null };

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>
  );
  return { client, wrapper };
}

describe("useIsAdmin", () => {
  beforeEach(() => {
    lookup.mockReset();
    role.impersonated = null;
  });

  it("reports a failed lookup, grants nothing, and recovers on retry", async () => {
    lookup.mockResolvedValueOnce(failure);
    const { result } = renderHook(() => useIsAdmin(), { wrapper: setup().wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current).toMatchObject({ isAdmin: false, isRealAdmin: false, isLoading: false });

    lookup.mockResolvedValue(admin);
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.isAdmin).toBe(true));
    expect(result.current.isError).toBe(false);
  });

  it("does not remember a failure: the next screen asks again", async () => {
    lookup.mockResolvedValueOnce(failure);
    const { wrapper } = setup();
    const first = renderHook(() => useIsAdmin(), { wrapper });
    await waitFor(() => expect(first.result.current.isError).toBe(true));
    first.unmount();
    lookup.mockResolvedValue(admin);
    const second = renderHook(() => useIsAdmin(), { wrapper });
    await waitFor(() => expect(second.result.current.isAdmin).toBe(true));
  });

  it("answers a plain no without an error", async () => {
    lookup.mockResolvedValue({ data: null, error: null });
    const { result } = renderHook(() => useIsAdmin(), { wrapper: setup().wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current).toMatchObject({ isAdmin: false, isRealAdmin: false, isError: false });
  });

  it("still hides administrator options while viewing as a member", async () => {
    role.impersonated = "member";
    lookup.mockResolvedValue(admin);
    const { result } = renderHook(() => useIsAdmin(), { wrapper: setup().wrapper });
    await waitFor(() => expect(result.current.isRealAdmin).toBe(true));
    expect(result.current.isAdmin).toBe(false);
  });

  it("shows 'could not check', not 'admins only', and Retry works", async () => {
    lookup.mockResolvedValueOnce(failure);
    render(<AiTaggingFailuresPage />, { wrapper: setup().wrapper });
    expect(await screen.findByText("Could not check your access")).toBeInTheDocument();
    expect(screen.queryByText("Admins only")).not.toBeInTheDocument();

    lookup.mockResolvedValue({ data: null, error: null });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Admins only")).toBeInTheDocument();
    expect(screen.queryByText("Could not check your access")).not.toBeInTheDocument();
  });
});
