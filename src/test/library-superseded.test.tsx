import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "@/lib/query-client";
import type { Asset } from "@/types/assets";

const { state, rpc } = vi.hoisted(() => ({ state: { assets: [] as unknown[], linked: null as unknown }, rpc: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is"]) chain[m] = () => chain;
  chain.maybeSingle = async () => ({ data: state.linked, error: null });
  return { supabase: { from: () => chain, rpc } };
});
vi.mock("@/lib/dam-search", () => ({ searchAccessStatus: () => null, preloadSearchMode: () => {} }));
vi.mock("@/hooks/useStyleGroups", () => ({
  useStyleGroups: () => ({}), useStyleGroupCount: () => ({}), useUngroupedCount: () => ({}),
  useTotalAssetCount: () => ({}), useStyleGroupAssetCount: () => ({}),
}));
vi.mock("@/hooks/useAssets", () => ({
  useAssets: () => ({ data: { assets: state.assets, totalCount: state.assets.length } }),
  useFilterOptions: () => ({ licensors: [], properties: [] }),
  useFilterCounts: () => ({}), useVisibilityDate: () => ({}), usePathFacets: () => ({}),
  useProductMaterials: () => ({}), isDamAccessDenied: () => false, resetLibrarySearchCaches: () => {},
}));
vi.mock("@/hooks/useDamCustomers", () => ({ useDamCustomerFacets: () => ({}) }));
vi.mock("@/hooks/useAgentStatus", () => ({ useAgentStatus: () => ({}) }));
vi.mock("@/hooks/useScanProgress", () => ({ useScanProgress: () => ({}) }));
vi.mock("@/hooks/useScanLifecycle", () => ({ useScanLifecycle: () => ({}) }));
vi.mock("@/hooks/useIsAdmin", () => ({ useIsAdmin: () => ({ isAdmin: false }) }));
vi.mock("@/components/library/LibraryTopBar", () => ({
  default: (props: { onRefresh: () => void; onLibraryModeChange: (m: string) => void; onViewModeChange: (m: string) => void }) => (
    <>
      <button onClick={() => { props.onLibraryModeChange("assets"); props.onViewModeChange("list"); }}>All files list</button>
      <button onClick={props.onRefresh}>Refresh</button>
    </>
  ),
}));
vi.mock("@/components/library/AssetListView", () => ({
  default: (props: { assets: Asset[]; selectedIds: Set<string>; supersededLabels: ReadonlyMap<string, { superseded: boolean }>; onSelect: (id: string, e: React.MouseEvent) => void }) => (
    <ul>
      {props.assets.map((a) => (
        <li key={a.id} data-testid={a.id} aria-current={props.selectedIds.has(a.id)} onClick={(e) => props.onSelect(a.id, e)}>
          {props.supersededLabels.get(a.id)?.superseded ? "Superseded" : "Plain"}
        </li>
      ))}
    </ul>
  ),
}));
vi.mock("@/components/library/AssetDetailPanel", () => ({
  default: (props: { asset: Asset; onOpenAsset: (id: string) => void }) => (
    <><span data-testid="panel">{props.asset.id}</span><button onClick={() => props.onOpenAsset("new")}>Newer version</button></>
  ),
}));
vi.mock("@/components/library/PaginationBar", () => ({ default: () => null }));
vi.mock("@/components/library/StyleGroupGrid", () => ({ default: () => null }));
vi.mock("@/components/library/StyleGroupListView", () => ({ default: () => null }));
vi.mock("@/components/library/StyleGroupDetailPanel", () => ({ default: () => null }));
vi.mock("@/components/library/AssetGrid", () => ({ default: () => null }));
vi.mock("@/components/library/BulkActionBar", () => ({ default: () => null }));
vi.mock("@/components/library/FilterSidebar", () => ({ default: () => null }));
vi.mock("@/components/library/SearchAccessNotice", () => ({ default: () => null }));

import LibraryPage from "@/pages/Index";

const older = { id: "old" };
const newer = { id: "new" };
let superseded = true;

function openFileList() {
  render(<QueryClientProvider client={createQueryClient()}><LibraryPage /></QueryClientProvider>);
  fireEvent.click(screen.getByText("All files list"));
}
const highlighted = () => screen.getAllByRole("listitem").filter((row) => row.getAttribute("aria-current") === "true").map((row) => row.dataset.testid);

describe("Superseded files in the Library's file list (#2777)", () => {
  beforeEach(() => {
    superseded = true;
    Object.assign(state, { assets: [older, newer], linked: null });
    rpc.mockReset();
    rpc.mockImplementation(async () => ({
      data: [{ asset_id: "old", superseded, reason: "name", newer_asset_id: "new", corrected: !superseded }], error: null,
    }));
  });
  afterEach(cleanup);

  it.each([
    ["moves the highlight to the newer file", [older, newer], ["new"]],
    ["clears the highlight when the newer file is not on the page", [older], []],
  ])("%s after its link is used", async (_case, assets, expected) => {
    Object.assign(state, { assets, linked: newer });
    openFileList();
    fireEvent.click(screen.getByTestId("old"));
    expect(highlighted()).toEqual(["old"]);
    fireEvent.click(screen.getByText("Newer version"));
    await waitFor(() => expect(screen.getByTestId("panel")).toHaveTextContent("new"));
    expect(highlighted()).toEqual(expected);
  });

  it("reloads the labels on Refresh", async () => {
    openFileList();
    await waitFor(() => expect(screen.getByTestId("old")).toHaveTextContent("Superseded"));
    superseded = false;
    fireEvent.click(screen.getByText("Refresh"));
    await waitFor(() => expect(screen.getByTestId("old")).toHaveTextContent("Plain"));
  });
});
