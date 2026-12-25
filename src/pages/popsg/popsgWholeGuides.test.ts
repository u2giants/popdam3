import { describe, expect, it } from "vitest";
import {
  groupPopSGFolderRows,
  selectPopSGWholeGuides,
  type PopSGPreviewFilter,
  type PopSGSearchSortDirection,
  type PopSGSearchSortField,
} from "./popsgSearchV2";

const folder = (guide: string, path: string, size: number, modified: string | null, thumb: string | null = null) => ({
  root_label: "R", licensor_name: "L", property_folder: "P", style_guide_folder: guide, style_guide_name: guide,
  directory_path: path, file_count: 2, total_size_bytes: size, latest_modified_at: modified, sample_thumbnail_url: thumb,
});

const guides = groupPopSGFolderRows([
  folder("Alpha", "L/P/Alpha/One", 10, "2026-01-01T00:00:00Z"),
  folder("Alpha", "L/P/Alpha/Two", 30, "2026-03-01T00:00:00Z", "new.jpg"),
  folder("Alpha", "L/P/Alpha/Three", 5, "2026-02-01T00:00:00Z", "old.jpg"),
  folder("Beta", "L/P/Beta", 40, "2026-04-01T00:00:00Z"),
  folder("Gamma", "L/P/Gamma", 1, null, "g.jpg"),
]);
const names = (preview: PopSGPreviewFilter, field: PopSGSearchSortField, direction: PopSGSearchSortDirection) =>
  selectPopSGWholeGuides(guides, preview, field, direction).map((guide) => guide.style_guide_name);

describe("PopSG whole-guide filters and sorts", () => {
  it("counts guides, not folders", () => {
    expect(guides).toHaveLength(3);
    expect(guides[0]).toMatchObject({
      file_count: 6,
      total_size_bytes: 45,
      latest_modified_at: "2026-03-01T00:00:00Z",
      sample_thumbnail_url: "new.jpg",
      member_directory_paths: ["L/P/Alpha/One", "L/P/Alpha/Two", "L/P/Alpha/Three"],
    });
    expect(guides[1].directory_path).toBe("L/P/Beta");
  });

  it("treats a guide as missing a preview only when none of its folders has one", () => {
    expect(names("has", "name", "asc")).toEqual(["Alpha", "Gamma"]);
    expect(names("missing", "name", "asc")).toEqual(["Beta"]);
  });

  it("sorts by whole-guide size, name and date, with undated guides last", () => {
    expect(names("any", "size", "desc")).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(names("any", "name", "desc")).toEqual(["Gamma", "Beta", "Alpha"]);
    expect(names("any", "modified_at", "desc")).toEqual(["Beta", "Alpha", "Gamma"]);
    expect(names("any", "modified_at", "asc")).toEqual(["Alpha", "Beta", "Gamma"]);
  });
});
