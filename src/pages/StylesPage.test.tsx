import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ColDef } from "ag-grid-community";
import type { SavedView, StyleRow } from "./styles/types";

/** The whole Master Data page with a stand-in grid: what staff do, and what gets saved. */
type Plan = { field: string; value: string | number | boolean | null; summary: string };
type GridProps = {
  rowData: StyleRow[];
  columnDefs: ColDef<StyleRow>[];
  onCellValueChanged: (event: unknown) => void;
  onSelectionChanged: (event: unknown) => void;
  getContextMenuItems: (params: unknown) => Array<string | { name: string; action?: () => void; subMenu?: Array<{ name: string; action: () => void }> }>;
  getRowStyle: (params: { data: StyleRow }) => Record<string, string> | undefined;
};

const h = vi.hoisted(() => ({
  grid: { props: null as unknown, columnDefsSeen: new Set<unknown>() },
  api: {
    applyColumnState: vi.fn(),
    resetColumnState: vi.fn(),
    setFilterModel: vi.fn(),
    getColumnState: vi.fn(() => [{ colId: "B", width: 222 }]),
    getFilterModel: vi.fn(() => ({ B: { filter: "x" } })),
    getSelectedRows: vi.fn(() => [] as unknown[]),
    getRowNode: vi.fn(() => undefined),
    setSideBarVisible: vi.fn(),
    openToolPanel: vi.fn(),
  },
  user: { isAdmin: true },
  writes: [] as Array<{ table: string; action: string; values?: unknown; id?: unknown }>,
  writeError: null as Error | null,
  rpc: vi.fn(),
  channels: [] as Array<{ name: string; filter: unknown; handler: (payload: unknown) => void }>,
  removed: 0,
  adminApi: vi.fn(),
  data: {
    fetchRowsPage: vi.fn(),
    fetchStyleRow: vi.fn(),
    fetchCount: vi.fn(async () => 2),
    fetchSavedViews: vi.fn(),
    fetchCellAuditLog: vi.fn(),
    searchCandidates: vi.fn(),
    searchManualCandidates: vi.fn(),
    transferStagedDepths: vi.fn(),
    refreshBridgeWithMeasurement: vi.fn(),
  },
  aiPlan: null as unknown,
}));

vi.mock("ag-grid-react", async () => {
  const React = await import("react");
  return {
    AgGridReact: React.forwardRef((props: { onGridReady?: (event: unknown) => void }, ref: React.Ref<unknown>) => {
      h.grid.props = props;
      h.grid.columnDefsSeen.add((props as { columnDefs?: unknown }).columnDefs);
      React.useImperativeHandle(ref, () => ({ api: h.api }));
      // The real grid reports ready once, after it mounts.
      const ready = React.useRef(props.onGridReady);
      React.useEffect(() => ready.current?.({ api: h.api }), []);
      return null;
    }),
  };
});
vi.mock("ag-grid-enterprise", () => ({ AllEnterpriseModule: {}, LicenseManager: { setLicenseKey: vi.fn() } }));
vi.mock("ag-grid-community", async (original) => ({
  ...(await original<typeof import("ag-grid-community")>()),
  AllCommunityModule: {},
  ModuleRegistry: { registerModules: vi.fn() },
}));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), warning: vi.fn(), success: vi.fn() }),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "user-1" } }) }));
vi.mock("@/hooks/useIsAdmin", () => ({ useIsAdmin: () => ({ isAdmin: h.user.isAdmin }) }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call: h.adminApi }) }));
vi.mock("@/hooks/useAppearance", () => ({ useAppearance: () => ({ theme: "light" }) }));
vi.mock("@/components/orders/VendorStatisticsPanel", () => ({ VendorStatisticsPanel: () => <p>vendor numbers</p> }));
vi.mock("@/components/grid/GridAiHelperDialog", () => ({
  GridAiHelperDialog: ({ onApply, selectedRowCount, fields }: { onApply: (plan: Plan) => Promise<void>; selectedRowCount: number; fields: unknown[] }) => (
    <button onClick={() => void onApply(h.aiPlan as Plan).then(() => toast("applied"), (error: Error) => toast(error.message))}>
      AI {selectedRowCount} of {fields.length}
    </button>
  ),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      const write: { table: string; action: string; values?: unknown; id?: unknown } = { table, action: "" };
      const chain: Record<string, unknown> = {};
      for (const action of ["insert", "update", "delete"]) {
        chain[action] = (values: unknown) => {
          write.action = action;
          write.values = values;
          h.writes.push(write);
          return chain;
        };
      }
      chain.select = () => chain;
      chain.single = () => chain;
      chain.eq = (_column: string, value: unknown) => {
        write.id = value;
        return chain;
      };
      chain.then = (resolve: (value: unknown) => unknown) =>
        Promise.resolve({ data: { id: "view-new", ...(write.values as object) }, error: h.writeError }).then(resolve);
      return chain;
    },
    rpc: h.rpc,
    channel: (name: string) => {
      const channel = {
        on: (_event: string, filter: unknown, handler: (payload: unknown) => void) => {
          h.channels.push({ name, filter, handler });
          return channel;
        },
        subscribe: () => channel,
      };
      return channel;
    },
    removeChannel: () => {
      h.removed += 1;
    },
  },
}));
vi.mock("./styles/api", async (original) => ({
  ...(await original<typeof import("./styles/api")>()),
  ...h.data,
  fetchCustomerOptions: async () => [{ id: "c1", name: "Test Customer" }],
  fetchLicensorOptions: async () => ["Test Licensor"],
  fetchDesignerOptions: async () => ["Test Designer"],
  fetchFactoryOptions: async () => ["Test Factory"],
  fetchPackagingTypeOptions: async () => ["Box"],
  fetchDepthOptions: async () => [
    { id: "d1", code: "1", label: "1.5", selectable: true },
    { id: "d2", code: "2", label: "9", selectable: false },
  ],
}));
vi.mock("./styles/helpers", async (original) => ({
  ...(await original<typeof import("./styles/helpers")>()),
  fetchPropertyOptions: async () => ["Test Property"],
  fetchSizeOptions: async () => ["12x12"],
}));

import StylesPage from "./StylesPage";

const row = (id: string, over: Partial<StyleRow> = {}) =>
  ({ id, source_sheet: "License.Style", source_row_number: 1, tracker_type: "licensed", sku: null, row_data: {}, match_status: "unmatched", ...over }) as StyleRow;
const view = (id: string, name: string): SavedView =>
  ({ id, view_name: name, source_sheet: "License.Style", column_state: [{ colId: "D", width: 99 }], filter_model: { D: 1 }, updated_at: "" }) as SavedView;

const grid = () => h.grid.props as GridProps;
const column = (letter: string) => grid().columnDefs.find((item) => item.colId === letter)!;
const errorToast = (title: string, description: string) => expect(toast.error).toHaveBeenCalledWith(title, { description });

let client: QueryClient;
async function openPage() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = render(
    <QueryClientProvider client={client}>
      <StylesPage />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(grid().rowData).toHaveLength(2));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return page;
}

/** What the real grid does when a cell is edited: set the value, then report it. */
async function editCell(rowId: string, letter: string, newValue: unknown) {
  const data = grid().rowData.find((item) => item.id === rowId)!;
  const colDef = column(letter);
  const read = () => (colDef.valueGetter as (params: unknown) => unknown)({ data });
  const oldValue = read();
  const changed = (colDef.valueSetter as (params: unknown) => boolean)({ data, oldValue, newValue });
  if (changed) await act(async () => grid().onCellValueChanged({ data, colDef, oldValue, newValue: read() }));
  return changed;
}

const menuFor = (rowId: string, letter: string | null) =>
  grid().getContextMenuItems({
    node: { data: grid().rowData.find((item) => item.id === rowId) },
    column: letter ? { getColId: () => letter } : null,
    defaultItems: ["copy"],
  });
const deleteItem = (rowId: string) => menuFor(rowId, null).find((item) => typeof item === "object" && item.name === "Delete row") as { action: () => void } | undefined;

async function openMenu(name: RegExp) {
  fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
  await screen.findByRole("menu");
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  h.writes.length = 0;
  h.channels.length = 0;
  h.removed = 0;
  h.writeError = null;
  h.user.isAdmin = true;
  h.grid.columnDefsSeen.clear();
  h.rpc.mockResolvedValue({ data: null, error: null });
  h.adminApi.mockResolvedValue({ ok: true, model: "m", ranking: { choice_index: null, probabilities: [] } });
  h.data.fetchRowsPage.mockImplementation(async () => ({
    rows: [row("r1", { designer: "Old Name", customer_sku: "before" }), row("r2", { row_data: { origin: "user_added" }, sku: "TEST2" })],
    hasNextPage: false,
    nextOffset: 1500,
  }));
  h.data.fetchStyleRow.mockImplementation(async (id: string) => row(id, { customer_sku: "from database" }));
  h.data.fetchSavedViews.mockResolvedValue([view("v1", "First view"), view("v2", "Second view")]);
  h.data.fetchCellAuditLog.mockResolvedValue([]);
  h.data.searchCandidates.mockResolvedValue([]);
  h.data.searchManualCandidates.mockResolvedValue([]);
  h.data.transferStagedDepths.mockResolvedValue([]);
  h.data.refreshBridgeWithMeasurement.mockResolvedValue({ error: null });
});

describe("Master Data row changes", () => {
  it("saves an edited cell, refreshes linked item data and shows the stored row", async () => {
    await openPage();
    await editCell("r1", "L", "after");

    await waitFor(() => expect(grid().rowData[0].customer_sku).toBe("from database"));
    expect(h.writes).toEqual([
      { table: "style_tracker_rows", action: "update", id: "r1", values: { row_data: { L: "after", customer_sku: "after" }, customer_sku: "after" } },
    ]);
    expect(h.data.refreshBridgeWithMeasurement).toHaveBeenCalledTimes(1);
    expect(h.data.transferStagedDepths).not.toHaveBeenCalled();
  });

  it("puts the stored value back when a save fails", async () => {
    h.writeError = new Error("no permission");
    h.data.fetchStyleRow.mockResolvedValue(row("r1", { customer_sku: "before" }));
    await openPage();
    await editCell("r1", "L", "after");

    await waitFor(() => errorToast("Could not save style row", "no permission"));
    await waitFor(() => expect(grid().rowData[0].customer_sku).toBe("before"));
    expect(h.data.refreshBridgeWithMeasurement).not.toHaveBeenCalled();
  });

  it("says so when a saved row cannot be re-read, and still refreshes the change history", async () => {
    await openPage();
    const refresh = vi.spyOn(client, "invalidateQueries");
    h.data.fetchStyleRow.mockRejectedValue(new Error("offline"));
    await editCell("r1", "L", "after");

    await waitFor(() => errorToast("Could not refresh the changed row", "Refresh to load its latest values."));
    await waitFor(() => expect(refresh).toHaveBeenCalledWith({ queryKey: ["style-cell-audit"] }));
  });

  it("refuses a designer who is not on the list without saving", async () => {
    await openPage();
    expect(await editCell("r1", "F", "Someone Else")).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("Choose a designer from the creative designer list");
    expect(h.writes).toEqual([]);
  });

  it("saves a Depth and carries it to DesignFlow", async () => {
    h.data.transferStagedDepths.mockResolvedValue([{ tracker_row_id: "r1", outcome: "transferred", item_number: "TEST1", staged_depth: "1.5" }]);
    await openPage();
    await editCell("r1", "DEPTH", "1.5");

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Depth 1.5 copied to DesignFlow item TEST1."));
    expect(h.writes).toEqual([{ table: "style_tracker_rows", action: "update", id: "r1", values: { staged_product_depth_id: "d1" } }]);
    expect(h.data.transferStagedDepths).toHaveBeenCalledWith(["r1"]);
    expect(h.data.refreshBridgeWithMeasurement).not.toHaveBeenCalled();
  });

  it("keeps the Depth saved when copying it to DesignFlow fails", async () => {
    h.data.transferStagedDepths.mockRejectedValue(new Error("DesignFlow is down"));
    await openPage();
    await editCell("r1", "DEPTH", "1.5");

    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith("Depth saved in Master Data; copying it to DesignFlow failed", { description: "DesignFlow is down" }),
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("adds rows to the sheet being shown", async () => {
    await openPage();
    await openMenu(/^Row$/);
    fireEvent.click(screen.getByRole("menuitem", { name: "+5" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("5 rows added"));
    expect(h.rpc).toHaveBeenCalledWith("add_style_tracker_rows", { p_source_sheet: "License.Style", p_tracker_type: "licensed", p_count: 5 });
    await waitFor(() => expect(h.data.fetchRowsPage).toHaveBeenCalledTimes(2));
  });

  it("deletes a row that was created here, after asking", async () => {
    const ask = vi.spyOn(window, "confirm").mockReturnValue(true);
    h.rpc.mockResolvedValue({ data: [{ deleted_count: 1, skipped_count: 0 }], error: null });
    await openPage();
    await act(async () => deleteItem("r2")!.action());

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Row deleted"));
    expect(ask).toHaveBeenCalledWith("Delete this Master Data row (TEST2)? This cannot be undone.");
    expect(h.rpc).toHaveBeenCalledWith("delete_style_tracker_rows", { p_row_ids: ["r2"] });
    await waitFor(() => expect(h.data.fetchRowsPage).toHaveBeenCalledTimes(2));
  });

  it("offers no delete on a row that was not created here", async () => {
    await openPage();
    expect(deleteItem("r1")).toBeUndefined();
  });

  it("deletes nothing when the question is answered no", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    await openPage();
    await act(async () => deleteItem("r2")!.action());
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("ignores a second delete while the first is still running, then allows the next one", async () => {
    const ask = vi.spyOn(window, "confirm").mockReturnValue(true);
    let finish!: (value: unknown) => void;
    h.rpc.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await openPage();
    // The grid holds on to the first callback it was given; use that same one throughout.
    const keptByGrid = (column("source_row_number") ?? grid().columnDefs[0]).cellRendererParams as { onDeleteRow: (row: StyleRow) => void };
    const target = grid().rowData[1];
    await act(async () => keptByGrid.onDeleteRow(target));
    await act(async () => keptByGrid.onDeleteRow(target));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledTimes(1);

    await act(async () => finish({ data: [{ deleted_count: 0, skipped_count: 1 }], error: null }));
    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith("Row was not deleted", { description: "Only rows created here in Master Data can be deleted." }),
    );
    await act(async () => keptByGrid.onDeleteRow(target));
    expect(ask).toHaveBeenCalledTimes(2);
    expect(h.rpc).toHaveBeenCalledTimes(2);
  });
});

describe("Master Data live updates", () => {
  it("keeps one subscription per sheet and replaces it when the sheet changes", async () => {
    const page = await openPage();
    expect(h.channels.map((channel) => channel.name)).toEqual(["style-tracker-rows:License.Style"]);

    fireEvent.click(screen.getByRole("button", { name: "Generic" }));
    await waitFor(() => expect(h.channels).toHaveLength(2));
    expect(h.channels[1].name).toBe("style-tracker-rows:Generic.Style");
    expect(h.channels[1].filter).toEqual({ event: "*", schema: "public", table: "style_tracker_rows" });
    expect(h.removed).toBe(1);
    page.unmount();
    expect(h.removed).toBe(2);
  });

  it("refreshes only the changed row, ignores the other sheet, and reloads for a new row", async () => {
    await openPage();
    const { handler } = h.channels[0];
    await act(async () => handler({ eventType: "UPDATE", new: { id: "r2", source_sheet: "Generic.Style" }, old: {} }));
    expect(h.data.fetchStyleRow).not.toHaveBeenCalled();

    await act(async () => handler({ eventType: "UPDATE", new: { id: "r2", source_sheet: "License.Style" }, old: {} }));
    await waitFor(() => expect(grid().rowData[1].customer_sku).toBe("from database"));
    expect(h.data.fetchRowsPage).toHaveBeenCalledTimes(1);
    expect(h.data.fetchCount).toHaveBeenCalledTimes(1);

    await act(async () => handler({ eventType: "INSERT", new: { id: "r3", source_sheet: "License.Style" }, old: {} }));
    await waitFor(() => expect(h.data.fetchRowsPage).toHaveBeenCalledTimes(2));
    expect(h.data.fetchCount).toHaveBeenCalledTimes(2);
  });
});

describe("Master Data saved views", () => {
  const key = "master-data-active-view:License.Style";

  it("applies the remembered view once, and not again when views reload", async () => {
    localStorage.setItem(key, "v2");
    await openPage();
    await waitFor(() => expect(screen.getByRole("button", { name: "Second view" })).toBeInTheDocument());
    expect(h.api.applyColumnState).toHaveBeenCalledTimes(1);
    expect(h.api.applyColumnState).toHaveBeenCalledWith({ state: [{ colId: "D", width: 99 }], applyOrder: true });
    expect(h.api.setFilterModel).toHaveBeenLastCalledWith({ D: 1 });

    await act(async () => client.invalidateQueries({ queryKey: ["style-tracker-views"] }));
    expect(h.data.fetchSavedViews).toHaveBeenCalledTimes(2);
    expect(h.api.applyColumnState).toHaveBeenCalledTimes(1);
  });

  it("applies a chosen view, remembers it, and resets to default", async () => {
    await openPage();
    await openMenu(/Views/);
    fireEvent.click(screen.getByRole("menuitem", { name: "First view" }));
    expect(localStorage.getItem(key)).toBe("v1");
    expect(h.api.applyColumnState).toHaveBeenCalledTimes(1);

    h.api.resetColumnState.mockClear();
    await openMenu(/First view/);
    fireEvent.click(screen.getByRole("menuitem", { name: "Reset to default" }));
    expect(localStorage.getItem(key)).toBeNull();
    expect(h.api.resetColumnState).toHaveBeenCalledTimes(1);
    expect(h.api.setFilterModel).toHaveBeenLastCalledWith(null);
  });

  const saveAs = async (name: string) => {
    await openMenu(/Views/);
    fireEvent.click(screen.getByRole("menuitem", { name: /Save current view/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByPlaceholderText("e.g. Concept pipeline"), { target: { value: name } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save view" }));
  };

  it("saves the current layout as a new view and selects it", async () => {
    await openPage();
    await saveAs("  Mine  ");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved view “Mine”"));
    expect(h.writes).toEqual([
      {
        table: "style_tracker_user_views",
        action: "insert",
        values: { user_id: "user-1", source_sheet: "License.Style", view_name: "Mine", column_state: [{ colId: "B", width: 222 }], filter_model: { B: { filter: "x" } } },
      },
    ]);
    expect(localStorage.getItem(key)).toBe("view-new");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps the dialog open when a view cannot be saved", async () => {
    h.writeError = new Error("name taken");
    await openPage();
    await saveAs("Mine");
    await waitFor(() => errorToast("Could not save view", "name taken"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("updates, renames and deletes a view", async () => {
    localStorage.setItem(key, "v1");
    await openPage();
    await openMenu(/First view/);
    fireEvent.click(screen.getByRole("menuitem", { name: "Update “First view”" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Updated “First view”"));
    expect(h.writes.at(-1)).toMatchObject({ action: "update", id: "v1", values: { column_state: [{ colId: "B", width: 222 }], filter_model: { B: { filter: "x" } } } });

    await openMenu(/First view/);
    fireEvent.click(screen.getAllByTitle("Rename view")[0]);
    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByDisplayValue("First view");
    fireEvent.change(input, { target: { value: "Renamed" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Renamed view to “Renamed”"));
    expect(h.writes.at(-1)).toMatchObject({ action: "update", id: "v1", values: { view_name: "Renamed" } });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await openMenu(/First view/);
    fireEvent.click(screen.getAllByTitle("Delete view")[0]);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Deleted “First view”"));
    expect(h.writes.at(-1)).toMatchObject({ action: "delete", id: "v1" });
    expect(localStorage.getItem(key)).toBeNull();
  });
});

describe("Master Data matching", () => {
  const candidate = { target_schema: "core", target_table: "designer", target_id: "t1", target_label: "Test Designer", score: 1 };

  it("approves a match and takes the value off the list", async () => {
    h.data.searchCandidates.mockResolvedValue([candidate]);
    await openPage();
    expect(screen.getByRole("option", { name: "Designer: Old Name (1)" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "designer:old name" } });
    fireEvent.click(await screen.findByRole("button", { name: /Approve: Test Designer/ }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Master Data link saved"));
    expect(h.rpc).toHaveBeenCalledWith("upsert_style_tracker_value_resolution", {
      p_field_key: "designer",
      p_raw_value: "Old Name",
      p_resolution_type: "canonical",
      p_target_schema: "core",
      p_target_table: "designer",
      p_target_id: "t1",
      p_target_label: "Test Designer",
    });
    await waitFor(() => expect(screen.queryByRole("option", { name: "Designer: Old Name (1)" })).toBeNull());
  });

  it("dismisses a value into Master Data, and keeps it listed when that fails", async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: new Error("denied") });
    await openPage();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "designer:old name" } });
    const dismiss = screen.getByRole("button", { name: "Dismiss: Keep In Master Data" });
    fireEvent.click(dismiss);
    await waitFor(() => errorToast("Could not save Master Data value", "denied"));
    expect(screen.getByRole("option", { name: "Designer: Old Name (1)" })).toBeInTheDocument();

    await waitFor(() => expect(dismiss).toBeEnabled());
    fireEvent.click(dismiss);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Master Data-only value saved"));
    expect(h.rpc).toHaveBeenLastCalledWith("upsert_style_tracker_value_resolution", {
      p_field_key: "designer",
      p_raw_value: "Old Name",
      p_resolution_type: "master_data",
      p_local_value: "Old Name",
    });
    await waitFor(() => expect(screen.queryByRole("option", { name: "Designer: Old Name (1)" })).toBeNull());
  });

  it("searches the shared table only when nothing was suggested and two letters are typed", async () => {
    h.data.searchManualCandidates.mockResolvedValue([candidate]);
    await openPage();
    const input = await screen.findByPlaceholderText(/^Search .* values$/);
    fireEvent.change(input, { target: { value: "T" } });
    expect(h.data.searchManualCandidates).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "Te" } });
    expect(await screen.findByRole("button", { name: /Approve: Test Designer/ })).toBeInTheDocument();
  });

  it("is hidden from people who are not administrators", async () => {
    h.user.isAdmin = false;
    await openPage();
    expect(screen.queryByText("Master Data matching")).toBeNull();
    expect(h.data.searchCandidates).not.toHaveBeenCalled();
  });
});

describe("Master Data AI bulk update", () => {
  const apply = async (plan: Partial<Plan>, rowIds: string[]) => {
    h.aiPlan = { summary: "", value: null, ...plan };
    h.api.getSelectedRows.mockReturnValue(grid().rowData.filter((item) => rowIds.includes(item.id)));
    fireEvent.click(screen.getByRole("button", { name: /^AI/ }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
  };

  it("saves one value on every selected row, then refreshes linked item data once", async () => {
    await openPage();
    await apply({ field: "L", value: "bulk" }, ["r1", "r2"]);
    expect(toast).toHaveBeenCalledWith("applied");
    expect(h.writes.map((write) => [write.id, (write.values as StyleRow).customer_sku])).toEqual([["r1", "bulk"], ["r2", "bulk"]]);
    expect(h.data.refreshBridgeWithMeasurement).toHaveBeenCalledTimes(1);
  });

  it("carries a bulk Depth to DesignFlow", async () => {
    await openPage();
    await apply({ field: "DEPTH", value: "1.5" }, ["r1", "r2"]);
    expect(h.writes.map((write) => write.values)).toEqual([{ staged_product_depth_id: "d1" }, { staged_product_depth_id: "d1" }]);
    expect(h.data.transferStagedDepths).toHaveBeenCalledWith(["r1", "r2"]);
  });

  it.each([
    ["no rows", { field: "L", value: "x" }, [], "Select rows and an editable column first."],
    ["an unknown customer", { field: "E", value: "Nobody" }, ["r1"], "The requested customer is not in the Customer list."],
    ["an unknown designer", { field: "F", value: "Nobody" }, ["r1"], "The requested designer is not in the Creative Designer list."],
    ["an inactive Depth", { field: "DEPTH", value: "9" }, ["r1"], "The requested Depth is not in the shared Depth list."],
    ["License Status", { field: "N", value: "x" }, ["r1"], "License Status is calculated and cannot be edited."],
  ])("saves nothing for %s", async (_name, plan, rowIds, message) => {
    await openPage();
    await apply(plan, rowIds);
    expect(toast).toHaveBeenCalledWith(message);
    expect(h.writes).toEqual([]);
  });
});

describe("Master Data grid", () => {
  it("finds rows, marks the current match and steps through them", async () => {
    await openPage();
    const search = screen.getByPlaceholderText("Find in master data (Ctrl+F)");
    fireEvent.change(search, { target: { value: "license.style" } });
    const styles = () => grid().rowData.map((data) => grid().getRowStyle({ data })?.boxShadow);
    const current = "inset 4px 0 #f59e0b, inset 0 0 0 2px #f59e0b";
    expect(styles()).toEqual([current, "inset 4px 0 #f59e0b"]);
    fireEvent.keyDown(search, { key: "Enter" });
    expect(styles()).toEqual(["inset 4px 0 #f59e0b", current]);
    fireEvent.keyDown(search, { key: "Enter" });
    expect(styles()).toEqual([current, "inset 4px 0 #f59e0b"]);
    fireEvent.keyDown(search, { key: "Escape" });
    expect(search).toHaveValue("");
    expect(styles()).toEqual([undefined, undefined]);
  });

  it("does not hand the grid new columns while searching, selecting or saving", async () => {
    await openPage();
    h.grid.columnDefsSeen.clear();
    fireEvent.change(screen.getByPlaceholderText("Find in master data (Ctrl+F)"), { target: { value: "r1" } });
    await act(async () => grid().onSelectionChanged({ api: { getSelectedRows: () => [1] } }));
    await editCell("r1", "L", "after");
    await waitFor(() => expect(grid().rowData[0].customer_sku).toBe("from database"));
    expect(h.grid.columnDefsSeen.size).toBe(1);
  });

  it("opens a cell's change history", async () => {
    h.data.fetchCellAuditLog.mockResolvedValue([
      { id: "a1", event_type: "cell_update", source_sheet: "License.Style", column_letter: "L", old_value: "x", new_value: "y", changed_at: "2026-12-01T12:00:00Z", changed_by_label: "Test Person" },
    ]);
    await openPage();
    const history = menuFor("r1", "L")[0] as { name: string; subMenu: Array<{ action: () => void }> };
    expect(history.name).toBe("Audit history");
    act(() => history.subMenu[0].action());
    expect(await screen.findByText("Test Person")).toBeInTheDocument();
    expect(h.data.fetchCellAuditLog.mock.calls.at(-1)![0]).toMatchObject({ row: { id: "r1" }, column: { letter: "L" } });
  });

  it("shows Vendor Statistics without unloading the grid", async () => {
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: "Vendor Statistics" }));
    expect(screen.getByText("vendor numbers")).toBeInTheDocument();
    expect(grid().rowData).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Licensed" }));
    expect(screen.queryByText("vendor numbers")).toBeNull();
    expect(h.data.fetchRowsPage).toHaveBeenCalledTimes(1);
  });
});
