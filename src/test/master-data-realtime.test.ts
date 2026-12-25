import { readFile } from "node:fs/promises";
import path from "node:path";
import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StylesPage from "@/pages/StylesPage";

const hoisted = vi.hoisted(() => {
  type LiveCallback = (payload: { eventType: string; new: Record<string, unknown>; old: Record<string, unknown> }) => void;
  const live: { callback: LiveCallback | null; statusCallback: ((status: string) => void) | null } = {
    callback: null,
    statusCallback: null,
  };
  const channel: Record<string, unknown> = {};
  channel.on = vi.fn((_type: string, _filter: unknown, cb: LiveCallback) => {
    live.callback = cb;
    return channel;
  });
  channel.subscribe = vi.fn((statusCb?: (status: string) => void) => {
    live.statusCallback = statusCb ?? null;
    return channel;
  });
  return {
    live,
    channel,
    removeChannel: vi.fn(),
    fetchRowsPage: vi.fn(),
    fetchStyleRow: vi.fn(),
    fetchCount: vi.fn(),
    emptyList: vi.fn(async () => []),
  };
});

vi.mock("ag-grid-react", async () => {
  const React = await import("react");
  return { AgGridReact: React.forwardRef(() => null) };
});

vi.mock("ag-grid-community", () => {
  const theme: Record<string, unknown> = {};
  theme.withPart = () => theme;
  theme.withParams = () => theme;
  return {
    AllCommunityModule: {},
    ModuleRegistry: { registerModules: () => undefined },
    iconSetMaterial: {},
    themeQuartz: theme,
  };
});

vi.mock("ag-grid-enterprise", () => ({
  AllEnterpriseModule: {},
  LicenseManager: { setLicenseKey: () => undefined },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    channel: () => hoisted.channel,
    removeChannel: hoisted.removeChannel,
    from: () => ({ select: () => ({ eq: async () => ({ data: [], error: null }) }) }),
    rpc: async () => ({ data: [], error: null }),
  },
}));

vi.mock("@/pages/styles/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/pages/styles/api")>();
  return {
    ...actual,
    fetchRowsPage: hoisted.fetchRowsPage,
    fetchStyleRow: hoisted.fetchStyleRow,
    fetchCount: hoisted.fetchCount,
    fetchCustomerOptions: hoisted.emptyList,
    fetchLicensorOptions: hoisted.emptyList,
    fetchDesignerOptions: hoisted.emptyList,
    fetchFactoryOptions: hoisted.emptyList,
    fetchPackagingTypeOptions: hoisted.emptyList,
    fetchDepthOptions: hoisted.emptyList,
    fetchSavedViews: hoisted.emptyList,
  };
});

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/hooks/useIsAdmin", () => ({ useIsAdmin: () => ({ isAdmin: false }) }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call: vi.fn() }) }));
vi.mock("@/hooks/useAppearance", () => ({ useAppearance: () => ({ theme: "light" }) }));
vi.mock("@/components/orders/VendorStatisticsPanel", () => ({ VendorStatisticsPanel: () => null }));


const { fetchRowsPage, fetchStyleRow, fetchCount } = hoisted;
const ROW_SHEET = "License.Style";

const makeRow = (id: string) => ({ id, source_sheet: ROW_SHEET, source_row_number: 1, sku: `SKU-${id}` });

/** Shape Supabase sends for postgres_changes. */
function sendAdded(id: string, sheet = ROW_SHEET) {
  act(() => {
    hoisted.live.callback?.({ eventType: "INSERT", new: { id, source_sheet: sheet }, old: {} });
  });
}
function sendEdited(id: string) {
  act(() => {
    hoisted.live.callback?.({ eventType: "UPDATE", new: { id, source_sheet: ROW_SHEET }, old: { id } });
  });
}
function sendDeleted(id: string) {
  act(() => {
    hoisted.live.callback?.({ eventType: "DELETE", new: {}, old: { id } });
  });
}
function statusChange(status: string) {
  act(() => {
    hoisted.live.statusCallback?.(status);
  });
}
function returnToTab() {
  focusManager.setFocused(false);
  focusManager.setFocused(true);
}
function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
}
async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

let queryClient: QueryClient;

async function renderPageAndSettle() {
  queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        staleTime: 5_000,
      },
    },
  });
  render(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(StylesPage)));
  for (let i = 0; i < 5; i += 1) await advance(50);
}

beforeEach(() => {
  vi.useFakeTimers();
  hoisted.live.callback = null;
  hoisted.live.statusCallback = null;
  fetchRowsPage.mockReset();
  fetchStyleRow.mockReset();
  fetchCount.mockReset();
  hoisted.removeChannel.mockReset();
  fetchRowsPage.mockImplementation(async () => ({
    rows: [makeRow("row-1"), makeRow("row-2")],
    hasNextPage: false,
    nextOffset: null,
  }));
  fetchStyleRow.mockImplementation(async (id: string) => makeRow(id));
  fetchCount.mockImplementation(async () => 2);
});

afterEach(() => {
  cleanup();
  setVisibility("visible");
  focusManager.setFocused(undefined);
  queryClient?.clear();
  vi.useRealTimers();
});

describe("Master Data realtime refresh", () => {
  it("subscribes to row changes for the active sheet and cleans up the channel", async () => {
    const source = await readFile(path.resolve(__dirname, "../pages/StylesPage.tsx"), "utf8");

    expect(source).toContain('channel(`style-tracker-rows:${active.name}`)');
    expect(source).toContain('{ event: "*", schema: "public", table: "style_tracker_rows" }');
    expect(source).toContain('changedSourceSheet !== active.name');
    expect(source).toContain('queryKey: ["style-rows", active.name]');
    expect(source).toContain('queryKey: ["style-row-count", active.name]');
    expect(source).toContain("supabase.removeChannel(channel)");
  });

  it("reloads once after a burst", async () => {
    await renderPageAndSettle();
    expect(fetchRowsPage).toHaveBeenCalled();
    const rowsBefore = fetchRowsPage.mock.calls.length;
    const countBefore = fetchCount.mock.calls.length;

    for (let i = 0; i < 20; i += 1) {
      sendAdded(`new-${i}`);
      await advance(100);
    }
    await advance(1000);

    expect(fetchRowsPage.mock.calls.length - rowsBefore).toBe(1);
    expect(fetchCount.mock.calls.length - countBefore).toBe(1);
  });

  it("fetches only the edited row", async () => {
    await renderPageAndSettle();
    const rowsBefore = fetchRowsPage.mock.calls.length;

    sendEdited("row-1");
    await advance(1000);

    expect(fetchStyleRow).toHaveBeenCalledTimes(1);
    expect(fetchStyleRow).toHaveBeenCalledWith("row-1");
    expect(fetchRowsPage.mock.calls.length - rowsBefore).toBe(0);
  });

  it("does not reload on return to the tab", async () => {
    await renderPageAndSettle();
    const rowsBefore = fetchRowsPage.mock.calls.length;

    await advance(10_000);
    returnToTab();
    await advance(1000);

    expect(fetchRowsPage.mock.calls.length - rowsBefore).toBe(0);
  });

  /** Runs one case after the first load and returns the sheet of each load it caused. */
  async function loadsDuring(run: () => Promise<void>) {
    await renderPageAndSettle();
    const before = fetchRowsPage.mock.calls.length;
    await run();
    return fetchRowsPage.mock.calls.slice(before).map(([sheet]) => sheet as string);
  }

  it("reloads within five seconds when a burst does not stop", async () => {
    expect(await loadsDuring(async () => {
      for (let i = 0; i < 49; i += 1) { sendAdded(`new-${i}`); await advance(100); }
    })).toEqual([]);
    sendAdded("last");
    await advance(100);
    expect(fetchRowsPage.mock.calls.length).toBe(2);
  });

  it("treats a deleted row, which names no sheet, as this sheet, and ignores another sheet's row", async () => {
    expect(await loadsDuring(async () => { sendDeleted("row-1"); await advance(600); })).toEqual([ROW_SHEET]);
    sendAdded("other", "Generic.Style");
    await advance(600);
    expect(fetchRowsPage.mock.calls.length).toBe(2);
  });

  it("reloads nothing for the old sheet when the sheet changes during the wait", async () => {
    expect(await loadsDuring(async () => {
      sendAdded("new");
      fireEvent.click(screen.getByRole("button", { name: "Generic" }));
      await advance(6000);
    })).toEqual(["Generic.Style"]);
  });

  it("reloads a sheet that was closed for a while, because its changes were not heard", async () => {
    expect(await loadsDuring(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Generic" }));
      await advance(1000);
      fireEvent.click(screen.getByRole("button", { name: "Licensed" }));
      await advance(1000);
    })).toEqual(["Generic.Style", ROW_SHEET]);
  });

  it("reloads nothing after the page closes", async () => {
    expect(await loadsDuring(async () => { sendAdded("new"); cleanup(); await advance(6000); })).toEqual([]);
    expect(hoisted.removeChannel).toHaveBeenCalled();
  });

  it("reloads once when a connection lost during a burst is restored, not on the first connection", async () => {
    expect(await loadsDuring(async () => { statusChange("SUBSCRIBED"); await advance(1000); })).toEqual([]);
    sendAdded("new");
    statusChange("CHANNEL_ERROR");
    statusChange("SUBSCRIBED");
    await advance(1000);
    expect(fetchRowsPage.mock.calls.length).toBe(2);
  });

  it("waits while the tab is hidden and reloads once on return", async () => {
    expect(await loadsDuring(async () => {
      setVisibility("hidden");
      sendAdded("new");
      await advance(20_000);
    })).toEqual([]);
    setVisibility("visible");
    await advance(1000);
    expect(fetchRowsPage.mock.calls.length).toBe(2);
  });

  it("fetches a row edited during a sheet load again when the load ends", async () => {
    await renderPageAndSettle();
    fetchRowsPage.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      return { rows: [makeRow("row-1")], hasNextPage: false, nextOffset: null };
    });
    sendAdded("new");
    await advance(600);
    fetchStyleRow.mockImplementation(async (id: string) => ({ ...makeRow(id), sku: "EDITED" }));
    sendEdited("row-1");
    await advance(3000);
    const data = queryClient.getQueryData<{ pages: { rows: { sku: string }[] }[] }>(["style-rows", ROW_SHEET]);
    expect(data?.pages[0].rows[0].sku).toBe("EDITED");
  });
});
