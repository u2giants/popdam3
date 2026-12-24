import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ProtectedRoute from "@/components/ProtectedRoute";
import LoginPage from "@/pages/LoginPage";

const auth = vi.hoisted(() => ({
  user: null as { id: string } | null,
  signInWithOAuth: vi.fn().mockResolvedValue({ error: null }),
  signInWithPassword: vi.fn().mockResolvedValue({ error: null }),
  signUp: vi.fn().mockResolvedValue({ error: null }),
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: auth.user, loading: false }) }));
vi.mock("@/lib/external-supabase", () => ({ externalSupabase: { auth } }));

function Destination() {
  const { pathname, search, hash } = useLocation();
  return <div>{pathname + search + hash}</div>;
}

function app(entry: string) {
  return (
    <StrictMode>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/" element={<LoginPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/library" element={<ProtectedRoute><Destination /></ProtectedRoute>} />
          <Route path="/files" element={<ProtectedRoute><Destination /></ProtectedRoute>} />
        </Routes>
      </MemoryRouter>
    </StrictMode>
  );
}

describe("returning to a protected link after login", () => {
  const link = "/files?folder=Art%20Files#preview";

  beforeEach(() => {
    auth.user = null;
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  it("returns to the full URL after password sign-in", async () => {
    const { rerender } = render(app(link));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "member@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "test-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(auth.signInWithPassword).toHaveBeenCalledOnce());

    auth.user = { id: "member" };
    rerender(app(link));
    expect(await screen.findByText(link)).toBeInTheDocument();
  });

  it("restores the full URL after Microsoft returns to the app in a new document", async () => {
    const { unmount } = render(app(link));
    fireEvent.click(screen.getByRole("button", { name: "Sign in with Microsoft" }));
    await waitFor(() => expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: "azure",
      options: expect.objectContaining({ redirectTo: window.location.origin + "/" }),
    }));
    unmount();

    auth.user = { id: "member" };
    const callback = render(app("/"));
    expect(await screen.findByText(link)).toBeInTheDocument();
    callback.unmount();

    render(app("/login"));
    expect(await screen.findByText("/library")).toBeInTheDocument();
  });

  it("puts the destination in the email confirmation link, so a new tab restores it", async () => {
    const original = render(app(link));
    fireEvent.click(screen.getByRole("button", { name: "Need an account? Sign up" }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "member@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "test-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign up" }));
    await waitFor(() => expect(auth.signUp).toHaveBeenCalledOnce());
    const confirmation = new URL(auth.signUp.mock.calls[0][0].options.emailRedirectTo);
    expect(confirmation.origin).toBe(window.location.origin);
    original.unmount();
    sessionStorage.clear();

    auth.user = { id: "member" };
    render(app(confirmation.pathname + confirmation.search));
    expect(await screen.findByText(link)).toBeInTheDocument();
  });

  it("forgets the destination of an abandoned sign-in", async () => {
    const abandoned = render(app(link));
    fireEvent.click(screen.getByRole("button", { name: "Sign in with Microsoft" }));
    await waitFor(() => expect(auth.signInWithOAuth).toHaveBeenCalledOnce());
    abandoned.unmount();

    const { rerender } = render(app("/login"));
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
    auth.user = { id: "member" };
    rerender(app("/login"));
    expect(await screen.findByText("/library")).toBeInTheDocument();
  });

  it.each(["https://evil.example/files", "//evil.example/files", "/\\evil.example/files", "/login"])(
    "opens the library instead of %s",
    async (destination) => {
      auth.user = { id: "member" };
      render(app(`/login?returnTo=${encodeURIComponent(destination)}`));
      expect(await screen.findByText("/library")).toBeInTheDocument();
    },
  );
});
