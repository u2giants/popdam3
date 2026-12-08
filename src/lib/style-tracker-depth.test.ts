import { describe, expect, it } from "vitest";
import { attachStagedDepths, chunkIds, depthCellText, depthDisplayLabels, depthEditorValues, resolveDepthText, validateDepthChange, type DepthOption } from "./style-tracker-depth";

const options: DepthOption[] = [
  { id: "a", code: "10", label: "2.25in", selectable: true },
  { id: "b", code: "39", label: "2.25in", selectable: true },
  { id: "c", code: "5", label: "1in", selectable: true },
];

describe("staged Depth", () => {
  it("attaches staged values by row id and leaves others blank", () => {
    const rows = attachStagedDepths([{ id: "r1" }, { id: "r2" }], [
      { tracker_row_id: "r2", product_depth_id: "old", label: "3in", selectable: false },
    ]);
    expect(rows[0].staged_product_depth_id).toBeNull();
    expect(rows[1]).toMatchObject({ staged_product_depth_id: "old", staged_product_depth_label: "3in", staged_product_depth_selectable: false });
  });

  it("marks repeated labels with their code", () => {
    const labels = depthDisplayLabels(options);
    expect(labels.get("a")).toBe("2.25in (code 10)");
    expect(labels.get("c")).toBe("1in");
  });

  it("keeps a retired Depth visible on its own row only", () => {
    const labels = depthDisplayLabels(options);
    expect(depthCellText({ staged_product_depth_id: "old", staged_product_depth_label: "3in", staged_product_depth_selectable: false }, labels)).toBe("3in (inactive)");
    expect(depthEditorValues(options, "old")).toEqual(["old", "a", "b", "c"]);
    expect(depthEditorValues(options, null)).toEqual(["a", "b", "c"]);
  });

  it("allows only active new selections, keeping an unchanged retired value", () => {
    expect(validateDepthChange("c", null, options)).toBeNull();
    expect(validateDepthChange(null, "c", options)).toBeNull();
    expect(validateDepthChange("old", "old", options)).toBeNull();
    expect(validateDepthChange("old", "c", options)).toMatch(/active Depth/);
  });

  it("resolves typed text and refuses ambiguous labels", () => {
    const labels = depthDisplayLabels(options);
    expect(resolveDepthText("1IN", options, labels)).toEqual({ id: "c" });
    expect(resolveDepthText("2.25in (code 39)", options, labels)).toEqual({ id: "b" });
    expect(resolveDepthText("2.25in", options, labels)).toHaveProperty("error");
    expect(resolveDepthText("99in", options, labels)).toHaveProperty("error");
    expect(resolveDepthText("", options, labels)).toEqual({ id: null });
  });

  it("chunks ids", () => {
    expect(chunkIds(["1", "2", "3"], 2)).toEqual([["1", "2"], ["3"]]);
  });
});
