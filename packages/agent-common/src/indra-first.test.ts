import { test } from "node:test";
import assert from "node:assert/strict";
import { PAID_AI_HELD_NO_INDRA, paidAiHoldReason } from "./indra-first.js";

test("paid AI runs only after Indra read the page", () => {
  assert.equal(paidAiHoldReason(true), null);
  assert.equal(paidAiHoldReason(false), PAID_AI_HELD_NO_INDRA);
});

import { INDRA_EXTRA_MARKER, indraOnlyLines, mergeStoredWithIndra, renderPdfPagesForIndra, supplementWithIndra } from "./indra-first.js";

test("Indra lines already in the stored text are ignored, new ones are added", () => {
  const stored = "Licensor: Disney\nDesigner: Jane Doe\nSize 12x12";
  const indra = "Licensor: Disnay\nDesigner Jane Doe\nFILES USED: 1034670_CA003.ai\nWarning: not a toy";
  assert.deepEqual(indraOnlyLines(stored, indra), ["FILES USED: 1034670_CA003.ai", "Warning: not a toy"]);
  const m = mergeStoredWithIndra(stored, indra);
  assert.equal(m.added, true);
  assert.ok(m.text.startsWith(stored + "\n\n" + INDRA_EXTRA_MARKER));
  assert.equal(mergeStoredWithIndra(stored, "Designer: Jane Doe").added, false);
});

test("Indra supplement keeps the stored text when Indra is missing or fails", async () => {
  const pages = async () => [Buffer.from("x")];
  const r1 = await supplementWithIndra("sheet.pdf", "abc", null, pages, async () => ["new words here"]);
  assert.deepEqual([r1.text, r1.ocrEngine, r1.indraRead], ["abc", "embedded", false]);
  const r2 = await supplementWithIndra("sheet.pdf", "abc", "py", pages, async () => { throw new Error("boom"); });
  assert.deepEqual([r2.text, r2.indraRead, r2.error], ["abc", false, "indra: boom"]);
  const r3 = await supplementWithIndra("sheet.pdf", "abc", "py", pages, async () => ["Brand new callout"]);
  assert.deepEqual([r3.ocrEngine, r3.indraRead], ["embedded+indra", true]);
});

test("a list ending the stored text or an Indra run is closed by a blank line", () => {
  // Same stop rule as parseFilesUsedFromText (agent-api) and the SQL parser: a blank line ends the list.
  const listAfterHeader = (text: string) => {
    const lines = text.split("\n");
    const from = lines.findIndex((l) => /^files used:/i.test(l)) + 1;
    const end = lines.indexOf("", from);
    return lines.slice(from, end === -1 ? undefined : end);
  };
  const stored = "Item 100\nFILES USED:\nplant-a.ai\nplant-b.ai";
  assert.deepEqual(listAfterHeader(mergeStoredWithIndra(stored, "Warning not a toy").text), ["plant-a.ai", "plant-b.ai"]);

  const ocr = "FILES USED:\nplant-a.ai\n\nWarning not a toy";
  assert.deepEqual(indraOnlyLines("Item 100", ocr), ["FILES USED:", "plant-a.ai", "", "Warning not a toy"]);
  // A file name already in the stored text is dropped without ending the list.
  const list = "FILES USED:\nfirst.ai\nplant-a.ai\nsecond.ai\n\nWarning not a toy";
  assert.deepEqual(indraOnlyLines("Item plant-a.ai", list), ["FILES USED:", "first.ai", "second.ai", "", "Warning not a toy"]);
  assert.deepEqual(indraOnlyLines("Item 100", "Item 100\nBrand new\nItem 100"), ["Brand new"]);
});

test("short and non-English values missing from the stored text are kept", () => {
  assert.deepEqual(indraOnlyLines("Size chart", "XL\n\u8b66\u544a\nsize\n--"), ["XL", "\u8b66\u544a"]);
});

test("an .ai file keeps its stored text and never reaches Indra", async () => {
  const never = async () => { throw new Error("must not run"); };
  const r = await supplementWithIndra("Artwork.AI", "stored artwork text", "py", never, never);
  assert.deepEqual(r, { text: "stored artwork text", ocrEngine: "embedded", indraRead: false, error: null });
});

test("a failed page render still releases the page, picture and document", () => {
  const freed: string[] = [];
  const mupdf = {
    ColorSpace: { DeviceRGB: {} },
    Document: { openDocument: () => ({
      countPages: () => 1,
      loadPage: () => ({
        getBounds: () => [0, 0, 10, 10],
        toPixmap: () => ({ asPNG: () => { throw new Error("encode"); }, destroy: () => freed.push("pixmap") }),
        destroy: () => freed.push("page"),
      }),
      destroy: () => freed.push("document"),
    }) },
  };
  assert.throws(() => renderPdfPagesForIndra(mupdf, Buffer.from(""), 1), /encode/);
  assert.deepEqual(freed, ["pixmap", "page", "document"]);
});
