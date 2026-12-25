import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { fitVisionPage, MAX_VISION_PAGE_BYTES } from "./common/pdf-page-image.js";
import { callAiVision } from "./pdf-text-sampler.js";
import { POPSG_PDF_VISION_MAX_IMAGE_BYTES, validatePopSgPdfPage } from "../../../supabase/functions/_shared/popsg-pdf-vision.js";

// Random pixels do not compress, so this page is over the limit at any compression level.
const noisePage = (width: number, height: number) =>
  sharp(randomBytes(width * height * 3), { raw: { width, height, channels: 3 } }).png().toBuffer();

test("the agent's page limit is the server's limit", () => {
  assert.equal(MAX_VISION_PAGE_BYTES, POPSG_PDF_VISION_MAX_IMAGE_BYTES);
});

test("an oversized page is shrunk to a PNG the server accepts, keeping its shape", async () => {
  const page = await noisePage(2400, 1600);
  assert.throws(() => validatePopSgPdfPage(page.toString("base64")), /bounded base64 PNG page/);
  let sent: Buffer | null = null;
  const config = { models: [], pdf_extraction: null, googleApiKey: "", anthropicApiKey: "",
    aiTaskModels: { pdf_extraction: "meta-direct/sample" },
    directPdfVision: async (image: Buffer) => { sent = image; return "page text"; } };
  assert.equal(await callAiVision(page, config), "page text");
  validatePopSgPdfPage(sent!.toString("base64"));
  const { width, height } = await sharp(sent!).metadata();
  assert.ok(width! > 1000 && width! < 2400, `width ${width}`);
  assert.ok(Math.abs(width! / height! - 1.5) < 0.01);
});

test("a page that only needs tighter compression keeps its full size", async () => {
  const flat = await sharp({ create: { width: 1000, height: 1000, channels: 3, background: "#fff" } })
    .png({ compressionLevel: 0 }).toBuffer();
  const fitted = await fitVisionPage(flat, 1_000_000);
  assert.ok(flat.length > 1_000_000 && fitted.length <= 1_000_000);
  assert.equal((await sharp(fitted).metadata()).width, 1000);
});

test("a page within the limit is sent unchanged", async () => {
  const page = Buffer.from("fixture");
  assert.equal(await fitVisionPage(page), page);
});
