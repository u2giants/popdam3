import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { Font, PDFDocument } from "mupdf";
import { generateThumbnail, HIRES_MAX_DIM, isAiWithoutPdfCompat } from "./thumbnailer.js";
import { inspectAiPage } from "./ai-sentinel-detect.js";
import { renderQueueReason } from "./render-queue-request.js";

test("native PostScript AI passes the scan preflight and is eligible for Windows rendering", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "native-ai-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "art.ai");
  await writeFile(file, "%!PS-Adobe-3.0\n%%BoundingBox: 0 0 100 100\n0 0 100 100 rectfill\nshowpage\n");

  assert.equal((await inspectAiPage(file)).oldFormat, true);
  assert.equal(await isAiWithoutPdfCompat(file), false);
  await assert.rejects(generateThumbnail(file, "ai"), { message: "no_pdf_compat" });
  assert.equal(renderQueueReason({
    defer: false,
    deferReason: null,
    isNewOrChanged: true,
    thumbnailUrl: null,
    thumbnailError: "no_pdf_compat",
    fileType: "ai",
    finalFallbackOnLocalFailure: false,
  }), "no_pdf_compat");
});

test("a PDF-wrapped AI with only the warning page is still skipped by scan preflight", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "placeholder-ai-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "placeholder.ai");
  const pdf = new PDFDocument();
  const font = pdf.addSimpleFont(new Font("Helvetica"));
  const page = pdf.addPage([0, 0, 300, 300], 0, { Font: { F1: font } },
    "BT /F1 12 Tf 20 20 Td (saved without PDF Content) Tj ET");
  pdf.insertPage(0, page);
  await writeFile(file, pdf.saveToBuffer().asUint8Array());

  assert.equal(await isAiWithoutPdfCompat(file), true);
});

// popdam3#1272: wide raster art keeps a hi-res rendition for AI tagging.
test("wide raster gets an 800px thumbnail and a larger hi-res rendition", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "hires-"));
  try {
    const wide = path.join(dir, "wide.png");
    await sharp({ create: { width: 4000, height: 1000, channels: 3, background: "#3366aa" } }).png().toFile(wide);
    const r = await generateThumbnail(wide, "png");
    assert.deepEqual([r.width, r.height], [800, 200]);
    assert.ok(r.hiresBuffer);
    const m = await sharp(r.hiresBuffer).metadata();
    assert.deepEqual([m.width, m.height], [HIRES_MAX_DIM, 375]);

    const small = path.join(dir, "small.png");
    await sharp({ create: { width: 600, height: 400, channels: 3, background: "#aa6633" } }).png().toFile(small);
    const s = await generateThumbnail(small, "png");
    assert.deepEqual([s.width, s.height], [600, 400]);
    assert.equal(s.hiresBuffer, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
