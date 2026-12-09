import { test } from "node:test";
import assert from "node:assert/strict";
import { PAID_AI_HELD_NO_INDRA, paidAiHoldReason } from "./indra-first.js";

test("paid AI runs only after Indra read the page", () => {
  assert.equal(paidAiHoldReason(true), null);
  assert.equal(paidAiHoldReason(false), PAID_AI_HELD_NO_INDRA);
});

import { INDRA_EXTRA_MARKER, indraOnlyLines, mergeStoredWithIndra, supplementWithIndra } from "./indra-first.js";

test("Indra lines already in the stored text are ignored, new ones are added", () => {
  const stored = "Licensor: Disney\nDesigner: Jane Doe\nSize 12x12";
  const indra = "Licensor: Disnay\nDesigner Jane Doe\nFILES USED: 1034670_CA003.ai\nWarning: not a toy";
  assert.deepEqual(indraOnlyLines(stored, indra), ["FILES USED: 1034670_CA003.ai", "Warning: not a toy"]);
  const m = mergeStoredWithIndra(stored, indra);
  assert.equal(m.added, true);
  assert.ok(m.text.startsWith(stored + "\n" + INDRA_EXTRA_MARKER));
  assert.equal(mergeStoredWithIndra(stored, "Designer: Jane Doe").added, false);
});

test("Indra supplement keeps the stored text when Indra is missing or fails", async () => {
  const pages = async () => [Buffer.from("x")];
  const r1 = await supplementWithIndra("abc", null, pages, async () => ["new words here"]);
  assert.deepEqual([r1.text, r1.ocrEngine, r1.indraRead], ["abc", "embedded", false]);
  const r2 = await supplementWithIndra("abc", "py", pages, async () => { throw new Error("boom"); });
  assert.deepEqual([r2.text, r2.indraRead, r2.error], ["abc", false, "indra: boom"]);
  const r3 = await supplementWithIndra("abc", "py", pages, async () => ["Brand new callout"]);
  assert.deepEqual([r3.ocrEngine, r3.indraRead], ["embedded+indra", true]);
});
