import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { fitPdfVisionPage, PDF_VISION_MAX_PAGE_BYTES } from "./pdf-page-fit";
import { POPSG_PDF_VISION_MAX_IMAGE_BYTES, validatePopSgPdfPage } from "../../../supabase/functions/_shared/popsg-pdf-vision";

const noisePage = (width: number, height: number) =>
  sharp(randomBytes(width * height * 3), { raw: { width, height, channels: 3 } }).png().toBuffer();

test("a page within the limit is sent unchanged", async () => {
  const page = await noisePage(50, 50);
  assert.equal(await fitPdfVisionPage(page), page);
});

test("an oversized page is shrunk to one the server accepts, with its shape kept", async () => {
  assert.equal(PDF_VISION_MAX_PAGE_BYTES, POPSG_PDF_VISION_MAX_IMAGE_BYTES);
  const page = await noisePage(1500, 2000);
  assert.throws(() => validatePopSgPdfPage(page.toString("base64")), /bounded/);
  const fitted = await fitPdfVisionPage(page);
  validatePopSgPdfPage(fitted.toString("base64"));
  const { width = 0, height = 0 } = await sharp(fitted).metadata();
  assert.ok(width > 900, `width ${width}`);
  assert.ok(Math.abs(width / height - 0.75) < 0.01);
});
