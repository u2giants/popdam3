import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ from: vi.fn(), lines: [] as unknown[] }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { schema: () => ({ from: db.from }) } }));
vi.mock("@/lib/buy-sheet-import", () => ({
  readBuySheetGrid: async () => ({ sheetName: "S", grid: [] }),
  parseBuySheetGrid: () => ({ itemRowCount: 1, deliveries: [], lines: db.lines }),
}));
vi.mock("@/lib/bamboo-rose-sheet", () => ({
  buildBambooRoseRows: () => ({ rows: [{}], checks: [] }),
  fillBambooRoseTemplate: async () => new Uint8Array(new SharedArrayBuffer(4), 1, 2),
}));

import { BambooRoseDialog } from "@/components/orders/BambooRoseDialog";

const file = { name: "hfc.xlsx", arrayBuffer: async () => new ArrayBuffer(1) };
const chain: any = {
  select: () => chain, eq: () => chain, in: () => chain,
  then: (f: (r: unknown) => unknown) => Promise.resolve({ data: [{ sku: "X1" }], error: null }).then(f),
};

async function openWithFiles() {
  render(<BambooRoseDialog open onClose={() => {}} />);
  fireEvent.change(screen.getByLabelText("HFC buy sheet"), { target: { files: [file] } });
  fireEvent.change(screen.getByLabelText("Blank Bamboo Rose sheet"), { target: { files: [file] } });
  await screen.findByText(/hfc\.xlsx/);
  return screen.getByRole("button", { name: "Download filled Bamboo Rose sheet" });
}

describe("Bamboo Rose dialog", () => {
  beforeEach(() => {
    localStorage.clear();
    db.lines = [{ sku: "X1", delivery_date: "2026-12-10", quantity: 5 }];
    db.from.mockReset().mockReturnValue(chain);
    URL.createObjectURL = vi.fn(() => "blob:sheet");
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => vi.restoreAllMocks());

  it("starts blank, needs both details, downloads from the page and remembers them", async () => {
    let attached = false;
    let revokedEarly = false;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      attached = document.body.contains(this);
      queueMicrotask(() => { revokedEarly = vi.mocked(URL.revokeObjectURL).mock.calls.length > 0; });
    });
    const button = await openWithFiles();
    expect(screen.getByLabelText("Buyer")).toHaveValue("");
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Buyer"), { target: { value: "A Buyer" } });
    fireEvent.change(screen.getByLabelText("Vendor email"), { target: { value: "sales@example.com" } });
    fireEvent.click(button);
    await waitFor(() => expect(localStorage.getItem("popdam.bambooRose.defaults")).toBeTruthy());
    expect(attached).toBe(true);
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.objectContaining({ size: 2 }));
    expect(revokedEarly).toBe(false);
    expect(JSON.parse(localStorage.getItem("popdam.bambooRose.defaults")!)).toEqual({ buyer: "A Buyer", vendorEmail: "sales@example.com" });
  });

  it.each([[[]], [[{ sku: "X1", delivery_date: "2026-12-10", quantity: 0 }]]])("does not query OrderList when no line has a quantity", async (lines) => {
    localStorage.setItem("popdam.bambooRose.defaults", JSON.stringify({ buyer: "A Buyer", vendorEmail: "sales@example.com" }));
    db.lines = lines;
    fireEvent.click(await openWithFiles());
    expect(await screen.findByText(/no style lines with a quantity/)).toBeInTheDocument();
    expect(db.from).not.toHaveBeenCalled();
  });
});
