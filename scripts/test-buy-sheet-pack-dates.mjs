import assert from "node:assert/strict";
import test from "node:test";
import { exFactoryDate, parseBuySheetGrid } from "../src/lib/buy-sheet-import.ts";

test("rejects impossible dates and accepts leap day", () => {
  const reference = new Date(2026, 0, 1);
  assert.equal(exFactoryDate("2/30/2026", reference), null);
  assert.equal(exFactoryDate("2/29/2028", reference), "2028-02-29");
});

test("a returning pack carries its own last prepack count", () => {
  const result = parseBuySheetGrid([
    [null, null, "Delivery #1"],
    [null, null, "2/20/2026 X FACT"],
    ["Complex Pack ID", "Style", "Qty in each prepack", "Total # of prepacks", "Total prepack units"],
    [1, "STYLE1", 2, 10],
    [2, "STYLE2", 1, 30],
    [1, "STYLE3", 3, { formula: "carry" }],
  ]);
  assert.deepEqual(result.lines.map(line => line.quantity), [20, 30, 30]);
});
