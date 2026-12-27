import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { toast } from "sonner";
import { FolderManager, SpacesConfigSettings } from "@/components/settings/worker-management/SpacesAndFolders";
import { AutoScanSettings, DateCutoffSettings, ImageOutputSettings } from "@/components/settings/worker-management/ScanAndOutputSettings";
import { PollingConfig, ResourceGuardSettings } from "@/components/settings/worker-management/ResourceAndPolling";
import { RenderPolicyEditor } from "@/components/settings/windows-agent/RenderPolicyEditor";
import { WindowsAgentSetup } from "@/components/settings/windows-agent/AgentSetup";
import { AiTaggingInstructionsSection } from "@/components/settings/ApisTab";
import AiSettingsTab from "@/components/settings/ai-settings/AiSettingsTab";

interface SettingsScreen {
  name: string;
  ui: ReactElement;
  /** Text naming what could not be loaded. */
  what: string;
  /** Labels of buttons that must not exist after a failed load. */
  buttons: RegExp[];
  /** Labels of buttons that must still exist after a failed load. */
  present?: RegExp[];
  stored: Record<string, unknown>;
  /** Performs one ordinary save. */
  save: () => void;
  /** True when the Save button shows even without unsaved edits. */
  alwaysOffersSave?: boolean;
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
  {
    name: "SpacesConfigSettings",
    ui: <SpacesConfigSettings />,
    what: "the DigitalOcean Spaces settings",
    buttons: [/Save Spaces Config/, /^Show$/, /^Hide$/],
    stored: {
      SPACES_CONFIG: { bucket_name: "stored-bucket", region: "ams3", endpoint: "https://ams3.example.test", public_base_url: "https://files.example.test" },
    },
    save: () => {
      fireEvent.change(screen.getByPlaceholderText("popdam"), { target: { value: "new-bucket" } });
      fireEvent.click(screen.getByRole("button", { name: /Save Spaces Config/ }));
    },
    sent: {
      SPACES_CONFIG: { bucket_name: "new-bucket", region: "ams3", endpoint: "https://ams3.example.test", public_base_url: "https://files.example.test" },
    },
  },
  {
    name: "DateCutoffSettings",
    ui: <DateCutoffSettings />,
    what: "the date cutoffs",
    buttons: [/Save Date Cutoffs/, /Purge/],
    stored: { SCAN_MIN_DATE: "2015-03-01", THUMBNAIL_MIN_DATE: "2018-06-15" },
    save: () => {
      fireEvent.change(screen.getByDisplayValue("2015-03-01"), { target: { value: "2012-01-01" } });
      fireEvent.click(screen.getByRole("button", { name: /Save Date Cutoffs/ }));
    },
    sent: { SCAN_MIN_DATE: "2012-01-01" },
  },
  {
    name: "ImageOutputSettings",
    ui: <ImageOutputSettings />,
    what: "the image output settings",
    buttons: [/Save Image Settings/],
    stored: { IMAGE_OUTPUT: { thumbnail_height: 500, preview_height: 1500, jpeg_quality: 70 } },
    save: () => {
      fireEvent.keyDown(screen.getAllByRole("slider")[0], { key: "ArrowRight" });
      fireEvent.click(screen.getByRole("button", { name: /Save Image Settings/ }));
    },
    sent: { IMAGE_OUTPUT: { thumbnail_height: 550, preview_height: 1500, jpeg_quality: 70 } },
  },
  {
    name: "AutoScanSettings",
    ui: <AutoScanSettings />,
    what: "the auto-scan settings",
    buttons: [/Save Interval/],
    stored: { AUTO_SCAN_CONFIG: { enabled: true, interval_hours: 12 } },
    save: () => {
      fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowRight" });
      fireEvent.click(screen.getByRole("button", { name: /Save Interval/ }));
    },
    sent: { AUTO_SCAN_CONFIG: { enabled: true, interval_hours: 13 } },
  },
  {
    name: "ResourceGuardSettings",
    ui: <ResourceGuardSettings />,
    what: "the resource limits",
    buttons: [/Save Resource Guard/, /Add Schedule/],
    stored: {
      RESOURCE_GUARD: { default_cpu_shares: 60, default_memory_limit_mb: 1024, default_thumb_concurrency: 3, batch_size: 200, schedules: [] },
    },
    save: () => {
      fireEvent.keyDown(screen.getAllByRole("slider")[0], { key: "ArrowRight" });
      fireEvent.click(screen.getByRole("button", { name: /Save Resource Guard/ }));
    },
    sent: {
      RESOURCE_GUARD: { default_cpu_shares: 65, default_memory_limit_mb: 1024, default_thumb_concurrency: 3, batch_size: 200, schedules: [] },
    },
  },
  {
    name: "PollingConfig",
    ui: <PollingConfig />,
    what: "the polling settings",
    buttons: [/Save Polling Config/],
    stored: { POLLING_CONFIG: { idle_seconds: 45, active_seconds: 7, batch_size: 250 } },
    save: () => {
      fireEvent.change(screen.getByDisplayValue("45"), { target: { value: "60" } });
      fireEvent.click(screen.getByRole("button", { name: /Save Polling Config/ }));
    },
    sent: { POLLING_CONFIG: { idle_seconds: 60, active_seconds: 7, batch_size: 250 } },
  },
  {
    name: "RenderPolicyEditor",
    ui: <RenderPolicyEditor />,
    what: "the render policy",
    buttons: [/Save Policy/],
    stored: {
      WINDOWS_RENDER_POLICY: {
        mode: "shared", shared_percent: 55, shared_types: ["psd"], shared_min_mb: 12,
        require_windows_healthy: false, max_pending_jobs: 800, final_fallback_on_local_failure: false,
      },
    },
    save: () => {
      fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowRight" });
      fireEvent.click(screen.getByRole("button", { name: /Save Policy/ }));
    },
    sent: {
      WINDOWS_RENDER_POLICY: {
        mode: "shared", shared_percent: 60, shared_types: ["psd"], shared_min_mb: 12,
        require_windows_healthy: false, max_pending_jobs: 800, final_fallback_on_local_failure: false,
      },
    },
  },
  {
    name: "WindowsAgentSetup (NAS Access)",
    ui: <WindowsAgentSetup />,
    what: "the NAS settings",
    buttons: [/Save NAS Settings/],
    alwaysOffersSave: true,
    present: [/Generate Install Token/, /Send Test Job/],
    stored: {
      WINDOWS_AGENT_NAS_HOST: "\\\\nas.example.test",
      WINDOWS_AGENT_NAS_SHARE: "/team/share",
      WINDOWS_AGENT_NAS_MOUNT_PATH: "Z:\\team",
      WINDOWS_AGENT_SG_NAS_MOUNT_PATH: "Y:\\styles\\",
      WINDOWS_AGENT_NAS_USER: "svc-render",
      WINDOWS_AGENT_RENDER_CONCURRENCY: "9",
    },
    save: () => {
      fireEvent.click(screen.getByRole("button", { name: /Save NAS Settings/ }));
    },
    sent: {
      WINDOWS_AGENT_NAS_HOST: "nas.example.test",
      WINDOWS_AGENT_NAS_SHARE: "team/share",
      WINDOWS_AGENT_NAS_MOUNT_PATH: "Z:\\team",
      WINDOWS_AGENT_SG_NAS_MOUNT_PATH: "Y:\\styles",
      WINDOWS_AGENT_NAS_USER: "svc-render",
      WINDOWS_AGENT_RENDER_CONCURRENCY: "9",
    },
  },
  {
    name: "AiTaggingInstructionsSection",
    ui: <AiTaggingInstructionsSection />,
    what: "the tagging instructions",
    alwaysOffersSave: true,
    buttons: [/Save Instructions/],
    stored: { TAGGING_INSTRUCTIONS: "Stored note: SKU hints" },
    save: () => {
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "Stored note: SKU hints and room scenes" } });
      fireEvent.click(screen.getByRole("button", { name: /Save Instructions/ }));
    },
    sent: { TAGGING_INSTRUCTIONS: "Stored note: SKU hints and room scenes" },
  },
];

function show(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const LOADED = "2026-12-24T10:00:00+00:00";
const answer = (stored: Record<string, unknown>) => ({
  ok: true,
  config: Object.fromEntries(
    Object.entries(stored).map(([key, value]) => [key, { value, updated_at: LOADED }]),
  ),
});
/** Save buttons that appear only while there are unsaved edits. */
const draftButtons = (buttons: RegExp[]) => buttons.filter((name) => name.source.startsWith("Save"));
const saves = () => call.mock.calls.filter(([action]) => action === "set-config");

beforeAll(() => {
  // The slider and switch controls measure themselves; jsdom has no ResizeObserver.
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
beforeEach(() => {
  call.mockReset();
  vi.mocked(toast.error).mockClear();
});

describe.each(SCREENS)("$name", ({ ui, what, buttons, present, stored, save, sent, alwaysOffersSave }) => {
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
    for (const name of present ?? []) expect(screen.getByRole("button", { name })).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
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
    expect(saves()[0][1]).toEqual({
      entries: sent,
      expected_updated_at: Object.fromEntries(Object.keys(sent).map((key) => [key, LOADED])),
    });
  });

  it("shows the current values and sends nothing more when someone else saved first", async () => {
    call.mockImplementation(async (action: string) => {
      if (action === "get-config") return answer(stored);
      if (action === "set-config") throw new Error("[409] Someone changed this setting");
      return { ok: true };
    });
    show(ui);
    await waitFor(() => expect(screen.queryByText("Loading...")).not.toBeInTheDocument());
    const loads = () => call.mock.calls.filter(([action, body]) => action === "get-config" && body.keys.includes(Object.keys(sent)[0])).length;
    const before = loads();
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Someone else changed this setting")));
    expect(loads()).toBe(before + 1);
    expect(saves()).toHaveLength(1);
    // The form restarted from the stored values: only forms that always offer Save still do.
    if (!alwaysOffersSave) for (const name of draftButtons(buttons)) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
  });
});

describe("AI Settings general tab", () => {
  it("shows the load error with Retry and no routing switch until the settings load", async () => {
    let failing = true;
    call.mockImplementation(async (action: string) => {
      if (action === "get-config") {
        if (failing) throw new Error("[502] Bad gateway");
        return answer({ OPENAI_ROUTE: "openrouter" });
      }
      if (action === "get-openrouter-vision-models") return { ok: true, models: [] };
      return { ok: true };
    });
    show(<AiSettingsTab activeSubTab="general" onSubTabChange={() => {}} />);

    const alert = (await screen.findByText("Could not load the AI settings")).closest('[role="alert"]') as HTMLElement;
    expect(screen.queryByRole("switch", { name: "Send OpenAI models directly to OpenAI" })).not.toBeInTheDocument();
    expect(saves()).toEqual([]);

    failing = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("switch", { name: "Send OpenAI models directly to OpenAI" })).toBeInTheDocument();
    expect(screen.queryByText("Could not load the AI settings")).not.toBeInTheDocument();
  });
});
