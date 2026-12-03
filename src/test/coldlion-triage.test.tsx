import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { buildTriageItems, describeColdLionSource, rankLinkCandidates, type TriageRow } from "@/lib/coldlion-triage";

const rpc = vi.fn();
const fetchEditRow = vi.fn<(row: TriageRow) => Promise<{ data: TriageRow | null; error: Error | null }>>();
let listRows: TriageRow[] = [];
let candidateRows: TriageRow[] = [];

function builder(result: () => TriageRow[]) {
  const chain: any = {
    select: () => chain, or: () => chain, eq: () => chain, not: () => chain, is: () => chain,
    limit: () => Promise.resolve({ data: result(), error: null }),
    single: () => fetchEditRow(result()[0]),
  };
  return chain;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    schema: () => ({ from: () => ({ select: (cols: string) => builder(() => listRows).select(cols) }) }),
    rpc: (...args: unknown[]) => rpc(...args),
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useDamCustomers", () => ({ useDamCustomers: () => ({ data: [] }) }));

const row = (over: Partial<TriageRow>): TriageRow => ({
  order_line_id: "l1", order_id: "o1", production_order_number: "D3708", customer_name: "Ross", company_id: "c1",
  customer_po_number: "7310597", sku: "HSD88DYWP02", quantity_ordered: 1603,
  coldlion_quantity_ordered: null, coldlion_import_po: null, coldlion_unmatched: false,
  coldlion_source_id: "coldlion:so:7128092:line:3:component:1", google_source_id: "g1", line_voided_at: null, ...over,
});

describe("triage items", () => {
  it("splits a line needing two decisions and orders quantity, Import PO, then unmatched", () => {
    const items = buildTriageItems([
      row({ order_line_id: "u", coldlion_unmatched: true, google_source_id: null }),
      row({ order_line_id: "b", coldlion_quantity_ordered: 1610, coldlion_import_po: "D3526" }),
    ]);
    expect(items.map((i) => i.key)).toEqual(["b:quantity", "b:import_po", "u:unmatched"]);
  });

  it("describes the ColdLion source and ranks the same customer PO first, ignoring leading zeros", () => {
    expect(describeColdLionSource("coldlion:so:7128092:line:3:component:1")).toBe("ColdLion order 7128092, line 3");
    expect(describeColdLionSource("coldlion:prod:24377:line:1:component:1")).toBe("ColdLion production order 24377, line 1");
    const ranked = rankLinkCandidates(row({ order_line_id: "u", customer_po_number: "0001220303" }), [
      row({ order_line_id: "a", production_order_number: "D1", customer_po_number: "999", coldlion_source_id: null }),
      row({ order_line_id: "b", production_order_number: "D2", customer_po_number: "1220303", coldlion_source_id: null }),
      row({ order_line_id: "c", coldlion_source_id: "coldlion:so:1:line:1:component:1" }),
      row({ order_line_id: "d", coldlion_source_id: null, line_voided_at: "2026-10-01" }),
      row({ order_line_id: "e", coldlion_source_id: null, customer_name: "Walmart" }),
      row({ order_line_id: "f", production_order_number: "D0", coldlion_source_id: null, customer_name: "Rosss", company_id: null, customer_po_number: "1220303" }),
      row({ order_line_id: "g", coldlion_source_id: null, customer_name: "Rosss", company_id: null, customer_po_number: "5" }),
    ]);
    expect(ranked.map((r) => [r.order_line_id, r.samePo])).toEqual([["f", true], ["b", true], ["a", false]]);
  });
});

describe("To reconcile page", () => {
  beforeEach(() => {
    rpc.mockReset();
    fetchEditRow.mockReset().mockImplementation(async (row) => ({
      data: { ...row, order_person: "Preserved person", assortment_id: "AS1" },
      error: null,
    }));
    candidateRows = [];
  });

  const renderPage = async () => {
    const { default: ReconcilePage } = await import("@/pages/ReconcilePage");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><ReconcilePage /></QueryClientProvider>);
    return client;
  };

  it("guides a quantity decision and sends the chosen action", async () => {
    listRows = [row({ coldlion_quantity_ordered: 1610 })];
    rpc.mockResolvedValue({ data: "Quantity changed to 1610.", error: null });
    await renderPage();
    expect(await screen.findByText(/Item 1 of 1/)).toBeTruthy();
    expect(screen.getByTestId("use-coldlion").textContent).toContain("change to 1,610");
    listRows = [];
    fireEvent.click(screen.getByTestId("use-coldlion"));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("resolve_coldlion_triage", { p_line: "l1", p_action: "use_coldlion_quantity", p_target: null }));
    expect(await screen.findByTestId("triage-empty")).toBeTruthy();
  });

  it("offers the keep-separate choice for an unmatched ColdLion line", async () => {
    listRows = [row({ coldlion_unmatched: true, google_source_id: null })];
    rpc.mockResolvedValue({ data: "Kept as its own ColdLion row.", error: null });
    await renderPage();
    fireEvent.click(await screen.findByTestId("keep-separate"));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("resolve_coldlion_triage", { p_line: "l1", p_action: "keep_separate", p_target: null }));
  });
  it("opens the current order line so a wrong SKU or customer PO can be corrected", async () => {
    listRows = [row({ coldlion_unmatched: true })];
    rpc.mockResolvedValue({ error: null });
    await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Edit this order line" }));
    const sku = await screen.findByLabelText("Style #");
    expect((sku as HTMLInputElement).value).toBe("HSD88DYWP02");
    fireEvent.change(sku, { target: { value: "CORRECTSKU" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("update_dam_order", expect.objectContaining({
      p_order_id: "o1",
      p_line_patches: [expect.objectContaining({ id: "l1", sku: "CORRECTSKU", order_person: "Preserved person", assortment_id: "AS1" })],
    })));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps unsaved corrections when the save and the background reload fail", async () => {
    listRows = [row({ coldlion_unmatched: true })];
    rpc.mockResolvedValue({ error: new Error("Save rejected") });
    const client = await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Edit this order line" }));
    const sku = await screen.findByLabelText("Style #");
    fireEvent.change(sku, { target: { value: "CORRECTSKU" } });

    let failReload!: () => void;
    fetchEditRow.mockImplementationOnce(() => new Promise((resolve) => {
      failReload = () => resolve({ data: null, error: new Error("Reload unavailable") });
    }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(fetchEditRow).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled());
    expect(toast.error).toHaveBeenCalledWith("OrderList save failed: Save rejected");
    expect(screen.getByLabelText("Style #")).toBe(sku);
    expect(sku).toHaveValue("CORRECTSKU");

    failReload();
    await waitFor(() => expect(client.getQueryState(["coldlion-triage-edit", "l1"])?.status).toBe("error"));
    expect(screen.getByLabelText("Style #")).toBe(sku);
    expect(sku).toHaveValue("CORRECTSKU");
  });

  it("does not open a partial editor when loading the full line fails", async () => {
    listRows = [row({ coldlion_unmatched: true })];
    fetchEditRow.mockResolvedValueOnce({ data: null, error: new Error("unavailable") });
    await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Edit this order line" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No changes were made");
    expect(screen.queryByLabelText("Style #")).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

});
