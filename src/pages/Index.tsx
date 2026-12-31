import LibrarySearchError from "@/components/library/LibrarySearchError";
import SearchAccessNotice from "@/components/library/SearchAccessNotice";
import { preloadSearchMode, searchAccessStatus } from "@/lib/dam-search";
import { useState, useCallback, useMemo, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useStyleGroups, useStyleGroupAssetCount, useStyleGroupCount, useUngroupedCount, useTotalAssetCount } from "@/hooks/useStyleGroups";
import { isDamAccessDenied, resetLibrarySearchCaches, useAssets, useFilterOptions, useFilterCounts, useVisibilityDate, usePathFacets, useProductMaterials } from "@/hooks/useAssets";
import { useDamCustomerFacets } from "@/hooks/useDamCustomers";
import { DEFAULT_VISIBILITY_DATE } from "@/lib/visibility-date";
import { defaultFilters, countActiveFilters, hasActiveFilters, type AssetFilters, type SortField, type SortDirection, type ViewMode, type LibraryMode } from "@/types/assets";
import type { CardStyle } from "@/types/assets";
import LibraryTopBar from "@/components/library/LibraryTopBar";
import FilterSidebar from "@/components/library/FilterSidebar";
import { SIDEBAR_DEFAULT_WIDTH } from "@/lib/filter-sidebar-width";
import StyleGroupGrid from "@/components/library/StyleGroupGrid";
import StyleGroupListView from "@/components/library/StyleGroupListView";
import StyleGroupDetailPanel from "@/components/library/StyleGroupDetailPanel";
import AssetGrid from "@/components/library/AssetGrid";
import AssetListView from "@/components/library/AssetListView";
import AssetDetailPanel from "@/components/library/AssetDetailPanel";
import BulkActionBar from "@/components/library/BulkActionBar";
import PaginationBar from "@/components/library/PaginationBar";
import { useAgentStatus } from "@/hooks/useAgentStatus";
import { useScanProgress } from "@/hooks/useScanProgress";
import { useScanLifecycle } from "@/hooks/useScanLifecycle";
import { useSelectionManager } from "@/hooks/useSelectionManager";
import { useResizablePanel } from "@/hooks/useResizablePanel";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useWindowWidth } from "@/hooks/use-window-width";
import { useCompactChrome } from "@/hooks/use-compact-chrome";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { useLinkedAsset, useSupersededLabels } from "@/hooks/useSupersededLabels";
import { cn } from "@/lib/utils";
import { useRef } from "react";
import { effectiveSortField } from "@/lib/library-sort";

/** Detail-panel resize bounds (desktop only). */
const DETAIL_MIN_WIDTH = 360;
const DETAIL_MAX_WIDTH = 1280;
const DETAIL_DEFAULT_WIDTH = 900;

export default function LibraryPage() {
  const queryClient = useQueryClient();
  // Warm the search-mode probe so the first search skips that round-trip (#1430).
  useEffect(() => { preloadSearchMode(); }, []);
  const [filters, setFilters] = useState<AssetFilters>(defaultFilters);
  // Null until the user picks a sort; typed searches then default to Relevance (#1037).
  const [chosenSortField, setSortField] = useState<SortField | null>(null);
  const sortField = effectiveSortField(chosenSortField, filters.search);
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [libraryMode, setLibraryMode] = useState<LibraryMode>("groups");
  const [cardStyle, setCardStyle] = useState<CardStyle>("gallery");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(200);
  const [detailGroupId, setDetailGroupId] = useState<string | null>(null);
  const [detailAssetId, setDetailAssetId] = useState<string | null>(null);
  // A newer version opened from the file panel (#2748); it may not be on this page.
  const [linkedAssetId, setLinkedAssetId] = useState<string | null>(null);
  const { isAdmin } = useIsAdmin();

  // ── Detail panel resize (side-by-side layout only; below 1400px it overlays)
  const isDesktop = useMediaQuery("(min-width: 1400px)");
  const compactChrome = useCompactChrome();
  const windowWidth = useWindowWidth();
  const [filterSidebarWidth, setFilterSidebarWidth] = useState(SIDEBAR_DEFAULT_WIDTH);
  // Docked: never squeeze the list below its 400px floor (plus the filter sidebar when open).
  const dockedMax = Math.max(
    DETAIL_MIN_WIDTH,
    Math.min(DETAIL_MAX_WIDTH, windowWidth - 400 - (filtersOpen ? filterSidebarWidth : 0) - 16),
  );
  const { width: detailWidth, dragging: detailDragging, reset: resetDetailWidth, handleProps: detailHandleProps } =
    useResizablePanel({
      // v2: the panel now opens wider by default; old saved narrow widths are ignored.
      storageKey: "pd-detail-panel-width-v2",
      defaultWidth: DETAIL_DEFAULT_WIDTH,
      min: DETAIL_MIN_WIDTH,
      max: DETAIL_MAX_WIDTH,
      // Drag range matches the docked space, so the handle has no dead zone.
      limit: isDesktop ? dockedMax : undefined,
      side: "left",
    });
  // Panel width: dynamic when docked side-by-side, fixed default when overlaying.
  const panelWidth = isDesktop
    ? Math.min(detailWidth, dockedMax)
    : Math.min(DETAIL_DEFAULT_WIDTH, Math.max(DETAIL_MIN_WIDTH, windowWidth - 160));

  // ── Agent & scan state ──────────────────────────────────────────
  const agentStatus = useAgentStatus(isAdmin);
  const scanProgress = useScanProgress();
  const {
    scanTriggered, scanRunning, scanQueued,
    lastScanStatus, lastScanTime, lastScanSummary,
    handleSync, handleStopScan,
  } = useScanLifecycle(scanProgress);

  // ── Data queries ────────────────────────────────────────────────
  const isGroupsMode = libraryMode === "groups";
  // #2208: the default is applied before the query keys are made, so the setting's arrival
  // neither delays the first page nor asks for it again. A failed read still stops the page (#2219).
  const { data: visibilityDate = DEFAULT_VISIBILITY_DATE, error: dateError } = useVisibilityDate();
  const { data: sgData, isLoading: sgLoading, error: sgError } = useStyleGroups(filters, sortField, sortDirection, page, pageSize, visibilityDate, !dateError && isGroupsMode, filtersOpen);
  const { data: totalGroupCount, error: groupCountError } = useStyleGroupCount(filters, visibilityDate, !dateError && !filters.search?.trim());
  const { data: ungroupedCount } = useUngroupedCount();
  const { data: totalAssets } = useTotalAssetCount();
  const { data: assetData, isLoading: assetLoading, error: assetError } = useAssets(filters, sortField, sortDirection, page, visibilityDate, pageSize, !dateError && !isGroupsMode, filtersOpen);
  // #2198: filter-list requests run only while the filter panel is open.
  const { licensors, properties } = useFilterOptions(filters.licensorId, filtersOpen);
  const activeListData = isGroupsMode ? sgData : assetData;
  const searching = Boolean(filters.search.trim());
  // Hybrid summaries already contain the same full-filter, page-independent
  // facets. Reuse that exact authenticated response; do not run another search.
  // Wait for keyword list data before enabling its existing separate counts.
  const searchFacets = searching ? activeListData?.searchFacets : undefined;
  // #1430: a closed sidebar shows no counts, so the search skips facets
  // (facetsIncluded false). Never back-fill them with a separate count query;
  // opening the sidebar refetches the search with facets instead.
  const facetsOmitted = searching && activeListData?.facetsIncluded === false;
  const { data: independentFacetCounts, error: independentFacetError } = useFilterCounts(
    filters, isGroupsMode ? "style_group" : "asset",
    filtersOpen && (!searching || (activeListData !== undefined && searchFacets === undefined && !facetsOmitted)),
  );
  const activeListError = isGroupsMode ? sgError : assetError;
  const facetCounts = (searching && (!activeListData || activeListError || facetsOmitted))
    || (searchFacets === undefined && independentFacetError)
    ? undefined : searchFacets ?? independentFacetCounts;
  const { data: pathFacets } = usePathFacets(filters.customer, filtersOpen);
  const { data: materialOptions } = useProductMaterials(filtersOpen && !isGroupsMode);
  const { data: damCustomerFacets } = useDamCustomerFacets(filtersOpen);

  const groups = useMemo(() => sgData?.groups ?? [], [sgData?.groups]);
  const assets = useMemo(() => assetData?.assets ?? [], [assetData?.assets]);
  const isLoading = isGroupsMode ? sgLoading : assetLoading;
  const activeQueryError = dateError ?? activeListError;
  const activeFilterCount = countActiveFilters(filters);
  const hasLibraryFilters = hasActiveFilters(filters);
  const groupCount = sgData?.totalCount ?? totalGroupCount ?? 0;
  const count = isGroupsMode
    ? groupCount
    : (assetData?.totalCount ?? 0);
  const showRebuildHint =
    isGroupsMode &&
    !hasLibraryFilters &&
    groups.length === 0 &&
    (groupCount > 0 || (ungroupedCount ?? 0) > 0);

  // ── Selection ───────────────────────────────────────────────────
  const currentItems = isGroupsMode ? groups : assets;
  const { selectedIds, setSelectedIds, handleSelect: rawHandleSelect, clearSelection } = useSelectionManager(currentItems);

  const handleSelect = useCallback((id: string, event: React.MouseEvent) => {
    rawHandleSelect(id, event, (clickedId) => {
      if (isGroupsMode) {
        setDetailGroupId((prev) => (prev === clickedId ? null : clickedId));
        setDetailAssetId(null);
      } else {
        setDetailAssetId((prev) => (prev === clickedId ? null : clickedId));
        setDetailGroupId(null);
      }
    });
  }, [rawHandleSelect, isGroupsMode]);

  // ── Mode switching ──────────────────────────────────────────────
  const handleLibraryModeChange = useCallback((mode: LibraryMode) => {
    setLibraryMode(mode);
    clearSelection();
    setDetailGroupId(null);
    setDetailAssetId(null);
    setPage(0);
  }, [clearSelection]);

  // ── Search ──────────────────────────────────────────────────────
  const [searchInput, setSearchInput] = useState("");
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleSearchChange = useCallback((value: string) => {
    setSearchInput(value);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      setFilters((f) => ({ ...f, search: value }));
      setPage(0);
    }, 300);
  }, []);

  const handleFiltersChange = useCallback((f: AssetFilters) => {
    setFilters(f);
    setPage(0);
  }, []);

  const handleRefresh = useCallback(() => {
    resetLibrarySearchCaches();
    queryClient.invalidateQueries({ queryKey: ["visibility-date"] });
    queryClient.invalidateQueries({ queryKey: ["style-groups"] });
    queryClient.invalidateQueries({ queryKey: ["style-group-count"] });
    queryClient.invalidateQueries({ queryKey: ["style-group-asset-count"] });
    queryClient.invalidateQueries({ queryKey: ["filter-counts"] });
    queryClient.invalidateQueries({ queryKey: ["ungrouped-asset-count"] });
    queryClient.invalidateQueries({ queryKey: ["total-asset-count"] });
    queryClient.invalidateQueries({ queryKey: ["assets"] });
    queryClient.invalidateQueries({ queryKey: ["superseded-labels"] });
  }, [queryClient]);

  const { data: filteredGroupAssetCount, error: groupAssetCountError } = useStyleGroupAssetCount(
    filters,
    visibilityDate,
    // #1430: a hybrid search reports the exact whole-group file total itself; only
    // browsing and keyword search (no totalGroupFiles) still need this count.
    !dateError && isGroupsMode && hasLibraryFilters && (!searching || (sgData !== undefined && typeof sgData.totalGroupFiles !== "number")),
  );
  const reportedGroupFiles = searching && typeof sgData?.totalGroupFiles === "number" ? sgData.totalGroupFiles : undefined;
  // Keep the last reported total while the next search loads, so the header never flashes "0 files".
  // #1676: only for a refetch of the same search; a new search, page, sort or a failed search drops it.
  const groupFilesKey = JSON.stringify([filters, sortField, sortDirection, page, pageSize, visibilityDate]);
  const lastGroupFilesRef = useRef<{ key: string; files: number } | undefined>(undefined);
  if (reportedGroupFiles !== undefined) lastGroupFilesRef.current = { key: groupFilesKey, files: reportedGroupFiles };
  else if (!searching || sgData !== undefined || sgError || lastGroupFilesRef.current?.key !== groupFilesKey) lastGroupFilesRef.current = undefined;
  const searchGroupFiles = reportedGroupFiles ?? lastGroupFilesRef.current?.files;
  const selectedGroups = groups.filter((g) => selectedIds.has(g.id));

  const detailGroup = useMemo(
    () => (detailGroupId ? groups.find((g) => g.id === detailGroupId) ?? null : null),
    [detailGroupId, groups],
  );

  const assetOnPage = useMemo(
    () => (detailAssetId ? assets.find((a) => a.id === detailAssetId) ?? null : null),
    [detailAssetId, assets],
  );
  const showsLinkedAsset = !!detailAssetId && detailAssetId === linkedAssetId && !assetOnPage;
  const { data: linkedAsset } = useLinkedAsset(showsLinkedAsset ? linkedAssetId : null);
  const detailAsset = assetOnPage ?? (showsLinkedAsset ? linkedAsset ?? null : null);

  // Only the file list shows labels here; the file panel asks for its own file.
  const labelledIds = useMemo(
    () => (!isGroupsMode && viewMode === "list" ? assets.map((a) => a.id) : []),
    [isGroupsMode, viewMode, assets],
  );
  const { labels: supersededLabels } = useSupersededLabels(labelledIds);

  return (
    <div className="flex h-[calc(100vh-var(--pd-header-h))] flex-col">
      <LibraryTopBar
        resultsUnavailable={Boolean(activeQueryError)}
        countsUnavailable={Boolean(searching && isGroupsMode && (activeQueryError || groupCountError || groupAssetCountError))}
        search={searchInput}
        onSearchChange={handleSearchChange}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        libraryMode={libraryMode}
        onLibraryModeChange={handleLibraryModeChange}
        sortField={sortField}
        onSortFieldChange={(f) => { setSortField(f); setPage(0); }}
        sortDirection={sortDirection}
        onSortDirectionChange={(d) => { setSortDirection(d); setPage(0); }}
        filtersOpen={filtersOpen}
        onToggleFilters={() => setFiltersOpen(!filtersOpen)}
        activeFilterCount={activeFilterCount}
        totalCount={count}
        totalAssets={totalAssets ?? 0}
        scanRunning={scanRunning}
        scanStale={scanProgress.status === "stale"}
        scanQueued={scanQueued}
        scanPending={scanTriggered && !scanRunning && !scanQueued}
        onSync={handleSync}
        onStopScan={handleStopScan}
        onRefresh={handleRefresh}
        scanCurrentPath={scanProgress.current_path}
        lastScanStatus={lastScanStatus}
        lastScanTime={lastScanTime}
        lastScanSummary={lastScanSummary}
        scanBlocked={agentStatus.scanBlocked}
        scanBlockedReason={agentStatus.scanBlockedReason}
        cardStyle={cardStyle}
        onCardStyleChange={setCardStyle}
        groupCount={isGroupsMode ? groupCount : 0}
        fileCount={isGroupsMode ? (hasLibraryFilters ? (searchGroupFiles ?? filteredGroupAssetCount ?? 0) : (totalAssets ?? 0)) : (assetData?.totalCount ?? 0)}
        scanProgress={scanProgress}
        ungroupedCount={isGroupsMode && !hasLibraryFilters ? ungroupedCount : null}
        canManageScan={isAdmin}
        selectionSlot={
          compactChrome && isGroupsMode && selectedIds.size > 0 ? (
            <BulkActionBar
              variant="inline"
              selectedGroups={selectedGroups}
              onClearSelection={() => setSelectedIds(new Set())}
            />
          ) : undefined
        }
      />

      {/* Roomy screens keep the selection controls on their own row. */}
      {!compactChrome && isGroupsMode && selectedIds.size > 0 && (
        <BulkActionBar
          selectedGroups={selectedGroups}
          onClearSelection={() => setSelectedIds(new Set())}
        />
      )}

      <div className="relative flex flex-1 overflow-hidden">
        {filtersOpen && (
          <FilterSidebar
            filters={filters}
            onFiltersChange={handleFiltersChange}
            onClose={() => setFiltersOpen(false)}
            onWidthChange={setFilterSidebarWidth}
            licensors={licensors}
            properties={properties}
            facetCounts={facetCounts ?? null}
            customerOptions={damCustomerFacets ?? []}
            programOptions={pathFacets?.programs ?? []}
            materialOptions={materialOptions ?? []}
            mode={libraryMode === "assets" ? "assets" : "groups"}
          />
        )}

        <div className="flex flex-1 flex-col overflow-auto min-w-[400px]">
          {isDamAccessDenied(isGroupsMode ? sgError : assetError) || searchAccessStatus(isGroupsMode ? sgError : assetError) === 401 ? (
            <SearchAccessNotice expired={searchAccessStatus(isGroupsMode ? sgError : assetError) === 401} />
          ) : activeQueryError ? (
            <LibrarySearchError searching={Boolean(filters.search.trim())} onRetry={handleRefresh} />
          ) : isGroupsMode ? (
            viewMode === "grid" ? (
              <StyleGroupGrid
                groups={groups}
                selectedIds={selectedIds}
                onSelect={handleSelect}
                isLoading={isLoading}
                rebuildHint={showRebuildHint}
                cardStyle={cardStyle}
              />
            ) : (
              <StyleGroupListView
                groups={groups}
                selectedIds={selectedIds}
                onSelect={handleSelect}
                isLoading={isLoading}
                rebuildHint={showRebuildHint}
              />
            )
          ) : (
            viewMode === "grid" ? (
              <AssetGrid
                assets={assets}
                selectedIds={selectedIds}
                onSelect={handleSelect}
                onOpenDetail={setDetailAssetId}
                isLoading={isLoading}
              />
            ) : (
              <AssetListView
                supersededLabels={supersededLabels}
                assets={assets}
                selectedIds={selectedIds}
                onSelect={handleSelect}
                isLoading={isLoading}
              />
            )
          )}

          {!activeQueryError && <div className="mt-auto">
            <PaginationBar
              page={page}
              totalCount={count}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(size) => { setPageSize(size); setPage(0); }}
            />
          </div>}
        </div>

        {/* Drag handle — only when a panel is docked side-by-side (desktop). */}
        {isDesktop && (isGroupsMode ? !!detailGroup : !!detailAsset) && (
          <div
            {...detailHandleProps}
            onDoubleClick={resetDetailWidth}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize detail panel"
            title="Drag to resize · double-click to reset"
            className={cn(
              "group relative z-10 flex w-2 shrink-0 cursor-col-resize touch-none select-none items-stretch justify-center",
              detailDragging ? "" : "hover:bg-[var(--pd-surface-3,transparent)]",
            )}
          >
            {/* Center line: subtle by default, accent while hovering/dragging. */}
            <span
              className="my-auto h-full w-px transition-colors"
              style={{
                background: detailDragging ? "var(--pd-accent, #3b82f6)" : "var(--pd-border)",
              }}
            />
            {/* Grip pill on hover/drag. */}
            <span
              className={cn(
                "pointer-events-none absolute top-1/2 flex h-8 w-1.5 -translate-y-1/2 items-center justify-center rounded-full transition-opacity",
                detailDragging ? "opacity-100" : "opacity-0 group-hover:opacity-100",
              )}
              style={{ background: "var(--pd-accent, #3b82f6)" }}
            />
          </div>
        )}

        {/* Detail panel: style group */}
        {isGroupsMode && detailGroup && (
          <div
            className="h-full shrink-0 max-[1399px]:absolute max-[1399px]:inset-y-0 max-[1399px]:right-0 max-[1399px]:z-20 max-[1399px]:shadow-xl"
            style={{ userSelect: detailDragging ? "none" : undefined }}
          >
            <StyleGroupDetailPanel
              key={detailGroup.id}
              group={detailGroup}
              width={panelWidth}
              onClose={() => setDetailGroupId(null)}
            />
          </div>
        )}

        {/* Detail panel: individual asset */}
        {!isGroupsMode && detailAsset && (
          <div
            className="h-full shrink-0 max-[1399px]:absolute max-[1399px]:inset-y-0 max-[1399px]:right-0 max-[1399px]:z-20 max-[1399px]:shadow-xl"
            style={{ userSelect: detailDragging ? "none" : undefined }}
          >
            <AssetDetailPanel
              asset={detailAsset}
              width={panelWidth}
              onClose={() => setDetailAssetId(null)}
              onOpenAsset={(assetId) => {
                setLinkedAssetId(assetId);
                setDetailAssetId(assetId);
                setSelectedIds(new Set([assetId]));
              }}
              onOpenGroup={(groupId) => {
                handleLibraryModeChange("groups");
                setDetailGroupId(groupId);
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
