import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ProtectedRoute from "@/components/ProtectedRoute";
import ResetPasswordPage from "@/pages/ResetPasswordPage";

const mocks = vi.hoisted(() => ({
  signOut: vi.fn(),
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  session: { user: { id: "u1" } } as unknown,
}));

vi.mock("sonner", () => ({ toast: { error: mocks.error, warning: mocks.warning } }));
vi.mock("@/lib/external-supabase", () => ({
  AUTH_STORAGE_KEY: "sb-popdam-auth-token",
  externalSupabase: {
    auth: {
      signOut: mocks.signOut,
      getSession: mocks.getSession,
      onAuthStateChange: mocks.onAuthStateChange,
    },
  },
}));

import { AuthProvider, useAuth } from "./useAuth";

function setup() {
  const qc = new QueryClient();
  qc.setQueryData(["secret"], "prev-user-data");
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: qc }, createElement(AuthProvider, null, children));
  return { qc, ...renderHook(() => useAuth(), { wrapper }) };
}

beforeEach(() => {
  mocks.getSession.mockReset().mockResolvedValue({ data: { session: mocks.session }, error: null });
  mocks.onAuthStateChange.mockReset().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  mocks.error.mockReset();
});

describe("initial session check (#2192)", () => {
  it("goes to sign in when the first check rejects", async () => {
    mocks.getSession.mockRejectedValue(new Error("network"));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <MemoryRouter initialEntries={["/downloads"]}>
            <Routes>
              <Route path="/downloads" element={<ProtectedRoute>Downloads</ProtectedRoute>} />
              <Route path="/login" element={<h1>Sign in</h1>} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining("Could not check your sign-in"));
  });

  it("preserves a reported session when the check returns a network error", async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null }, error: new Error("network") });
    mocks.onAuthStateChange.mockImplementation((callback) => {
      callback("INITIAL_SESSION", mocks.session);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    const { result } = setup();
    await act(async () => {});
    expect(result.current.session).toBe(mocks.session);
    expect(result.current.loading).toBe(false);
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it("does not restore a session after the listener reports sign-out", async () => {
    mocks.onAuthStateChange.mockImplementation((callback) => {
      callback("SIGNED_OUT", null);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    const { result } = setup();
    await act(async () => {});
    expect(result.current.session).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it("keeps a newer sign-in when the startup event reports a failed lookup", async () => {
    mocks.getSession.mockRejectedValue(new Error("network"));
    mocks.onAuthStateChange.mockImplementation((callback) => {
      callback("SIGNED_IN", mocks.session);
      callback("INITIAL_SESSION", null);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    const { result } = setup();
    await act(async () => {});
    expect(result.current.session).toBe(mocks.session);
    expect(result.current.loading).toBe(false);
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it("shows a way out when reset link verification fails", async () => {
    mocks.getSession.mockRejectedValue(new Error("network"));
    render(<MemoryRouter><ResetPasswordPage /></MemoryRouter>);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not verify your reset link");
    expect(screen.getByRole("link", { name: "return to sign in" })).toHaveAttribute("href", "/login");
  });

  it("keeps a verified recovery link usable when session lookup fails", async () => {
    mocks.getSession.mockRejectedValue(new Error("network"));
    mocks.onAuthStateChange.mockImplementation((callback) => {
      callback("PASSWORD_RECOVERY", mocks.session);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    render(<MemoryRouter><ResetPasswordPage /></MemoryRouter>);
    await act(async () => {});
    expect(screen.getByLabelText("New password")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("signOut (#1088)", () => {
  beforeEach(() => {
    mocks.signOut.mockReset();
    mocks.warning.mockReset();
  });

  it("clears local state silently on success", async () => {
    mocks.signOut.mockResolvedValue({ error: null });
    const { result, qc } = setup();
    await waitFor(() => expect(result.current.user).not.toBeNull());
    await act(() => result.current.signOut());
    expect(result.current.user).toBeNull();
    expect(result.current.session).toBeNull();
    expect(qc.getQueryData(["secret"])).toBeUndefined();
    expect(mocks.warning).not.toHaveBeenCalled();
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
  });

  it("clears local session and warns when server returns an error", async () => {
    mocks.signOut.mockResolvedValueOnce({ error: new Error("500") }).mockResolvedValue({ error: null });
    const { result, qc } = setup();
    await waitFor(() => expect(result.current.user).not.toBeNull());
    await act(() => result.current.signOut());
    expect(mocks.signOut).toHaveBeenLastCalledWith({ scope: "local" });
    expect(result.current.user).toBeNull();
    expect(qc.getQueryData(["secret"])).toBeUndefined();
    expect(mocks.warning).toHaveBeenCalledTimes(1);
  });

  it("clears local state and warns even when every sign-out call throws", async () => {
    mocks.signOut.mockRejectedValue(new Error("network"));
    localStorage.setItem("sb-popdam-auth-token", "{\"access_token\":\"x\"}");
    localStorage.setItem("sb-popdam-auth-token-code-verifier", "v");
    const { result } = setup();
    await waitFor(() => expect(result.current.user).not.toBeNull());
    await act(() => result.current.signOut());
    expect(result.current.user).toBeNull();
    expect(result.current.session).toBeNull();
    expect(localStorage.getItem("sb-popdam-auth-token")).toBeNull();
    expect(localStorage.getItem("sb-popdam-auth-token-code-verifier")).toBeNull();
    expect(mocks.warning).toHaveBeenCalledTimes(1);
  });
});
