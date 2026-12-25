import { describe, expect, it } from "vitest";

import { toSavedView } from "./saved-view";

const base = { id: "view-1", view_name: "My view", source_sheet: "Sheet", updated_at: "2026-12-24T00:00:00Z" };

describe("toSavedView", () => {
  it("keeps a good column layout and filter", () => {
    const view = { ...base, column_state: [{ colId: "sku", width: 120, hide: false }], filter_model: { sku: { filterType: "text" } } };
    expect(toSavedView(view)).toEqual(view);
  });

  it("keeps an empty layout and filter", () => {
    expect(toSavedView({ ...base, column_state: [], filter_model: {} })).toEqual({ ...base, column_state: [], filter_model: {} });
  });

  it.each([["text"], [7], [null], [{ colId: "sku" }]])("drops the damaged layout %j", (column_state) => {
    expect(toSavedView({ ...base, column_state, filter_model: {} }).column_state).toBeNull();
  });

  it("drops only the damaged entries of a layout", () => {
    expect(toSavedView({ ...base, column_state: [null, "sku", { width: 1 }, { colId: "sku" }], filter_model: {} }).column_state).toEqual([{ colId: "sku" }]);
  });

  it.each([["text"], [7], [null], [["sku"]]])("drops the damaged filter %j", (filter_model) => {
    expect(toSavedView({ ...base, column_state: [], filter_model }).filter_model).toBeNull();
  });
});
