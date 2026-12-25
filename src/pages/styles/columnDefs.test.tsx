import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { buildStyleColumnDefs } from "./columnDefs";
import { configs } from "./columns";
import { useStyleOptions, type StyleOptions } from "./useStyleOptions";

vi.mock("ag-grid-enterprise", () => ({}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("./api", () => ({
  fetchCustomerOptions: async () => [{ id: "c1", name: "Test Customer" }],
  fetchLicensorOptions: async () => ["Test Licensor"],
  fetchDesignerOptions: async () => ["Test Designer"],
  fetchFactoryOptions: async () => ["Test Factory"],
  fetchPackagingTypeOptions: async () => ["Box"],
  fetchDepthOptions: async () => [{ id: "d1", code: "1", label: "1.5", selectable: true }],
}));
vi.mock("./helpers", async (original) => ({
  ...(await original<typeof import("./helpers")>()),
  fetchPropertyOptions: async () => ["Test Property"],
  fetchSizeOptions: async () => ["12x12"],
}));

const none = {
  customers: undefined, customerById: new Map(), licensors: undefined, designers: undefined, designerKeys: new Set(),
  factories: undefined, packagingTypes: undefined, packagingTypeKeys: new Set(), depths: undefined, depthLabels: new Map(),
  sizes: undefined, description: { mg01: [], mg02: () => [], mg03: () => [], licensorProperty: [], size: [] },
} as unknown as StyleOptions;
const columnsFor = (sheet: string, options = none) =>
  buildStyleColumnDefs({ columns: configs.find((config) => config.name === sheet)!.columns, isAdmin: true, options, onDeleteRow: vi.fn() });
const layout = (sheet: string) => columnsFor(sheet).map((column) => `${column.colId ?? column.field} ${column.width}${column.pinned ? " pinned" : ""}`);

/**
 * Staff's saved views remember columns by these names. A changed name, order or
 * width here would quietly reset the layouts they saved.
 */
describe("Master Data column layout", () => {
  it("keeps the Licensed names, order and widths", () => {
    expect(layout("License.Style")).toMatchInlineSnapshot(`
      [
        "source_row_number 96 pinned",
        "match 112 pinned",
        "rfq_group 220",
        "A 118",
        "B 150 pinned",
        "PKG 175",
        "DEPTH 130",
        "D 270",
        "E 190",
        "F 135",
        "G 170",
        "V 130",
        "I 130",
        "J 115",
        "K 150",
        "L 150",
        "M 130",
        "N 155",
        "O 145",
        "P 165",
        "Q 175",
        "R 165",
        "S 225",
        "T 235",
        "U 160",
        "SAMPLE_ETA 150",
        "W 200",
        "X 185",
        "Y 205",
        "Z 225",
        "AA 255",
        "AB 210",
        "AC 190",
        "AD 195",
        "AE 190",
        "AF 185",
        "AG 180",
        "AH 180",
        "AI 150",
        "AK 145",
        "AL 180",
        "AM 220",
        "AN 205",
        "AO 235",
        "AQ 135",
        "AU 300",
      ]
    `);
  });

  it("keeps the Generic names, order and widths", () => {
    expect(layout("Generic.Style")).toMatchInlineSnapshot(`
      [
        "source_row_number 96 pinned",
        "match 112 pinned",
        "rfq_group 220",
        "LICENSE_STATUS 155",
        "B 150 pinned",
        "PKG 175",
        "DEPTH 130",
        "D 270",
        "E 170",
        "F 135",
        "G 140",
        "H 150",
        "I 150",
        "R 235",
        "S 160",
        "SAMPLE_ETA 150",
        "T 150",
        "U 150",
        "V 170",
        "W 185",
        "X 210",
        "Y 190",
        "Z 195",
        "AA 190",
        "AB 185",
        "AC 180",
        "AD 180",
        "AE 150",
        "AG 145",
      ]
    `);
  });

  it("uses date cells for dates and Yes/No choices for Professional Photos", () => {
    for (const sheet of ["License.Style", "Generic.Style"]) {
      const named = (header: string) => columnsFor(sheet).find((column) => column.headerName === header);
      expect(named("Sample ETA")).toMatchObject({
        headerTooltip: "ETA From Factory", cellDataType: "dateString", cellEditor: "agDateStringCellEditor", filter: "agDateColumnFilter",
      });
      expect(named("Professional Photos")).toMatchObject({ cellEditor: "agRichSelectCellEditor", cellEditorParams: { values: ["Yes", "No"] } });
    }
  });

  it("pauses Description and Depth editing until their lists load", () => {
    const editable = (options: StyleOptions, id: string) =>
      (columnsFor("License.Style", options).find((column) => column.colId === id)!.editable as (params: unknown) => boolean)({ data: undefined });
    for (const id of ["D", "DEPTH"]) {
      expect(editable(none, id)).toBe(false);
      expect(editable({ ...none, sizes: [], depths: [] }, id)).toBe(true);
    }
  });
});

describe("Master Data option lists", () => {
  it("stay the same object between renders, so the grid is not given new columns", async () => {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result, rerender } = renderHook(() => useStyleOptions(), { wrapper });
    expect(result.current.options.depths).toBeUndefined();
    await waitFor(() => expect(Object.values(result.current.options)).not.toContain(undefined));

    const loaded = result.current.options;
    rerender();
    expect(result.current.options).toBe(loaded);
    expect(loaded.customerById.get("c1")).toBe("Test Customer");
    expect(loaded.designerKeys.has("test designer")).toBe(true);
    expect(loaded.description.size).toEqual(["12x12"]);
  });
});
