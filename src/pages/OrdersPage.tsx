import { POTrackingPanel } from "@/components/orders/POTrackingPanel";
import { OrderSampleSettings } from "@/components/orders/OrderSampleSettings";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CellValueChangedEvent, IDatasource } from "ag-grid-community";
import type { AgGridReact } from "ag-grid-react";
import { ChevronDown, Download, Trash2, Plus, RefreshCw, Search, Upload } from "lucide-react";
import { BuySheetImportDialog } from "@/components/orders/BuySheetImportDialog";
import { BambooRoseDialog } from "@/components/orders/BambooRoseDialog";
import { ClearBuySheetDialog } from "@/components/orders/ClearBuySheetDialog";
import { toast } from "sonner";

import {
  OrderEditorDialog,
  type OrderEditorMode,
  type OrderVoidRequest,
} from "@/components/orders/OrderEditorDialog";
import { MasterDataLinkDialog } from "@/components/orders/MasterDataLinkDialog";
import { OrderListGrid } from "@/components/orders/OrderListGrid";
import { GridAiHelperDialog, type GridAiPlan } from "@/components/grid/GridAiHelperDialog";
import { GridFindStepper } from "@/components/grid/GridFindStepper";
import { OrderListSummary } from "@/components/orders/OrderListSummary";
import { OrderListViewsMenu } from "@/components/orders/OrderListViewsMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAuth } from "@/hooks/useAuth";
import { useDamCustomers } from "@/hooks/useDamCustomers";
import {
  fetchOrderListBlock,
  fetchOrderListCount,
  findOrderListRow,
  updateOrderListSalesDateErrors,
  useCreateOrder,
  useOrderListLinkCandidates,
  useOrderListSavedViews,
  useOrderListStatusCounts,
  useRelinkOrderLine,
  useUpdateOrder,
} from "@/hooks/useOrderList";
import { IS_NON_PRODUCTION_DATABASE, POPDAM_SUPABASE_PROJECT_REF } from "@/lib/app-mode";
import { refreshOrderListRows, refreshOrderListRowsInPlace } from "@/lib/order-list-grid-refresh";
import { supabase } from "@/integrations/supabase/client";
import { toJson } from "@/lib/database-types";
import { buildOrderListEdit, ensureAssortmentQuantityInSavedColumnState, ensureSalesOrderDateInSavedColumnState, ensureVendorIdInSavedColumnState, ORDER_LIST_COLUMNS, orderWindowStart } from "@/lib/order-list";
import { navigateToOrderListMatch } from "@/lib/order-list-find-navigation";
import type { OrderListRow, OrderListSavedView } from "@/types/order-list";

function orderListBlockScope(
  generation: number,
  request: { sortModel?: unknown; filterModel?: unknown; search?: string },
) {
  return `${generation}:${JSON.stringify({ sortModel: request.sortModel ?? [], filterModel: request.filterModel ?? {}, search: request.search ?? "" })}`;
}

export default function OrdersPage() {
  const { user, loading: authLoading } = useAuth();
  const gridRef = useRef<AgGridReact<OrderListRow>>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<"orders" | "tracking" | "settings">("orders");
  const [search, setSearch] = useState("");
  const [highlightedRowId, setHighlightedRowId] = useState<string | null>(null);
  // Google-Sheets-style Find state: which match (1-based) is on, and how many
  // matches the database saw. count null = not known yet (or legacy fallback).
  const [findResult, setFindResult] = useState<{ position: number; count: number | null } | null>(null);
  const findGeneration = useRef(0);
  const lastAppliedFindStep = useRef(0);
  const [bambooRoseOpen, setBambooRoseOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [buySheetOpen, setBuySheetOpen] = useState(false);
  const [editor, setEditor] = useState<{ mode: OrderEditorMode; row: OrderListRow | null } | null>(null);
  const [relinkRow, setRelinkRow] = useState<OrderListRow | null>(null);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const [filteredCount, setFilteredCount] = useState<number | null>(null);
  const countGeneration = useRef(0);
  const [selectedRows, setSelectedRows] = useState<OrderListRow[]>([]);
  const [hasLoadedRows, setHasLoadedRows] = useState(false);
  const [summaryCountsEnabled, setSummaryCountsEnabled] = useState(false);
  const [salesOrderDateErrors, setSalesOrderDateErrors] = useState<Record<string, string>>({});
  const [activeOrderListBlockScope, setActiveOrderListBlockScope] = useState<string | null>(null);
  const salesOrderDateGeneration = useRef(0);
  // Default view shows the last 12 months by window date; "Show old" lifts that limit.
  const [showOld, setShowOld] = useState(false);
  const showOldRef = useRef(false);

  const authReady = Boolean(user) && !authLoading;
  const savedViewsQuery = useOrderListSavedViews(user?.id);
  const candidatesQuery = useOrderListLinkCandidates(relinkRow);
  // Let the customer-visible block load before starting four whole-list counts.
  const statusCountsQuery = useOrderListStatusCounts(authReady && summaryCountsEnabled);
  const customersQuery = useDamCustomers();

  /** Reloads the rows the grid is showing, without re-reading the whole list. */
  const refreshRows = useCallback(() => {
    salesOrderDateGeneration.current += 1;
    setActiveOrderListBlockScope(null);
    setSalesOrderDateErrors({});
    refreshOrderListRows(gridRef.current?.api);
  }, []);

  const toggleShowOld = useCallback(() => {
    showOldRef.current = !showOldRef.current;
    setShowOld(showOldRef.current);
    refreshRows();
  }, [refreshRows]);

  /** Background refresh: updates on-screen rows in place so the grid never blinks. */
  const refreshRowsQuietly = useCallback(() => {
    void refreshOrderListRowsInPlace(
      gridRef.current?.api,
      async (request) => {
        const fullRequest = { ...request, search: "" };
        const scope = orderListBlockScope(salesOrderDateGeneration.current, fullRequest);
        setActiveOrderListBlockScope(scope);
        const block = await fetchOrderListBlock(fullRequest);
        const warnings = [block.salesOrderDatesError, block.assortmentQuantitiesError, block.vendorIdsError].filter((message): message is string => Boolean(message));
        setSalesOrderDateErrors((current) => updateOrderListSalesDateErrors(current, scope, request.startRow, warnings.length ? warnings.join("\n") : null));
        return block.rows;
      },
      (row) => row.order_line_id,
    ).catch(() => refreshRows());
  }, [refreshRows]);

  useEffect(() => {
    if (!authReady) return;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const refreshVisible = () => { if (document.visibilityState === "visible" && activeTab === "orders") refreshRowsQuietly(); };
    const channel = supabase.channel("orderlist-current-master-workflow").on("postgres_changes", { event: "*", schema: "public", table: "style_tracker_rows" }, () => {
      clearTimeout(debounce);
      debounce = setTimeout(refreshVisible, 500);
    }).subscribe();
    const timer = setInterval(refreshVisible, 30_000);
    window.addEventListener("focus", refreshVisible);
    return () => { clearTimeout(debounce); clearInterval(timer); window.removeEventListener("focus", refreshVisible); void supabase.removeChannel(channel); };
  }, [authReady, activeTab, refreshRowsQuietly]);

  const updateOrder = useUpdateOrder(refreshRows);
  const createOrder = useCreateOrder(refreshRows);
  const relinkLine = useRelinkOrderLine(refreshRows);

  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const focusGridSearch = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", focusGridSearch);
    return () => window.removeEventListener("keydown", focusGridSearch);
  }, []);

  const datasource = useMemo<IDatasource>(
    () => ({
      getRows: async (params) => {
        try {
          const request = {
            startRow: params.startRow,
            endRow: params.endRow,
            sortModel: params.sortModel as Array<{ colId: string; sort: string }>,
            filterModel: params.filterModel as Record<string, unknown>,
            search: "",
            orderWindowStart: showOldRef.current ? null : orderWindowStart(),
          };
          const scope = orderListBlockScope(salesOrderDateGeneration.current, request);
          setActiveOrderListBlockScope(scope);
          const block = await fetchOrderListBlock(request);
          const warnings = [block.salesOrderDatesError, block.assortmentQuantitiesError, block.vendorIdsError].filter((message): message is string => Boolean(message));
          setSalesOrderDateErrors((current) => updateOrderListSalesDateErrors(current, scope, params.startRow, warnings.length ? warnings.join("\n") : null));
          setLoadError(null);
          setHasLoadedRows(true);
          // A short block proves the exact end. Otherwise the grid keeps paging
          // without making the visible rows wait for a whole-list exact count.
          const lastRow = block.rows.length < params.endRow - params.startRow
            ? params.startRow + block.rows.length
            : undefined;
          params.successCallback(block.rows, lastRow);
          if (params.startRow === 0) {
            // The first block of a new filter/sort: count the matching rows as a
            // separate request AFTER the rows render, so the count never delays them.
            const generation = ++countGeneration.current;
            if (lastRow !== undefined) setFilteredCount(lastRow);
            else {
              setFilteredCount(block.totalRowCount);
              void fetchOrderListCount(request).then((count) => {
                if (generation === countGeneration.current) setFilteredCount(count);
              });
            }
          }
        } catch (error) {
          // Never fail silently: the grid shows nothing, so say why.
          setLoadError((error as Error)?.message ?? "unknown error");
          params.failCallback();
        }
      },
    }),
    [],
  );

  useEffect(() => {
    gridRef.current?.api?.setGridOption("datasource", datasource);
  }, [datasource]);

  useEffect(() => {
    if (!hasLoadedRows) return;
    const timer = window.setTimeout(() => setSummaryCountsEnabled(true), 2_000);
    return () => window.clearTimeout(timer);
  }, [hasLoadedRows]);

  /** Current filters/sort in the exact shape Find sends to the database. */
  const buildFindRequest = useCallback(() => {
    const api = gridRef.current?.api;
    return {
      search: search.trim(),
      filterModel: api?.getFilterModel() ?? {},
      sortModel: (api?.getColumnState() ?? [])
        .filter((column) => column.sort)
        .sort((left, right) => (left.sortIndex ?? 0) - (right.sortIndex ?? 0))
        .map((column) => ({ colId: column.colId, sort: column.sort! })),
    };
  }, [search]);

  /** Fetch one match (1-based, wrapping like Google Sheets) and scroll to it. */
  const goToFindMatch = useCallback((position: number) => {
    const request = buildFindRequest();
    if (!request.search) return;
    const total = findResult?.count;
    const target = total && total > 0 ? ((position - 1) % total + total) % total + 1 : position;
    const generation = ++findGeneration.current;
    void (async () => {
      const api = gridRef.current?.api;
      if (!api) return;
      try {
        const match = await findOrderListRow({ ...request, occurrence: target });
        if (generation !== findGeneration.current) return;
        if (!match) return;
        lastAppliedFindStep.current = generation;
        setFindResult({ position: target, count: match.matchCount ?? total ?? null });
        setHighlightedRowId(match.rowId);
        navigateToOrderListMatch(api, match.index);
      } catch (error) {
        if (generation !== findGeneration.current) return;
        toast.error((error as Error).message);
      }
    })();
  }, [buildFindRequest, findResult?.count]);

  useEffect(() => {
    const term = search.trim();
    const generation = ++findGeneration.current;
    if (!term) {
      setHighlightedRowId(null);
      setFindResult(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const api = gridRef.current?.api;
      if (!api) return;
      try {
        const match = await findOrderListRow(buildFindRequest());
        // The first match still matters if a step found no row.
        if (cancelled || lastAppliedFindStep.current > generation) return;
        if (!match) {
          setHighlightedRowId(null);
          setFindResult({ position: 0, count: 0 });
          toast.info(`No OrderList row contains "${term}"`);
          return;
        }
        setFindResult({ position: 1, count: match.matchCount });
        setHighlightedRowId(match.rowId);
        navigateToOrderListMatch(api, match.index);
      } catch (error) {
        if (cancelled || lastAppliedFindStep.current > generation) return;
        toast.error((error as Error).message);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [search, buildFindRequest]);

  const counts = useMemo(
    () => ({
      total: statusCountsQuery.data?.total ?? 0,
      filtered: filteredCount ?? statusCountsQuery.data?.total ?? 0,
      linked: statusCountsQuery.data?.linked ?? 0,
      ambiguous: statusCountsQuery.data?.ambiguous ?? 0,
      unmatched: statusCountsQuery.data?.unmatched ?? 0,
    }),
    [filteredCount, statusCountsQuery.data],
  );

  const handleCellEdited = useCallback(
    (event: CellValueChangedEvent<OrderListRow>) => {
      if (!event.data || event.oldValue === event.newValue) return;
      const field = event.colDef.colId ?? event.colDef.field;
      if (!field) return;
      let edit;
      try {
        edit = buildOrderListEdit(event.data, field, event.newValue);
      } catch (error) {
        toast.error((error as Error).message);
        refreshRows();
        return;
      }
      updateOrder.mutate({
        p_order_id: edit.orderId,
        p_order_patch: edit.orderPatch,
        p_line_patches: Object.keys(edit.linePatch).length > 0 ? [{ id: edit.orderLineId, ...edit.linePatch }] : [],
      });
    },
    [refreshRows, updateOrder],
  );

  const handleEditOrder = useCallback((row: OrderListRow) => {
    setEditor({ mode: "edit", row });
  }, []);

  const applyAiBulkEdit = async (plan: GridAiPlan) => {
    if (!selectedRows.length) throw new Error("Select the rows to update first.");
    for (let index = 0; index < selectedRows.length; index += 8) {
      await Promise.all(selectedRows.slice(index, index + 8).map(async (row) => {
        const edit = buildOrderListEdit(row, plan.field, plan.value);
        const { error } = await supabase.rpc("update_dam_order", {
          p_order_id: edit.orderId,
          p_order_patch: edit.orderPatch,
          p_line_patches: Object.keys(edit.linePatch).length ? [{ id: edit.orderLineId, ...edit.linePatch }] : [],
        });
        if (error) throw error;
      }));
    }
    refreshRows();
    setSelectedRows([]);
  };


  /**
   * Void or restore. There is deliberately no delete RPC, so a correction stamps
   * `voided_at` and keeps the record; `api.dam_order_list` still returns it, and
   * the grid renders it struck through.
   */
  const handleSetVoided = useCallback(
    (request: OrderVoidRequest) => {
      if (!editor?.row) return;
      updateOrder.mutate(
        {
          p_order_id: editor.row.order_id,
          p_order_patch: { voided: request.voided, void_reason: request.void_reason },
          p_line_patches: [],
        },
        { onSuccess: () => setEditor(null) },
      );
    },
    [editor, updateOrder],
  );

  const handleSaveView = useCallback(
    async (name: string) => {
      const api = gridRef.current?.api;
      if (!api || !user?.id) return;
      const payload = {
        user_id: user.id,
        view_name: name,
        column_state: toJson(api.getColumnState()),
        filter_model: toJson(api.getFilterModel()),
        sort_model: toJson(api.getColumnState().filter((state) => state.sort)),
      };
      const { error } = await supabase
        .from("order_list_user_views")
        .upsert(payload, { onConflict: "user_id,view_name" });
      if (error) {
        toast.error(`Could not save the view: ${error.message}`);
        return;
      }
      toast.success(`Saved view "${name}"`);
      void savedViewsQuery.refetch();
    },
    [savedViewsQuery, user?.id],
  );

  const handleApplyView = useCallback((view: OrderListSavedView) => {
    const api = gridRef.current?.api;
    if (!api) return;
    if (Array.isArray(view.column_state)) {
      const withSalesOrderDate = ensureSalesOrderDateInSavedColumnState(view.column_state);
      const withAssortmentQuantity = ensureAssortmentQuantityInSavedColumnState(withSalesOrderDate);
      api.applyColumnState({ state: ensureVendorIdInSavedColumnState(withAssortmentQuantity) as any, applyOrder: true });
    }
    api.setFilterModel((view.filter_model ?? null) as any);
    setActiveViewId(view.id);
  }, []);

  const handleDeleteView = useCallback(
    async (view: OrderListSavedView) => {
      const { error } = await supabase.from("order_list_user_views").delete().eq("id", view.id);
      if (error) {
        toast.error(`Could not delete the view: ${error.message}`);
        return;
      }
      if (activeViewId === view.id) setActiveViewId(null);
      void savedViewsQuery.refetch();
    },
    [activeViewId, savedViewsQuery],
  );

  return (
    // Same full-height strategy as Master Data: the layout's <main> only grows to
    // fit content, so the grid needs an explicit viewport-minus-header height.
    <div className="flex h-[calc(100vh-var(--pd-header-h))] flex-col bg-background">
      {IS_NON_PRODUCTION_DATABASE && (
        <div className="border-b border-amber-500/50 bg-amber-100 px-3 py-1 text-xs font-medium text-amber-900">
          Connected to a non-production database ({POPDAM_SUPABASE_PROJECT_REF}). Edits here do not touch production.
        </div>
      )}
      <nav aria-label="Order views" className="flex gap-2 border-b p-3">
        <Button variant={activeTab === "orders" ? "default" : "outline"} onClick={() => setActiveTab("orders")}>OrderList</Button>
        <Button variant={activeTab === "tracking" ? "default" : "outline"} onClick={() => setActiveTab("tracking")}>PO Tracking</Button>
        <Button variant={activeTab === "settings" ? "default" : "outline"} onClick={() => setActiveTab("settings")}>Sample Settings</Button>
      </nav>
      {activeTab === "tracking" && <div className="min-h-0 flex-1 overflow-auto p-3"><POTrackingPanel onRowsChanged={refreshRows} /></div>}
      {activeTab === "settings" && <div className="min-h-0 flex-1 overflow-auto p-3"><OrderSampleSettings onRowsChanged={refreshRows} /></div>}
      <div className={activeTab === "orders" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        <h1 className="mr-2 text-base font-semibold">OrderList</h1>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            ref={searchRef}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                goToFindMatch((findResult?.position ?? 1) + (event.shiftKey ? -1 : 1));
              } else if (event.key === "Escape") {
                event.preventDefault();
                setSearch("");
              }
            }}
            placeholder="Find in orders (Ctrl+F)"
            aria-label="Find in orders"
            className="h-8 w-56 pl-7 text-xs"
          />
        </div>

        <GridFindStepper
          position={search.trim() ? (findResult?.position ?? 1) : null}
          total={findResult?.count ?? null}
          onPrev={() => goToFindMatch((findResult?.position ?? 1) - 1)}
          onNext={() => goToFindMatch((findResult?.position ?? 1) + 1)}
        />

        <GridAiHelperDialog pageName="OrderList" selectedRowCount={selectedRows.length} fields={ORDER_LIST_COLUMNS.filter((column) => column.editable).map((column) => ({ key: column.field, label: column.header }))} onApply={applyAiBulkEdit} />

        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8"
          onClick={() => {
            const api = gridRef.current?.api;
            if (!api) return;
            // The side bar starts hidden, so it has to be shown before opening.
            // A tool panel can count as "showing" while the side bar itself is
            // hidden, so toggle on the side bar's visibility.
            const open = api.isSideBarVisible() && api.isToolPanelShowing();
            api.setSideBarVisible(!open);
            if (!open) api.openToolPanel("columns");
          }}
        >
          Columns
        </Button>

        <OrderListViewsMenu
          views={savedViewsQuery.data ?? []}
          activeViewId={activeViewId}
          onApply={handleApplyView}
          onSave={handleSaveView}
          onDelete={handleDeleteView}
        />

        <Button type="button" size="sm" variant="outline" className="h-8" onClick={refreshRows}>
          <RefreshCw className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          Refresh
        </Button>

        <Button type="button" size="sm" variant={showOld ? "default" : "outline"} className="h-8" onClick={toggleShowOld} aria-pressed={showOld}>
          {showOld ? "Hide old" : "Show old"}
        </Button>

        <Button type="button" size="sm" className="h-8" onClick={() => setEditor({ mode: "create", row: null })}>
          <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          New order
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" size="sm" variant="outline" className="h-8">
              Burlington
              <ChevronDown className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onSelect={() => setBuySheetOpen(true)}>
              <Upload className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
              Import buy sheet (HFC)
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setBambooRoseOpen(true)}>
              <Download className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
              Bamboo Rose sheet
            </DropdownMenuItem>
            {IS_NON_PRODUCTION_DATABASE && (
              <DropdownMenuItem onSelect={() => setClearOpen(true)}>
                <Trash2 className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                Clear my last HFC upload
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="ml-auto">
          <OrderListSummary counts={counts} />
        </div>
      </div>

      {loadError && (
        <div className="border-b border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">
          Could not load OrderList: {loadError}
        </div>
      )}

      {activeTab === "orders" && activeOrderListBlockScope && (() => {
        const warnings = [...new Set(Object.entries(salesOrderDateErrors)
          .filter(([key]) => key.startsWith(`${activeOrderListBlockScope}:`))
          .flatMap(([, messages]) => messages.split("\n")))];
        return warnings.length > 0 ? (
          <div role="status" className="border-b border-amber-500/40 bg-amber-500/10 p-2 text-sm text-foreground">
            {warnings.map((message) => <div key={message}>{message}</div>)}
          </div>
        ) : null;
      })()}

      <div className="min-h-0 flex-1 p-3">
        <div className="h-full min-h-0 overflow-hidden rounded-md border border-border bg-card">
          <OrderListGrid
            key={user?.id ?? "anonymous"}
            userId={user?.id}
            ref={gridRef}
            datasource={datasource}
            search={search}
            highlightedRowId={highlightedRowId}
            onCellEdited={handleCellEdited}
            onRelink={setRelinkRow}
            onEditOrder={handleEditOrder}
            onSelectionChanged={setSelectedRows}
          />
        </div>
      </div>

      </div>

      <BambooRoseDialog open={bambooRoseOpen} onClose={() => setBambooRoseOpen(false)} />
      {IS_NON_PRODUCTION_DATABASE && (
        <ClearBuySheetDialog open={clearOpen} onClose={() => setClearOpen(false)} onCleared={refreshRows} />
      )}
      <BuySheetImportDialog
        open={buySheetOpen}
        onClose={() => setBuySheetOpen(false)}
        onApplied={refreshRows}
        customerOptions={customersQuery.data ?? []}
      />
      {editor && (
        <OrderEditorDialog
          mode={editor.mode}
          row={editor.row}
          isSaving={createOrder.isPending || updateOrder.isPending}
          customerOptions={customersQuery.data ?? []}
          onClose={() => setEditor(null)}
          onSetVoided={editor.mode === "edit" ? handleSetVoided : undefined}
          onSubmit={({ order, line }) => {
            if (editor.mode === "create") {
              createOrder.mutate({ p_order: order, p_lines: [line] }, { onSuccess: () => setEditor(null) });
              return;
            }
            if (!editor.row) return;
            updateOrder.mutate(
              {
                p_order_id: editor.row.order_id,
                p_order_patch: order,
                p_line_patches: [{ id: editor.row.order_line_id, ...line }],
              },
              { onSuccess: () => setEditor(null) },
            );
          }}
        />
      )}

      {relinkRow && (
        <MasterDataLinkDialog
          row={relinkRow}
          candidates={candidatesQuery.data ?? []}
          isLoading={candidatesQuery.isLoading}
          isSaving={relinkLine.isPending}
          onClose={() => setRelinkRow(null)}
          onConfirm={(itemId) => {
            relinkLine.mutate(
              { p_line_id: relinkRow.order_line_id, p_item_id: itemId, p_match_status: "manual" },
              { onSuccess: () => setRelinkRow(null) },
            );
          }}
        />
      )}
    </div>
  );
}
