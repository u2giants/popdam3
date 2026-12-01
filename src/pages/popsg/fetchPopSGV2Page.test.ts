import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabase } from "@/integrations/supabase/client";

const rpcCalls: Array<Record<string, unknown>> = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: {
      invoke: vi.fn(async () => ({
        data: { mode: "hybrid", embedding: Array(768).fill(0.1), fallback: "paw patrol", fallback_kind: "narrowed_name" },
        error: null,
      })),
    },
    rpc: vi.fn((_name: string, args: Record<string, unknown>) => {
      rpcCalls.push(args);
      // The typed words match nothing; the fallback name matches 250 files.
      const total = args.p_query === "paw patrol" ? 250 : 0;
      const exactWithExpansion = args.p_query === "exact char"
        ? ["exact", ...(args.p_fallback_query === "broad property" ? ["expanded"] : [])]
        : null;
      const offset = Number(args.p_offset ?? 0);
      const limit = Number(args.p_limit ?? 0);
      const count = Math.max(0, Math.min(limit, total - offset));
      const data = {
        result_mode: String(args.p_result_mode ?? "files"),
        total: exactWithExpansion?.length ?? total,
        results: (exactWithExpansion ?? Array.from({ length: count }, (_, i) => `f${offset + i}`))
          .map((id) => ({ style_guide_file_id: id, filename: `${id}.pdf`, relative_path: `a/${id}.pdf`, directory_path: "a" })),
      };
      return { abortSignal: () => Promise.resolve({ data, error: null }) };
    }),
  },
}));
vi.mock("@/lib/dam-search", () => ({ expandFallbackTerms: async (q: string) => [q.toLowerCase()] }));

if (!("timeout" in AbortSignal)) Object.assign(AbortSignal, { timeout: () => new AbortController().signal });
import { fetchPopSGV2Page } from "./PopSGLibraryPage";

const filters = { licensor: "all", property: "all", nameSearch: "chase paw patrol", fileTypes: [], thumbStatus: "all" } as never;

describe("fetchPopSGV2Page empty-result retry (#883)", () => {
  beforeEach(() => { rpcCalls.length = 0; });

  it("keeps the fallback on later pages so total and rows stay consistent", async () => {
    const page0 = await fetchPopSGV2Page("files", filters, "modified_at", "desc", 0, 100 as never);
    const page1 = await fetchPopSGV2Page("files", filters, "modified_at", "desc", 1, 100 as never);
    const page2 = await fetchPopSGV2Page("files", filters, "modified_at", "desc", 2, 100 as never);
    expect([page0.total, page1.total, page2.total]).toEqual([250, 250, 250]);
    expect([page0.rows.length, page1.rows.length, page2.rows.length]).toEqual([100, 100, 50]);
  });

  it("retries once per page after an empty search and never probes", async () => {
    await fetchPopSGV2Page("files", filters, "modified_at", "desc", 1, 100 as never);
    // Typed words empty → one fallback search; never a limit-1 probe.
    expect(rpcCalls).toHaveLength(2);
    expect(rpcCalls.every((a) => a.p_limit !== 1)).toBe(true);
    expect(rpcCalls.map((a) => a.p_offset)).toEqual([100, 100]);
  });

  it("sends semantic expansion as p_fallback_query instead of mixing it into p_query (#1430)", async () => {
    vi.mocked(supabase.functions.invoke).mockResolvedValueOnce({
      data: { mode: "hybrid", skipped: "names_only", expansion: "Broad Property", fallback: null, fallback_kind: null },
      error: null,
    } as never);
    const exactFilters = { licensor: "all", property: "all", nameSearch: "exact char", fileTypes: [], thumbStatus: "all" } as never;
    const page = await fetchPopSGV2Page("files", exactFilters, "modified_at", "desc", 0, 50 as never);
    expect(page.total).toBe(2);
    expect(page.rows.map((row) => row.id)).toEqual(["exact", "expanded"]);
    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0].p_query).toBe("exact char");
    expect(rpcCalls[0].p_fallback_query).toBe("broad property");
  });

  it("uses the known name ahead of semantic expansion, including on an empty-result retry", async () => {
    vi.mocked(supabase.functions.invoke).mockResolvedValueOnce({
      data: { mode: "hybrid", skipped: "names_only", fallback: "paw patrol", fallback_kind: "name", expansion: "Broad Property" },
      error: null,
    } as never);
    const page = await fetchPopSGV2Page("files", filters, "modified_at", "desc", 0, 50 as never);
    expect(page.total).toBe(250);
    expect(rpcCalls.map(({ p_query, p_fallback_query }) => [p_query, p_fallback_query])).toEqual([
      ["chase paw patrol", "paw patrol"],
      ["paw patrol", undefined],
    ]);
  });
});
