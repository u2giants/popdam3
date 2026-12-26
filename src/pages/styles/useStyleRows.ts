import { useCallback, useEffect, useMemo, useRef } from "react";
import { type InfiniteData, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { flattenMasterDataPages, insertMasterDataRow, masterDataLoadRetry, masterDataLoadRetryDelay, masterDataLoadStatus, shouldAutoFetchMasterDataNextPage } from "@/lib/master-data-loading";
import { fetchCount, fetchRowsPage, fetchStyleRow } from "./api";

// Live updates report every change, so an open sheet stays fresh between them.
const SHEET_FRESH_MS = 5 * 60_000;
// Added and deleted rows arrive in bursts: reload once the burst goes quiet, or
// after the maximum wait when it does not.
const RELOAD_QUIET_MS = 500;
const RELOAD_MAX_WAIT_MS = 5_000;
// The first changes of a burst show at once, ahead of the reload. An added row
// costs about four small requests, so a larger burst waits for the one reload.
export const INSTANT_ROW_LIMIT = 5;
type RowsPage = Awaited<ReturnType<typeof fetchRowsPage>>;

/** One sheet's rows: loaded page by page until complete, then kept current by a single live subscription. */
export function useStyleRows(sheet: string) {
  const queryClient = useQueryClient();
  const rowsQuery = useInfiniteQuery({
    meta: { showsOwnError: true },
    queryKey: ["style-rows", sheet],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchRowsPage(sheet, pageParam),
    staleTime: SHEET_FRESH_MS,
    getNextPageParam: (lastPage) => lastPage.hasNextPage ? lastPage.nextOffset : undefined,
    retry: (failureCount) => masterDataLoadRetry(failureCount),
    retryDelay: (attempt) => masterDataLoadRetryDelay(attempt),
  });
  const countQuery = useQuery({ queryKey: ["style-row-count", sheet], queryFn: () => fetchCount(sheet) });
  // Deleted rows stay hidden even when a load that began earlier still returns them.
  const deletedRowIdsRef = useRef(new Set<string>());
  const rows = useMemo(
    () => flattenMasterDataPages(rowsQuery.data?.pages ?? []).filter((row) => !deletedRowIdsRef.current.has(row.id)),
    [rowsQuery.data?.pages],
  );
  const { fetchNextPage, hasNextPage, isFetchingNextPage } = rowsQuery;

  useEffect(() => {
    if (shouldAutoFetchMasterDataNextPage(Boolean(hasNextPage), isFetchingNextPage, rowsQuery.isError)) {
      void fetchNextPage();
    }
  }, [fetchNextPage, hasNextPage, isFetchingNextPage, rowsQuery.isError]);

  // A sheet load still running replaces rows edited meanwhile with the older
  // copies it already read, so those rows are fetched again when it ends.
  const editedDuringLoadRef = useRef(new Map<string, string>());
  const patchPages = useCallback((sheet: string, patch: (pages: RowsPage[]) => RowsPage[]) => {
    queryClient.setQueryData<InfiniteData<RowsPage>>(["style-rows", sheet], (current) =>
      current && { ...current, pages: patch(current.pages) });
  }, [queryClient]);
  const refreshEditedRow = useCallback(async (id: string, sheet: string) => {
    const updated = await fetchStyleRow(id);
    if (queryClient.isFetching({ queryKey: ["style-rows", sheet] }) > 0) editedDuringLoadRef.current.set(id, sheet);
    if (updated) patchPages(sheet, (pages) => pages.map((page) => ({ ...page, rows: page.rows.map((row) => row.id === id ? updated : row) })));
  }, [patchPages, queryClient]);

  // Show an added or deleted row at once. The sheet reload that always follows
  // settles the rest, also when the added row cannot be fetched here.
  const showAddedRow = useCallback((id: string, sheet: string) => {
    deletedRowIdsRef.current.delete(id);
    void fetchStyleRow(id).then((added) => {
      if (added && !deletedRowIdsRef.current.has(id)) patchPages(sheet, (pages) => insertMasterDataRow(pages, added));
    }).catch(() => undefined);
  }, [patchPages]);
  const hideDeletedRow = useCallback((id: string, sheet: string) => {
    deletedRowIdsRef.current.add(id);
    patchPages(sheet, (pages) => pages.map((page) => ({ ...page, rows: page.rows.filter((row) => row.id !== id) })));
  }, [patchPages]);

  const reloadRows = useCallback((queryKey: string[]) => {
    // Invalidation reuses an unfinished first load when there are no cached
    // pages yet. Cancel it first so the replacement sees the latest changes.
    void queryClient.cancelQueries({ queryKey, type: "active", predicate: (query) => query.state.data === undefined });
    void queryClient.invalidateQueries({ queryKey });
  }, [queryClient]);

  // This window reloads directly after its own add or delete. That load already
  // holds every change reported before it, and its own change reported after it.
  const ownChangesRef = useRef(new Set<string>());
  const dropWaitingReloadRef = useRef<() => void>(() => undefined);
  const reloadAfterOwnChange = useCallback((eventType: "INSERT" | "DELETE", ids: string[]) => {
    for (const id of ids) ownChangesRef.current.add(`${eventType}:${id}`);
    dropWaitingReloadRef.current();
    reloadRows(["style-rows"]);
    void queryClient.invalidateQueries({ queryKey: ["style-cell-audit"] });
    void queryClient.invalidateQueries({ queryKey: ["style-row-count"] });
  }, [queryClient, reloadRows]);

  const refreshChangedRow = useCallback((id: string, sheet: string) => {
    void refreshEditedRow(id, sheet).catch(() => {
      toast.error("Could not refresh the changed row", { description: "Refresh to load its latest values." });
    });
  }, [refreshEditedRow]);

  useEffect(() => {
    if (rowsQuery.isFetching) return;
    const edited = [...editedDuringLoadRef.current];
    editedDuringLoadRef.current.clear();
    for (const [id, sheet] of edited) refreshChangedRow(id, sheet);
  }, [rowsQuery.isFetching, refreshChangedRow]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let waitingSince: number | null = null;
    let missedChanges = false;
    let instantRows = 0;

    const dropWaitingReload = () => {
      clearTimeout(timer);
      waitingSince = null;
      instantRows = 0;
    };
    dropWaitingReloadRef.current = dropWaitingReload;
    const reloadSheet = () => {
      clearTimeout(timer);
      // A hidden tab keeps the reload waiting until someone looks at it.
      if (document.visibilityState === "hidden") return;
      dropWaitingReload();
      reloadRows(["style-rows", sheet]);
      void queryClient.invalidateQueries({ queryKey: ["style-row-count", sheet] });
    };
    const scheduleReload = () => {
      const now = Date.now();
      waitingSince ??= now;
      clearTimeout(timer);
      timer = setTimeout(reloadSheet, Math.max(0, Math.min(RELOAD_QUIET_MS, waitingSince + RELOAD_MAX_WAIT_MS - now)));
    };
    const reloadIfWaiting = () => {
      if (waitingSince !== null) reloadSheet();
    };
    document.addEventListener("visibilitychange", reloadIfWaiting);

    // Rows kept from an earlier visit missed every change since: only the open
    // sheet is listened to.
    if (queryClient.getQueryData(["style-rows", sheet])) scheduleReload();

    const channel = supabase
      .channel(`style-tracker-rows:${sheet}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "style_tracker_rows" },
        (payload) => {
          const changedSourceSheet = (payload.new as { source_sheet?: unknown } | null)?.source_sheet
            ?? (payload.old as { source_sheet?: unknown } | null)?.source_sheet;
          if (typeof changedSourceSheet === "string" && changedSourceSheet !== sheet) return;

          void queryClient.invalidateQueries({ queryKey: ["style-cell-audit"] });
          const changedId = (payload.new as { id?: string } | null)?.id ?? (payload.old as { id?: string } | null)?.id;
          if (payload.eventType === "UPDATE" && changedId) {
            refreshChangedRow(changedId, sheet);
            return;
          }
          if (ownChangesRef.current.has(`${payload.eventType}:${changedId}`)) return;
          instantRows += 1;
          if (changedId && instantRows <= INSTANT_ROW_LIMIT) {
            if (payload.eventType === "DELETE") hideDeletedRow(changedId, sheet);
            else showAddedRow(changedId, sheet);
          }
          scheduleReload();
        },
      )
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") {
          missedChanges = true;
        } else if (missedChanges) {
          missedChanges = false;
          scheduleReload();
        }
      });

    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", reloadIfWaiting);
      void supabase.removeChannel(channel);
    };
  }, [sheet, hideDeletedRow, queryClient, refreshChangedRow, reloadRows, showAddedRow]);

  const loadStatus = masterDataLoadStatus({
    loadedRows: rows.length,
    knownTotal: countQuery.data,
    initialLoading: rowsQuery.isLoading,
    initialError: rowsQuery.isError && rows.length === 0 && !rowsQuery.isFetchNextPageError,
    hasNextPage: Boolean(rowsQuery.hasNextPage),
    fetchingNextPage: rowsQuery.isFetchingNextPage,
    nextPageError: rowsQuery.isFetchNextPageError,
    refetchError: rowsQuery.isRefetchError,
  });

  return { rows, rowsQuery, loadStatus, refreshEditedRow, showAddedRow, hideDeletedRow, reloadAfterOwnChange };
}
