import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AssetDetailPanel from "@/components/library/AssetDetailPanel";
import type { Asset } from "@/types/assets";

vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit", "in", "maybeSingle"]) chain[m] = () => chain;
  chain.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res);
  return {
    supabase: {
      from: () => chain,
      schema: () => ({ from: () => chain }),
      rpc: async () => ({ data: [], error: null }),
      functions: { invoke: vi.fn() },
      auth: { getUser: async () => ({ data: { user: null } }) },
    },
  };
});
vi.mock("@/hooks/useIsAdmin", () => ({ useIsAdmin: () => ({ isAdmin: false }) }));
vi.mock("@/components/library/CheckoutBar", () => ({ default: () => null }));
vi.mock("@/components/library/OlderCopiesSection", () => ({ default: () => null }));

// `satisfies` makes the type check fail here when one of these columns is renamed or removed.
const columns = {
  id: "a1",
  filename: "Front.ai",
  relative_path: "folder/Front.ai",
  file_type: "ai",
  file_size: 1024,
  width: 1200,
  height: 800,
  stage: "Concept",
  customer: "Test Customer",
  program: "Test Program",
  modified_at: "2026-10-26T00:00:00Z",
  created_at: "2026-10-26T00:00:00Z",
  style_group_id: null,
  licensor_id: null,
  property_id: null,
  workflow_status: "product_ideas",
} satisfies Partial<Asset>;

afterEach(cleanup);

function renderPanel(over: Partial<Asset> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AssetDetailPanel asset={{ ...columns, ...over } as Asset} onClose={() => {}} />
    </QueryClientProvider>,
  );
}

describe("AssetDetailPanel file details", () => {
  it("shows the stored stage, customer, program and dimensions", () => {
    renderPanel();
    expect(screen.getByText("Concept")).toBeInTheDocument();
    expect(screen.getByText("Test Customer")).toBeInTheDocument();
    expect(screen.getByText("Test Program")).toBeInTheDocument();
    expect(screen.getByText("1200 × 800")).toBeInTheDocument();
  });

  it("marks only a discontinued file", () => {
    renderPanel({ workflow_status: "discontinued" });
    expect(screen.getByText("Discontinued")).toBeInTheDocument();
    cleanup();
    renderPanel();
    expect(screen.queryByText("Discontinued")).not.toBeInTheDocument();
    expect(screen.queryByText(/current version|superseded/i)).not.toBeInTheDocument();
  });

  it("leaves out a line whose value is not stored", () => {
    renderPanel({ stage: null, customer: null, program: null });
    for (const label of ["Stage", "Customer", "Program"]) expect(screen.queryByText(label)).not.toBeInTheDocument();
  });

  it("shows no loose zero for a file without dimensions", () => {
    for (const over of [{ width: 0, height: 0 }, { width: 0, height: 800 }, { width: 1200, height: 0 }, { width: null, height: null }]) {
      renderPanel(over);
      expect(screen.getByText("Size")).toBeInTheDocument();
      expect(screen.queryByText("Dimensions")).not.toBeInTheDocument();
      // The stray zero is a bare text node inside the list, so look at the list's own text.
      const list = screen.getByText("Size").closest("dl")!;
      expect([...list.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE)).toEqual([]);
      cleanup();
    }
  });
});
