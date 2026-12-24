import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ mode: vi.fn(), searchIds: vi.fn(), expand: vi.fn(), from: vi.fn(), rpc: vi.fn() }));
vi.mock("@tanstack/react-query", () => ({ useQuery: (options: unknown) => options }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from, rpc: mocks.rpc } }));
vi.mock("@/lib/dam-search", async (original) => ({
  ...await original<typeof import("@/lib/dam-search")>(),
  getSearchMode: mocks.mode,
  fetchSearchIds: mocks.searchIds,
  expandFallbackTerms: mocks.expand,
}));
import { useStyleGroupAssetCount } from "@/hooks/useStyleGroups";
import { clearFullTextSearchIdCaches } from "@/lib/full-text-search";
import { defaultFilters, type AssetFilters } from "@/types/assets";

const useCount = (filters: Partial<AssetFilters>, date?: string) =>
  useStyleGroupAssetCount({ ...defaultFilters, ...filters }, date) as unknown as { queryFn: () => Promise<number> };

describe("useStyleGroupAssetCount (#470)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearFullTextSearchIdCaches();
    mocks.mode.mockResolvedValue("keyword");
    mocks.rpc.mockResolvedValue({ data: 37743, error: null });
  });

  it("reads the total in one call, however many groups match", async () => {
    await expect(useCount({ licensorId: "lic-1" }, "2024-01-01").queryFn()).resolves.toBe(37743);
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("get_dam_style_group_asset_count", {
      p_filters: expect.objectContaining({ licensorId: "lic-1" }),
      p_min_date: "2024-01-01",
      p_search_ids: undefined,
      p_fallback_terms: undefined,
    });
  });

  it("sends only the categories the library accepts, trimmed", async () => {
    await useCount({ productCategory: [" Wall ", "Storage", "Wall", "Other"] }).queryFn();
    expect(mocks.rpc.mock.calls[0][1].p_filters.productCategory).toEqual(["Wall", "Storage"]);
  });

  it("limits to the search matches, and keeps an empty match list empty", async () => {
    mocks.searchIds.mockResolvedValueOnce(["g1"]);
    await useCount({ search: "mug" }).queryFn();
    expect(mocks.rpc.mock.calls[0][1]).toMatchObject({ p_search_ids: ["g1"], p_fallback_terms: undefined });
    mocks.searchIds.mockResolvedValueOnce([]);
    await useCount({ search: "zzz" }).queryFn();
    expect(mocks.rpc.mock.calls[1][1]).toMatchObject({ p_search_ids: [] });
  });

  it("matches on the expanded terms when the search function failed", async () => {
    mocks.searchIds.mockResolvedValueOnce(undefined);
    mocks.expand.mockResolvedValue(["spiderman", "spider man"]);
    await useCount({ search: "spiderman" }).queryFn();
    expect(mocks.rpc.mock.calls[0][1]).toMatchObject({ p_search_ids: undefined, p_fallback_terms: ["spiderman", "spider man"] });
  });

  it("surfaces an error instead of a zero", async () => {
    const error = { message: "DAM access is required" };
    mocks.rpc.mockResolvedValueOnce({ data: null, error });
    await expect(useCount({}).queryFn()).rejects.toBe(error);
  });
});
