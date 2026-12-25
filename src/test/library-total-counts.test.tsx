import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const counts = vi.hoisted(() => ({ ungrouped: 0, total: 0 }));

vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    let executed = false;
    let isUngrouped = false;
    let hasNotDeleted = false;
    const builder: unknown = new Proxy({}, {
      get: (_target, key) => {
        if (key === "then") {
          return (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
            if (!executed && table === "assets") {
              executed = true;
              if (isUngrouped) counts.ungrouped += 1;
              else if (hasNotDeleted) counts.total += 1;
            }
            const response = table === "assets"
              ? { data: null, error: null, count: isUngrouped ? 12 : 100 }
              : { data: [], error: null, count: 0 };
            return Promise.resolve(response).then(resolve, reject);
          };
        }
        return (...args: unknown[]) => {
          if (key === "is" && args[0] === "style_group_id" && args[1] === null) isUngrouped = true;
          if (key === "eq" && args[0] === "is_deleted" && args[1] === false) hasNotDeleted = true;
          return builder;
        };
      },
    });
    return builder;
  };
  return { supabase: { from, rpc: () => Promise.resolve({ data: [], error: null }) } };
});

vi.mock("@/hooks/useStyleGroups", async (original) => {
  const actual = await original<typeof import("@/hooks/useStyleGroups")>();
  return {
    ...actual,
    useStyleGroups: () => ({ data: { groups: [], totalCount: 0 } }),
    useStyleGroupCount: () => ({ data: 0 }),
    useStyleGroupAssetCount: () => ({ data: 0 }),
  };
});
vi.mock("@/lib/dam-search", () => ({ searchAccessStatus: () => null, preloadSearchMode: () => {} }));
vi.mock("@/hooks/useAssets", () => ({
  useAssets: () => ({}),
  useFilterOptions: () => ({ licensors: [], properties: [] }),
  useFilterCounts: () => ({}),
  useVisibilityDate: () => ({ data: "2020-01-01" }),
  usePathFacets: () => ({}),
  useProductMaterials: () => ({}),
  isDamAccessDenied: () => false,
  resetLibrarySearchCaches: vi.fn(),
}));
vi.mock("@/hooks/useDamCustomers", () => ({ useDamCustomerFacets: () => ({}) }));
vi.mock("@/hooks/useAgentStatus", () => ({ useAgentStatus: () => ({}) }));
vi.mock("@/hooks/useScanProgress", () => ({ useScanProgress: () => ({}) }));
vi.mock("@/hooks/useScanLifecycle", () => ({ useScanLifecycle: () => ({}) }));
vi.mock("@/hooks/useSelectionManager", () => ({ useSelectionManager: () => ({ selectedIds: new Set(), clearSelection: vi.fn() }) }));
vi.mock("@/hooks/useResizablePanel", () => ({ useResizablePanel: () => ({}) }));
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => false }));
vi.mock("@/hooks/use-window-width", () => ({ useWindowWidth: () => 1440 }));
vi.mock("@/hooks/use-compact-chrome", () => ({ useCompactChrome: () => false }));
vi.mock("@/hooks/useIsAdmin", () => ({ useIsAdmin: () => ({ isAdmin: false }) }));
vi.mock("@/components/library/LibraryTopBar", () => ({
  default: (props: { totalAssets: number; onRefresh: () => void }) => (
    <>
      <button onClick={props.onRefresh}>Refresh</button>
      <span data-testid="total-assets">{props.totalAssets}</span>
    </>
  ),
}));
vi.mock("@/components/library/PaginationBar", () => ({ default: () => null }));
vi.mock("@/components/library/StyleGroupGrid", () => ({ default: () => null }));
vi.mock("@/components/library/StyleGroupListView", () => ({ default: () => null }));
vi.mock("@/components/library/StyleGroupDetailPanel", () => ({ default: () => null }));
vi.mock("@/components/library/AssetGrid", () => ({ default: () => null }));
vi.mock("@/components/library/AssetListView", () => ({ default: () => null }));
vi.mock("@/components/library/AssetDetailPanel", () => ({ default: () => null }));
vi.mock("@/components/library/BulkActionBar", () => ({ default: () => null }));
vi.mock("@/components/library/FilterSidebar", () => ({ default: () => null }));
vi.mock("@/components/library/SearchAccessNotice", () => ({ default: () => null }));

import LibraryPage from "@/pages/Index";

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function refocusAfter(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await vi.advanceTimersByTimeAsync(0);
  });
}

describe("library total counts freshness and refresh (#2203)", () => {
  let client: QueryClient;

  beforeEach(() => {
    vi.useFakeTimers();
    counts.ungrouped = 0;
    counts.total = 0;
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  afterEach(() => {
    client.clear();
    cleanup();
    focusManager.setFocused(undefined);
    vi.useRealTimers();
  });

  it("focus after 31 seconds sends no count", async () => {
    render(
      <QueryClientProvider client={client}>
        <LibraryPage />
      </QueryClientProvider>,
    );
    await flush();
    expect(counts).toEqual({ ungrouped: 1, total: 1 });
    await refocusAfter(31_000);
    expect(counts).toEqual({ ungrouped: 1, total: 1 });
  });

  it("focus after five minutes sends one count each", async () => {
    render(
      <QueryClientProvider client={client}>
        <LibraryPage />
      </QueryClientProvider>,
    );
    await flush();
    expect(counts).toEqual({ ungrouped: 1, total: 1 });
    await refocusAfter(5 * 60 * 1000);
    expect(counts).toEqual({ ungrouped: 2, total: 2 });
  });

  it("Refresh sends both counts", async () => {
    render(
      <QueryClientProvider client={client}>
        <LibraryPage />
      </QueryClientProvider>,
    );
    await flush();
    expect(counts).toEqual({ ungrouped: 1, total: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await flush();
    expect(counts).toEqual({ ungrouped: 2, total: 2 });
  });
});
