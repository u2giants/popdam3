import { beforeEach, expect, it, vi } from "vitest";

const items = vi.hoisted(() => ({ known: new Set<string>() }));
vi.mock("./coldlion.ts", () => ({
  ColdLionConfigError: class extends Error {},
  getColdLionItemInfo: async (sku: string) => {
    if (sku === "ZZ128DYMM01") throw new Error("mirror down");
    if (!items.known.has(sku)) return null;
    return { createdTime: "2026-12-05", divisionCode: sku === "ZZ0RTWBNE01" ? "" : "CW001" };
  },
  getMgLookup: async () => ({}),
}));
import { parseSku } from "./sku-parser.ts";

beforeEach(() => items.known.clear());

it.each([
  ["ZZ028DYF301_Mockup.png", "28", "DY", "F3"],
  ["ZZ0F8WBNE01_ART.ai", "F8", "WB", "NE"],
  ["ZZ0621P1P01_ART.ai", "62", "1P", "1P"],
])("reads %s when ColdLion has the item", async (file, size, licensor, property) => {
  const sku = file.split("_")[0];
  items.known.add(sku);
  expect(await parseSku(file)).toMatchObject({
    sku,
    size_code: size,
    licensor_code: licensor,
    property_code: property,
    sku_sequence: "01",
    division_code: "CW001",
    division_name: "POP",
    is_licensed: true,
  });
});

it("recognizes a historical item without taking its retired division", async () => {
  items.known.add("ZZ0RTWBNE01");
  expect(await parseSku("ZZ0RTWBNE01_ART.ai")).toMatchObject({ sku: "ZZ0RTWBNE01", division_code: null, division_name: null });
});

it("does not read an unknown code or an ordinary word as a SKU", async () => {
  expect(await parseSku("HALLOWEEN01.png")).toBeNull();
  expect(await parseSku("ZZ028DYF301_Mockup.png")).toBeNull();
});

it("still reads the usual shape without ColdLion", async () => {
  expect(await parseSku("ZZ028DYMM01_ART.ai")).toMatchObject({ sku: "ZZ028DYMM01", licensor_code: "DY", property_code: "MM" });
});

it("guesses no division when the ColdLion look-up fails", async () => {
  await expect(parseSku("ZZ128DYMM01_Mockup.png")).rejects.toThrow("mirror down");
});

it("leaves the division blank when ColdLion does not have the item", async () => {
  expect(await parseSku("SFQ57DYMM01_Mockup.png")).toMatchObject({ sku: "SFQ57DYMM01", division_code: null, division_name: null });
});
