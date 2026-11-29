import assert from "node:assert/strict";
import test from "node:test";
import { openPreview, previewPosition, previewStep } from "./filePreview.ts";

const a = { id: "a" };
const b = { id: "b" };
const c = { id: "c" };
const arrow = { key: "ArrowRight" };

test("page preview keeps its opening order when results change", () => {
  let rows = [b, a];
  const preview = openPreview(rows, b, "page");
  rows = [c];
  assert.equal(openPreview(rows, b, "page"), null);
  assert.deepEqual(previewPosition(preview), {
    file: b, previous: false, next: true, label: "1 / 2 on this page",
  });
  assert.deepEqual(previewPosition({ ...preview, index: 1 }), {
    file: a, previous: true, next: false, label: "2 / 2 on this page",
  });
});

test("guide preview counts only files in the guide", () => {
  assert.deepEqual(previewPosition(openPreview([c], c, "guide")), {
    file: c, previous: false, next: false, label: "1 / 1 in this guide",
  });
});

test("only unmodified preview arrows with a destination navigate", () => {
  assert.equal(previewStep(arrow, true, false, true), 1);
  assert.equal(previewStep({ key: "ArrowLeft" }, true, true, false), -1);
  assert.equal(previewStep(arrow, false, true, true), 0);
  assert.equal(previewStep(arrow, true, true, false), 0);
  assert.equal(previewStep({ key: "ArrowLeft" }, true, false, true), 0);
  assert.equal(previewStep({ key: "Enter" }, true, true, true), 0);
  for (const flag of ["altKey", "ctrlKey", "metaKey", "shiftKey", "defaultPrevented"]) {
    assert.equal(previewStep({ ...arrow, [flag]: true }, true, true, true), 0);
  }
});
