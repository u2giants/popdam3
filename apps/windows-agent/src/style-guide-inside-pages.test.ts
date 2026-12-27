import assert from "node:assert/strict";
import test from "node:test";
import { renderPdfPagesForIndra } from "./common/indra-first";
import { addInsidePages, INSIDE_PAGES_CHUNK, type InsidePagesDeps } from "./style-guide-inside-pages";

const cover = { extraction_method: "ai_vision", extracted_text: "COVER", page_count: 30, extraction_error: null };

function reader(overrides: Partial<InsidePagesDeps> = {}) {
  const asked: Array<[number, number]> = [];
  const deps: InsidePagesDeps = {
    indra: "py",
    render: async (first, max) => {
      asked.push([first, max]);
      return Array.from({ length: max }, (_, i) => Buffer.from(String(first + i + 1)));
    },
    ocr: async (_indra, pngs) => pngs.map((png) => `page ${png.toString()}`),
    ...overrides,
  };
  return { asked, deps };
}

test("every page after the cover is read once, in order and in small groups", async () => {
  const { asked, deps } = reader();
  const read = await addInsidePages(cover, deps);
  assert.deepEqual(asked, [[1, INSIDE_PAGES_CHUNK], [13, INSIDE_PAGES_CHUNK], [25, 5]]);
  assert.equal(read.extracted_text, ["COVER", ...Array.from({ length: 29 }, (_, i) => `page ${i + 2}`)].join("\n\n"));
  assert.equal(read.extraction_method, "ai_vision");
  assert.equal(read.extraction_error, null);
});

test("one-page, stored-text and skipped PDFs are left alone", async () => {
  const { asked, deps } = reader();
  for (const same of [
    { ...cover, page_count: 1 },
    { ...cover, page_count: null },
    { ...cover, extraction_method: "pdf_text" },
    { ...cover, extraction_method: "skipped" },
  ]) assert.equal(await addInsidePages(same, deps), same);
  assert.equal(asked.length, 0);
});

test("inside text makes a guide with an unreadable cover searchable", async () => {
  const { deps } = reader();
  const read = await addInsidePages({ extraction_method: "failed", extracted_text: null, page_count: 2, extraction_error: "ai vision: no text" }, deps);
  assert.equal(read.extraction_method, "ocr_text");
  assert.equal(read.extracted_text, "page 2");
});

test("a failure keeps the pages already read and says where reading stopped", async () => {
  let calls = 0;
  const { deps } = reader({ ocr: async (_indra, pngs) => {
    if (++calls === 2) throw new Error("engine stopped");
    return pngs.map(() => "words");
  } });
  const read = await addInsidePages(cover, deps);
  assert.ok(read.extracted_text?.startsWith("COVER\n\nwords"));
  assert.equal(read.extraction_error, "pages 14-30 not read: engine stopped");

  const missing = await addInsidePages(cover, reader({ indra: null }).deps);
  assert.equal(missing.extracted_text, "COVER");
  assert.equal(missing.extraction_error, "pages 2-30 not read: Indra is not installed");
});

test("rendering starts at the asked page and stops at the last one", () => {
  const loaded: number[] = [];
  const mupdf = {
    ColorSpace: { DeviceRGB: {} },
    Document: { openDocument: () => ({
      countPages: () => 5,
      loadPage: (p: number) => {
        loaded.push(p);
        return { getBounds: () => [0, 0, 10, 10], toPixmap: () => ({ asPNG: () => new Uint8Array([p]) }) };
      },
    }) },
  };
  renderPdfPagesForIndra(mupdf, Buffer.from(""), 12, 1);
  renderPdfPagesForIndra(mupdf, Buffer.from(""), 2);
  assert.deepEqual(loaded, [1, 2, 3, 4, 0, 1]);
});
