import { describe, expect, it } from "vitest";
import { attachItemDepths, depthTransferMessage, isBlankItemDepth, attachStagedDepths, chunkIds, depthCellText, depthDisplayLabels, depthEditorValues, resolveDepthText, validateDepthChange, type DepthOption } from "./style-tracker-depth";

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

  it("treats legacy zero Depths as blank", () => {
    expect(isBlankItemDepth("0")).toBe(true);
    expect(isBlankItemDepth("0.00")).toBe(true);
    expect(isBlankItemDepth(null)).toBe(true);
    expect(isBlankItemDepth("1in")).toBe(false);
  });

  it("shows the linked item's Depth, and flags a different staged choice", () => {
    const labels = depthDisplayLabels(options);
    const [row] = attachItemDepths([{ id: "r1" }], [{ tracker_row_id: "r1", item_id_pk: 5, designflow_depth: "3in" }]);
    expect(depthCellText(row, labels)).toBe("3in");
    expect(depthCellText({ ...row, staged_product_depth_id: "c", staged_product_depth_label: "1in", staged_product_depth_selectable: true }, labels)).toBe("1in (DesignFlow has 3in)");
    expect(depthCellText({ designflow_depth: "0.00" }, labels)).toBe("");
  });

  it("words transfer outcomes for staff", () => {
    const base = { tracker_row_id: "r", item_id_pk: 1, item_number: "ABC1", staged_depth: "1in", designflow_depth: "1in" };
    expect(depthTransferMessage({ ...base, outcome: "transferred" })).toEqual({ level: "success", text: "Depth 1in copied to DesignFlow item ABC1." });
    expect(depthTransferMessage({ ...base, outcome: "conflict", designflow_depth: "3in" })?.level).toBe("warning");
    expect(depthTransferMessage({ ...base, outcome: "failed", error_message: "x" })).toEqual({ level: "warning", text: "Depth could not be copied to DesignFlow item ABC1; it stays in Master Data." });
    expect(depthTransferMessage({ ...base, outcome: "not_linked" })).toBeNull();
  });
});
