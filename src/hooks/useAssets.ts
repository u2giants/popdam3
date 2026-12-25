import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { Asset, AssetFilters, SortField, SortDirection, FacetCounts } from "@/types/assets";
import { useAdminApi } from "@/hooks/useAdminApi";
import { buildProductCategoryOrFilter } from "@/lib/product-category-filters";
import { type DamDocumentType, invalidateSearchMode, searchAccessStatus, buildDamSearchFilters, fetchHybridSearchPage, getSearchMode, parseDamSearchFacets, keepAcrossFacetChange, sortByRank } from "@/lib/dam-search";
import { sortByConceptThenRank } from "@/lib/search-concept-rank";
import { DEFAULT_VISIBILITY_DATE } from "@/lib/visibility-date";
import {
  clearFullTextSearchIdCaches,
  clearStyleGroupRankedListCache,
  createFullTextSearchHelpers,
  getOrLoadRankedIds,
  type RankedListCacheEntry,
} from "@/lib/full-text-search";

const PAGE_SIZE = 200;
const NO_MATCH_UUID = "00000000-0000-0000-0000-000000000000";

const assetRankedListCache = new Map<string, RankedListCacheEntry>();

/** Test/refresh hook: drop every cached ranked-filtered list. */
export function clearAssetRankedListCache(): void {
  assetRankedListCache.clear();
}

/**
 * Library Refresh (issue #839): drop the cached search mode and both ranked
 * relevance lists so a refresh re-reads matches instead of serving a list that
 * can be up to 30 s old.
 */
export function resetLibrarySearchCaches(): void {
  invalidateSearchMode();
  clearFullTextSearchIdCaches();
  clearAssetRankedListCache();
  clearStyleGroupRankedListCache();
}

/** Fetch THUMBNAIL_MIN_DATE from admin_config (cached) */
export function useVisibilityDate() {
  return useQuery({
    queryKey: ["visibility-date"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("admin_config")
        .select("value")
        .eq("key", "THUMBNAIL_MIN_DATE")
        .maybeSingle();
      // Not cached as the default date: the next look reads it again.
      if (error) throw error;
      if (data?.value) {
        const raw = typeof data.value === "string" ? data.value : String(data.value);
        return raw;
      }
      return DEFAULT_VISIBILITY_DATE;
    },
    staleTime: 5 * 60 * 1000,
  });
}

const ASSET_SEARCH_COLUMNS = [
  "filename",
  "cover_description",
  "ai_description",
  "scene_description",
  "program",
  "customer",
] as const;

/** Shared full-text search plumbing (RPC retry, id cache, ILIKE fallback) for assets. */
const assetSearch = createFullTextSearchHelpers({
  documentType: "asset",
  rpcName: "search_assets_full_text",
  idField: "asset_id",
  fallbackColumns: ASSET_SEARCH_COLUMNS,
});

export const buildAssetSearchFilter = assetSearch.buildSearchFilter;
const resolveAssetSearch = assetSearch.resolveSearch;

/** True when the database refused the request because the user lacks DAM access (403 / 42501). */
export function isDamAccessDenied(error: unknown): boolean {
  const err = error as { code?: string; message?: string } | null | undefined;
  if (!err) return false;
  return searchAccessStatus(error) === 403 || (err.message ?? "").includes("DAM access is required");
}

/**
 * Filters that describe a fact the Style Group owns, not the file.
 *
 * A shared product tag lives on `style_group_tags` and is deliberately never
 * copied onto members, so `assets.tags @>` cannot see it. Since legacy tag
 * propagation was removed (#96 Step 6), nothing null-fills a sibling's
 * `licensor_id` / `property_id` either, so those columns miss grouped assets.
 *
 * When any of these is active the list must come from the governed contract
 * `public.filter_effective_assets`, which resolves both scopes server-side.
 */
/**
 * Enabled after shared-db #2501 preview qualification with migration
 * 20260911052640: repeated authenticated tag/licensor/property/mixed-filter
 * pages, exact ID HEAD totals, and facets agree. Deploy with that migration.
 * Keep full rows separate from exact counts; wide counted RPCs materialize
 * every matching asset (the previous shared-db#2138 blocker).
 */
const EFFECTIVE_SCOPE_CONTRACT_READY = true;

// These RPCs share the same effective-metadata working set. Running a page,
// facets, and an exact count together can push one request into the database's
// bounded timeout. Keep only this expensive scope serial; ordinary asset
// queries remain concurrent.
let effectiveScopeQueryTail: Promise<void> = Promise.resolve();

function abortError(): Error {
  const error = new Error("Effective-scope query was superseded");
  error.name = "AbortError";
  return error;
}

/**
 * Serializes effective-scope RPCs. When React Query cancels an obsolete query
 * (for example after a filter change), its signal both aborts the in-flight
 * request and skips work still waiting in the queue, so stale filters never
 * hold the slot ahead of the current one.
 */
export async function runEffectiveScopeQuery<T>(
  query: () => PromiseLike<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) throw abortError();
  const previous = effectiveScopeQueryTail.catch(() => undefined);
  let release!: () => void;
  effectiveScopeQueryTail = new Promise<void>((resolve) => { release = resolve; });
  try {
    await previous;
    if (signal?.aborted) throw abortError();
    return await query();
  } finally {
    release();
  }
}

export function needsEffectiveScope(filters: AssetFilters): boolean {
  if (!EFFECTIVE_SCOPE_CONTRACT_READY) return false;
  return Boolean(filters.tagFilter || filters.licensorId || filters.propertyId);
}

function supportedProductCategories(categories: string[]): string[] {
  return categories.map((category) => category.trim())
    .filter((category) => buildProductCategoryOrFilter([category], "relative_path"));
}

/** The subset of the filter payload delegated to the effective contract. */
export function buildEffectiveFilterPayload(filters: AssetFilters): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  if (filters.tagFilter) payload.tagFilter = filters.tagFilter;
  if (filters.licensorId) payload.licensorId = filters.licensorId;
  if (filters.propertyId) payload.propertyId = filters.propertyId;
  // The contract implements the same category/path alternatives. Keeping this
  // predicate inside the RPC avoids materializing the effective set before OR.
  const productCategory = supportedProductCategories(filters.productCategory);
  if (productCategory.length > 0) payload.productCategory = productCategory;
  return payload;
}

function applyFilters(
  query: any,
  filters: AssetFilters,
  fullTextAssetIds?: string[] | null,
  fallbackFilter?: string | null,
  /**
   * True when the base rows already came from `filter_effective_assets`. The
   * three effective filters must NOT be re-applied against the asset's own
   * columns — doing so would re-impose exactly the wrong semantics and drop
   * every grouped match the contract just resolved.
   */
  effectiveScopeApplied = false,
) {
  query = query.eq("is_deleted", false);

  if (filters.search) {
    if (fullTextAssetIds) {
      query = query.in("id", fullTextAssetIds.length > 0 ? fullTextAssetIds : [NO_MATCH_UUID]);
    } else {
      const searchFilter = fallbackFilter ?? buildAssetSearchFilter(filters.search);
      if (searchFilter) query = query.or(searchFilter);
    }
  }
  if (filters.stage.length > 0) {
    query = query.in("stage", filters.stage);
  }
  if (filters.customer) {
    // filters.customer holds a canonical core.customer id (from api.dam_customer_list),
    // matched against the durable customer_id FK — no longer the legacy free text.
    query = query.eq("customer_id", filters.customer);
  }
  if (filters.program) {
    query = query.eq("program", filters.program);
  }
  if (filters.fileType.length > 0) {
    query = query.in("file_type", filters.fileType);
  }
  if (filters.contentType.length > 0) {
    query = query.in("content_type", filters.contentType);
  }
  if (filters.productMaterial.length > 0) {
    query = query.overlaps("product_material", filters.productMaterial);
  }
  if (filters.status.length > 0) {
    query = query.in("status", filters.status);
  }
  if (filters.workflowStatus.length > 0) {
    query = query.in("workflow_status", filters.workflowStatus);
  }
  if (filters.isLicensed !== null) {
    query = query.eq("is_licensed", filters.isLicensed);
  }
  if (!effectiveScopeApplied && filters.licensorId) {
    query = query.eq("licensor_id", filters.licensorId);
  }
  if (!effectiveScopeApplied && filters.propertyId) {
    query = query.eq("property_id", filters.propertyId);
  }
  if (filters.assetType.length > 0) {
    query = query.in("asset_type", filters.assetType);
  }
  if (filters.artSource.length > 0) {
    query = query.in("art_source", filters.artSource);
  }
  if (!effectiveScopeApplied && filters.productCategory.length > 0) {
    const categoryFilter = buildProductCategoryOrFilter(filters.productCategory, "relative_path");
    if (categoryFilter) query = query.or(categoryFilter);
  }
  if (!effectiveScopeApplied && filters.tagFilter) {
    query = query.contains("tags", [filters.tagFilter]);
  }

  // File Status filter (supports multi-select via OR)
  if (filters.fileStatus.length > 0) {
    const orClauses: string[] = [];
    for (const fs of filters.fileStatus) {
      if (fs === "has_preview") {
        orClauses.push("thumbnail_url.not.is.null");
      } else if (fs === "no_preview_renderable") {
        orClauses.push("and(thumbnail_url.is.null,thumbnail_error.is.null)");
      } else if (fs === "no_pdf_compat") {
        orClauses.push("and(thumbnail_url.is.null,thumbnail_error.eq.no_pdf_compat)");
      } else if (fs === "no_preview_unsupported") {
        orClauses.push("and(thumbnail_url.is.null,thumbnail_error.eq.no_preview_or_render_failed)");
      }
    }
    if (orClauses.length > 0) {
      query = query.or(orClauses.join(","));
    }
  }

  return query;
}

/**
 * Apply visibility logic: assets visible if modified_at >= minDate OR file_created_at >= minDate OR thumbnail_url IS NOT NULL
 * Since Supabase JS doesn't support OR across columns easily, we use an RPC-style .or() filter.
 */
function applyVisibility(query: any, minDate: string) {
  return query.or(
    `modified_at.gte.${minDate},file_created_at.gte.${minDate},thumbnail_url.not.is.null`
  );
}

/** Keep exact totals narrow while applying the same scope as the full-row page. */
export function buildAssetCountQuery(
  filters: AssetFilters,
  minDate: string,
  fullTextAssetIds?: string[] | null,
  fallbackSearchFilter?: string | null,
  effectiveScope = needsEffectiveScope(filters),
) {
  const query = effectiveScope
    ? supabase.rpc(
        "filter_effective_assets",
        // A JSON string keeps this a true HEAD. Supabase sends object arguments
        // as POST, and select() would then request a response body again.
        { p_filters: JSON.stringify(buildEffectiveFilterPayload(filters)) },
        { count: "exact", head: true },
      ).select("id").range(0, 0)
    : supabase.from("assets").select("id", { count: "exact", head: true });
  return applyVisibility(
    applyFilters(query, filters, fullTextAssetIds, fallbackSearchFilter, effectiveScope),
    minDate,
  );
}

/**
 * Relevance ordering has no database ORDER BY: the full-text rank IS the result
 * order. Resolve the ranked IDs that also survive every active filter and the
 * visibility window (one narrow id-only read), rank them, and cache the list.
 * A page change then fetches full rows for exactly its own slice instead of
 * every matching row; the list length doubles as the exact total because it
 * comes from the identical predicate the old exact-count HEAD used.
 *
 * The cached read never attaches a caller's abort signal: two page requests can
 * share one in-flight promise, and aborting one must not kill the other (the
 * same contract the full-text ID cache already follows). It still enters the
 * effective-scope queue so the shared working set stays serialized.
 */
async function fetchRankedFilteredAssetIds(options: {
  filters: AssetFilters;
  minDate: string;
  searchMode: string;
  searchTerm: string;
  fullTextAssetIds: string[];
  fallbackSearchFilter: string | null;
}): Promise<string[]> {
  const { filters, minDate, searchMode, searchTerm, fullTextAssetIds, fallbackSearchFilter } = options;
  return getOrLoadRankedIds(assetRankedListCache, [searchMode, searchTerm, minDate, JSON.stringify(filters)], async () => {
    const effectiveScope = needsEffectiveScope(filters);
    let query: any = effectiveScope
      ? supabase
          .rpc("filter_effective_assets", { p_filters: buildEffectiveFilterPayload(filters) as unknown as Json })
          .select("id")
      : supabase.from("assets").select("id");
    query = applyFilters(query, filters, fullTextAssetIds, fallbackSearchFilter, effectiveScope);
    query = applyVisibility(query, minDate);
    const { data, error } = effectiveScope ? await runEffectiveScopeQuery(() => query) : await query;
    if (error) throw error;
    return sortByRank((data ?? []) as { id: string }[], fullTextAssetIds, (row) => row.id).map((row) => row.id);
  });
}

export function useAssets(
  filters: AssetFilters,
  sortField: SortField,
  sortDirection: SortDirection,
  page: number,
  visibilityDate?: string,
  customPageSize?: number,
  enabled = true,
  includeFacets = true,
) {
  const effectivePageSize = customPageSize ?? PAGE_SIZE;
  // #1430: only a typed search asks the server for facets, so only it is keyed on them.
  const facetKey = filters.search?.trim() ? includeFacets : null;
  return useQuery({
    retry: filters.search ? false : undefined,
    queryKey: ["assets", filters, sortField, sortDirection, page, visibilityDate, effectivePageSize, facetKey],
    meta: { showsOwnError: true },
    // Opening the Filter Sidebar refetches the same search with facets: keep its cards.
    placeholderData: keepAcrossFacetChange(["assets", filters, sortField, sortDirection, page, visibilityDate, effectivePageSize, facetKey]),
    enabled,
    queryFn: async ({ signal }) => {
      const from = page * effectivePageSize;
      const to = from + effectivePageSize - 1;
      const minDate = visibilityDate ?? DEFAULT_VISIBILITY_DATE;
      const searchTerm = filters.search?.replace(/[(),]/g, " ").trim();
      const searchMode = searchTerm ? await getSearchMode() : "keyword";
      if (searchTerm && searchMode === "hybrid") {
        const ranked = await fetchHybridSearchPage({
          query: searchTerm,
          documentType: "asset",
          limit: effectivePageSize,
          offset: from,
          filters: buildDamSearchFilters(filters),
          includeFacets,
        });
        const { data, error } = await supabase.from("assets").select("*").in(
          "id",
          ranked.ids.length ? ranked.ids : [NO_MATCH_UUID],
        );
        if (error) throw error;
        return {
          assets: sortByConceptThenRank(
            sortByRank((data ?? []) as Asset[], ranked.ids, (asset) => asset.id),
            searchTerm,
            (asset) => [asset.filename, asset.relative_path].filter(Boolean).join(" "),
          ),
          totalCount: ranked.totalCount,
          searchFacets: ranked.facetsIncluded !== false ? parseDamSearchFacets(ranked.facets) : undefined,
          facetsIncluded: ranked.facetsIncluded !== false,
          pageSize: effectivePageSize,
          page,
        };
      }
      const { ids: fullTextAssetIds, fallback: fallbackSearchFilter } = await resolveAssetSearch(filters.search);

      // Relevance path: the ranked, fully-filtered ID list is the pagination
      // backbone (cached), so a page change fetches full rows for exactly its
      // own slice. Ordering and page contents match the previous fetch-all-
      // and-slice behavior because both come from the same ranked list.
      if (filters.search?.trim() && fullTextAssetIds) {
        const rankedIds = await fetchRankedFilteredAssetIds({
          filters,
          minDate,
          searchMode,
          searchTerm,
          fullTextAssetIds,
          fallbackSearchFilter,
        });
        const pageIds = rankedIds.slice(from, to + 1);
        let assets: Asset[] = [];
        if (pageIds.length > 0) {
          const effectiveScope = needsEffectiveScope(filters);
          let pageQuery: any = effectiveScope
            ? supabase.rpc(
                "filter_effective_assets",
                { p_filters: buildEffectiveFilterPayload(filters) as unknown as Json },
              )
            : supabase.from("assets").select("*");
          // pageIds already survived every active filter; the narrow IN keeps
          // the full-row read bounded to this page.
          pageQuery = applyFilters(pageQuery, filters, pageIds, null, effectiveScope);
          pageQuery = applyVisibility(pageQuery, minDate);
          const { data, error } = effectiveScope
            ? await runEffectiveScopeQuery(() => pageQuery.abortSignal(signal), signal)
            : await pageQuery;
          if (error) throw error;
          assets = sortByRank((data ?? []) as Asset[], pageIds, (asset) => asset.id);
        }
        return {
          assets,
          totalCount: rankedIds.length,
          searchFacets: undefined as FacetCounts | undefined,
          facetsIncluded: undefined as boolean | undefined,
          pageSize: effectivePageSize,
          page,
        };
      }

      // Group-owned facts cannot be filtered from the asset's own columns, so
      // those queries start from the governed contract instead of the table.
      const effectiveScope = needsEffectiveScope(filters);
      let query: any = effectiveScope
        ? supabase.rpc(
            "filter_effective_assets",
            { p_filters: buildEffectiveFilterPayload(filters) as unknown as Json },
          )
        : supabase.from("assets").select("*", { count: "exact" });

      query = applyFilters(query, filters, fullTextAssetIds, fallbackSearchFilter, effectiveScope);
      query = applyVisibility(query, minDate);
      const assetSortField =
        sortField === "relevance" ? "modified_at"
        : sortField === "sku" ? "filename"
        : sortField === "asset_count" ? "file_size"
        : sortField;
      query = query.order(assetSortField, { ascending: sortDirection === "asc" });
      query = query.range(from, to);

      // An exact count on a wide RPC materializes every matching asset. Fetch
      // full rows only for the page, and count the identical filtered IDs.
      // Fetch the visible page before the exact total. Starting page, facets,
      // and the effective-scope count together can make the otherwise-fast
      // count contend until the server's eight-second limit. The page remains
      // the useful first unit of work, and the narrow count follows once it has
      // released its database work.
      const pageResult = effectiveScope
        ? await runEffectiveScopeQuery(() => query.abortSignal(signal), signal)
        : await query;
      const { data, error } = pageResult;
      // A failed page (for example a timeout) must not start the exact count:
      // that would add database work, hold the queue, and delay the error.
      if (error) throw error;
      const countResult: { error: unknown; count: number | null } | null = effectiveScope
        ? await runEffectiveScopeQuery(
            () => buildAssetCountQuery(filters, minDate, fullTextAssetIds, fallbackSearchFilter, true).abortSignal(signal),
            signal,
          )
        : null;
      if (countResult?.error) throw countResult.error;
      const count = countResult ? countResult.count : pageResult.count;

      const assets = (data ?? []) as Asset[];
      return {
        assets,
        totalCount: count ?? 0,
        searchFacets: undefined as FacetCounts | undefined,
          facetsIncluded: undefined as boolean | undefined,
        pageSize: effectivePageSize,
        page,
      };
    },
  });
}

export function useAssetCount(filters: AssetFilters, visibilityDate?: string) {
  return useQuery({
    retry: filters.search ? false : undefined,
    queryKey: ["asset-count", filters, visibilityDate],
    queryFn: async ({ signal }) => {
      const searchTerm = filters.search?.replace(/[(),]/g, " ").trim();
      if (searchTerm && await getSearchMode() === "hybrid") {
        const ranked = await fetchHybridSearchPage({
          query: searchTerm,
          documentType: "asset",
          limit: 1,
          filters: buildDamSearchFilters(filters),
        });
        return ranked.totalCount;
      }
      const minDate = visibilityDate ?? DEFAULT_VISIBILITY_DATE;
      const { ids: fullTextAssetIds, fallback: fallbackSearchFilter } = await resolveAssetSearch(filters.search);

      const query = buildAssetCountQuery(filters, minDate, fullTextAssetIds, fallbackSearchFilter);
      const { count, error } = needsEffectiveScope(filters)
        ? await runEffectiveScopeQuery(() => query.abortSignal(signal), signal)
        : await query;
      if (error) throw error;
      return count ?? 0;
    },
  });
}

/**
 * Facet counts. No effective-scope branch is needed here: the governed
 * `get_filter_counts` delegates to `get_effective_filter_counts` server-side
 * whenever an effective tag/licensor/property filter is present, and keeps its
 * covering-index fast path otherwise. Counts therefore stay in parity with the
 * list query by construction.
 */
export function useFilterCounts(filters: AssetFilters, documentType: DamDocumentType = "asset", enabled = true) {
  return useQuery({
    enabled,
    retry: filters.search ? false : undefined,
    queryKey: ["filter-counts", filters, documentType],
    queryFn: async ({ signal }) => {
      const searchTerm = filters.search?.replace(/[(),]/g, " ").trim();
      if (searchTerm && await getSearchMode() === "hybrid") {
        const ranked = await fetchHybridSearchPage({
          query: searchTerm,
          // Facets count member files either way. In the groups view the asset
          // search this used to run outlasts the 30 s browser limit on compound
          // queries, leaving a database job running for nothing.
          documentType,
          limit: 1,
          filters: buildDamSearchFilters(filters),
        });
        return parseDamSearchFacets(ranked.facets);
      }
      const filterPayload: Record<string, unknown> = {};
      if (filters.search) filterPayload.search = filters.search;
      if (filters.fileType.length > 0) filterPayload.fileType = filters.fileType;
      if (filters.contentType.length > 0) filterPayload.contentType = filters.contentType;
      if (filters.productMaterial.length > 0) filterPayload.productMaterial = filters.productMaterial;
      if (filters.status.length > 0) filterPayload.status = filters.status;
      if (filters.workflowStatus.length > 0) filterPayload.workflowStatus = filters.workflowStatus;
      if (filters.isLicensed !== null) filterPayload.isLicensed = filters.isLicensed;
      if (filters.licensorId) filterPayload.licensorId = filters.licensorId;
      if (filters.propertyId) filterPayload.propertyId = filters.propertyId;
      if (filters.assetType.length > 0) filterPayload.assetType = filters.assetType;
      if (filters.artSource.length > 0) filterPayload.artSource = filters.artSource;
      if (filters.tagFilter) filterPayload.tagFilter = filters.tagFilter;
      if (filters.stage.length > 0) filterPayload.stage = filters.stage;
      if (filters.customer) filterPayload.customer = filters.customer;
      if (filters.program) filterPayload.program = filters.program;
      const productCategory = supportedProductCategories(filters.productCategory);
      if (productCategory.length > 0) filterPayload.productCategory = productCategory;
      if (filters.fileStatus.length > 0) filterPayload.fileStatus = filters.fileStatus;

      const facetQuery = supabase.rpc("get_filter_counts", {
        p_filters: filterPayload as unknown as Json,
      });
      const { data, error } = needsEffectiveScope(filters)
        ? await runEffectiveScopeQuery(() => facetQuery.abortSignal(signal), signal)
        : await facetQuery;
      if (error) throw error;
      return (data ?? {}) as unknown as FacetCounts;
    },
    staleTime: 10_000,
  });
}

export interface PathFacet {
  name: string;
  count: number;
}

/**
 * Program facets for the path-attribute filter combo, scoped to the selected
 * customer. The customer is now a canonical core.customer id (from
 * api.dam_customer_list), so scoping is by the style_groups.customer_id FK via
 * get_path_facets(p_customer_id). Customer options come from useDamCustomerFacets,
 * not from this RPC's legacy free-text customers list.
 */
/** Distinct product_material values (rich-PDF facet) for the library Material filter. */
export function useProductMaterials(enabled = true) {
  return useQuery({
    queryKey: ["dam-material-facets"],
    queryFn: async () => {
      // Cast: get_dam_material_facets is added by migration; generated types may lag.
      const { data, error } = await (supabase.rpc as any)("get_dam_material_facets");
      if (error) throw error;
      return ((data ?? []) as Array<{ material: string | null }>)
        .map((r) => r.material)
        .filter((m): m is string => !!m);
    },
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}

export function usePathFacets(customerId?: string | null, enabled = true) {
  return useQuery({
    queryKey: ["path-facets", customerId ?? "all"],
    queryFn: async () => {
      // Cast: get_path_facets is added by migration; generated types may lag the frontend build.
      const { data, error } = await (supabase.rpc as any)("get_path_facets", {
        p_customer_id: customerId ?? undefined,
      });
      if (error) throw error;
      const obj = (data ?? {}) as { programs?: PathFacet[] };
      return {
        programs: obj.programs ?? [],
      };
    },
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}

export function useFilterOptions(licensorId?: string | null, enabled = true) {
  const { call } = useAdminApi();
  const { data, isLoading } = useQuery({
    queryKey: ["filter-options", licensorId ?? "all"],
    queryFn: () => call("get-filter-options", licensorId ? { licensor_id: licensorId } : {}),
    enabled,
    staleTime: 5 * 60 * 1000,
  });

  return {
    licensors: (data?.licensors ?? []) as { id: string; name: string; asset_count: number }[],
    properties: (data?.properties ?? []) as { id: string; name: string; licensor_id: string; asset_count: number }[],
    isLoading,
  };
}
