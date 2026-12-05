import assert from "node:assert/strict";
import test from "node:test";
import { getAssetDisplayName } from "../src/lib/path-utils.ts";

test("uses the exact disk name, including spaces", () => {
  for (const relative_path of ["folder/ x.ai ", " x.ai "]) {
    assert.equal(getAssetDisplayName({ relative_path, filename: "x.ai" }), " x.ai ");
  }
});

test("uses the stored filename when the path has no basename", () => {
  for (const relative_path of ["", "folder/"]) {
    assert.equal(getAssetDisplayName({ relative_path, filename: "saved.ai" }), "saved.ai");
  }
});
