import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import StyleGroupDetailPanel from "@/components/library/StyleGroupDetailPanel";
import type { StyleGroup } from "@/hooks/useStyleGroups";
import { fetchStyleProductionOrders } from "@/lib/productionOrders";

const h = vi.hoisted(() => {
  const tables: Record<string, Array<Record<string, unknown>>> = {};
  const rpcMock = vi.fn(async () => ({ data: [] as unknown[] | null, error: null as unknown }));
  const makeChain = (rows: () => Array<Record<string, unknown>> | null): Record<string, unknown> => {
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit", "in", "or", "not", "is"]) {
      chain[m] = () => chain;
    }
    chain.then = (res: unknown, rej: unknown) =>
      Promise.resolve({ data: rows(), error: null }).then(res as never, rej as never);
    return chain;
  };
  return { tables, makeChain, rpcMock };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => h.makeChain(() => h.tables[t] ?? null),
    schema: () => ({
      from: (t: string) => h.makeChain(() => h.tables[t] ?? null),
      rpc: h.rpcMock,
    }),
    rpc: vi.fn(async () => ({ data: null, error: null })),
  },
}));

vi.mock("@/components/library/OlderCopiesSection", () => ({
  default: ({ assetId }: { assetId: string }) => <div data-testid="older-copies">{assetId}</div>,
}));

const baseGroup: StyleGroup = {
  id: "g1",
  sku: "AA062VMAT03",
  folder_path: "/MARVEL/AA062VMAT03",
  primary_asset_id: "a1",
  asset_count: 1,
  workflow_status: "approved",
  is_licensed: true,
  licensor_id: null,
  licensor_code: "MARVEL",
  licensor_name: "MARVEL",
  property_id: null,
  property_code: null,
  property_name: "Spiderman",
  product_category: "Mat",
  division_code: null,
  division_name: null,
  mg01_code: null,
  mg01_name: null,
  mg02_code: null,
  mg02_name: null,
  mg03_code: null,
  mg03_name: null,
  size_code: null,
  size_name: null,
  thumbnail_url: null,
  latest_file_date: null,
  designer_name: null,
  technical_designer_name: null,
  freelancer_name: null,
  designer_conflict: false,
  created_at: "2026-10-26T00:00:00Z",
  updated_at: "2026-10-26T00:00:00Z",
  cover_description: null,
  stage: null,
  customer: null,
  program: null,
};

function renderPanel(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={client}>
      <StyleGroupDetailPanel group={baseGroup} onClose={() => {}} />
    </QueryClientProvider>,
  );
}

describe("StyleGroupDetailPanel Production POs (#1304)", () => {
  beforeEach(() => {
    delete h.tables["assets"];
    h.rpcMock.mockReset();
  });

  it("shows an error state with Retry when production PO lookup fails, and reloads on Retry", async () => {
    h.rpcMock
      .mockResolvedValueOnce({ data: null, error: { message: "network error" } })
      .mockResolvedValueOnce({
        data: [
          {
            production_order_id: "po-1",
            production_order_number: "D3401",
            status: "Open",
            customer_name: "Target",
            quantity: 120,
            order_date: "2026-11-01",
            due_date: "2026-12-15",
            updated_at: null,
          },
        ],
        error: null,
      });

    renderPanel();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load production POs");
    expect(screen.queryByText(/No production POs recorded/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByText("D3401")).toBeInTheDocument();
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the empty state when lookup succeeds with no production POs", async () => {
    h.rpcMock.mockResolvedValueOnce({ data: [], error: null });

    renderPanel();

    expect(await screen.findByText("No production POs recorded for this SKU")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps cached production POs visible after a refresh fails", async () => {
    h.rpcMock
      .mockResolvedValueOnce({
        data: [{
          production_order_id: "po-1",
          production_order_number: "D3401",
          status: null,
          customer_name: null,
          quantity: null,
          order_date: null,
          due_date: null,
          updated_at: null,
        }],
        error: null,
      })
      .mockResolvedValueOnce({ data: null, error: { message: "network error" } });
    const client = new QueryClient();
    const query = {
      queryKey: ["style-prod-orders", baseGroup.sku],
      queryFn: () => fetchStyleProductionOrders(baseGroup.sku),
      retry: false,
    };
    await client.fetchQuery(query);
    await expect(client.fetchQuery(query)).rejects.toEqual({ message: "network error" });

    renderPanel(client);

    expect(screen.getByText("D3401")).toBeInTheDocument();
    expect(screen.queryByText(/Could not load production POs/i)).not.toBeInTheDocument();
  });

  it("shows loading when the first production PO lookup is paused offline", () => {
    const isOnline = vi.spyOn(onlineManager, "isOnline").mockReturnValue(false);
    try {
      renderPanel();

      expect(screen.getByText("Loading production POs…")).toBeInTheDocument();
      expect(screen.queryByText(/No production POs recorded/i)).not.toBeInTheDocument();
    } finally {
      isOnline.mockRestore();
    }
  });

  it("renders two production orders with soonest due date first", async () => {
    h.rpcMock.mockResolvedValueOnce({
      data: [
        {
          production_order_id: "po-later",
          production_order_number: "D3731",
          status: "Open",
          customer_name: "Walmart",
          quantity: 500,
          order_date: null,
          due_date: "2027-01-20",
          updated_at: null,
        },
        {
          production_order_id: "po-sooner",
          production_order_number: "D3401",
          status: "Creating PO",
          customer_name: "Ross",
          quantity: 240,
          order_date: null,
          due_date: "2026-12-10",
          updated_at: null,
        },
      ],
      error: null,
    });

    renderPanel();

    const firstPo = await screen.findByText("D3401");
    const secondPo = await screen.findByText("D3731");
    expect(firstPo.compareDocumentPosition(secondPo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
