import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// A release replaced the on-demand library: the browser can no longer fetch its file.
vi.mock("exceljs", () => {
  throw new Error("Failed to fetch dynamically imported module");
});

const supabaseEmpty = vi.hoisted(() => {
  const chain: any = {
    select: () => chain, eq: () => chain, in: () => chain, not: () => chain, order: () => chain, limit: () => chain,
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve({ data: [], error: null }).then(resolve, reject),
  };
  return { from: () => chain, chain };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: supabaseEmpty.from, schema: () => ({ from: supabaseEmpty.from }), rpc: vi.fn(), auth: { getSession: async () => ({ data: { session: null } }) } },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import { BambooRoseDialog } from "@/components/orders/BambooRoseDialog";
import { BuySheetImportDialog } from "@/components/orders/BuySheetImportDialog";
import SellThroughExportPage from "@/pages/SellThroughExportPage";

// Node 26 exposes a broken localStorage global; the dialogs only need get/set/clear.
const storage = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => { storage.set(key, String(value)); },
  removeItem: (key: string) => { storage.delete(key); },
  clear: () => storage.clear(),
});

const MESSAGE = "Could not load this tool. Save your work, then reload.";
const sheet = { name: "sample-buy-sheet.xlsx", arrayBuffer: async () => new ArrayBuffer(8) };

describe("on-demand library failure inside a page (no reload, message shown)", () => {
  it("buy sheet import shows the message when its spreadsheet reader cannot load", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(
      <BuySheetImportDialog open onClose={() => {}} onApplied={() => {}} customerOptions={[{ id: "c1", label: "Sample Customer" }]} />,
    );
    fireEvent.change(screen.getByLabelText("Buy sheet file"), { target: { files: [sheet] } });
    expect(await screen.findByText(MESSAGE)).toBeInTheDocument();
    // A page reload is only ever started after a request for the released version; none may happen here.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Bamboo Rose dialog shows the message when the HFC sheet cannot be read", async () => {
    localStorage.clear();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<BambooRoseDialog open onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("HFC buy sheet"), { target: { files: [sheet] } });
    expect(await screen.findByText(MESSAGE)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sell-through export shows the message when the workbook library cannot load", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<SellThroughExportPage />);
    const csv = { name: "sample-sell-through.csv", text: async () => "Vendor Stock Number,Units\nSTYLE-1,3" };
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [csv] } });
    fireEvent.click(await screen.findByRole("button", { name: /Generate XLSX/ }));
    expect(await screen.findByText(MESSAGE)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
