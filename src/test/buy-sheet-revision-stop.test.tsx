import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { toast } from "sonner";

const rpc = vi.fn();
const eq = vi.fn(() => chain);
const chain: any = {
  select: () => chain, eq, order: () => chain, not: () => chain, limit: () => chain,
  then: (f: (r: unknown) => unknown) => Promise.resolve({ data: [{ sku_normalized: "x1", item_description: "Molded Shadowbox", master_data_licensor: "MARVEL" }] }).then(f),
};
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...a: unknown[]) => rpc(...a), schema: () => ({ from: () => chain }) },
}));
vi.mock("@/lib/buy-sheet-import", () => ({
  readBuySheetGrid: async () => ({ sheetName: "S", grid: [] }),
  sha256Hex: async () => "a".repeat(64),
  parseBuySheetGrid: () => ({
    itemRowCount: 1,
    lines: [{ sku: "X1", delivery_date: "2026-12-10", quantity: 5, group: "2026-12-10|1", description: "12X15" }],
    deliveries: [{ date: "2026-12-10" }],
    totalsByDelivery: { "2026-12-10": 5 },
    headerFields: {},
  }),
}));

import { BuySheetImportDialog } from "@/components/orders/BuySheetImportDialog";

describe("buy sheet revision stop (owner rule 2026-11-10)", () => {
  it("blocks preview when Burlington is missing from the customer list", async () => {
    render(<BuySheetImportDialog open onClose={() => {}} onApplied={() => {}} customerOptions={[{ id: "other", label: "Other" }]} />);
    fireEvent.change(screen.getByLabelText("Buy sheet file"), { target: { files: [{ name: "s.xlsx", arrayBuffer: async () => new ArrayBuffer(1) }] } });
    expect(await screen.findByText(/1 styles,/)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Burlington is missing");
    expect(screen.getByRole("button", { name: "Preview" })).toBeDisabled();
  });

  it("shows the stop message and keeps Import disabled when the sheet revises an imported one", async () => {
    rpc.mockResolvedValue({
      data: {
        applied: false, import_id: null, customer: "Burlington", counts: { revision: 1, new: 1 }, unmatched_styles: [],
        lines: [{ sku: "X1", delivery_date: "2026-12-10", quantity: 5, group: "2026-12-10|1", outcome: "revision",
          reason: "revised", order_number: "D1", previous_quantity: 4, item_match: "matched" }],
      },
      error: null,
    });
    render(<BuySheetImportDialog open onClose={() => {}} onApplied={() => {}} customerOptions={[{ id: "other", label: "Other" }, { id: "c1", label: "Burlington" }]} />);
    fireEvent.change(screen.getByLabelText("Buy sheet file"), { target: { files: [{ name: "s.xlsx", arrayBuffer: async () => new ArrayBuffer(1) }] } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Preview" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.queryByRole("combobox", { name: "Customer" })).toBeNull();
    expect(rpc).toHaveBeenCalledWith("import_dam_buy_sheet", expect.objectContaining({ p_customer_id: "c1" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("revises a buy sheet that was already imported");
    expect(screen.getByRole("button", { name: "Import" })).toBeDisabled();
    expect(eq).toHaveBeenCalledWith("sku_normalized", "x1");
    expect(await screen.findByText('Marvel Molded Shadowbox 12x15"')).toBeInTheDocument();
    expect(screen.queryByLabelText("Master SKU for 2026-12-10|1")).toBeNull();
  });

  it.each([
    { applied: false, revision: false },
    { applied: false, revision: true },
    { applied: true, revision: true },
  ])("handles apply result applied=$applied, revision line=$revision", async ({ applied, revision }) => {
    const clean = { applied: false, counts: { new: 1 }, unmatched_styles: [], lines: [] };
    rpc.mockResolvedValueOnce({ data: clean }).mockResolvedValueOnce({
      data: { ...clean, applied, lines: revision ? [{ sku: "X1", quantity: 5, outcome: "revision" }] : [] },
    });
    const onApplied = vi.fn();
    render(<BuySheetImportDialog open onClose={() => {}} onApplied={onApplied} customerOptions={[{ id: "c1", label: "Burlington" }]} />);
    fireEvent.change(screen.getByLabelText("Buy sheet file"), { target: { files: [{ name: "s.xlsx", arrayBuffer: async () => new ArrayBuffer(1) }] } });
    const preview = screen.getByRole("button", { name: "Preview" });
    await waitFor(() => expect(preview).toBeEnabled());
    fireEvent.click(preview);
    const button = screen.getByRole("button", { name: "Import" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    if (revision) {
      expect(await screen.findByRole("alert")).toHaveTextContent("1 line");
      expect(screen.getByText(/1 revision ·/)).toBeInTheDocument();
      expect(button).toBeDisabled();
    } else {
      expect(await screen.findByText("The buy sheet was not imported.")).toBeInTheDocument();
    }
    expect(toast.success).not.toHaveBeenCalled();
    expect(onApplied).not.toHaveBeenCalled();
  });

  it("says why Import is unavailable before Preview and when every pack is held", async () => {
    rpc.mockResolvedValue({
      data: {
        applied: false, import_id: null, customer: "Burlington", counts: { held: 1 }, unmatched_styles: [],
        lines: [{ sku: "X1", delivery_date: "2026-12-10", quantity: 5, group: "2026-12-10|1", outcome: "held",
          reason: "Order number missing", order_number: null, previous_quantity: null, item_match: "matched" }],
      },
      error: null,
    });
    render(<BuySheetImportDialog open onClose={() => {}} onApplied={() => {}} customerOptions={[{ id: "c1", label: "Burlington" }]} />);
    fireEvent.change(screen.getByLabelText("Buy sheet file"), { target: { files: [{ name: "s.xlsx", arrayBuffer: async () => new ArrayBuffer(1) }] } });
    expect(await screen.findByText(/Press Preview first/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText(/type each pack.s master SKU/)).toBeInTheDocument();
    const master = screen.getByLabelText("Master SKU for 2026-12-10|1");
    fireEvent.change(master, { target: { value: " abc " } });
    fireEvent.blur(master);
    expect(screen.getByRole("button", { name: "Import" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    await waitFor(() => expect(rpc).toHaveBeenLastCalledWith("import_dam_buy_sheet",
      expect.objectContaining({ p_master_skus: { "2026-12-10|1": "ABC" }, p_apply: false })));
    expect(screen.getByRole("button", { name: "Import" })).toBeDisabled();
  });

  it("keeps the Master SKU box while a typed one is being corrected", async () => {
    const line = { sku: "X1", delivery_date: "2026-12-10", quantity: 5, group: "2026-12-10|1", reason: null,
      order_number: "D1", previous_quantity: null, item_match: "matched" };
    const result = { applied: false, import_id: null, customer: "Burlington", unmatched_styles: [] };
    rpc.mockResolvedValueOnce({ data: { ...result, counts: { held: 1 }, lines: [{ ...line, outcome: "held" }] }, error: null })
      .mockResolvedValueOnce({ data: { ...result, counts: { new: 1 }, lines: [{ ...line, outcome: "new" }] }, error: null });
    render(<BuySheetImportDialog open onClose={() => {}} onApplied={() => {}} customerOptions={[{ id: "c1", label: "Burlington" }]} />);
    fireEvent.change(screen.getByLabelText("Buy sheet file"), { target: { files: [{ name: "s.xlsx", arrayBuffer: async () => new ArrayBuffer(1) }] } });
    const preview = screen.getByRole("button", { name: "Preview" });
    await waitFor(() => expect(preview).toBeEnabled());
    fireEvent.click(preview);
    fireEvent.change(await screen.findByLabelText("Master SKU for 2026-12-10|1"), { target: { value: "WRONG" } });
    fireEvent.click(preview);
    await waitFor(() => expect(screen.getByRole("button", { name: "Import" })).toBeEnabled());
    fireEvent.change(screen.getByLabelText("Master SKU for 2026-12-10|1"), { target: { value: "" } });
    expect(screen.getByLabelText("Master SKU for 2026-12-10|1")).toHaveValue("");
  });
});
