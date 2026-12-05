import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "user-1" } as { id: string } | null,
  authLoading: false,
  nonProduction: false,
  gridRefresh: vi.fn(),
  ensureIndexVisible: vi.fn(),
  setGridOption: vi.fn(),
  getColumnState: vi.fn(),
  getFilterModel: vi.fn(),
  datasource: undefined as { getRows: (params: any) => Promise<void> } | undefined,
  channels: [] as Array<{ handler?: () => void; on: ReturnType<typeof vi.fn>; subscribe: ReturnType<typeof vi.fn> }>,
  removedChannels: [] as unknown[],
}));

vi.mock("@/lib/app-mode", () => ({
  get IS_NON_PRODUCTION_DATABASE() { return mocks.nonProduction; },
  POPDAM_SUPABASE_PROJECT_REF: "test-project",
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: mocks.user, loading: mocks.authLoading }) }));
vi.mock("@/hooks/useDamCustomers", () => ({ useDamCustomers: () => ({ data: [] }) }));
vi.mock("@/hooks/useOrderList", () => ({
  fetchOrderListBlock: vi.fn(), fetchOrderListCount: vi.fn(), findOrderListRow: vi.fn(),
  updateOrderListSalesDateErrors: (current: Record<string, string>, scope: string, startRow: number, error: string | null) => {
    const next = { ...current };
    const key = `${scope}:${startRow}`;
    if (error) next[key] = error;
    else delete next[key];
    return next;
  },
  useCreateOrder: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateOrder: () => ({ mutate: vi.fn(), isPending: false }),
  useRelinkOrderLine: () => ({ mutate: vi.fn(), isPending: false }),
  useOrderListLinkCandidates: () => ({ data: [], isLoading: false }),
  useOrderListSavedViews: () => ({ data: [], refetch: vi.fn() }),
  useOrderListStatusCounts: () => ({ data: { total: 0, linked: 0, ambiguous: 0, unmatched: 0 } }),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    channel: vi.fn(() => {
      const channel = {
        handler: undefined as (() => void) | undefined,
        on: vi.fn((_type: string, _filter: unknown, handler: () => void) => { channel.handler = handler; return channel; }),
        subscribe: vi.fn(() => channel),
      };
      mocks.channels.push(channel);
      return channel;
    }),
    removeChannel: vi.fn((channel: unknown) => { mocks.removedChannels.push(channel); return Promise.resolve("ok"); }),
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
  },
}));

vi.mock("@/components/orders/OrderListGrid", async () => {
  const React = await import("react");
  return { OrderListGrid: React.forwardRef(function MockOrderListGrid(_props: unknown, ref: React.ForwardedRef<unknown>) {
    React.useImperativeHandle(ref, () => ({ api: {
      purgeInfiniteCache: mocks.gridRefresh,
      getEditingCells: () => [],
      isDestroyed: () => false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      setGridOption: mocks.setGridOption,
      getColumnState: mocks.getColumnState,
      getFilterModel: mocks.getFilterModel,
      isLastRowIndexKnown: () => true,
      paginationGetRowCount: () => 0,
      paginationGetPageSize: () => 100,
      paginationGoToPage: vi.fn(),
      ensureIndexVisible: mocks.ensureIndexVisible,
    } }));
    return <div data-testid="orderlist-grid">Existing OrderList grid</div>;
  }) };
});
vi.mock("@/components/orders/POTrackingPanel", () => ({ POTrackingPanel: ({ onRowsChanged }: { onRowsChanged: () => void }) => <div data-testid="po-tracking-panel"><button onClick={onRowsChanged}>Refresh OrderList from tracking save</button></div> }));
vi.mock("@/components/orders/OrderSampleSettings", () => ({ OrderSampleSettings: ({ onRowsChanged }: { onRowsChanged: () => void }) => <div data-testid="sample-settings-panel"><button onClick={onRowsChanged}>Refresh OrderList from settings save</button></div> }));
vi.mock("@/components/orders/OrderEditorDialog", () => ({ OrderEditorDialog: () => null }));
vi.mock("@/components/orders/MasterDataLinkDialog", () => ({ MasterDataLinkDialog: () => null }));
vi.mock("@/components/grid/GridAiHelperDialog", () => ({ GridAiHelperDialog: () => null }));
vi.mock("@/components/orders/OrderListSummary", () => ({ OrderListSummary: ({ counts }: { counts: { filtered: number; total: number } }) => <span data-testid="summary">{counts.filtered} of {counts.total}</span> }));
vi.mock("@/components/orders/OrderListViewsMenu", () => ({ OrderListViewsMenu: () => <button>Saved views</button> }));

import OrdersPage from "./OrdersPage";

describe("OrdersPage integration wiring", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    mocks.user = { id: "user-1" };
    mocks.authLoading = false;
    mocks.nonProduction = false;
    mocks.channels.length = 0;
    mocks.removedChannels.length = 0;
    mocks.datasource = undefined;
    mocks.getColumnState.mockReturnValue([]);
    mocks.getFilterModel.mockReturnValue({});
    mocks.setGridOption.mockImplementation((_name: string, datasource: typeof mocks.datasource) => {
      mocks.datasource = datasource;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  });

  it("keeps the existing OrderList grid and controls mounted while switching to the new tabs", () => {
    render(<OrdersPage />);
    expect(screen.getByTestId("orderlist-grid")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Saved views" })).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Order views" });

    fireEvent.click(within(nav).getByRole("button", { name: "PO Tracking" }));
    expect(screen.getByTestId("po-tracking-panel")).toBeInTheDocument();
    expect(screen.getByTestId("orderlist-grid").parentElement?.parentElement?.parentElement).toHaveClass("hidden");
    expect(screen.getByRole("button", { name: "Saved views" })).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole("button", { name: "Sample Settings" }));
    expect(screen.getByTestId("sample-settings-panel")).toBeInTheDocument();
    expect(screen.getByTestId("orderlist-grid")).toBeInTheDocument();
    fireEvent.click(within(nav).getByRole("button", { name: "OrderList" }));
    expect(screen.getByTestId("orderlist-grid").parentElement?.parentElement?.parentElement).not.toHaveClass("hidden");
  });

  it.each([
    {
      name: "sort priority differs from visible column order",
      columns: [
        { colId: "order_date", sort: "asc", sortIndex: 1 },
        { colId: "sku", sort: null, sortIndex: null },
        { colId: "start_ship_date", sort: "desc", sortIndex: 0 },
      ],
      expected: [
        { colId: "start_ship_date", sort: "desc" },
        { colId: "order_date", sort: "asc" },
      ],
    },
    {
      name: "older column states have no sort priority",
      columns: [
        { colId: "order_date", sort: "desc" },
        { colId: "start_ship_date", sort: "asc" },
      ],
      expected: [
        { colId: "order_date", sort: "desc" },
        { colId: "start_ship_date", sort: "asc" },
      ],
    },
  ])("Find preserves the grid's ordering when $name", async ({ columns, expected }) => {
    const { findOrderListRow } = await import("@/hooks/useOrderList");
    vi.mocked(findOrderListRow).mockResolvedValue(null);
    const columnSnapshot = structuredClone(columns);
    const filterModel = { sku: { filterType: "text", type: "contains", filter: "TEST" } };
    mocks.getColumnState.mockReturnValue(columns);
    mocks.getFilterModel.mockReturnValue(filterModel);
    render(<OrdersPage />);

    fireEvent.change(screen.getByRole("textbox", { name: "Find in orders" }), { target: { value: "TEST" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });

    expect(findOrderListRow).toHaveBeenCalledExactlyOnceWith({ search: "TEST", filterModel, sortModel: expected });
    expect(columns).toEqual(columnSnapshot);
  });

  it("counts Find matches and steps between them with arrows and Enter", async () => {
    const { findOrderListRow } = await import("@/hooks/useOrderList");
    vi.mocked(findOrderListRow)
      .mockResolvedValueOnce({ rowId: "line-a", index: 3, matchCount: 3 })
      .mockResolvedValueOnce({ rowId: "line-b", index: 9, matchCount: 3 })
      .mockResolvedValueOnce({ rowId: "line-c", index: 1, matchCount: 3 })
      .mockResolvedValueOnce({ rowId: "line-a", index: 3, matchCount: 3 });
    render(<OrdersPage />);

    const input = screen.getByRole("textbox", { name: "Find in orders" });
    fireEvent.change(input, { target: { value: "SKU" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });

    expect(findOrderListRow).toHaveBeenCalledExactlyOnceWith({ search: "SKU", filterModel: {}, sortModel: [] });
    expect(screen.getByRole("status")).toHaveTextContent("1 of 3");
    expect(screen.getByRole("button", { name: "Previous match" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Next match" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(findOrderListRow).toHaveBeenLastCalledWith({ search: "SKU", filterModel: {}, sortModel: [], occurrence: 2 });
    expect(screen.getByRole("status")).toHaveTextContent("2 of 3");

    // Enter steps forward; the third step wraps back to the first match.
    fireEvent.keyDown(input, { key: "Enter" });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(findOrderListRow).toHaveBeenLastCalledWith({ search: "SKU", filterModel: {}, sortModel: [], occurrence: 3 });
    fireEvent.keyDown(input, { key: "Enter" });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(findOrderListRow).toHaveBeenLastCalledWith({ search: "SKU", filterModel: {}, sortModel: [], occurrence: 1 });
    expect(screen.getByRole("status")).toHaveTextContent("1 of 3");
  });

  it.each([
    {
      name: "keeps the stepped match when the first Find lookup resolves late",
      step: { rowId: "line-b", index: 9, matchCount: 3 },
      count: 3,
      label: "2 of 3",
      index: 9,
    },
    {
      name: "shows the first match when an early step finds no second match",
      step: null,
      count: 1,
      label: "1 of 1",
      index: 3,
    },
  ])("$name", async ({ step, count, label, index }) => {
    const { findOrderListRow } = await import("@/hooks/useOrderList");
    let resolveFirst: (match: Awaited<ReturnType<typeof findOrderListRow>>) => void = () => {};
    vi.mocked(findOrderListRow)
      .mockReturnValueOnce(new Promise((resolve) => { resolveFirst = resolve; }))
      .mockResolvedValueOnce(step);
    render(<OrdersPage />);

    fireEvent.change(screen.getByRole("textbox", { name: "Find in orders" }), { target: { value: "SKU" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    fireEvent.click(screen.getByRole("button", { name: "Next match" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(findOrderListRow).toHaveBeenLastCalledWith(expect.objectContaining({ occurrence: 2 }));

    await act(async () => {
      resolveFirst({ rowId: "line-a", index: 3, matchCount: count });
      await vi.advanceTimersByTimeAsync(32);
    });
    expect(screen.getByRole("status")).toHaveTextContent(label);
    expect(mocks.ensureIndexVisible).toHaveBeenCalledExactlyOnceWith(index, "middle");
  });

  it("discards a stale step result after the Find term changes", async () => {
    const { findOrderListRow } = await import("@/hooks/useOrderList");
    let resolveStep: (match: Awaited<ReturnType<typeof findOrderListRow>>) => void = () => {};
    vi.mocked(findOrderListRow)
      .mockResolvedValueOnce({ rowId: "line-a", index: 3, matchCount: 3 })
      .mockReturnValueOnce(new Promise((resolve) => { resolveStep = resolve; }))
      .mockResolvedValueOnce({ rowId: "line-c", index: 20, matchCount: 2 });
    render(<OrdersPage />);

    const input = screen.getByRole("textbox", { name: "Find in orders" });
    fireEvent.change(input, { target: { value: "SKU" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(findOrderListRow).toHaveBeenLastCalledWith(expect.objectContaining({ search: "SKU", occurrence: 2 }));

    fireEvent.change(input, { target: { value: "OTHER" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    await act(async () => {
      resolveStep({ rowId: "line-b", index: 9, matchCount: 3 });
      await vi.advanceTimersByTimeAsync(32);
    });
    expect(screen.getByRole("status")).toHaveTextContent("1 of 2");
    expect(mocks.ensureIndexVisible).toHaveBeenLastCalledWith(20, "middle");
  });

  it("reports zero Find matches without step buttons", async () => {
    const { findOrderListRow } = await import("@/hooks/useOrderList");
    vi.mocked(findOrderListRow).mockResolvedValue(null);
    render(<OrdersPage />);

    fireEvent.change(screen.getByRole("textbox", { name: "Find in orders" }), { target: { value: "NOPE" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });

    expect(screen.getByRole("status")).toHaveTextContent("0 results");
    expect(screen.getByRole("button", { name: "Next match" })).toBeDisabled();
  });

  it("shows SO-date lookup failures without hiding the grid and clears stale warnings after a successful new view load", async () => {
    const { fetchOrderListBlock } = await import("@/hooks/useOrderList");
    vi.mocked(fetchOrderListBlock).mockResolvedValue({
      rows: [{ order_line_id: "line-1", sales_order_date: null } as any],
      totalRowCount: null,
      salesOrderDatesError: "SO Date could not be loaded. Refresh OrderList to try again.",
    });
    render(<OrdersPage />);
    const params = {
      startRow: 0,
      endRow: 100,
      sortModel: [],
      filterModel: {},
      successCallback: vi.fn(),
      failCallback: vi.fn(),
    };

    await act(async () => { await mocks.datasource?.getRows(params); });
    expect(screen.getByRole("status")).toHaveTextContent(/SO Date could not be loaded/);
    expect(screen.getByTestId("orderlist-grid")).toBeInTheDocument();
    expect(params.successCallback).toHaveBeenCalledOnce();
    expect(params.failCallback).not.toHaveBeenCalled();

    vi.mocked(fetchOrderListBlock).mockResolvedValue({ rows: [], totalRowCount: null, salesOrderDatesError: null });
    await act(async () => { await mocks.datasource?.getRows({ ...params, filterModel: { sku_normalized: { filter: "SKU-1" } } }); });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("counts the windowed rows after the first block renders and ignores stale counts", async () => {
    const { fetchOrderListBlock, fetchOrderListCount } = await import("@/hooks/useOrderList");
    const fullBlock = Array.from({ length: 100 }, (_, i) => ({ order_line_id: `line-${i}` }) as any);
    vi.mocked(fetchOrderListBlock).mockResolvedValue({ rows: fullBlock, totalRowCount: null, salesOrderDatesError: null });
    let resolveStale: (n: number) => void = () => {};
    vi.mocked(fetchOrderListCount)
      .mockReturnValueOnce(new Promise((resolve) => { resolveStale = resolve; }))
      .mockResolvedValueOnce(3585);
    render(<OrdersPage />);
    const params = { startRow: 0, endRow: 100, sortModel: [], filterModel: {}, successCallback: vi.fn(), failCallback: vi.fn() };

    await act(async () => { await mocks.datasource?.getRows(params); });
    expect(params.successCallback).toHaveBeenCalledOnce();
    await act(async () => { await mocks.datasource?.getRows(params); });
    await act(async () => { resolveStale(24885); await Promise.resolve(); });
    expect(screen.getByTestId("summary")).toHaveTextContent(/^3585 of/);
    const request = vi.mocked(fetchOrderListCount).mock.calls[1][0];
    expect(request.orderWindowStart).toEqual(expect.any(String));

    vi.mocked(fetchOrderListCount).mockClear();
    vi.mocked(fetchOrderListBlock).mockResolvedValue({ rows: fullBlock.slice(0, 7), totalRowCount: null, salesOrderDatesError: null });
    await act(async () => { await mocks.datasource?.getRows({ ...params, filterModel: { sku_normalized: { filter: "SKU-1" } } }); });
    expect(fetchOrderListCount).not.toHaveBeenCalled();
    expect(screen.getByTestId("summary")).toHaveTextContent(/^7 of/);

    await act(async () => { await mocks.datasource?.getRows({ ...params, startRow: 100, endRow: 200 }); });
    expect(fetchOrderListCount).not.toHaveBeenCalled();
  });

  it("refreshes the visible OrderList block after successful tracking or settings changes", () => {
    render(<OrdersPage />);
    const nav = screen.getByRole("navigation", { name: "Order views" });
    fireEvent.click(within(nav).getByRole("button", { name: "PO Tracking" }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh OrderList from tracking save" }));
    fireEvent.click(within(nav).getByRole("button", { name: "Sample Settings" }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh OrderList from settings save" }));
    expect(mocks.gridRefresh).toHaveBeenCalledTimes(2);
  });

  it("refreshes on visible focus and each 30-second interval only while OrderList is selected", () => {
    render(<OrdersPage />);
    fireEvent.focus(window);
    expect(mocks.gridRefresh).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(30_000); });
    expect(mocks.gridRefresh).toHaveBeenCalledTimes(2);

    const nav = screen.getByRole("navigation", { name: "Order views" });
    fireEvent.click(within(nav).getByRole("button", { name: "PO Tracking" }));
    fireEvent.focus(window);
    act(() => { vi.advanceTimersByTime(30_000); });
    expect(mocks.gridRefresh).toHaveBeenCalledTimes(2);
  });

  it("debounces Master Data realtime changes by 500 ms and refreshes the current block once", () => {
    render(<OrdersPage />);
    const handler = mocks.channels[0]?.handler;
    expect(handler).toBeTypeOf("function");
    act(() => { handler?.(); handler?.(); });
    act(() => { vi.advanceTimersByTime(499); });
    expect(mocks.gridRefresh).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(mocks.gridRefresh).toHaveBeenCalledOnce();
  });

  it("ignores realtime refresh while hidden and removes channel, timers, and focus listener on unmount", () => {
    const { unmount } = render(<OrdersPage />);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    act(() => { mocks.channels[0]?.handler?.(); vi.advanceTimersByTime(500); });
    expect(mocks.gridRefresh).not.toHaveBeenCalled();

    unmount();
    expect(mocks.removedChannels).toHaveLength(1);
    fireEvent.focus(window);
    act(() => { vi.advanceTimersByTime(30_000); });
    expect(mocks.gridRefresh).not.toHaveBeenCalled();
  });

  it("does not subscribe to realtime or start refresh timers before authentication is ready", () => {
    mocks.authLoading = true;
    const view = render(<OrdersPage />);
    expect(mocks.channels).toHaveLength(0);
    fireEvent.focus(window);
    act(() => { vi.advanceTimersByTime(30_000); });
    expect(mocks.gridRefresh).not.toHaveBeenCalled();

    mocks.authLoading = false;
    view.rerender(<OrdersPage />);
    expect(mocks.channels).toHaveLength(1);
    mocks.user = null;
    view.rerender(<OrdersPage />);
    expect(mocks.removedChannels).toHaveLength(1);
    expect(mocks.channels).toHaveLength(1);
  });

  it.each([
    ["Import buy sheet (HFC)", "Import Burlington buy sheet (HFC)"],
    ["Bamboo Rose sheet", "Burlington Bamboo Rose sheet"],
  ])("opens the matching dialog from Burlington → %s", (item, dialog) => {
    render(<OrdersPage />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Burlington" }), { key: "Enter" });
    act(() => { vi.advanceTimersByTime(200); });
    fireEvent.click(screen.getByRole("menuitem", { name: item }));
    expect(screen.getByRole("dialog", { name: dialog })).toBeInTheDocument();
  });

  it("hides the Clear-my-last-HFC-upload item on production builds (sandbox only)", () => {
    render(<OrdersPage />);
    const trigger = screen.getByRole("button", { name: /Burlington/ });
    fireEvent.keyDown(trigger, { key: "Enter" });
    act(() => { vi.advanceTimersByTime(200); });
    expect(screen.getByText("Import buy sheet (HFC)")).toBeInTheDocument();
    expect(screen.getByText("Bamboo Rose sheet")).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Clear my last HFC upload" })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Clear my last HFC upload" })).not.toBeInTheDocument();
  });

  it("opens the clear-upload dialog from the Burlington menu in sandbox mode", async () => {
    mocks.nonProduction = true;
    render(<OrdersPage />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Burlington" }), { key: "Enter" });
    act(() => { vi.advanceTimersByTime(200); });
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Clear my last HFC upload" }));
    });
    expect(screen.getByRole("dialog", { name: "Clear my last HFC upload" })).toBeInTheDocument();
  });
});
