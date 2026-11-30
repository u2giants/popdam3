import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UsersSection } from "@/components/settings/UsersTab";

const { call, startImpersonation, getSession, rpc } = vi.hoisted(() => ({
  call: vi.fn(),
  startImpersonation: vi.fn(),
  getSession: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@/hooks/useAdminApi", () => ({
  useAdminApi: () => ({ call }),
}));

vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({ startImpersonation }),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession },
    schema: () => ({ rpc }),
  },
}));

function renderUsersSection() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/settings"]}>
        <Routes>
          <Route path="/settings" element={<UsersSection />} />
          <Route path="/library" element={<div>Library destination</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("UsersSection read-only retirement", () => {
  beforeEach(() => {
    call.mockReset();
    startImpersonation.mockReset();
    getSession.mockReset();
    rpc.mockReset();

    call.mockImplementation(async (action: string) => {
      if (action === "list-users") {
        return {
          users: [
            {
              id: "u-1",
              email: "alice@example.com",
              full_name: "Alice",
              created_at: "2026-01-01T00:00:00Z",
              isAdmin: false,
              apps: ["popdam", "styleguides"],
            },
            {
              id: "u-2",
              email: "bob@example.com",
              full_name: "Bob",
              created_at: "2026-01-02T00:00:00Z",
              isAdmin: true,
              apps: ["popdam"],
            },
          ],
        };
      }
      return { ok: true };
    });

    getSession.mockResolvedValue({ data: { session: { access_token: "tok" } } });
    rpc.mockResolvedValue({
      data: [
        { id: "p-1", email: "alice@example.com", roles: ["sales"], status: "active" },
        { id: "p-2", email: "bob@example.com", roles: [], status: "active" },
      ],
      error: null,
    });
  });

  it("links to POP Admin Portal and shows read-only badges without mutation controls", async () => {
    renderUsersSection();

    const portalLink = await screen.findByRole("link", {
      name: /Manage roles & app access in POP Admin Portal/i,
    });
    expect(portalLink).toHaveAttribute("href", "https://admin.designflow.app/users");
    expect(portalLink).toHaveAttribute("target", "_blank");
    expect(portalLink).toHaveAttribute("rel", "noopener noreferrer");

    const usersFrame = screen.getByTitle("POP Users & Roles");
    expect(usersFrame).toHaveAttribute("src", "https://admin.designflow.app/users?app=popdam&embed=1");

    expect(await screen.findByText("alice@example.com")).toBeInTheDocument();
    expect(screen.getByText("bob@example.com")).toBeInTheDocument();
    expect(screen.getAllByText("PopDAM")).toHaveLength(2);
    expect(screen.getByText("PopSG")).toBeInTheDocument();
    expect(screen.getByText("Sales")).toBeInTheDocument();
    expect(screen.getByText("No role")).toBeInTheDocument();

    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.queryAllByRole("combobox")).toHaveLength(0);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("crm_admin_user_directory");
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith("list-users");
  });

  it("preserves View as impersonation and navigates to /library", async () => {
    renderUsersSection();

    const viewAsButtons = await screen.findAllByRole("button", { name: /View as/i });
    expect(viewAsButtons).toHaveLength(2);

    fireEvent.click(viewAsButtons[0]);

    expect(startImpersonation).toHaveBeenCalledWith({
      id: "u-1",
      email: "alice@example.com",
      isAdmin: false,
    });
    await waitFor(() => {
      expect(screen.getByText("Library destination")).toBeInTheDocument();
    });
  });
});
