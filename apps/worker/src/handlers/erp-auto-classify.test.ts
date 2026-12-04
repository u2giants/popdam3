import test from "node:test";
import assert from "node:assert/strict";
import { shouldAutoStartErpClassify } from "./erp-auto-classify.js";

test("auto-classify starts only for new items when nothing is in progress", () => {
  assert.equal(shouldAutoStartErpClassify(undefined, 3), true);
  assert.equal(shouldAutoStartErpClassify({ status: "completed" }, 3), true);
  assert.equal(shouldAutoStartErpClassify({ status: "completed" }, 0), false);
  assert.equal(shouldAutoStartErpClassify({ status: "running" }, 5), false);
  assert.equal(shouldAutoStartErpClassify({ status: "queued" }, 5), false);
  assert.equal(shouldAutoStartErpClassify({ status: "interrupted" }, 5), false);
});
