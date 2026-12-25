import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSearchMode } from "@/lib/dam-search";
import { createFullTextSearchHelpers, FULL_TEXT_SEARCH_LIMIT } from "@/lib/full-text-search";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/lib/dam-search", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/dam-search")>();
  return {
    ...actual,
    getSearchMode: vi.fn(async () => "keyword" as const),
    expandFallbackTerms: vi.fn(async (term: string) => [term]),
    fetchSearchIds: vi.fn(async (_mode, _query, _type, _limit, fetchKeywordIds) => fetchKeywordIds()),
  };
});

const spec = {
  documentType: "asset" as const,
  rpcName: "search_assets_full_text" as const,
  idField: "asset_id",
  fallbackColumns: ["filename", "description"],
};

describe("shared full-text search helpers", () => {
  beforeEach(() => { rpc.mockReset(); });

  it("returns ids when the RPC succeeds", async () => {
    rpc.mockResolvedValueOnce({ data: [{ asset_id: "a" }, { asset_id: "b" }], error: null });
    await expect(createFullTextSearchHelpers(spec).resolveSearch("hero")).resolves.toEqual({ ids: ["a", "b"], fallback: null });
    expect(rpc).toHaveBeenCalledOnce();
  });

  it("retries once then returns undefined on PGRST202", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    const helper = createFullTextSearchHelpers(spec);
    await expect(helper.fetchFullTextIds("hero")).resolves.toBeUndefined();
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("does not fall back on an access error", async () => {
    const error = { status: 403, message: "permission denied" };
    rpc.mockResolvedValueOnce({ data: null, error });
    await expect(createFullTextSearchHelpers(spec).fetchFullTextIds("hero")).rejects.toBe(error);
    expect(rpc).toHaveBeenCalledOnce();
  });

  it("returns an ILIKE fallback from resolveSearch after an RPC failure", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    await expect(createFullTextSearchHelpers(spec).resolveSearch("hero")).resolves.toEqual({
      ids: undefined,
      fallback: "filename.ilike.%hero%,description.ilike.%hero%",
    });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("caches ids per mode, term and limit", async () => {
    rpc.mockResolvedValueOnce({ data: [{ asset_id: "a" }], error: null });
    const helper = createFullTextSearchHelpers(spec);
    await expect(helper.fetchFullTextIds("hero")).resolves.toEqual(["a"]);
    await expect(helper.fetchFullTextIds("hero")).resolves.toEqual(["a"]);
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith(spec.rpcName, { p_query: "hero", p_limit: FULL_TEXT_SEARCH_LIMIT });
    rpc.mockResolvedValue({ data: [{ asset_id: "b" }], error: null });
    await expect(helper.fetchFullTextIds("castle")).resolves.toEqual(["b"]);
    vi.mocked(getSearchMode).mockResolvedValueOnce("hybrid");
    await expect(helper.fetchFullTextIds("hero")).resolves.toEqual(["b"]);
    expect(rpc).toHaveBeenCalledTimes(3);
  });

  it("two helper instances do not share a cache", async () => {
    rpc.mockResolvedValue({ data: [{ asset_id: "a" }], error: null });
    await createFullTextSearchHelpers(spec).fetchFullTextIds("hero");
    await createFullTextSearchHelpers(spec).fetchFullTextIds("hero");
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("expires cached ids after 30 seconds", async () => {
    vi.useFakeTimers();
    try {
      rpc.mockResolvedValue({ data: [{ asset_id: "a" }], error: null });
      const helper = createFullTextSearchHelpers(spec);
      await helper.fetchFullTextIds("hero");
      vi.advanceTimersByTime(30_001);
      await helper.fetchFullTextIds("hero");
      expect(rpc).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
