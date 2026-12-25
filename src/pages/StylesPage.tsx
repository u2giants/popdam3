import { VendorStatisticsPanel } from "@/components/orders/VendorStatisticsPanel";
import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { CellValueChangedEvent, DefaultMenuItem, GetContextMenuItemsParams, GridReadyEvent, MenuItemDef, RowStyle } from "ag-grid-community";
import { AllCommunityModule, ModuleRegistry } from "ag-grid-community";
import { AllEnterpriseModule, LicenseManager } from "ag-grid-enterprise";
import { AgGridReact } from "ag-grid-react";
import { ChevronDown, Clock3, Columns3, Plus, RefreshCw, Search, Table2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { GridAiHelperDialog, type GridAiPlan } from "@/components/grid/GridAiHelperDialog";
import { GridFindStepper } from "@/components/grid/GridFindStepper";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useAppearance } from "@/hooks/useAppearance";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { approvalHighlightForRow } from "@/lib/style-tracker-row-highlighting";
import { MASTER_DATA_DEFAULT_PAGE_SIZE, MASTER_DATA_PAGE_SIZE_OPTIONS } from "@/lib/master-data-pagination";
import { retryMasterDataLoad } from "@/lib/master-data-loading";
import { refreshStyleTrackerBridgeWithRetry } from "@/lib/style-tracker-save";
import { resolveDepthText } from "@/lib/style-tracker-depth";
import { cn } from "@/lib/utils";
import { type StyleRow, type AuditCell } from "./styles/types";
import { configs, lightGridTheme, darkGridTheme } from "./styles/columns";
import { normalized, buildUpdate, columnLabel, auditTitle, auditDescription, formatAuditTime, bulkDescriptionValue, validateDescriptionSelection, isColdLionDescription, isUserCreatedRow } from "./styles/helpers";
import { refreshBridgeWithMeasurement, fetchCellAuditLog } from "./styles/api";
import { buildStyleColumnDefs } from "./styles/columnDefs";
import { useGridSearch } from "./styles/useGridSearch";
import { MatchReviewPanel } from "./styles/MatchReviewPanel";
import { SavedViewDialog } from "./styles/SavedViewDialog";
import { SavedViewsMenu } from "./styles/SavedViewsMenu";
import { useReviewQueue } from "./styles/useReviewQueue";
import { useSavedViews } from "./styles/useSavedViews";
import { useStyleOptions } from "./styles/useStyleOptions";
import { useStyleRowChanges } from "./styles/useStyleRowChanges";
import { useStyleRows } from "./styles/useStyleRows";

LicenseManager.setLicenseKey("");
ModuleRegistry.registerModules([AllCommunityModule, AllEnterpriseModule]);

export default function StylesPage() {
  const queryClient = useQueryClient();
  const { theme } = useAppearance();
  const { isAdmin } = useIsAdmin();
  const gridRef = useRef<AgGridReact<StyleRow>>(null);
  const [activeSheet, setActiveSheet] = useState<(typeof configs)[number]["name"]>("License.Style");
  const [showVendorStatistics, setShowVendorStatistics] = useState(false);
  const [showAllPageRows, setShowAllPageRows] = useState(false);
  const [auditCell, setAuditCell] = useState<AuditCell | null>(null);
  const [gridReady, setGridReady] = useState(false);
  const [selectedRowCount, setSelectedRowCount] = useState(0);

  const active = configs.find((config) => config.name === activeSheet) ?? configs[0];
  const styleRows = useStyleRows(active.name);
  const { rows, rowsQuery, loadStatus } = styleRows;
  const cellAuditQuery = useQuery({
    meta: { showsOwnError: true },
    queryKey: ["style-cell-audit", auditCell?.row.id, auditCell?.column.letter],
    queryFn: () => fetchCellAuditLog(auditCell),
    enabled: Boolean(auditCell),
  });
  const { options, sizeOptionsQuery } = useStyleOptions();
  const { searchRef, quickFilter, setQuickFilter, normalizedGridSearch, matchPosition, searchMatchIds, searchMatchIdSet, currentMatchId, stepMatch, navigateGridSearch } =
    useGridSearch({ gridRef, gridReady, rows });

  const { updateCell, addRow, requestDeleteRow, carryDepthToDesignFlow } = useStyleRowChanges({ active, options, styleRows });

  const review = useReviewQueue({ rows, designerKeys: options.designerKeys, isAdmin });
  const views = useSavedViews({ gridRef, gridReady, active });

  const openColumnsPanel = () => {
    const api = gridRef.current?.api;
    if (!api) {
      toast.error("The columns panel is not ready yet.");
      return;
    }
    api.setSideBarVisible(true);
    api.openToolPanel("columns");
  };

  const columnDefs = useMemo(
    () => buildStyleColumnDefs({ columns: active.columns, isAdmin, options, onDeleteRow: requestDeleteRow }),
    [active, isAdmin, options, requestDeleteRow],
  );

  const auditRows = cellAuditQuery.data ?? [];

  const contextMenuItems = (params: GetContextMenuItemsParams<StyleRow>): (DefaultMenuItem | MenuItemDef<StyleRow>)[] => {
    const defaultItems = params.defaultItems ?? [];
    const colId = params.column?.getColId();
    const column = active.columns.find((item) => item.letter === colId);
    const row = params.node?.data;
    if (!row) return defaultItems;

    const rowDeleteItem: MenuItemDef<StyleRow> | null =
      isAdmin && isUserCreatedRow(row)
        ? {
            name: "Delete row",
            action: () => requestDeleteRow(row),
          }
        : null;

    if (!column) {
      const items: (DefaultMenuItem | MenuItemDef<StyleRow>)[] = [];
      if (rowDeleteItem) items.push(rowDeleteItem, "separator");
      return [...items, ...defaultItems];
    }

    return [
      {
        name: "Audit history",
        subMenu: [
          {
            name: `Open ${columnLabel(row.source_sheet, column.letter)}`,
            action: () => setAuditCell({ row, column }),
          },
        ],
      },
      ...(rowDeleteItem ? ([rowDeleteItem] as (DefaultMenuItem | MenuItemDef<StyleRow>)[]) : []),
      "separator",
      ...defaultItems,
    ];
  };

  const applyAiBulkEdit = async (plan: GridAiPlan) => {
    const selectedRows = gridRef.current?.api.getSelectedRows() ?? [];
    const column = active.columns.find((item) => item.letter === plan.field);
    if (column?.typedField === "license_status") throw new Error("License Status is calculated and cannot be edited.");
    if (!column || !selectedRows.length) throw new Error("Select rows and an editable column first.");
    let value = plan.value;
    if (column.optionKind === "customer") {
      const match = (options.customers ?? []).find((option) => normalized(option.name) === normalized(String(value ?? "")));
      if (!match && value !== null && value !== "") throw new Error("The requested customer is not in the Customer list.");
      value = match?.id ?? null;
    }
    if (column.typedField === "designer" && value && !options.designerKeys.has(normalized(String(value)))) throw new Error("The requested designer is not in the Creative Designer list.");
    if (column.optionKind === "packagingType" && value && !options.packagingTypeKeys.has(normalized(String(value)))) throw new Error("The requested packaging type is not in the Packaging Types list.");
    if (column.optionKind === "depth") {
      if (!options.depths) throw new Error("Depth editing is paused until the shared Depth list loads.");
      const resolved = resolveDepthText(String(value ?? ""), options.depths, options.depthLabels);
      if ("error" in resolved) throw new Error(resolved.error);
      for (let index = 0; index < selectedRows.length; index += 10) {
        await Promise.all(selectedRows.slice(index, index + 10).map(async (row) => {
          const { error } = await supabase.from("style_tracker_rows").update({ staged_product_depth_id: resolved.id }).eq("id", row.id);
          if (error) throw error;
        }));
      }
      if (resolved.id) await carryDepthToDesignFlow(selectedRows.map((row) => row.id));
      await queryClient.invalidateQueries({ queryKey: ["style-rows", active.name] });
      return;
    }
    const editableRows = selectedRows.filter((row) => !isColdLionDescription(row, column));
    if (!editableRows.length) throw new Error("Description comes from ColdLion for linked lines and cannot be edited here.");
    const editingDescription = column.typedField === "description";
    if (editingDescription && !options.sizes) throw new Error("Description editing is paused until the shared Size list loads.");
    const updates = editableRows.map((row) => {
      const rowValue = editingDescription ? bulkDescriptionValue(value, options.description, row.description) : value;
      if (editingDescription) {
        const error = validateDescriptionSelection(rowValue, options.description, row.description);
        if (error) throw new Error(`Row ${row.source_row_number ?? row.id}: ${error}`);
      }
      return { row, rowValue };
    });
    for (let index = 0; index < updates.length; index += 10) {
      await Promise.all(updates.slice(index, index + 10).map(async ({ row, rowValue }) => {
        const { error } = await supabase.from("style_tracker_rows").update(buildUpdate(row, column, rowValue)).eq("id", row.id);
        if (error) throw error;
      }));
    }
    await refreshStyleTrackerBridgeWithRetry(refreshBridgeWithMeasurement);
    await queryClient.invalidateQueries({ queryKey: ["style-rows", active.name] });
    await queryClient.invalidateQueries({ queryKey: ["style-cell-audit"] });
  };

  return (
    <div className="flex h-[calc(100vh-var(--pd-header-h))] flex-col bg-background">
      <div className="border-b border-border bg-background px-4 py-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-muted">
              <Table2 className="h-4 w-4 text-primary" />
            </div>
            {isAdmin && <GridAiHelperDialog pageName="Master Data" selectedRowCount={selectedRowCount} fields={active.columns.filter((column) => column.typedField !== "license_status").map((column) => ({ key: column.letter, label: column.header }))} onApply={applyAiBulkEdit} />}
            <div className="min-w-0">
              <h1 className="text-lg font-semibold leading-tight text-foreground">Master Data</h1>
              <div className="flex flex-wrap items-center gap-2">
                <p role="status" className="text-xs text-muted-foreground">{loadStatus.message}</p>
                {isAdmin && sizeOptionsQuery.isError && (
                  <Button variant="outline" size="sm" onClick={() => void sizeOptionsQuery.refetch()}>
                    {!sizeOptionsQuery.data && "Description editing is paused. "}Retry loading the shared Size list
                  </Button>
                )}
                {loadStatus.showRetry && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void retryMasterDataLoad(rowsQuery.isFetchNextPageError, rowsQuery.fetchNextPage, rowsQuery.refetch)}
                    disabled={loadStatus.retryDisabled || rowsQuery.isFetching}
                  >
                    {rowsQuery.isFetching ? "Retrying…" : "Retry loading"}
                  </Button>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                ref={searchRef}
                value={quickFilter}
                onChange={(event) => setQuickFilter(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    stepMatch(event.shiftKey ? -1 : 1);
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    setQuickFilter("");
                  }
                }}
                className="h-9 pl-8"
                placeholder="Find in master data (Ctrl+F)"
              />
            </div>
            <GridFindStepper
              position={normalizedGridSearch ? matchPosition : null}
              total={normalizedGridSearch ? searchMatchIds.length : null}
              loading={Boolean(rowsQuery.hasNextPage || rowsQuery.isFetchingNextPage)}
              onPrev={() => stepMatch(-1)}
              onNext={() => stepMatch(1)}
            />
            <Button variant="outline" size="sm" onClick={() => rowsQuery.refetch()} disabled={rowsQuery.isFetching}>
              <RefreshCw className={cn("h-4 w-4", rowsQuery.isFetching && "animate-spin")} />
            </Button>
            <Button variant="outline" size="sm" onClick={openColumnsPanel}>
              <Columns3 className="h-4 w-4" />
              Columns
            </Button>
            <SavedViewsMenu views={views} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" disabled={addRow.isPending}>
                  <Plus className="h-4 w-4" />
                  Row
                  <ChevronDown className="h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-32">
                {[1, 5, 10, 25].map((count) => (
                  <DropdownMenuItem key={count} onClick={() => addRow.mutate(count)}>
                    +{count}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1">
          {configs.map((sheet) => (
            <button
              key={sheet.name}
              type="button"
              onClick={() => {
                setShowVendorStatistics(false);
                setActiveSheet(sheet.name);
                review.setSelectedReviewKey(null);
              }}
              className={cn(
                "rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
                !showVendorStatistics && activeSheet === sheet.name ? "border-primary bg-primary text-primary-foreground" : "border-border bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {sheet.label}
            </button>
          ))}
          <button type="button" onClick={() => setShowVendorStatistics(true)} className="rounded-md border px-3 py-1.5 text-xs font-medium">Vendor Statistics</button>
        </div>
        {isAdmin && !showVendorStatistics && <MatchReviewPanel review={review} />}
      </div>
      {showVendorStatistics && <div className="min-h-0 flex-1 overflow-auto p-3"><VendorStatisticsPanel /></div>}
      <div className={showVendorStatistics ? "hidden" : "min-h-0 flex-1 p-3"}>
        <div className="relative h-full min-h-0 overflow-hidden rounded-md border border-border bg-card">
          <AgGridReact
            ref={gridRef}
            theme={theme === "dark" ? darkGridTheme : lightGridTheme}
            rowData={rows}
            columnDefs={columnDefs}
            defaultColDef={{ minWidth: 90, suppressHeaderMenuButton: false, wrapHeaderText: true, autoHeaderHeight: true }}
            loading={rowsQuery.isLoading}
            onFilterChanged={(event) => {
              if (!showAllPageRows) return;
              const filteredRowCount = Math.max(event.api.getDisplayedRowCount(), 1);
              if (event.api.paginationGetPageSize() !== filteredRowCount) {
                event.api.setGridOption("paginationPageSize", filteredRowCount);
              }
            }}
            getRowId={(params) => params.data.id}
            getRowStyle={(params): RowStyle | undefined => {
              if (normalizedGridSearch && params.data) {
                if (params.data.id === currentMatchId) {
                  return { backgroundColor: "#fde68a", color: "#78350f", boxShadow: "inset 4px 0 #f59e0b, inset 0 0 0 2px #f59e0b" };
                }
                if (searchMatchIdSet.has(params.data.id)) {
                  return { backgroundColor: "#fde68a", color: "#78350f", boxShadow: "inset 4px 0 #f59e0b" };
                }
              }
              const approval = approvalHighlightForRow(params.data);
              if (approval === "production") return { backgroundColor: "#dcfce7", color: "#14532d" };
              if (approval === "concept") return { backgroundColor: "#fef3c7", color: "#713f12" };
              return undefined;
            }}
            getContextMenuItems={contextMenuItems}
            onGridReady={(event: GridReadyEvent<StyleRow>) => {
              void event;
              setGridReady(true);
            }}
            onRowDataUpdated={() => navigateGridSearch()}
            suppressDragLeaveHidesColumns
            maintainColumnOrder
            onCellValueChanged={(event: CellValueChangedEvent<StyleRow>) => {
              if (!event.data || event.oldValue === event.newValue) return;
              const column = active.columns.find((item) => item.letter === event.colDef.colId);
              if (column) updateCell.mutate({ row: event.data, column, value: event.newValue });
            }}
            rowSelection={{ mode: "multiRow", checkboxes: true, headerCheckbox: true }}
            onSelectionChanged={(event) => setSelectedRowCount(event.api.getSelectedRows().length)}
            cellSelection={{ handle: { mode: "fill", direction: "xy" } }}
            sideBar={{ toolPanels: [{ id: "columns", labelDefault: "Columns", labelKey: "columns", iconKey: "columns", toolPanel: "agColumnsToolPanel" }], hiddenByDefault: true }}
            pagination
            paginationPageSize={MASTER_DATA_DEFAULT_PAGE_SIZE}
            paginationPageSizeSelector={[...MASTER_DATA_PAGE_SIZE_OPTIONS]}
            stopEditingWhenCellsLoseFocus
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="absolute bottom-1 left-2 z-10 h-7 bg-card px-2 text-xs"
            disabled={rowsQuery.isLoading || rows.length === 0}
            onClick={() => {
              const api = gridRef.current?.api;
              if (!api) return;
              if (showAllPageRows) {
                api.setGridOption("paginationPageSize", MASTER_DATA_DEFAULT_PAGE_SIZE);
                setShowAllPageRows(false);
                return;
              }
              api.setGridOption("paginationPageSize", Math.max(api.getDisplayedRowCount(), 1));
              setShowAllPageRows(true);
            }}
          >
            {showAllPageRows ? `${MASTER_DATA_DEFAULT_PAGE_SIZE} per page` : "Show All"}
          </Button>
        </div>
      </div>
      <Dialog open={Boolean(auditCell)} onOpenChange={(open) => !open && setAuditCell(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Clock3 className="h-4 w-4 text-primary" />
              Audit History
            </DialogTitle>
            <DialogDescription>
              {auditCell ? `${columnLabel(auditCell.row.source_sheet, auditCell.column.letter)} · Row ${auditCell.row.source_row_number ?? ""}` : "Cell change history"}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto">
            {cellAuditQuery.isLoading && <div className="text-sm text-muted-foreground">Loading history...</div>}
            {cellAuditQuery.isError && <div className="text-sm text-destructive">Could not load audit history.</div>}
            {!cellAuditQuery.isLoading && !cellAuditQuery.isError && auditRows.length === 0 && <div className="text-sm text-muted-foreground">No changes recorded for this cell yet.</div>}
            <div className="space-y-3">
              {auditRows.map((entry) => (
                <div key={entry.id} className="rounded-md border border-border bg-background p-3">
                  <div className="text-sm font-medium text-foreground">{auditTitle(entry)}</div>
                  <div className="mt-1 text-xs text-muted-foreground">{auditDescription(entry)}</div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                    <span>{entry.changed_by_label ?? "Unknown user"}</span>
                    <span>{formatAuditTime(entry.changed_at)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <SavedViewDialog views={views} sheetLabel={active.label} />
    </div>
  );
}
