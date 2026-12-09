import { test } from "node:test";
import assert from "node:assert/strict";
import { PAID_AI_HELD_NO_INDRA, paidAiHoldReason } from "./indra-first.js";

test("paid AI runs only after Indra read the page", () => {
  assert.equal(paidAiHoldReason(true), null);
  assert.equal(paidAiHoldReason(false), PAID_AI_HELD_NO_INDRA);
});
