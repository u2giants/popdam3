import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AssetDetailPanel from "@/components/library/AssetDetailPanel";
import AssetListView from "@/components/library/AssetListView";
import { FilesTab } from "@/components/library/style-group-detail/FilesTab";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useSupersededLabels, type SupersededLabels } from "@/hooks/useSupersededLabels";
import { createQueryClient } from "@/lib/query-client";
import type { Asset } from "@/types/assets";

type Row = { asset_id: string; superseded: boolean; reason: string | null; newer_asset_id: string | null; corrected: boolean };

const { state, rpc } = vi.hoisted(() => {
  const state = { admin: false, on: true as unknown, rows: [] as unknown[], error: null as { message: string } | null, refused: null as { message: string } | null, newer: null as Asset | null };
  return { state, rpc: vi.fn() };
});

vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    // Only a one-row read gets a row; the panel's other reads are lists and get none.
    let single = false;
    let matches = true;
    const row = () => (table === "admin_config" ? { value: state.on } : table === "assets" && matches ? state.newer : null);
    const chain: Record<string, unknown> = {};
    chain.is = (column: string, value: unknown) => {
      if (column === "file_missing_at" && value === null) matches = state.newer?.file_missing_at == null;
      return chain;
    };
    for (const m of ["select", "eq", "order", "limit", "in"]) chain[m] = () => chain;
    chain.maybeSingle = () => { single = true; return chain; };
    chain.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: single ? row() : null, error: null }).then(res);
    return chain;
  };
  return { supabase: { from, schema: () => ({ from }), rpc, functions: { invoke: vi.fn() } } };
});
vi.mock("@/hooks/useIsAdmin", () => ({ useIsAdmin: () => ({ isAdmin: state.admin }) }));
vi.mock("@/components/library/CheckoutBar", () => ({ default: () => null }));
vi.mock("@/components/library/OlderCopiesSection", () => ({ default: () => null }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));

const file = {
  id: "a1",
  filename: "Front.ai",
  relative_path: "folder/Front.ai",
  file_type: "ai",
  file_size: 1024,
  modified_at: "2026-10-26T00:00:00Z",
  created_at: "2026-10-26T00:00:00Z",
  workflow_status: "discontinued",
} satisfies Partial<Asset>;
const asset = file as Asset;
const newer = { ...file, id: "n1", filename: "Front v2.ai", relative_path: "folder/Front v2.ai" } as Asset;
const byName: Row = { asset_id: "a1", superseded: true, reason: "name", newer_asset_id: "n1", corrected: false };
const labels: SupersededLabels = new Map([
  ["a1", { superseded: true, reason: "name", newerAssetId: "n1", corrected: false }],
]);

let client = createQueryClient();
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
function renderPanel(over: Partial<Asset> = {}) {
  const onOpenAsset = vi.fn();
  render(<AssetDetailPanel asset={{ ...asset, ...over } as Asset} onClose={() => {}} onOpenAsset={onOpenAsset} />, { wrapper });
  return onOpenAsset;
}

beforeEach(() => {
  client = createQueryClient();
  Object.assign(state, { admin: false, on: true, rows: [byName], error: null, refused: null, newer });
  rpc.mockReset();
  rpc.mockImplementation(async (name: string) =>
    name === "get_superseded_labels" ? { data: state.error ? null : state.rows, error: state.error }
      : { data: null, error: name === "set_superseded_correction" ? state.refused : null });
  vi.mocked(toast.error).mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const corrections = () => rpc.mock.calls.filter(([name]) => name === "set_superseded_correction").map(([, args]) => args);

describe("Superseded label (#2748)", () => {
  it("shows beside Discontinued in the Library list", () => {
    render(<AssetListView assets={[asset, newer]} selectedIds={new Set()} onSelect={() => {}} isLoading={false} supersededLabels={labels} />);
    expect(screen.getAllByText("Discontinued")).toHaveLength(2);
    expect(screen.getAllByText("Superseded")).toHaveLength(1);
  });

  it("shows beside Discontinued in a Style Group's file list", () => {
    render(
      <TooltipProvider>
        <FilesTab
          filesGrid={false}
          supersededLabels={labels}
          assetsLoading={false}
          orderedAssets={[asset, newer]}
          localPrimaryId={null}
          thumbStrip={[]}
          detailAsset={asset}
          nasConfig={undefined}
          setSelectedAssetId={vi.fn()}
          setCarouselIndex={vi.fn()}
          setCover={{ mutate: vi.fn(), isPending: false } as never}
          handleAssetCheckout={vi.fn()}
          handleOpenAssetFolder={vi.fn()}
          handleCopyPath={vi.fn()}
        />
      </TooltipProvider>,
    );
    expect(screen.getAllByText("Discontinued")).toHaveLength(2);
    expect(screen.getAllByText("Superseded")).toHaveLength(1);
  });

  it("shows beside Discontinued in the file panel, with a link that opens the newer file", async () => {
    const onOpenAsset = renderPanel();
    expect(await screen.findByText("Superseded")).toBeInTheDocument();
    expect(screen.getByText("Discontinued")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Front v2.ai" }));
    expect(onOpenAsset).toHaveBeenCalledWith("n1");
    expect(screen.getByText(/A newer version exists/)).toBeInTheDocument();
  });

  it("keeps the folder reason without a link when the newer file is missing from the NAS", async () => {
    state.rows = [{ ...byName, reason: "folder" }];
    state.newer = { ...newer, file_missing_at: "2026-12-29T00:00:00Z" };
    renderPanel();
    expect(await screen.findByText("This file is in an OLD folder")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Front v2.ai" })).not.toBeInTheDocument();
  });

  it.each([
    ["the newer file is gone", { newer_asset_id: "n1" }, "A newer version exists"],
    ["the file is in an OLD folder", { reason: "folder", newer_asset_id: null }, "This file is in an OLD folder"],
    ["a person marked it", { reason: null, newer_asset_id: null, corrected: true }, "Marked by a person"],
  ])("gives the reason without a link when %s", async (_case, over, text) => {
    state.rows = [{ ...byName, ...over }];
    state.newer = null;
    renderPanel();
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Front v2.ai" })).not.toBeInTheDocument();
  });

  it("gives an ordinary user no correction button", async () => {
    renderPanel();
    expect(await screen.findByText("Superseded")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /superseded|undo/i })).not.toBeInTheDocument();
  });

  it.each([
    ["Not superseded", [byName], false],
    ["Mark as superseded", [], true],
    ["Undo correction", [{ ...byName, superseded: false, corrected: true }], null],
  ])("lets an administrator use '%s' and reads the labels again", async (name, rows, sent) => {
    Object.assign(state, { admin: true, rows });
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name }));
    await waitFor(() => expect(corrections()).toEqual([{ p_asset_id: "a1", p_superseded: sent }]));
    await waitFor(() => expect(rpc.mock.calls.filter(([n]) => n === "get_superseded_labels")).toHaveLength(2));
  });

  it("tells the administrator when a correction is refused", async () => {
    state.admin = true;
    renderPanel();
    const button = await screen.findByRole("button", { name: "Not superseded" });
    state.refused = { message: "refused" };
    fireEvent.click(button);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The correction was not saved", { description: "refused" }));
  });

  it.each([
    ["on a picture", true, "jpg"],
    ["while the label is switched off", false, "ai"],
  ])("offers no correction %s", async (_case, on, file_type) => {
    Object.assign(state, { admin: true, rows: [], on });
    renderPanel({ file_type } as Partial<Asset>);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("get_superseded_labels", expect.anything()));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("button", { name: /superseded/i })).not.toBeInTheDocument();
  });
});

describe("useSupersededLabels", () => {
  it("answers a failed call with an empty map, a warning and no message on screen", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    state.error = { message: "database unavailable" };
    const ids = ["a1"];
    const { result } = renderHook(() => useSupersededLabels(ids), { wrapper });
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(result.current.labels.size).toBe(0);
    expect(result.current.ready).toBe(false);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("asks for at most 200 files a call, and for nothing without files", async () => {
    const ids = Array.from({ length: 450 }, (_, i) => `f${i}`);
    renderHook(() => useSupersededLabels(ids), { wrapper });
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(3));
    expect(rpc.mock.calls.map(([, args]) => args.p_asset_ids.length)).toEqual([200, 200, 50]);
    rpc.mockClear();
    renderHook(() => useSupersededLabels([]), { wrapper });
    expect(rpc).not.toHaveBeenCalled();
  });
});
