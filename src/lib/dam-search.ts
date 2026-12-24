import { hashKey } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { AssetFilters, FacetCounts } from "@/types/assets";
import { searchAccessStatus } from "../../supabase/functions/_shared/search-access";
export { searchAccessStatus };
export { formatCount } from "./format-count";

// Albert 2026-10-25: picture/semantic matching may take longer than keyword;
// the shared function statement_timeout is 30s. The browser must not give up
// earlier and silently drop to the keyword path.
export const SEMANTIC_QUERY_TIMEOUT_MS = 30_000;

async function invokeSearch(body: Record<string, unknown>) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SEMANTIC_QUERY_TIMEOUT_MS);
  try {
    return await supabase.functions.invoke("dam-search-ai", { body, signal: controller.signal });
  } finally { clearTimeout(timeout); }
}

export type SearchMode = "keyword" | "hybrid";
export type DamDocumentType = "asset" | "style_group";

export interface DamSearchRequest {
  query: string;
  documentType: DamDocumentType;
  limit: number;
  offset?: number;
  filters?: Record<string, unknown>;
  minRank?: number;
  /** #1430: false skips facet work when the Filter Sidebar is closed. Default true. */
  includeFacets?: boolean;
}

export interface DamSearchPage {
  ids: string[];
  totalCount: number;
  hasMore: boolean;
  facets: Record<string, unknown>;
  /** #1430: exact whole-group file total (style-group searches); null when not reported. */
  totalGroupFiles: number | null;
  /** Whether the server computed facets for this page. */
  facetsIncluded: boolean;
}

export function buildDamSearchFilters(filters: AssetFilters): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  if (filters.fileType.length) payload.fileType = filters.fileType;
  if (filters.contentType.length) payload.contentType = filters.contentType;
  if (filters.productMaterial.length) payload.productMaterial = filters.productMaterial;
  if (filters.status.length) payload.status = filters.status;
  if (filters.workflowStatus.length) payload.workflowStatus = filters.workflowStatus;
  if (filters.isLicensed !== null) payload.isLicensed = filters.isLicensed;
  if (filters.licensorId) payload.licensorId = filters.licensorId;
  if (filters.propertyId) payload.propertyId = filters.propertyId;
  if (filters.assetType.length) payload.assetType = filters.assetType;
  if (filters.artSource.length) payload.artSource = filters.artSource;
  if (filters.tagFilter) payload.tagFilter = filters.tagFilter;
  if (filters.fileStatus.length) payload.fileStatus = filters.fileStatus;
  if (filters.productCategory.length) payload.productCategory = filters.productCategory;
  if (filters.stage.length) payload.stage = filters.stage;
  if (filters.customer) payload.customerId = filters.customer;
  if (filters.program) payload.program = filters.program;
  return payload;
}

export function parseDamSearchFacets(value: Record<string, unknown>): FacetCounts {
  const record = (key: string) => value[key] && typeof value[key] === "object"
    ? value[key] as Record<string, number>
    : {};
  const licensed = record("isLicensed");
  return {
    fileType: record("fileType"),
    status: record("status"),
    workflowStatus: record("workflowStatus"),
    stage: record("stage"),
    isLicensed: { true: Number(licensed.true) || 0, false: Number(licensed.false) || 0 },
  };
}

let searchModePromise: Promise<SearchMode> | null = null;
let searchModeExpiresAt = 0;
let lastKnownGoodMode: SearchMode | null = null;
const SEARCH_MODE_TTL_MS = 30_000;

export function parseSearchMode(value: unknown): SearchMode {
  return value === "hybrid" ? "hybrid" : "keyword";
}

export function getSearchMode(): Promise<SearchMode> {
  if (!searchModePromise || Date.now() >= searchModeExpiresAt) {
    searchModeExpiresAt = Date.now() + SEARCH_MODE_TTL_MS;
    const probe: Promise<SearchMode> = (async () => {
      try {
        const { data, error } = await invokeSearch({ action: "search-modes" });
        if (error) throw error;
        lastKnownGoodMode = parseSearchMode(data?.modes?.dam);
        return lastKnownGoodMode;
      } catch (error) {
        if (searchAccessStatus(error)) throw error;
        // Preserve an established mode during a transient probe failure. A cold
        // failure has no trustworthy mode: report it instead of assuming keyword.
        if (lastKnownGoodMode) return lastKnownGoodMode;
        throw error;
      }
    })();
    searchModePromise = probe;
    // Never cache a rejection: Retry must probe again (#1430).
    probe.catch(() => {
      if (searchModePromise === probe) {
        searchModePromise = null;
        searchModeExpiresAt = 0;
      }
    });
  }
  return searchModePromise;
}

/** Warm the search-mode probe so the first search does not wait on it (#1430). */
export function preloadSearchMode(): void {
  getSearchMode().catch(() => {});
}

export function invalidateSearchMode(): void {
  searchModePromise = null;
  searchModeExpiresAt = 0;
  lastKnownGoodMode = null;
}

export async function fetchHybridSearchPage({
  query,
  documentType,
  limit,
  offset = 0,
  filters = {},
  minRank = 0,
  includeFacets,
}: DamSearchRequest): Promise<DamSearchPage> {
  const { data, error } = await invokeSearch({
    action: "search",
    query,
    limit,
    offset,
    filters,
    min_rank: minRank,
    document_types: [documentType],
    ...(includeFacets === undefined ? {} : { include_facets: includeFacets }),
  });
  if (error) throw error;
  const results: unknown[] = Array.isArray(data?.results) ? data.results : [];
  const ids = results
    .filter((row): row is { document_type: string; entity_id: string } => {
      if (!row || typeof row !== "object") return false;
      const result = row as Record<string, unknown>;
      return result.document_type === documentType && typeof result.entity_id === "string";
    })
    .map((row) => row.entity_id);
  const facets = data?.facets && typeof data.facets === "object" && !Array.isArray(data.facets)
    ? data.facets as Record<string, unknown>
    : {};
  return {
    ids,
    totalCount: typeof data?.total_count === "number" ? data.total_count : ids.length,
    hasMore: data?.has_more === true,
    facets,
    totalGroupFiles: typeof data?.total_group_files === "number" ? data.total_group_files : null,
    // An older server omits the flag: it always computed facets unless told otherwise.
    facetsIncluded: typeof data?.facets_included === "boolean" ? data.facets_included : includeFacets !== false,
  };
}

export async function fetchHybridSearchIds(
  query: string,
  documentType: DamDocumentType,
  limit: number,
): Promise<string[]> {
  const page = await fetchHybridSearchPage({ query, documentType, limit });
  return page.ids;
}

export async function fetchSearchIds(
  mode: SearchMode,
  query: string,
  documentType: DamDocumentType,
  limit: number,
  fetchKeywordIds: () => Promise<string[] | undefined>,
): Promise<string[] | undefined> {
  if (mode === "hybrid") {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await fetchHybridSearchIds(query, documentType, limit);
      } catch (error) {
        if (searchAccessStatus(error)) throw error;
        // One immediate retry: a single cold start or timeout must not flip
        // the result set to the keyword fallback between refreshes.
        if (attempt === 1) {
          // Preserve the failure: a different search can falsely report no matches.
          throw error;
        }
      }
    }
  }
  return fetchKeywordIds();
}

const expandTermsCache = new Map<string, Promise<string[]>>();

/**
 * Expand a raw search term into the set of phrases an ILIKE search should
 * match. Uses the SECURITY-DEFINER RPC `expand_dam_search_queries` for synonym
 * expansion (e.g. "spiderman" → "spider man") — the `dam_search_synonyms` table
 * itself is RLS-blocked for anon/authenticated, so it can't be read directly.
 * Adds hyphen/space separator variants on top so a one-word query also matches
 * stored values like "Spider-Man" / "SPIDER MAN". Without this, a raw substring
 * search returns 0 results for hyphenated/spaced brand names.
 */
export function expandFallbackTerms(rawTerm: string, options: { spelling?: boolean } = {}): Promise<string[]> {
  const term = rawTerm.replace(/[(),]/g, " ").replace(/\s+/g, " ").trim();
  if (!term) return Promise.resolve([]);
  // PopSG gets its spelling fix from popsg-query-embedding instead (#1430 Step 8).
  const withSpelling = options.spelling !== false;
  const key = `${withSpelling ? "" : "nospell:"}${term.toLowerCase()}`;
  let cached = expandTermsCache.get(key);
  if (!cached) {
    cached = (async () => {
      const variants = new Set<string>();
      const add = (value: string) => {
        const v = value.trim().toLowerCase();
        if (!v) return;
        variants.add(v);
        if (v.includes("-")) variants.add(v.replace(/-/g, " "));
        if (/\s/.test(v)) variants.add(v.replace(/\s+/g, "-"));
      };
      add(term.toLowerCase());
      try {
        const { data, error } = await (supabase.rpc as any)("expand_dam_search_queries", {
          p_query: term,
        });
        if (error) throw error;
        for (const row of (data ?? []) as Array<{ query_text?: string }>) {
          if (row?.query_text) add(row.query_text);
        }
        if (withSpelling) {
          const spelling = await invokeSearch({ action: "spelling", query: term });
          if (typeof spelling.data?.corrected === "string") add(spelling.data.corrected);
        }
      } catch {
        expandTermsCache.delete(key); // transient failure: allow a later retry
      }
      return [...variants];
    })();
    expandTermsCache.set(key, cached);
  }
  return cached;
}

export function sortByRank<T>(rows: T[], rankedIds: string[], getId: (row: T) => string): T[] {
  const rank = new Map(rankedIds.map((id, index) => [id, index]));
  return [...rows].sort(
    (a, b) => (rank.get(getId(a)) ?? Number.MAX_SAFE_INTEGER) - (rank.get(getId(b)) ?? Number.MAX_SAFE_INTEGER),
  );
}

/**
 * #1430: true when two library query keys differ only in their last element, the
 * facet flag. Lets a grid keep its cards while the same search refetches with facets.
 */
export function sameQueryExceptFacets(previous: readonly unknown[] | undefined, next: readonly unknown[]): boolean {
  if (!previous || previous.length !== next.length || previous.length === 0) return false;
  const last = next.length - 1;
  if (previous[last] === next[last]) return false;
  return hashKey(previous.slice(0, last)) === hashKey(next.slice(0, last));
}

/** React Query placeholderData that keeps the previous page only across a facet-flag change. */
export function keepAcrossFacetChange(nextKey: readonly unknown[]) {
  return <T,>(previous: T | undefined, previousQuery?: { queryKey: readonly unknown[] }): T | undefined =>
    sameQueryExceptFacets(previousQuery?.queryKey, nextKey) ? previous : undefined;
}
