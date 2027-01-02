/**
 * PDF/.ai full-library backfill — Windows render agent.
 *
 * SEPARATE-BY-DESIGN from apps/bridge-agent/src/pdf-backfill.ts (#708): not a
 * drifted copy. This one loads mupdf/sharp/tesseract.js lazily (OTA dist
 * updates may not include them), destroys mupdf objects explicitly
 * (WebAssembly memory), aggregates every extraction error, gates preview
 * uploads, and carries the Indra rescan mode the bridge does not have.
 * Do not "fix" one to match the other — differences are the platform contract.
 *
 * Self-driven claim loop (claim 25 → process → commit → repeat). This is the same work the
 * bridge agent used to do, relocated to the on-LAN Windows VM so ALL text-extraction CPU
 * (mupdf parse, page render, tesseract OCR, AI vision) stays off the Synology NAS. Files are
 * read over the mapped SMB drive; the AI-vision step reuses callAiVision() from the existing
 * pdf-text-sampler pipeline.
 *
 * Resilience: a claim/commit fault logs + breaks the loop (the next heartbeat re-triggers).
 * runPdfBackfill must NEVER throw — an uncaught rejection here would take down the whole
 * agent process (this is exactly what crash-looped the bridge agent).
 */

import type { BackfillAsset, BackfillResult } from "./common/agent-contract.js";
import { readFile, stat } from "node:fs/promises";
import { readFileWithinLimit } from "./common/bounded-read.js";
import { resolveUnderRoot } from "./common/path-containment.js";
import { logger } from "./common/logger.js";
import { openOcrWorker } from "./common/ocr-worker.js";
import * as api from "./api-client";
import { uploadPdfPage, uploadThumbnail } from "./uploader";
import { type AiConfig, callAiVision } from "./pdf-text-sampler";
import { indraPython, ocrPngWithIndra, ocrPngsWithIndra } from "./common/indra-ocr.js";
import { paidAiHoldReason, renderPdfPagesForIndra, supplementWithIndra } from "./common/indra-first.js";
import { RESCAN_SIZE_LIMIT_BYTES, RESCAN_SIZE_ERROR, rescanBatchShouldStop } from "./pdf-rescan-policy.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const dynamicImport = new Function("m", "return import(m)") as (m: string) => Promise<any>;

const PDF_SIZE_LIMIT_BYTES = 100 * 1024 * 1024;
const THUMBNAIL_WIDTH = 800;

// ── Process a single file (.pdf / .ai) ────────────────────────────────────────

export async function processOne(
  asset: BackfillAsset,
  fullPath: string,
  aiConfig: AiConfig,
  uploadPreviews = true,
): Promise<BackfillResult> {
  const base = {
    asset_id: asset.id,
    filename: asset.filename,
    relative_path: asset.relative_path,
  };

  const fileStat = await stat(fullPath);
  if (fileStat.size > PDF_SIZE_LIMIT_BYTES) {
    return {
      ...base,
      extraction_method: "skipped",
      extracted_text: null,
      page_count: null,
      char_count: 0,
      extraction_error: null,
      sample_thumbnail_url: null,
      asset_thumbnail_url: null,
    };
  }

  const buffer = await readFile(fullPath);
  let rawText = "";
  let numPages: number | null = null;
  const extractionErrors: string[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mupdfRef: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mupdfDoc: any = null;

  // Step 1: mupdf native text extraction
  try {
    mupdfRef = await dynamicImport("mupdf").catch(() => null);
    if (!mupdfRef) throw new Error("mupdf not installed");
    mupdfDoc = mupdfRef.Document.openDocument(buffer, "application/pdf");
    numPages = mupdfDoc.countPages();
    const parts: string[] = [];
    for (let p = 0; p < (numPages ?? 0); p++) {
      const page = mupdfDoc.loadPage(p);
      const structuredText = page.toStructuredText("preserve-whitespace");
      parts.push(structuredText.asText());
      structuredText.destroy?.();
      page.destroy?.();
    }
    rawText = parts.join("\n").trim();
  } catch (e) {
    extractionErrors.push(`mupdf text: ${(e as Error).message}`);
    logger.warn("PDF backfill: mupdf text failed", { filename: asset.filename, error: (e as Error).message });
  }

  // Step 2: render page 0 — when a thumbnail is needed, or text was scarce (OCR/AI input)
  let pngBuffer: Buffer | null = null;
  let sampleThumbnailUrl: string | null = null;
  let assetThumbnailUrl: string | null = null;

  if (asset.needs_thumbnail || rawText.length < 100) {
    try {
      if (!mupdfRef) mupdfRef = await dynamicImport("mupdf").catch(() => null);
      if (mupdfRef) {
        if (!mupdfDoc) {
          mupdfDoc = mupdfRef.Document.openDocument(buffer, "application/pdf");
          numPages = mupdfDoc.countPages();
        }
        const page = mupdfDoc.loadPage(0);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const pixmap = page.toPixmap([2, 0, 0, 2, 0, 0] as any, mupdfRef.ColorSpace.DeviceRGB, false);
        pngBuffer = Buffer.from(pixmap.asPNG() as Uint8Array);
        pixmap.destroy?.();
        page.destroy?.();

        // Hi-res page image for OCR/AI input + UI preview (pdf_text_samples.thumbnail_url)
        if (uploadPreviews) {
          try {
            sampleThumbnailUrl = await uploadPdfPage(asset.id, 0, pngBuffer);
          } catch (e) {
            logger.warn("PDF backfill: page upload failed (non-fatal)", { filename: asset.filename, error: (e as Error).message });
          }
        }

        // 800px JPEG asset thumbnail when the asset is missing one
        if (uploadPreviews && asset.needs_thumbnail) {
          try {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const sharpLib: any = await dynamicImport("sharp").catch(() => null);
            const sharp = sharpLib?.default ?? sharpLib;
            if (sharp) {
              const jpegBuffer = await sharp(pngBuffer)
                .resize({ width: THUMBNAIL_WIDTH, withoutEnlargement: true })
                .jpeg({ quality: 85 })
                .toBuffer();
              assetThumbnailUrl = await uploadThumbnail(asset.id, jpegBuffer);
            }
          } catch (e) {
            logger.warn("PDF backfill: thumbnail generate failed (non-fatal)", { filename: asset.filename, error: (e as Error).message });
          }
        }
      }
    } catch (e) {
      extractionErrors.push(`mupdf render: ${(e as Error).message}`);
      logger.warn("PDF backfill: page render failed", { filename: asset.filename, error: (e as Error).message });
    }
  }

  // MuPDF objects own WebAssembly memory. A long backfill must release each
  // document explicitly instead of waiting for a future garbage collection.
  mupdfDoc?.destroy?.();
  mupdfDoc = null;

  // Fast path: mupdf text was sufficient
  if (rawText.length >= 100) {
    // Owner rule 2026-12-09: Indra reads every PDF; only lines it adds are kept.
    const sup = await supplementWithIndra(asset.filename, rawText, indraPython(), async (max) => renderPdfPagesForIndra(mupdfRef, buffer, max), ocrPngsWithIndra);
    if (sup.error) logger.warn("PDF text: Indra supplement skipped", { filename: asset.filename, error: sup.error });
    return {
      ...base,
      extraction_method: "pdf_text", ocr_engine: sup.ocrEngine,
      extracted_text: sup.text,
      page_count: numPages,
      char_count: sup.text.length,
      extraction_error: null,
      sample_thumbnail_url: sampleThumbnailUrl,
      asset_thumbnail_url: assetThumbnailUrl,
    };
  }

  // Step 3: OCR via Indra (tesseract.js only where Indra is not installed)
  let ocrText = "";
  let ocrEngine: "indra" | "tesseract" = "indra";
  let indraRead = false;
  if (pngBuffer) {
    const indra = indraPython();
    let indraFailed = false;
    if (indra) {
      try {
        ocrText = await ocrPngWithIndra(indra, pngBuffer);
        indraRead = true;
      } catch (e) {
        indraFailed = true;
        extractionErrors.push(`indra: ${(e as Error).message}`);
        logger.warn("PDF backfill: Indra OCR failed, falling back to tesseract.js", { filename: asset.filename, error: (e as Error).message });
      }
    }
    if (!indra || indraFailed) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const tesseractLib: any = await dynamicImport("tesseract.js").catch(() => null);
        if (!tesseractLib) throw new Error("tesseract.js not installed");
        const worker = await openOcrWorker<any>(tesseractLib.createWorker);
        const result = await worker.recognize(pngBuffer).finally(() => worker.terminate());
        ocrText = (result.data.text as string).trim();
        ocrEngine = "tesseract";
      } catch (e) {
        extractionErrors.push(`ocr: ${(e as Error).message}`);
        logger.warn("PDF backfill: OCR failed", { filename: asset.filename, error: (e as Error).message });
      }
    }
  }

  if (ocrText.length >= 100) {
    return {
      ...base,
      extraction_method: "ocr_text", ocr_engine: ocrEngine,
      extracted_text: ocrText,
      page_count: numPages,
      char_count: ocrText.length,
      extraction_error: null,
      sample_thumbnail_url: sampleThumbnailUrl,
      asset_thumbnail_url: assetThumbnailUrl,
    };
  }

  // Step 4: AI vision (reuses the sampler's OpenRouter/Gemini/Anthropic routing)
  let aiText = "";
  let aiErr = "";
  if (pngBuffer) {
    try {
      const paidAiHeld = paidAiHoldReason(indraRead);
      if (paidAiHeld) throw new Error(paidAiHeld);
      aiText = await callAiVision(pngBuffer, {
        ...aiConfig,
        directPdfVision: aiConfig.directPdfVision ?? ((page, model) => api.transcribePdfPage(asset.id, page, model)),
      });
    } catch (e) {
      aiErr = (e as Error).message;
      // First, so the 500-character cut below can never drop why paid AI did not run.
      extractionErrors.unshift(`ai vision: ${aiErr}`);
    }
  }

  if (aiText.length > 0) {
    return {
      ...base,
      extraction_method: "ai_vision", ocr_engine: "ai_vision",
      extracted_text: aiText,
      page_count: numPages,
      char_count: aiText.length,
      extraction_error: null,
      sample_thumbnail_url: sampleThumbnailUrl,
      asset_thumbnail_url: assetThumbnailUrl,
    };
  }

  const finalText = ocrText.length > 0 ? ocrText : rawText;
  const finalCount = finalText.length;
  const method = finalCount >= 100 ? "pdf_text" : finalCount > 0 ? "likely_scanned" : "failed";

  return {
    ...base,
    extraction_method: method, ocr_engine: ocrText.length > 0 ? ocrEngine : "embedded",
    extracted_text: finalCount > 0 ? finalText : null,
    page_count: numPages,
    char_count: finalCount,
    extraction_error: extractionErrors.length > 0 ? extractionErrors.join("; ").slice(0, 500) : null,
    sample_thumbnail_url: sampleThumbnailUrl,
    asset_thumbnail_url: assetThumbnailUrl,
  };
}

// ── Indra rescan of one PDF ───────────────────────────────────────────────────

const RESCAN_MAX_PAGES = 12;
const RESCAN_MAX_RENDER_PX = 4000;
const RESCAN_BATCH_PAUSE_MS = 2_000;

/**
 * Every page goes through Indra at 2x, with no other engine: a failure comes back as
 * extraction_error with no text, and the server keeps the stored text.
 */
export async function processOneForRescan(
  asset: BackfillAsset,
  fullPath: string,
  indra: string,
): Promise<BackfillResult> {
  const base = {
    asset_id: asset.id,
    filename: asset.filename,
    relative_path: asset.relative_path,
    extraction_method: "ocr_text",
    ocr_engine: "indra",
    sample_thumbnail_url: null,
    asset_thumbnail_url: null as string | null,
  };
  const buffer = await readFileWithinLimit(fullPath, RESCAN_SIZE_LIMIT_BYTES);
  if (buffer === null) {
    return { ...base, extracted_text: null, page_count: null, char_count: 0, extraction_error: RESCAN_SIZE_ERROR };
  }

  const mupdf = await dynamicImport("mupdf");
  const doc = mupdf.Document.openDocument(buffer, "application/pdf");
  let numPages = 0;
  const pngs: Buffer[] = [];
  try {
    numPages = doc.countPages();
    for (let p = 0; p < Math.min(numPages, RESCAN_MAX_PAGES); p++) {
      const page = doc.loadPage(p);
      const [x0, y0, x1, y1] = page.getBounds() as number[];
      const scale = Math.min(2, RESCAN_MAX_RENDER_PX / Math.max(x1 - x0, y1 - y0, 1));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pixmap = page.toPixmap([scale, 0, 0, scale, 0, 0] as any, mupdf.ColorSpace.DeviceRGB, false);
      pngs.push(Buffer.from(pixmap.asPNG() as Uint8Array));
      pixmap.destroy?.();
      page.destroy?.();
    }
  } finally {
    doc.destroy?.();
  }

  if (asset.needs_thumbnail && pngs[0]) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sharpLib: any = await dynamicImport("sharp").catch(() => null);
      const sharp = sharpLib?.default ?? sharpLib;
      if (sharp) {
        const jpeg = await sharp(pngs[0]).resize({ width: THUMBNAIL_WIDTH, withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
        base.asset_thumbnail_url = await uploadThumbnail(asset.id, jpeg);
      }
    } catch (e) {
      logger.warn("PDF rescan: thumbnail failed (non-fatal)", { filename: asset.filename, error: (e as Error).message });
    }
  }

  const text = (await ocrPngsWithIndra(indra, pngs)).join("\n").trim();
  return { ...base, extracted_text: text || null, page_count: numPages, char_count: text.length, extraction_error: null };
}

// ── Main backfill loop ────────────────────────────────────────────────────────

export async function runPdfBackfill(mountRoot: string, aiConfig: AiConfig): Promise<void> {
  logger.info("PDF backfill: starting", { mountRoot });
  let totalProcessed = 0;

  for (;;) {
    let batch: Awaited<ReturnType<typeof api.claimPdfBackfillBatch>>;
    try {
      batch = await api.claimPdfBackfillBatch();
    } catch (e) {
      // Never throw out of this function — log, stop, let the next heartbeat re-trigger.
      logger.error("PDF backfill: claim failed — stopping (will retry on next heartbeat)", { error: (e as Error).message });
      break;
    }

    if (batch.status !== "running") {
      logger.info("PDF backfill: stopped by server", { status: batch.status });
      break;
    }
    if (batch.assets.length === 0) {
      logger.info("PDF backfill: no more files — complete", { totalProcessed });
      break;
    }

    logger.info("PDF backfill: batch claimed", { count: batch.assets.length, remaining: batch.remaining, mode: batch.mode ?? "backfill" });

    // The rescan is Indra or nothing. Without Indra stop without touching any row.
    const isRescan = batch.mode === "indra_rescan";
    const indra = indraPython();
    if (isRescan && !indra) {
      logger.error("PDF rescan: Indra is not available — stopping");
      await api.reportPdfBackfillProgress(totalProcessed, batch.total, null, "indra_unavailable");
      break;
    }

    const results: BackfillResult[] = [];
    for (let i = 0; i < batch.assets.length; i++) {
      const asset = batch.assets[i];
      await api.reportPdfBackfillProgress(totalProcessed + i, batch.total, asset.filename, "processing");
      try {
        const fullPath = resolveUnderRoot(mountRoot, asset.relative_path);
        const result = isRescan
          ? await processOneForRescan(asset, fullPath, indra as string)
          : await processOne(asset, fullPath, aiConfig);
        results.push(result);
        logger.info("PDF backfill: file done", { filename: asset.filename, method: result.extraction_method, chars: result.char_count });
      } catch (e) {
        const errMsg = (e as Error).message;
        logger.warn("PDF backfill: file failed", { filename: asset.filename, error: errMsg });
        results.push({
          asset_id: asset.id,
          filename: asset.filename,
          relative_path: asset.relative_path,
          extraction_method: "failed",
          extracted_text: null,
          page_count: null,
          char_count: 0,
          extraction_error: errMsg.slice(0, 500),
          sample_thumbnail_url: null,
          asset_thumbnail_url: null,
        });
      }
    }

    // Keep batches with a possible share or Indra outage queued for retry.
    if (isRescan && rescanBatchShouldStop(results)) {
      logger.error("PDF rescan: every file in the batch failed — stopping without commit", { firstError: results[0].extraction_error });
      await api.reportPdfBackfillProgress(totalProcessed, batch.total, null, "batch_failed");
      break;
    }

    try {
      const { remaining } = await api.completePdfBackfillBatch(results, batch.mode);
      totalProcessed += results.length;
      await api.reportPdfBackfillProgress(totalProcessed, batch.total, null, "idle");
      logger.info("PDF backfill: batch committed", { totalProcessed, remaining });
      if (remaining <= 0) {
        logger.info("PDF backfill: all files processed", { totalProcessed });
        break;
      }
      if (isRescan) await new Promise((resolve) => setTimeout(resolve, RESCAN_BATCH_PAUSE_MS));
    } catch (e) {
      logger.error("PDF backfill: commit failed — stopping (will retry on next heartbeat)", { error: (e as Error).message });
      break;
    }
  }

  logger.info("PDF backfill: loop exited", { totalProcessed });
}
