import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke, maybeSingle } = vi.hoisted(() => ({ invoke: vi.fn(), maybeSingle: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke }, from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }) },
}));

import { buildDamSearchFilters, keepAcrossFacetChange, sameQueryExceptFacets, fetchHybridSearchIds, fetchHybridSearchPage, fetchSearchIds, getSearchMode, invalidateSearchMode, parseSearchMode, preloadSearchMode, sortByRank } from "@/lib/dam-search";
import { defaultFilters } from "@/types/assets";

describe("DAM hybrid search", () => {
  beforeEach(() => { invoke.mockReset(); maybeSingle.mockReset(); invalidateSearchMode(); });

  it("maps only matching edge results to ranked entity IDs", async () => {
    invoke.mockResolvedValue({
      data: { results: [
        { document_type: "asset", entity_id: "second" },
        { document_type: "style_group", entity_id: "ignored" },
        { document_type: "asset", entity_id: "first" },
      ] },
      error: null,
    });

    await expect(fetchHybridSearchIds("snowman", "asset", 500)).resolves.toEqual(["second", "first"]);
    expect(invoke).toHaveBeenCalledWith("dam-search-ai", {
      signal: expect.any(AbortSignal),
      body: {
        action: "search",
        query: "snowman",
        limit: 500,
        offset: 0,
        filters: {},
        min_rank: 0,
        document_types: ["asset"],
      },
    });
  });

  it("passes ranked pagination and returns count, continuation, and facets", async () => {
    invoke.mockResolvedValue({
      data: {
        results: [{ document_type: "style_group", entity_id: "group-2" }],
        total_count: 23,
        has_more: true,
        facets: { fileType: { psd: 12 } },
      },
      error: null,
    });

    await expect(fetchHybridSearchPage({
      query: "snowman",
      documentType: "style_group",
      limit: 10,
      offset: 10,
      filters: { customerId: "customer-id" },
      minRank: 0.1,
    })).resolves.toEqual({
      ids: ["group-2"],
      totalCount: 23,
      hasMore: true,
      facets: { fileType: { psd: 12 } },
      totalGroupFiles: null,
      facetsIncluded: true,
    });
    expect(invoke).toHaveBeenCalledWith("dam-search-ai", {
      signal: expect.any(AbortSignal),
      body: {
        action: "search",
        query: "snowman",
        limit: 10,
        offset: 10,
        filters: { customerId: "customer-id" },
        min_rank: 0.1,
        document_types: ["style_group"],
      },
    });
  });

  it("preserves relevance order independently of database row order", () => {
    const rows = [{ id: "third" }, { id: "first" }, { id: "second" }];
    expect(sortByRank(rows, ["second", "third", "first"], (row) => row.id))
      .toEqual([{ id: "second" }, { id: "third" }, { id: "first" }]);
  });

  it("maps every active library filter to the ranked contract", () => {
    expect(buildDamSearchFilters({
      ...defaultFilters,
      contentType: ["product_photo"],
      productMaterial: ["wood"],
      fileStatus: ["has_preview"],
      productCategory: ["Wall"],
      customer: "customer-id",
    })).toMatchObject({
      contentType: ["product_photo"],
      productMaterial: ["wood"],
      fileStatus: ["has_preview"],
      productCategory: ["Wall"],
      customerId: "customer-id",
    });
  });

  it("keeps keyword mode as the default for absent or invalid config", () => {
    expect(parseSearchMode(undefined)).toBe("keyword");
    expect(parseSearchMode("anything-else")).toBe("keyword");
    expect(parseSearchMode("hybrid")).toBe("hybrid");
  });

  it("invalidates the cached mode so activation and rollback are visible", async () => {
    invoke.mockResolvedValueOnce({ data: { modes: { dam: "hybrid" } }, error: null });
    await expect(getSearchMode()).resolves.toBe("hybrid");
    invoke.mockResolvedValueOnce({ data: { modes: { dam: "keyword" } }, error: null });
    invalidateSearchMode();
    await expect(getSearchMode()).resolves.toBe("keyword");
  });

  it("keeps keyword mode on the existing keyword callback", async () => {
    const keywordSearch = vi.fn().mockResolvedValue(["keyword-first", "keyword-second"]);
    await expect(fetchSearchIds("keyword", "snowman", "asset", 500, keywordSearch))
      .resolves.toEqual(["keyword-first", "keyword-second"]);
    expect(keywordSearch).toHaveBeenCalledOnce();
    expect(invoke).not.toHaveBeenCalled();
  });

  it.each([401, 403])("auth_denial_never_keyword_fallback (%s)", async (status) => {
    const denied = { context: new Response(null, { status }) };
    invoke.mockResolvedValue({ data: null, error: denied });
    const keyword = vi.fn();
    await expect(fetchSearchIds("hybrid", "snowman", "asset", 50, keyword)).rejects.toBe(denied);
    expect(keyword).not.toHaveBeenCalled();
    await expect(getSearchMode()).rejects.toBe(denied);
  });

  it("preserves provider outage instead of returning a different search", async () => {
    invoke.mockResolvedValue({ data: null, error: { context: new Response(null, { status: 503 }) } });
    const keyword = vi.fn().mockResolvedValue(["keyword"]);
    await expect(fetchSearchIds("hybrid", "snowman", "asset", 50, keyword)).rejects.toMatchObject({ context: expect.any(Response) });
    expect(keyword).not.toHaveBeenCalled();
    await expect(getSearchMode()).rejects.toMatchObject({ context: expect.any(Response) });
  });

  it("lets explicit retry recover immediately after a cold mode-probe failure", async () => {
    const unavailable = { context: new Response(null, { status: 503 }) };
    invoke.mockResolvedValueOnce({ data: null, error: unavailable });
    await expect(getSearchMode()).rejects.toBe(unavailable);
    invalidateSearchMode();
    invoke.mockResolvedValueOnce({ data: { modes: { dam: "hybrid" } }, error: null });
    await expect(getSearchMode()).resolves.toBe("hybrid");
  });

  it("preloadSearchMode starts one probe that a later getSearchMode reuses within the TTL", async () => {
    invoke.mockResolvedValueOnce({ data: { modes: { dam: "hybrid" } }, error: null });
    preloadSearchMode();
    expect(invoke).toHaveBeenCalledOnce();
    expect(invoke).toHaveBeenCalledWith("dam-search-ai", expect.objectContaining({ body: { action: "search-modes" } }));
    await expect(getSearchMode()).resolves.toBe("hybrid");
    expect(invoke).toHaveBeenCalledOnce();
  });

  it("evicts a rejected cold probe so the next getSearchMode probes again", async () => {
    invoke.mockResolvedValueOnce({ data: null, error: { context: new Response(null, { status: 503 }) } });
    preloadSearchMode();
    await new Promise((resolve) => setTimeout(resolve, 0));
    invoke.mockResolvedValueOnce({ data: { modes: { dam: "hybrid" } }, error: null });
    await expect(getSearchMode()).resolves.toBe("hybrid");
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it.each([401, 403])("a %s on a warm mode probe throws and never returns the last known good mode", async (status) => {
    vi.useFakeTimers();
    try {
      invoke.mockResolvedValueOnce({ data: { modes: { dam: "hybrid" } }, error: null });
      await expect(getSearchMode()).resolves.toBe("hybrid");
      vi.advanceTimersByTime(30_001);
      const denied = { context: new Response(null, { status }) };
      invoke.mockResolvedValueOnce({ data: null, error: denied });
      await expect(getSearchMode()).rejects.toBe(denied);
      expect(invoke).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it("cancels a stalled semantic request after 30 seconds, retries once, then reports failure", async () => {
    vi.useFakeTimers();
    try {
      invoke.mockImplementation((_name, options) => new Promise((_resolve, reject) => {
        options.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      }));
      const keyword = vi.fn().mockResolvedValue(["retained-keyword"]);
      const pending = expect(fetchSearchIds("hybrid", "snowman", "asset", 50, keyword)).rejects.toMatchObject({ name: "AbortError" });
      await vi.advanceTimersByTimeAsync(29_999);
      expect(keyword).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      // First attempt aborted; the immediate retry also stalls for 30 seconds.
      await vi.advanceTimersByTimeAsync(30_000);
      await pending;
      expect(keyword).not.toHaveBeenCalled();
      expect(invoke).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it("recovers when only the first hybrid attempt stalls", async () => {
    vi.useFakeTimers();
    try {
      let calls = 0;
      invoke.mockImplementation((_name: unknown, options: { signal: AbortSignal }) => {
        calls += 1;
        if (calls === 1) {
          return new Promise((_resolve, reject) => {
            options.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
          });
        }
        return Promise.resolve({ data: { results: [{ document_type: "asset", entity_id: "second-try" }], total_count: 1 }, error: null });
      });
      const keyword = vi.fn().mockResolvedValue(["keyword"]);
      const pending = fetchSearchIds("hybrid", "snowman", "asset", 50, keyword);
      await vi.advanceTimersByTimeAsync(30_001);
      await expect(pending).resolves.toEqual(["second-try"]);
      expect(keyword).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it("uses the capability cache until its 30-second expiry", async () => {
    vi.useFakeTimers();
    try {
      invoke.mockResolvedValueOnce({ data: { modes: { dam: "hybrid" } }, error: null });
      await expect(getSearchMode()).resolves.toBe("hybrid");
      await expect(getSearchMode()).resolves.toBe("hybrid");
      expect(invoke).toHaveBeenCalledOnce();
      vi.advanceTimersByTime(30_001);
      invoke.mockResolvedValueOnce({ data: { modes: { dam: "keyword" } }, error: null });
      await expect(getSearchMode()).resolves.toBe("keyword");
      expect(invoke).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it("deterministic_multi_page_offset_stable", async () => {
    // Page 0 and page 1 must use the same query and complementary offsets.
    invoke.mockResolvedValueOnce({
      data: {
        results: [
          { document_type: "asset", entity_id: "a1" },
          { document_type: "asset", entity_id: "a2" },
        ],
        total_count: 5,
        has_more: true,
        facets: { fileType: { psd: 3 } },
      },
      error: null,
    });
    invoke.mockResolvedValueOnce({
      data: {
        results: [
          { document_type: "asset", entity_id: "a3" },
          { document_type: "asset", entity_id: "a4" },
        ],
        total_count: 5,
        has_more: true,
        facets: { fileType: { psd: 3 } },
      },
      error: null,
    });
    const p0 = await fetchHybridSearchPage({ query: "snowman", documentType: "asset", limit: 2, offset: 0 });
    const p1 = await fetchHybridSearchPage({ query: "snowman", documentType: "asset", limit: 2, offset: 2 });
    expect(p0.ids).toEqual(["a1", "a2"]);
    expect(p1.ids).toEqual(["a3", "a4"]);
    expect(p0.totalCount).toBe(5);
    expect(p1.totalCount).toBe(5);
    expect(p0.facets).toEqual(p1.facets);
    expect(invoke).toHaveBeenNthCalledWith(1, "dam-search-ai", expect.objectContaining({
      body: expect.objectContaining({ query: "snowman", offset: 0, limit: 2 }),
    }));
    expect(invoke).toHaveBeenNthCalledWith(2, "dam-search-ai", expect.objectContaining({
      body: expect.objectContaining({ query: "snowman", offset: 2, limit: 2 }),
    }));
  });

  it("out_of_range_page_keeps_summary_and_drops_null_hits", async () => {
    invoke.mockResolvedValueOnce({
      data: {
        results: [{ document_type: null, entity_id: null, rank: null }],
        total_count: 40,
        has_more: false,
        facets: { fileType: { ai: 40 } },
      },
      error: null,
    });
    const page = await fetchHybridSearchPage({ query: "blue", documentType: "asset", limit: 10, offset: 10_000 });
    expect(page.ids).toEqual([]);
    expect(page.totalCount).toBe(40);
    expect(page.hasMore).toBe(false);
    expect(page.facets).toEqual({ fileType: { ai: 40 } });
  });

  it("full_counts_and_facets_come_from_the_same_filtered_set", async () => {
    invoke.mockResolvedValueOnce({
      data: {
        results: [{ document_type: "asset", entity_id: "x" }],
        total_count: 1386,
        has_more: true,
        facets: {
          fileType: { psd: 900, ai: 486 },
          status: { approved: 1386 },
          isLicensed: { true: 1386, false: 0 },
        },
      },
      error: null,
    });
    const page = await fetchHybridSearchPage({
      query: "glitter",
      documentType: "asset",
      limit: 10,
      filters: { fileType: ["psd"] },
    });
    expect(page.totalCount).toBe(1386);
    expect(page.facets).toMatchObject({ fileType: { psd: 900, ai: 486 } });
    expect(invoke).toHaveBeenCalledWith("dam-search-ai", expect.objectContaining({
      body: expect.objectContaining({ filters: { fileType: ["psd"] } }),
    }));
  });

  it("forwards include_facets:false and reports omitted facets with the exact group file total", async () => {
    invoke.mockResolvedValue({
      data: { results: [], total_count: 4, has_more: false, facets: {}, facets_included: false, total_group_files: 37 },
      error: null,
    });
    const page = await fetchHybridSearchPage({ query: "elf", documentType: "style_group", limit: 10, includeFacets: false });
    expect(page).toMatchObject({ facetsIncluded: false, facets: {}, totalGroupFiles: 37 });
    expect(invoke.mock.calls[0][1].body.include_facets).toBe(false);
  });

  it("treats a facet-flag-only key change as the same query regardless of filter key order", () => {
    const a = ["style-groups", { search: "elf", fileType: undefined, tags: ["x"] }, 0, false];
    const b = ["style-groups", { tags: ["x"], search: "elf" }, 0, true];
    expect(sameQueryExceptFacets(a, b)).toBe(true);
    expect(sameQueryExceptFacets(a, ["style-groups", { search: "elk" }, 0, true])).toBe(false);
    expect(sameQueryExceptFacets(a, a)).toBe(false);
    expect(keepAcrossFacetChange(b)("prev", { queryKey: a })).toBe("prev");
    expect(keepAcrossFacetChange(b)("prev", { queryKey: ["other"] })).toBeUndefined();
  });
});
