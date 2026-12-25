import { VendorStatisticsPanel } from "@/components/orders/VendorStatisticsPanel";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CellValueChangedEvent, DefaultMenuItem, GetContextMenuItemsParams, GridReadyEvent, MenuItemDef, RowStyle } from "ag-grid-community";
import { AllCommunityModule, ModuleRegistry } from "ag-grid-community";
import { AllEnterpriseModule, LicenseManager } from "ag-grid-enterprise";
import { AgGridReact } from "ag-grid-react";
import { Check, ChevronDown, Clock3, Columns3, Database, Plus, RefreshCw, Search, Sparkles, Table2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { GridAiHelperDialog, type GridAiPlan } from "@/components/grid/GridAiHelperDialog";
import { GridFindStepper } from "@/components/grid/GridFindStepper";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useAdminApi } from "@/hooks/useAdminApi";
import { useAppearance } from "@/hooks/useAppearance";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { applyStyleTrackerJevRanking } from "@/lib/style-tracker-candidates";
import { approvalHighlightForRow } from "@/lib/style-tracker-row-highlighting";
import { MASTER_DATA_DEFAULT_PAGE_SIZE, MASTER_DATA_PAGE_SIZE_OPTIONS } from "@/lib/master-data-pagination";
import { retryMasterDataLoad } from "@/lib/master-data-loading";
import { refreshStyleTrackerBridgeWithRetry } from "@/lib/style-tracker-save";
import { resolveDepthText } from "@/lib/style-tracker-depth";
import { cn } from "@/lib/utils";
import { type FieldKey, type StyleRow, type ReviewItem, type LinkCandidate, type JevRankingResponse, type AuditCell } from "./styles/types";
import { JEV_MATCH_FIELDS, configs, lightGridTheme, darkGridTheme } from "./styles/columns";
import { normalized, fieldValue, fieldLabel, hasFieldMatch, hasManualResolution, fuzzyCandidate, buildUpdate, columnLabel, auditTitle, auditDescription, formatAuditTime, bulkDescriptionValue, validateDescriptionSelection, isColdLionDescription, isUserCreatedRow } from "./styles/helpers";
import { refreshBridgeWithMeasurement, fetchCellAuditLog, searchCandidates, searchManualCandidates } from "./styles/api";
import { buildStyleColumnDefs } from "./styles/columnDefs";
import { useGridSearch } from "./styles/useGridSearch";
import { SavedViewDialog } from "./styles/SavedViewDialog";
import { SavedViewsMenu } from "./styles/SavedViewsMenu";
import { useSavedViews } from "./styles/useSavedViews";
import { useStyleOptions } from "./styles/useStyleOptions";
import { useStyleRowChanges } from "./styles/useStyleRowChanges";
import { useStyleRows } from "./styles/useStyleRows";

LicenseManager.setLicenseKey("");
ModuleRegistry.registerModules([AllCommunityModule, AllEnterpriseModule]);

export default function StylesPage() {
  const queryClient = useQueryClient();
  const { call: callAdminApi } = useAdminApi();
  const { theme } = useAppearance();
  const { isAdmin } = useIsAdmin();
  const gridRef = useRef<AgGridReact<StyleRow>>(null);
  const [activeSheet, setActiveSheet] = useState<(typeof configs)[number]["name"]>("License.Style");
  const [showVendorStatistics, setShowVendorStatistics] = useState(false);
  const [showAllPageRows, setShowAllPageRows] = useState(false);
  const [selectedReviewKey, setSelectedReviewKey] = useState<string | null>(null);
  const [resolvedReviewKeys, setResolvedReviewKeys] = useState<Set<string>>(() => new Set());
  const [auditCell, setAuditCell] = useState<AuditCell | null>(null);
  const [manualCandidateSearch, setManualCandidateSearch] = useState("");
  const [showAllManualCandidates, setShowAllManualCandidates] = useState(false);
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

  const reviewItems = useMemo(() => {
    const items = new Map<string, ReviewItem>();
    for (const row of rows) {
      for (const field of ["sku", "customer", "licensor", "designer", "factory"] as FieldKey[]) {
        if (hasManualResolution(row, field)) continue;
        const rawValue = fieldValue(row, field);
        if (!rawValue) continue;
        if (field === "designer" && options.designerKeys.has(normalized(String(rawValue)))) continue;
        if (hasFieldMatch(row, field) && !fuzzyCandidate(row, field)) continue;
        const key = `${field}:${normalized(rawValue)}`;
        if (resolvedReviewKeys.has(key)) continue;
        const existing = items.get(key);
        if (existing) existing.count += 1;
        else items.set(key, { key, fieldKey: field, label: fieldLabel(field), rawValue, count: 1 });
      }
    }
    return [...items.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [options.designerKeys, rows, resolvedReviewKeys]);

  const selectedReviewItem = reviewItems.find((item) => item.key === selectedReviewKey) ?? reviewItems[0] ?? null;
  const candidateQuery = useQuery({
    queryKey: ["style-candidates", selectedReviewItem?.key],
    queryFn: () => searchCandidates(selectedReviewItem),
    enabled: isAdmin && Boolean(selectedReviewItem),
  });
  const jevCandidateKey = (candidateQuery.data ?? [])
    .map((candidate) => `${candidate.target_id}:${candidate.target_label}`)
    .join("|");
  const jevRankingQuery = useQuery({
    meta: { showsOwnError: true },
    queryKey: ["style-candidates-jev", selectedReviewItem?.key, jevCandidateKey],
    queryFn: async () => await callAdminApi("rank-master-data-match-candidates", {
      field_key: selectedReviewItem!.fieldKey,
      raw_value: selectedReviewItem!.rawValue,
      candidates: (candidateQuery.data ?? []).map((candidate) => ({
        target_id: candidate.target_id,
        target_label: candidate.target_label,
      })),
    }, { maxRetries: 0 }) as JevRankingResponse,
    enabled: isAdmin && Boolean(selectedReviewItem) &&
      JEV_MATCH_FIELDS.has(selectedReviewItem?.fieldKey ?? "sku") &&
      (candidateQuery.data?.length ?? 0) >= 1,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const displayedCandidates = useMemo(
    () => applyStyleTrackerJevRanking(candidateQuery.data ?? [], jevRankingQuery.data?.ranking),
    [candidateQuery.data, jevRankingQuery.data?.ranking],
  );
  const manualCandidateQuery = useQuery({
    queryKey: ["style-manual-candidates", selectedReviewItem?.key, manualCandidateSearch, showAllManualCandidates],
    queryFn: () => searchManualCandidates(selectedReviewItem, manualCandidateSearch, showAllManualCandidates),
    enabled: isAdmin && Boolean(selectedReviewItem) && (showAllManualCandidates || manualCandidateSearch.trim().length >= 2) && !candidateQuery.isFetching && (candidateQuery.data ?? []).length === 0,
  });

  useEffect(() => {
    setManualCandidateSearch("");
    setShowAllManualCandidates(false);
  }, [selectedReviewItem?.key]);

  const removeResolvedReviewItem = (item: ReviewItem) => {
    setResolvedReviewKeys((current) => new Set(current).add(item.key));
    setSelectedReviewKey(null);
  };

  const resolveCanonical = useMutation({
    mutationFn: async ({ item, candidate }: { item: ReviewItem; candidate: LinkCandidate }) => {
      const { error } = await supabase.rpc("upsert_style_tracker_value_resolution", {
        p_field_key: item.fieldKey,
        p_raw_value: item.rawValue,
        p_resolution_type: "canonical",
        p_target_schema: candidate.target_schema,
        p_target_table: candidate.target_table,
        p_target_id: candidate.target_id,
        p_target_label: candidate.target_label,
      });
      if (error) throw error;
      return item;
    },
    onSuccess: (item) => {
      removeResolvedReviewItem(item);
      toast.success("Master Data link saved");
      queryClient.invalidateQueries({ queryKey: ["style-rows"] });
      queryClient.invalidateQueries({ queryKey: ["style-candidates"] });
      queryClient.invalidateQueries({ queryKey: ["style-cell-audit"] });
    },
    onError: (error) => toast.error("Could not save link", { description: error.message }),
  });

  const resolveLocal = useMutation({
    mutationFn: async (item: ReviewItem) => {
      const { error } = await supabase.rpc("upsert_style_tracker_value_resolution", {
        p_field_key: item.fieldKey,
        p_raw_value: item.rawValue,
        p_resolution_type: "master_data",
        p_local_value: item.rawValue,
      });
      if (error) throw error;
      return item;
    },
    onSuccess: (item) => {
      removeResolvedReviewItem(item);
      toast.success("Master Data-only value saved");
      queryClient.invalidateQueries({ queryKey: ["style-rows"] });
      queryClient.invalidateQueries({ queryKey: ["style-candidates"] });
      queryClient.invalidateQueries({ queryKey: ["style-cell-audit"] });
    },
    onError: (error) => toast.error("Could not save Master Data value", { description: error.message }),
  });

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
                setSelectedReviewKey(null);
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
        {isAdmin && !showVendorStatistics && (
          <div className="mt-3 max-h-52 overflow-hidden border-t border-border pt-3">
            <div className="grid gap-3 xl:grid-cols-[minmax(220px,340px)_1fr] xl:items-start">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Database className="h-4 w-4 text-primary" />
                  <h2 className="text-sm font-semibold text-foreground">Master Data matching</h2>
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{reviewItems.length.toLocaleString()} values</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{selectedReviewItem ? "Approve a shared-table match or dismiss it into Master Data to remove it from this list." : "No unmatched Master Data values in this load."}</p>
              </div>
              {selectedReviewItem && (
                <div className="grid min-w-0 gap-2 lg:grid-cols-[minmax(220px,340px)_1fr_auto]">
                  <select value={selectedReviewItem.key} onChange={(event) => setSelectedReviewKey(event.target.value)} className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground">
                    {reviewItems.map((item) => (
                      <option key={item.key} value={item.key}>
                        {item.label}: {item.rawValue} ({item.count})
                      </option>
                    ))}
                  </select>
                  <div className="max-h-32 min-w-0 overflow-y-auto rounded-md border border-border bg-muted/20 p-1.5">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      {displayedCandidates.map((candidate) => (
                        <Button
                          key={`${candidate.target_schema}.${candidate.target_table}.${candidate.target_id}`}
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 max-w-72 justify-start text-xs"
                          disabled={resolveCanonical.isPending || resolveLocal.isPending}
                          onClick={() => resolveCanonical.mutate({ item: selectedReviewItem, candidate })}
                          title={`${candidate.jev_recommended ? "Suggested match. " : ""}Approve ${candidate.target_label} and remove ${selectedReviewItem.rawValue} from the review list`}
                        >
                          {candidate.jev_recommended ? <Sparkles className="h-3.5 w-3.5 text-primary" /> : <Check className="h-3.5 w-3.5" />}
                          {candidate.jev_recommended && <span className="sr-only">Suggested match. </span>}
                          <span className="truncate">Approve: {candidate.target_label}</span>
                        </Button>
                      ))}
                      {displayedCandidates.find((candidate) => candidate.jev_recommended) && (
                        <span className="flex w-full items-center gap-1 text-xs text-primary" aria-live="polite">
                          <Sparkles className="h-3.5 w-3.5" />
                          Suggested match: {displayedCandidates.find((candidate) => candidate.jev_recommended)?.target_label}
                        </span>
                      )}
                      {candidateQuery.isFetching && <span className="text-xs text-muted-foreground">Searching...</span>}
                      {!candidateQuery.isFetching && jevRankingQuery.isFetching && <span className="text-xs text-muted-foreground">Checking for a suggested match...</span>}
                      {!jevRankingQuery.isFetching && jevRankingQuery.data?.ranking.choice_index === null && <span className="text-xs text-muted-foreground">No clear match to suggest; review the original choices.</span>}
                      {jevRankingQuery.isError && <span className="text-xs text-amber-700 dark:text-amber-300">Match suggestions are unavailable; original order shown.</span>}
                      {!candidateQuery.isFetching && (candidateQuery.data ?? []).length === 0 && (
                        <div className="grid w-full min-w-0 gap-2">
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                            <div className="relative min-w-0 flex-1">
                              <Search className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
                              <Input
                                value={manualCandidateSearch}
                                onChange={(event) => setManualCandidateSearch(event.target.value)}
                                className="h-8 pl-7 text-xs"
                                placeholder={`Search ${selectedReviewItem.label.toLowerCase()} values`}
                              />
                            </div>
                            <label className="flex h-8 shrink-0 items-center gap-2 rounded-md border border-border bg-background px-2 text-xs text-muted-foreground">
                              <input
                                type="checkbox"
                                className="h-3.5 w-3.5"
                                checked={showAllManualCandidates}
                                onChange={(event) => setShowAllManualCandidates(event.target.checked)}
                              />
                              Show all
                            </label>
                          </div>
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            {manualCandidateQuery.isFetching && <span className="text-xs text-muted-foreground">Searching table...</span>}
                            {!manualCandidateQuery.isFetching && !showAllManualCandidates && manualCandidateSearch.trim().length < 2 && (
                              <span className="text-xs text-muted-foreground">No candidate values found. Search the table or enable Show all.</span>
                            )}
                            {!manualCandidateQuery.isFetching && (manualCandidateQuery.data ?? []).map((candidate) => (
                              <Button
                                key={`manual-${candidate.target_schema}.${candidate.target_table}.${candidate.target_id}`}
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 max-w-72 justify-start text-xs"
                                disabled={resolveCanonical.isPending || resolveLocal.isPending}
                                onClick={() => resolveCanonical.mutate({ item: selectedReviewItem, candidate })}
                                title={`Approve ${candidate.target_label} and remove ${selectedReviewItem.rawValue} from the review list`}
                              >
                                <Check className="h-3.5 w-3.5" />
                                <span className="truncate">Approve: {candidate.target_label}</span>
                              </Button>
                            ))}
                            {!manualCandidateQuery.isFetching && (showAllManualCandidates || manualCandidateSearch.trim().length >= 2) && (manualCandidateQuery.data ?? []).length === 0 && (
                              <span className="text-xs text-muted-foreground">No table values found</span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-8 whitespace-nowrap text-xs"
                    disabled={resolveCanonical.isPending || resolveLocal.isPending}
                    onClick={() => resolveLocal.mutate(selectedReviewItem)}
                    title={`Keep ${selectedReviewItem.rawValue} only in Master Data and remove it from the review list`}
                  >
                    Dismiss: Keep In Master Data
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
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
