import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InvitationSection } from "@/components/settings/UsersTab";

const { call, success, failure } = vi.hoisted(() => ({ call: vi.fn(), success: vi.fn(), failure: vi.fn() }));

vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({ startImpersonation: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", () => ({ toast: { success, error: failure, warning: vi.fn() } }));

const invitation = {
  id: "invite-1",
  email: "person@example.com",
  role: "user",
  apps: ["popdam"],
  created_at: "2026-06-01T12:00:00Z",
  accepted_at: null,
};

async function revokeWith(answer: () => Promise<unknown>) {
  let listed = [invitation];
  call.mockImplementation(async (action: string) => {
    if (action === "list-invites") return { ok: true, invitations: listed };
    const result = await answer();
    listed = [];
    return result;
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <InvitationSection defaultApp="popdam" />
    </QueryClientProvider>,
  );
  const row = (await screen.findByText(invitation.email)).closest("div.border-b") as HTMLElement;
  const buttons = within(row).getAllByRole("button");
  fireEvent.click(buttons[buttons.length - 1]);
  await waitFor(() => expect(call).toHaveBeenCalledWith("revoke-invite", { invitation_id: "invite-1" }));
}

describe("cancelling an invitation", () => {
  beforeEach(() => {
    call.mockReset();
    success.mockReset();
    failure.mockReset();
  });

  it.each([
    [{ ok: true, account_removed: false, reason: "already_used" }, "Invitation cancelled. The existing account was kept."],
    [{ ok: true, account_removed: true, reason: "unused_invited_account" }, "Invitation and unused account removed."],
    [{ ok: true, account_removed: false, reason: "no_account" }, "Invitation cancelled."],
  ])("says what happened to the account: %o", async (answer, message) => {
    await revokeWith(async () => answer);
    await waitFor(() => expect(success).toHaveBeenCalledWith(message));
    expect(failure).not.toHaveBeenCalled();
    expect(await screen.findByText("No invitations yet.")).toBeInTheDocument();
  });

  it("shows the error and keeps the invitation listed when it fails", async () => {
    await revokeWith(async () => {
      throw new Error("The invitation was not cancelled");
    });
    await waitFor(() => expect(failure).toHaveBeenCalledWith("The invitation was not cancelled"));
    expect(success).not.toHaveBeenCalled();
    expect(screen.getByText(invitation.email)).toBeInTheDocument();
  });
});
