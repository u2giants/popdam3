import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { FolderManager } from "@/components/settings/worker-management/SpacesAndFolders";

interface SettingsScreen {
  name: string;
  ui: ReactElement;
  /** Text naming what could not be loaded. */
  what: string;
  /** Labels of buttons that must not exist after a failed load. */
  buttons: RegExp[];
  stored: Record<string, unknown>;
  /** Performs one ordinary save. */
  save: () => void;
  /** Exactly what that save must send. */
  sent: Record<string, unknown>;
}

const SCREENS: SettingsScreen[] = [
  {
    name: "FolderManager",
    ui: <FolderManager />,
    what: "the volume mapping and scan folders",
    buttons: [/Add Folder/, /^Add$/, /Save Mapping/, /Test Paths/],
    stored: { SCAN_ROOTS: ["/mnt/nas/One"], NAS_CONTAINER_MOUNT_ROOT: "/mnt/nas", NAS_HOST_PATH: "/volume1/share" },
    save: () => {
      fireEvent.change(screen.getByPlaceholderText("Decor/Projects"), { target: { value: "Two" } });
      fireEvent.click(screen.getByRole("button", { name: /Add Folder/ }));
    },
    sent: { SCAN_ROOTS: ["/mnt/nas/One", "/mnt/nas/Two"] },
  },
];

function show(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const answer = (stored: Record<string, unknown>) => ({
  ok: true,
  config: Object.fromEntries(
    Object.entries(stored).map(([key, value]) => [key, { value, updated_at: "2026-12-24T10:00:00+00:00" }]),
  ),
});
const saves = () => call.mock.calls.filter(([action]) => action === "set-config");

beforeAll(() => {
  // The slider and switch controls measure themselves; jsdom has no ResizeObserver.
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
beforeEach(() => { call.mockReset(); });

describe.each(SCREENS)("$name", ({ ui, what, buttons, stored, save, sent }) => {
  it("offers no way to save after a failed load, and recovers on Retry", async () => {
    let failing = true;
    call.mockImplementation(async (action: string) => {
      if (action !== "get-config") return { ok: true };
      if (failing) throw new Error("[502] Bad gateway");
      return answer(stored);
    });
    show(ui);

    expect(await screen.findByText(`Could not load ${what}`)).toBeInTheDocument();
    for (const name of buttons) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(saves()).toEqual([]);

    failing = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.queryByText(`Could not load ${what}`)).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByText("Loading...")).not.toBeInTheDocument());
    expect(saves()).toEqual([]);
  });

  it("saves the same values as before after a good load", async () => {
    call.mockImplementation(async (action: string) => action === "get-config" ? answer(stored) : { ok: true });
    show(ui);
    await waitFor(() => expect(screen.queryByText("Loading...")).not.toBeInTheDocument());
    save();
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0][1]).toEqual({ entries: sent });
  });
});
