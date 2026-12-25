import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { SgNasSettings } from "./PopSGSettingsPage";
import formSource from "./SgNasForm.tsx?raw";

const stored = { ok: true, host: "nas.example", share: "guides", mountPath: "Q:", user: "reader", passwordSet: true };
const saves = () => call.mock.calls.filter(([action]) => action === "set-sg-nas-config");

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><SgNasSettings /></QueryClientProvider>);
}

describe("SgNasSettings", () => {
  beforeEach(() => { call.mockReset(); });

  it.each([
    ["the load fails", () => { throw new Error("[502] Bad gateway"); }],
    ["the answer holds no settings", () => ({ ok: true })],
  ])("offers no way to save when %s, and recovers on Retry", async (_name, answer) => {
    call.mockImplementation(async () => answer());
    show();
    expect(await screen.findByText("Could not load the style guide NAS settings")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

    call.mockImplementation(async () => stored);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByDisplayValue("nas.example")).toBeInTheDocument();
    expect(saves()).toEqual([]);
  });

  it("saves every field, and leaves the password alone when it is blank", async () => {
    call.mockResolvedValue(stored);
    show();
    fireEvent.change(await screen.findByDisplayValue("guides"), { target: { value: "guides2" } });
    expect(screen.getByTestId("sg-nas-pass-status")).toHaveTextContent("(set)");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0][1]).toEqual({ host: "nas.example", share: "guides2", mountPath: "Q:", user: "reader" });
  });

  // The server-side test checks the page; this covers the form's own file (#194).
  it("never names the stored password key", () => {
    expect(formSource).toContain("set-sg-nas-config");
    expect(formSource).not.toContain("WINDOWS_AGENT_SG_NAS_PASS");
  });
});
