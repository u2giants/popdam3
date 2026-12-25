import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A release replaced the zip library used to fill the Bamboo Rose template.
vi.mock("jszip", () => {
  throw new Error("Failed to fetch dynamically imported module");
});

const dbFacts = vi.hoisted(() => ({ rows: [] as unknown[] }));
const chain: any = {
  select: () => chain, eq: () => chain, in: () => chain,
  then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
    Promise.resolve({ data: dbFacts.rows, error: null }).then(resolve, reject),
};
vi.mock("@/integrations/supabase/client", () => ({ supabase: { schema: () => ({ from: () => chain }) } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
// Reading the HFC sheet is not under test here (it uses the spreadsheet library); the parsed grid is given.
vi.mock("@/lib/buy-sheet-import", () => ({
  readBuySheetGrid: async () => ({ sheetName: "S", grid: [] }),
  parseBuySheetGrid: () => ({
    itemRowCount: 1,
    deliveries: [{ index: 0, label: "12/10 X SAMPLE", date: "2026-12-10", firstColumn: 0 }],
    lines: [{
      sku: "ABC123", delivery_date: "2026-12-10", quantity: 5, case_pack: null, group: "2026-12-10|1", pack: "12X15",
      sheet_row: 5, delivery: 0, qty_per_prepack: 5, prepacks: 1, burl_style: null, label: null, season: null,
      color: null, description: "Sample item", fob_price: 1.5,
    }],
    totalsByDelivery: { "2026-12-10": 5 },
    headerFields: {},
    columns: {},
  }),
}));

import { BambooRoseDialog } from "@/components/orders/BambooRoseDialog";

// Node 26 exposes a broken localStorage global; the dialogs only need get/set/clear.
const storage = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => { storage.set(key, String(value)); },
  removeItem: (key: string) => { storage.delete(key); },
  clear: () => storage.clear(),
});

const MESSAGE = "Could not load this tool. Save your work, then reload.";
const file = { name: "sample-hfc.xlsx", arrayBuffer: async () => new ArrayBuffer(8) };

describe("Bamboo Rose download when the zip library cannot load", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("popdam.bambooRose.defaults", JSON.stringify({ buyer: "Sample Buyer", vendorEmail: "sales@example.com" }));
    dbFacts.rows = [{ sku: "ABC123", start_ship_date: "2026-12-10", assortment_id: "AS-1", ship_to: "DC 1", vendor_name: "Sample Vendor" }];
    URL.createObjectURL = vi.fn(() => "blob:sheet");
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows the message instead of a download, and does not reload the page", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<BambooRoseDialog open onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("HFC buy sheet"), { target: { files: [file] } });
    fireEvent.change(screen.getByLabelText("Blank Bamboo Rose sheet"), { target: { files: [file] } });
    await screen.findByText(/sample-hfc\.xlsx/);
    fireEvent.click(screen.getByRole("button", { name: "Download filled Bamboo Rose sheet" }));
    expect(await screen.findByText(MESSAGE)).toBeInTheDocument();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    // A page reload is only ever started after a request for the released version; none may happen here.
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
