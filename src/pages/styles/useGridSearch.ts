import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AgGridReact } from "ag-grid-react";
import { navigateToStyleTrackerMatch } from "@/lib/style-tracker-find-navigation";
import type { StyleRow } from "./types";

/** Google-Sheets-style Find across the loaded Master Data rows. */
export function useGridSearch({ gridRef, gridReady, rows }: {
  gridRef: RefObject<AgGridReact<StyleRow>>;
  gridReady: boolean;
  rows: StyleRow[];
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  const [quickFilter, setQuickFilter] = useState("");
  const normalizedGridSearch = quickFilter.trim().toLocaleLowerCase();
  // 1-based position within the loaded matches.
  const [matchPosition, setMatchPosition] = useState(1);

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

  // Every loaded match, in grid order: the Find counter counts these and the
  // arrows step through them. Pages keep loading in the background, so the
  // total grows toward the whole sheet until hasNextPage clears.
  const searchMatchIds = useMemo(
    () => (normalizedGridSearch
      ? rows.flatMap((row) => (JSON.stringify(row).toLocaleLowerCase().includes(normalizedGridSearch) ? [row.id] : []))
      : []),
    [rows, normalizedGridSearch],
  );
  const searchMatchIdSet = useMemo(() => new Set(searchMatchIds), [searchMatchIds]);
  const currentMatchId = searchMatchIds[matchPosition - 1] ?? null;

  // A new term restarts at the first match; refreshed rows keep the position
  // only while it still exists.
  useEffect(() => {
    setMatchPosition(1);
  }, [normalizedGridSearch]);
  useEffect(() => {
    setMatchPosition((position) => Math.min(position, Math.max(searchMatchIds.length, 1)));
  }, [searchMatchIds.length]);

  const navigateGridSearch = useCallback(() => {
    const api = gridRef.current?.api;
    if (!api || !gridReady || !currentMatchId) return;
    navigateToStyleTrackerMatch(api, rows, normalizedGridSearch, matchPosition);
  }, [gridRef, gridReady, currentMatchId, rows, normalizedGridSearch, matchPosition]);

  /** Step to the previous/next match, wrapping around like Google Sheets. */
  const stepMatch = useCallback((delta: 1 | -1) => {
    setMatchPosition((position) => {
      const total = searchMatchIds.length;
      if (total < 2) return Math.max(position, 1);
      return (((position - 1 + delta) % total) + total) % total + 1;
    });
  }, [searchMatchIds.length]);

  useEffect(() => {
    navigateGridSearch();
  }, [navigateGridSearch]);

  return { searchRef, quickFilter, setQuickFilter, normalizedGridSearch, matchPosition, searchMatchIds, searchMatchIdSet, currentMatchId, stepMatch, navigateGridSearch };
}
