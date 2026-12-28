/**
 * PDF Backfill Worker
 *
 * SEPARATE-BY-DESIGN from apps/windows-agent/src/pdf-backfill.ts (#708): not a
 * drifted copy. The Windows file is the same queue work deliberately relocated
 * to the on-LAN Windows VM; this one remains the Synology-side processor with
 * eager native deps (mupdf/tesseract.js/@anthropic-ai/sdk ship in the Docker
 * image), the .ai sentinel pass (isAiWithoutPdfCompat), and no rescan mode.
 * Do not "fix" one to match the other — differences are the platform contract.
 *
 * Processes every PDF asset in the library that hasn't been sampled yet.
 * Runs as a self-driven claim loop: claim 25 → process → commit → repeat.
 *
 * Key differences from runPdfTextSample (sample mode):
 *   - Fetches its own work batches via claim-pdf-backfill-batch (no pre-loaded list)
 *   - Submits results per-batch instead of accumulating all at the end
 *   - Always generates an 800px JPEG thumbnail for assets that are missing one
 *   - FILES USED parsing happens server-side in TypeScript (no PL/pgSQL timeout)
 *   - Stops cleanly when status becomes "paused" or "completed"
 */

import { readFile, stat } from "node:fs/promises";
import { resolveUnderRoot } from "./common/path-containment.js";
import sharp from "sharp";
import { logger } from "./common/logger.js";
import * as api from "./api-client.js";
import { uploadThumbnail, uploadPdfPage } from "./uploader.js";
import * as mupdf from "mupdf";
import { createWorker } from "tesseract.js";
import { openOcrWorker } from "./common/ocr-worker.js";
import Anthropic from "@anthropic-ai/sdk";
import { callAiVision, type AiConfig } from "./pdf-text-sampler.js";
import { isAiWithoutPdfCompat } from "./thumbnailer.js";
import { indraPython, ocrPngWithIndra, ocrPngsWithIndra } from "./common/indra-ocr.js";
import { paidAiHoldReason, renderPdfPagesForIndra, supplementWithIndra } from "./common/indra-first.js";

const PDF_SIZE_LIMIT_BYTES = 100 * 1024 * 1024;
const THUMBNAIL_WIDTH = 800;
const PDF_EXTRACTION_PROMPT = "Transcribe only text that is visually legible. Preserve reading order where possible. Do not infer, complete, correct, or invent unclear text. Omit unreadable text. Return only the transcription.";

// ── Process a single PDF ──────────────────────────────────────────────────────

async function processOne(
  asset: api.BackfillAsset,
  fullPath: string,
  aiConfig: AiConfig,
): Promise<api.BackfillResult> {
  const fileStat = await stat(fullPath);
  if (fileStat.size > PDF_SIZE_LIMIT_BYTES) {
    return {
      asset_id: asset.id, filename: asset.filename, relative_path: asset.relative_path,
      extraction_method: "skipped", extracted_text: null,
      page_count: null, char_count: 0, extraction_error: null,
      sample_thumbnail_url: null, asset_thumbnail_url: null,
    };
  }

  if (asset.filename.toLowerCase().endsWith(".ai")) {
    const isSentinel = await isAiWithoutPdfCompat(fullPath);
    if (isSentinel) {
      const sentinelText = "This is an Adobe® Illustrator® File that was saved without PDF Content.";
      return {
        asset_id: asset.id, filename: asset.filename, relative_path: asset.relative_path,
        extraction_method: "pdf_text", ocr_engine: "embedded", extracted_text: sentinelText,
        page_count: 1, char_count: sentinelText.length, extraction_error: null,
        sample_thumbnail_url: null, asset_thumbnail_url: null,
      };
    }
  }

  const buffer = await readFile(fullPath);
  let rawText = "";
  let numPages: number | null = null;
  let mupdfDoc: ReturnType<typeof mupdf.Document.openDocument> | null = null;

  let pngBuffer: Buffer | null = null;
  let sampleThumbnailUrl: string | null = null;
  let assetThumbnailUrl: string | null = null;

  try {
    // Step 1: mupdf text extraction
    try {
      mupdfDoc = mupdf.Document.openDocument(buffer, "application/pdf");
      numPages = mupdfDoc.countPages();
      const parts: string[] = [];
      for (let p = 0; p < numPages; p++) {
        const page = mupdfDoc.loadPage(p);
        try {
          const structuredText = page.toStructuredText("preserve-whitespace");
          try {
            parts.push(structuredText.asText());
          } finally {
            structuredText.destroy?.();
          }
        } finally {
          page.destroy?.();
        }
      }
      rawText = parts.join("\n").trim();
    } catch (e) {
      logger.warn("PDF backfill: mupdf text failed", { filename: asset.filename, error: (e as Error).message });
    }

    // Step 2: render page 0 — always when thumbnail needed, or when text < 100 chars (OCR fallback)
    if (asset.needs_thumbnail || rawText.length < 100) {
      try {
        if (!mupdfDoc) {
          mupdfDoc = mupdf.Document.openDocument(buffer, "application/pdf");
          numPages = mupdfDoc.countPages();
        }
        const page = mupdfDoc.loadPage(0);
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const pixmap = page.toPixmap([2, 0, 0, 2, 0, 0] as any, (mupdf as any).ColorSpace.DeviceRGB, false);
          try {
            pngBuffer = Buffer.from(pixmap.asPNG() as Uint8Array);
          } finally {
            pixmap.destroy?.();
          }
        } finally {
          page.destroy?.();
        }
      } catch (e) {
        logger.warn("PDF backfill: page render failed", { filename: asset.filename, error: (e as Error).message });
      }
    }
  } finally {
    mupdfDoc?.destroy?.();
  }

  if (pngBuffer) {
    // Upload hi-res page image (for pdf_text_samples.thumbnail_url — OCR/AI input)
    try {
      sampleThumbnailUrl = await uploadPdfPage(asset.id, 0, pngBuffer);
    } catch (e) {
      logger.warn("PDF backfill: page upload failed (non-fatal)", { filename: asset.filename, error: (e as Error).message });
    }

    // Generate 800px JPEG thumbnail for assets.thumbnail_url
    if (asset.needs_thumbnail) {
      try {
        const jpegBuffer = await sharp(pngBuffer)
          .resize({ width: THUMBNAIL_WIDTH, withoutEnlargement: true })
          .jpeg({ quality: 85 })
          .toBuffer();
        assetThumbnailUrl = await uploadThumbnail(asset.id, jpegBuffer);
      } catch (e) {
        logger.warn("PDF backfill: thumbnail generate failed (non-fatal)", { filename: asset.filename, error: (e as Error).message });
      }
    }
  }

  // Fast path: mupdf text was sufficient
  if (rawText.length >= 100) {
    // Owner rule 2026-12-09: Indra reads every PDF; only lines it adds are kept.
    const sup = await supplementWithIndra(asset.filename, rawText, indraPython(), async (max) => renderPdfPagesForIndra(mupdf, buffer, max), ocrPngsWithIndra);
    if (sup.error) logger.warn("PDF text: Indra supplement skipped", { filename: asset.filename, error: sup.error });
    return {
      asset_id: asset.id, filename: asset.filename, relative_path: asset.relative_path,
      extraction_method: "pdf_text", ocr_engine: sup.ocrEngine, extracted_text: sup.text,
      page_count: numPages, char_count: sup.text.length, extraction_error: null,
      sample_thumbnail_url: sampleThumbnailUrl, asset_thumbnail_url: assetThumbnailUrl,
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
        logger.warn("PDF backfill: Indra OCR failed, falling back to tesseract.js", { filename: asset.filename, error: (e as Error).message });
      }
    }
    if (!indra || indraFailed) {
      try {
        const worker = await openOcrWorker(createWorker);
        const result = await worker.recognize(pngBuffer).finally(() => worker.terminate());
        ocrText = result.data.text.trim();
        ocrEngine = "tesseract";
      } catch (e) {
        logger.warn("PDF backfill: OCR failed", { filename: asset.filename, error: (e as Error).message });
      }
    }
  }

  if (ocrText.length >= 100) {
    return {
      asset_id: asset.id, filename: asset.filename, relative_path: asset.relative_path,
      extraction_method: "ocr_text", ocr_engine: ocrEngine, extracted_text: ocrText,
      page_count: numPages, char_count: ocrText.length, extraction_error: null,
      sample_thumbnail_url: sampleThumbnailUrl, asset_thumbnail_url: assetThumbnailUrl,
    };
  }

  // Step 4: AI vision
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
    }
  }

  if (aiText.length > 0) {
    return {
      asset_id: asset.id, filename: asset.filename, relative_path: asset.relative_path,
      extraction_method: "ai_vision", ocr_engine: "ai_vision", extracted_text: aiText,
      page_count: numPages, char_count: aiText.length, extraction_error: null,
      sample_thumbnail_url: sampleThumbnailUrl, asset_thumbnail_url: assetThumbnailUrl,
    };
  }

  const finalText = ocrText.length > 0 ? ocrText : rawText;
  const finalCount = finalText.length;
  const method = finalCount >= 100 ? "pdf_text" : finalCount > 0 ? "likely_scanned" : "failed";

  return {
    asset_id: asset.id, filename: asset.filename, relative_path: asset.relative_path,
    extraction_method: method, ocr_engine: ocrText.length > 0 ? ocrEngine : "embedded",
    extracted_text: finalCount > 0 ? finalText : null,
    page_count: numPages, char_count: finalCount,
    extraction_error: aiErr ? aiErr.slice(0, 500) : null,
    sample_thumbnail_url: sampleThumbnailUrl, asset_thumbnail_url: assetThumbnailUrl,
  };
}

// ── Main backfill loop ────────────────────────────────────────────────────────

export async function runPdfBackfill(
  mountRoot: string,
  aiConfig: AiConfig,
): Promise<void> {
  logger.info("PDF backfill: starting");
  let totalProcessed = 0;

  for (;;) {
    // Never throw out of this function — a claim fault here previously crashed the entire
    // agent process (exit 1) and crash-looped. Log, stop, let the next heartbeat re-trigger.
    let batch: Awaited<ReturnType<typeof api.claimPdfBackfillBatch>>;
    try {
      batch = await api.claimPdfBackfillBatch();
    } catch (e) {
      logger.error("PDF backfill: claim failed — stopping (will retry on next heartbeat)", { error: (e as Error).message });
      break;
    }

    if (batch.status !== "running") {
      logger.info("PDF backfill: stopped by server", { status: batch.status });
      break;
    }

    if (batch.assets.length === 0) {
      logger.info("PDF backfill: no more assets — complete", { totalProcessed });
      break;
    }

    logger.info("PDF backfill: batch claimed", { count: batch.assets.length, remaining: batch.remaining });

    const results: api.BackfillResult[] = [];

    for (let i = 0; i < batch.assets.length; i++) {
      const asset = batch.assets[i];
      await api.reportPdfBackfillProgress(totalProcessed + i, batch.total, asset.filename, "processing");

      try {
        const result = await processOne(asset, resolveUnderRoot(mountRoot, asset.relative_path), aiConfig);
        results.push(result);
        logger.info("PDF backfill: file done", {
          filename: asset.filename,
          method: result.extraction_method,
          chars: result.char_count,
          thumbnail: !!result.asset_thumbnail_url,
        });
      } catch (e) {
        const errMsg = (e as Error).message;
        logger.warn("PDF backfill: file failed", { filename: asset.filename, error: errMsg });
        results.push({
          asset_id: asset.id, filename: asset.filename, relative_path: asset.relative_path,
          extraction_method: "failed", extracted_text: null,
          page_count: null, char_count: 0, extraction_error: errMsg.slice(0, 500),
          sample_thumbnail_url: null, asset_thumbnail_url: null,
        });
      }
    }

    try {
      const { remaining } = await api.completePdfBackfillBatch(results);
      totalProcessed += results.length;

      await api.reportPdfBackfillProgress(totalProcessed, batch.total, null, "idle");
      logger.info("PDF backfill: batch committed", { totalProcessed, remaining });

      if (remaining <= 0) {
        logger.info("PDF backfill: all files processed", { totalProcessed });
        break;
      }
    } catch (e) {
      logger.error("PDF backfill: commit failed — stopping (will retry on next heartbeat)", { error: (e as Error).message });
      break;
    }
  }

  logger.info("PDF backfill: loop exited", { totalProcessed });
}
