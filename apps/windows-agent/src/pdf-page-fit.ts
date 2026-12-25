import sharp from "sharp";

/** Same limit as POPSG_PDF_VISION_MAX_IMAGE_BYTES in supabase/functions/_shared/popsg-pdf-vision.ts. */
export const PDF_VISION_MAX_PAGE_BYTES = 6 * 1024 * 1024;

/** Shrinks a rendered PNG page until agent-api accepts it. A page already within the limit is returned as is. */
export async function fitPdfVisionPage(page: Buffer, maxBytes = PDF_VISION_MAX_PAGE_BYTES): Promise<Buffer> {
  if (page.length <= maxBytes) return page;
  const { width } = await sharp(page).metadata();
  if (!width) throw new Error("PDF page image has no width");
  let fitted = page;
  let nextWidth = width;
  while (fitted.length > maxBytes && nextWidth > 1) {
    nextWidth = Math.max(1, Math.floor(nextWidth * Math.min(0.9, Math.sqrt(maxBytes / fitted.length))));
    // Always resize the original: repeated resampling would blur the text.
    fitted = await sharp(page).resize({ width: nextWidth }).png().toBuffer();
  }
  return fitted;
}
