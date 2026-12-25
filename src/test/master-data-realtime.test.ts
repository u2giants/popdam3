import { readFile } from "node:fs/promises";
import path from "node:path";
import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StylesPage from "@/pages/StylesPage";
import { insertMasterDataRow } from "@/lib/master-data-loading";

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
    rpc: vi.fn(),
    grid: { props: null as unknown },
    emptyList: vi.fn(async () => []),
  };
});

vi.mock("ag-grid-react", async () => {
  const React = await import("react");
  return { AgGridReact: React.forwardRef((props: unknown, _ref) => { hoisted.grid.props = props; return null; }) };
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
    rpc: hoisted.rpc,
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
    searchCandidates: hoisted.emptyList,
    searchManualCandidates: hoisted.emptyList,
  };
});

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/hooks/useIsAdmin", () => ({ useIsAdmin: () => ({ isAdmin: true }) }));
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
  hoisted.rpc.mockReset();
  hoisted.rpc.mockImplementation(async () => ({ data: [], error: null }));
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

describe("Master Data added and deleted rows show at once", () => {
  type Row = { id: string; source_sheet: string; source_row_number: number; sku: string; row_data?: unknown };
  type Menu = Array<string | { name: string; action: () => void }>;
  type GridProps = { rowData: Row[]; getContextMenuItems: (params: unknown) => Menu };
  const numbered = (id: string, source_row_number: number): Row => ({ ...makeRow(id), source_row_number, row_data: { origin: "user_added" } });
  const grid = () => hoisted.grid.props as GridProps;
  const shown = () => grid().rowData.map((row) => row.id);
  const loads = () => fetchRowsPage.mock.calls.length;

  /** What the database holds; a load reads it when it starts and answers after `loadMs`. */
  let stored: Row[];
  let loadMs: number;

  beforeEach(() => {
    stored = [numbered("row-9", 9), numbered("row-5", 5)];
    loadMs = 0;
    fetchRowsPage.mockImplementation(async () => {
      const rows = [...stored];
      if (loadMs) await new Promise((resolve) => setTimeout(resolve, loadMs));
      return { rows, hasNextPage: false, nextOffset: null };
    });
    fetchStyleRow.mockImplementation(async (id: string) => stored.find((row) => row.id === id) ?? null);
    fetchCount.mockImplementation(async () => stored.length);
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  /** Opens the page; from then on every load takes ten seconds, as it does live. */
  async function open() {
    await renderPageAndSettle();
    expect(loads()).toBe(1);
    loadMs = 10_000;
  }
  const store = (row: Row) => { stored = [row, ...stored].sort((a, b) => b.source_row_number - a.source_row_number); };
  const unstore = (id: string) => { stored = stored.filter((row) => row.id !== id); };

  /** The database call saves at once and answers after `answerMs`. */
  function answerRpc(answerMs: number, save: () => unknown) {
    hoisted.rpc.mockImplementation(async (name: string) => {
      if (!/^(add|delete)_style_tracker_rows$/.test(name)) return { data: [], error: null };
      const data = save();
      await new Promise((resolve) => setTimeout(resolve, answerMs));
      return { data, error: null };
    });
  }
  const deleteHere = (id: string, answerMs = 200) => {
    answerRpc(answerMs, () => { unstore(id); return [{ deleted_count: 1, skipped_count: 0 }]; });
    const menu = grid().getContextMenuItems({ node: { data: grid().rowData.find((row) => row.id === id) }, column: null, defaultItems: [] });
    const item = menu.find((entry) => typeof entry === "object" && entry.name === "Delete row") as { action: () => void };
    act(() => item.action());
  };
  const addHere = async (rows: Row[], label = `+${rows.length}`, answerMs = 200) => {
    answerRpc(answerMs, () => { rows.forEach(store); return rows; });
    fireEvent.keyDown(screen.getByRole("button", { name: /^Row$/ }), { key: "Enter" });
    await advance(50);
    fireEvent.click(screen.getByRole("menuitem", { name: label }));
  };

  it("takes an own deleted row out at once and loads the sheet once", async () => {
    await open();
    deleteHere("row-9");
    await advance(250);
    expect(shown()).toEqual(["row-5"]);
    sendDeleted("row-9");
    await advance(12_000);
    expect(loads()).toBe(2);
    expect(shown()).toEqual(["row-5"]);
    expect(screen.getByText("1 rows loaded")).toBeTruthy();
  });

  it("shows an own added row in its place at once and loads the sheet once", async () => {
    await open();
    await addHere([numbered("row-7", 7)]);
    await advance(300);
    expect(shown()).toEqual(["row-9", "row-7", "row-5"]);
    sendAdded("row-7");
    await advance(12_000);
    expect(loads()).toBe(2);
    expect(shown()).toEqual(["row-9", "row-7", "row-5"]);
    expect(screen.getByText("3 rows loaded")).toBeTruthy();
  });

  it("loads once when the live message arrives before the save is answered", async () => {
    await open();
    deleteHere("row-9", 300);
    await advance(100);
    sendDeleted("row-9");
    await advance(12_000);
    expect(loads()).toBe(2);
    expect(shown()).toEqual(["row-5"]);

    await addHere([numbered("row-10", 10)], "+1", 300);
    await advance(100);
    sendAdded("row-10");
    await advance(12_000);
    expect(loads()).toBe(3);
    expect(shown()).toEqual(["row-10", "row-5"]);
  });

  it("still reloads for another person's change that arrives during the own load", async () => {
    await open();
    deleteHere("row-9");
    await advance(300);
    sendDeleted("row-9");
    store(numbered("other", 12));
    sendAdded("other");
    await advance(600);
    expect(loads()).toBe(3);
    await advance(12_000);
    expect(loads()).toBe(3);
    expect(shown()).toEqual(["other", "row-5"]);
  });

  it("reloads when another person deletes a row that was added here", async () => {
    await open();
    await addHere([numbered("mine", 10)]);
    await advance(300);
    sendAdded("mine");
    await advance(12_000);
    unstore("mine");
    sendDeleted("mine");
    await advance(50);
    expect(shown()).toEqual(["row-9", "row-5"]);
    await advance(600);
    expect(loads()).toBe(3);
  });

  it("shows another person's added and deleted rows before the reload, which still follows once", async () => {
    await open();
    store(numbered("row-7", 7));
    sendAdded("row-7");
    unstore("row-5");
    sendDeleted("row-5");
    await advance(50);
    expect(shown()).toEqual(["row-9", "row-7"]);
    expect(loads()).toBe(1);
    await advance(12_000);
    expect(loads()).toBe(2);
    expect(shown()).toEqual(["row-9", "row-7"]);
  });

  it("fetches only the first five rows of a burst alone, then loads once", async () => {
    await open();
    for (let i = 0; i < 8; i += 1) {
      store(numbered(`new-${i}`, 20 + i));
      sendAdded(`new-${i}`);
    }
    await advance(50);
    expect(fetchStyleRow).toHaveBeenCalledTimes(5);
    await advance(12_000);
    expect(loads()).toBe(2);
    expect(shown()).toHaveLength(10);

    store(numbered("later", 40));
    sendAdded("later");
    await advance(50);
    expect(shown()[0]).toBe("later");
  });

  it("fetches no single rows for a large own add, also when its live messages arrive", async () => {
    await open();
    const rows = Array.from({ length: 10 }, (_, i) => numbered(`mine-${i}`, 20 + i));
    await addHere(rows);
    await advance(300);
    rows.forEach((row) => sendAdded(row.id));
    await advance(12_000);
    expect(fetchStyleRow).not.toHaveBeenCalled();
    expect(loads()).toBe(2);
    expect(shown()).toHaveLength(12);
  });

  it("falls back to the reload when the added row cannot be fetched", async () => {
    await open();
    fetchStyleRow.mockRejectedValue(new Error("offline"));
    store(numbered("row-7", 7));
    sendAdded("row-7");
    await advance(100);
    expect(shown()).toEqual(["row-9", "row-5"]);
    await advance(12_000);
    expect(shown()).toEqual(["row-9", "row-7", "row-5"]);
  });

  it("does not let an older load bring a deleted row back or lose a new one for good", async () => {
    await open();
    loadMs = 700;
    statusChange("CHANNEL_ERROR");
    statusChange("SUBSCRIBED");
    await advance(900);
    expect(loads()).toBe(2);
    // That load is running and has already read the rows below.
    unstore("row-9");
    sendDeleted("row-9");
    store(numbered("row-7", 7));
    sendAdded("row-7");
    await advance(50);
    expect(shown()).toEqual(["row-7", "row-5"]);
    await advance(300);
    expect(shown()).not.toContain("row-9");
    await advance(3000);
    expect(loads()).toBe(3);
    expect(shown()).toEqual(["row-7", "row-5"]);
  });

  it("does not show a row that was deleted while it was being fetched", async () => {
    await open();
    const gone = numbered("gone", 11);
    fetchStyleRow.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      return gone;
    });
    sendAdded("gone");
    await advance(50);
    sendDeleted("gone");
    await advance(300);
    expect(shown()).toEqual(["row-9", "row-5"]);
  });
});

describe("insertMasterDataRow", () => {
  const item = (id: string, source_row_number: number | null) => ({ id, source_row_number });
  const pages = (more: boolean) => [
    { rows: [item("9", 9), item("8", 8)], hasNextPage: true },
    { rows: [item("5", 5), item("4", 4)], hasNextPage: more },
  ];
  const ids = (list: ReturnType<typeof pages>) => list.map((page) => page.rows.map((row) => row.id));

  it("puts a row in its place across pages, highest number first", () => {
    expect(ids(insertMasterDataRow(pages(false), item("10", 10)))).toEqual([["10", "9", "8"], ["5", "4"]]);
    expect(ids(insertMasterDataRow(pages(false), item("6", 6)))).toEqual([["9", "8"], ["6", "5", "4"]]);
    expect(ids(insertMasterDataRow(pages(false), item("1", 1)))).toEqual([["9", "8"], ["5", "4", "1"]]);
    expect(ids(insertMasterDataRow(pages(false), item("none", null)))).toEqual([["9", "8"], ["5", "4", "none"]]);
  });

  it("leaves a row that is already there, and one below the pages loaded so far, alone", () => {
    const before = pages(true);
    expect(insertMasterDataRow(before, item("5", 5))).toBe(before);
    expect(insertMasterDataRow(before, item("1", 1))).toBe(before);
    expect(insertMasterDataRow([], item("1", 1))).toEqual([]);
  });
});
