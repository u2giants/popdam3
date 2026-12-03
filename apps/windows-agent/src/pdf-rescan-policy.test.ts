import test from "node:test";
import assert from "node:assert/strict";
import { RESCAN_SIZE_ERROR, rescanBatchShouldStop } from "./pdf-rescan-policy.js";

const oversized = { extraction_error: RESCAN_SIZE_ERROR };
const failed = { extraction_error: "share unavailable" };

test("rescan commits a batch of oversized files", () => {
  assert.equal(rescanBatchShouldStop([oversized, oversized]), false);
});

test("rescan commits a mixed batch containing an oversized file", () => {
  assert.equal(rescanBatchShouldStop([failed, oversized]), false);
});

test("rescan stops when multiple files all fail without any size skips", () => {
  assert.equal(rescanBatchShouldStop([failed, failed]), true);
});

test("rescan commits a single failed file or a batch with a success", () => {
  assert.equal(rescanBatchShouldStop([failed]), false);
  assert.equal(rescanBatchShouldStop([failed, { extraction_error: null }]), false);
});
