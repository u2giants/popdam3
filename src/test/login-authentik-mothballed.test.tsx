import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import LoginPage from "@/pages/LoginPage";

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/lib/external-supabase", () => ({ externalSupabase: { auth: {} } }));

// Owner ruling, December 24, 2026: Authentik is mothballed (docs/AUTHENTICATION.md, Path 2).
it("offers Microsoft sign-in and no Authentik button", () => {
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  expect(screen.getByRole("button", { name: "Sign in with Microsoft" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /company account|authentik/i })).not.toBeInTheDocument();
});
