/**
 * Fits a rendered PDF page into the server's page-image limit
 * (POPSG_PDF_VISION_MAX_IMAGE_BYTES in supabase/functions/_shared/popsg-pdf-vision.ts).
 * The server refuses anything larger, and sending the same page again never helps (#2346).
 */
export const MAX_VISION_PAGE_BYTES = 6 * 1024 * 1024;

export async function fitVisionPage(png: Buffer, maxBytes = MAX_VISION_PAGE_BYTES): Promise<Buffer> {
  if (png.length <= maxBytes) return png;
  // Loaded only for an oversized page, so ordinary pages never depend on it.
  const { default: sharp } = await import("sharp");
  const { width } = await sharp(png).metadata();
  if (!width) throw new Error("PDF page image has no readable size");
  // Full size first: tighter compression alone often fits and keeps small text legible.
  let targetWidth = width;
  for (let attempt = 0; attempt < 8; attempt++) {
    const fitted = await sharp(png).resize({ width: targetWidth }).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
    if (fitted.length <= maxBytes) return fitted;
    targetWidth = Math.max(1, Math.floor(targetWidth * Math.min(0.9, Math.sqrt(maxBytes / fitted.length) * 0.95)));
  }
  throw new Error(`PDF page image could not be reduced to ${maxBytes} bytes`);
}
