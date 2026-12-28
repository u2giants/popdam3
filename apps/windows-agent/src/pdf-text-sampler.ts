/**
 * PDF Text Sampler (Windows Agent)
 *
 * Per-agent by design (#708): cascade wiring and progress descriptions differ,
 * and only Windows supports the meta-direct content lease. Both agents share
 * the AI-vision cascade and batch loop.
 *
 * Reads each PDF asset from the NAS and extracts text using a cascade:
 *
 *   1. mupdf  — native text extraction (primary; robust C library)
 *   2. OCR    — Indra (tesseract.js fallback) on a mupdf-rendered page image (scanned PDFs)
 *   3. AI     — vision model from PDF_EXTRACTION_CONFIG/AI_MODELS catalog
 *
 * Reports per-file progress back to the cloud so the UI shows real-time status.
 *
 * The AI-provider cascade (ScaleDown -> OpenRouter -> direct Google/Anthropic)
 * lives in packages/agent-common/src/pdf-ai-vision.ts, shared with the bridge
 * agent's sampler (#708). This module keeps the Windows-specific extraction
 * loop: OTA-safe lazy loading of mupdf/tesseract/the Anthropic SDK (dist
 * updates may not include them) and the lease-bound directPdfVision route,
 * which the bridge sampler deliberately does not have.
 */

import { readFile, stat } from "node:fs/promises";
import { resolveUnderRoot } from "./common/path-containment.js";
import { logger } from "./common/logger.js";
import { openOcrWorker } from "./common/ocr-worker.js";
import * as api from "./api-client";
import { uploadPdfPage } from "./uploader";
import { indraPython, ocrPngWithIndra, ocrPngsWithIndra } from "./common/indra-ocr.js";
import { paidAiHoldReason, renderPdfPagesForIndra, supplementWithIndra } from "./common/indra-first.js";
import { callPdfAiVision } from "./common/pdf-ai-vision.js";
import { runPdfSampleBatch, type FileProgressEntry, type PdfSampleAsset, type PdfTextSampleResult } from "./common/pdf-sample-batch.js";
export type { PdfSampleAsset, PdfTextSampleResult } from "./common/pdf-sample-batch.js";

// OTA-safe: mupdf, tesseract.js, and @anthropic-ai/sdk are only available after
// a full installer run, not OTA dist updates. Load them lazily inside the function.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const dynamicImport = new Function("m", "return import(m)") as (m: string) => Promise<any>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function tryRequire(mod: string): any | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(mod);
  } catch {
    return null;
  }
}

export interface AiModelDef {
  id: string;
  provider: string;
  apiModel: string;
  capabilities: string[];
}

export interface AiConfig {
  models: AiModelDef[];
  pdf_extraction: { ai_vision_model_id: string } | null;
  googleApiKey: string;
  anthropicApiKey: string;
  /** OpenRouter API key — if set, all AI vision calls go through openrouter.ai */
  openRouterApiKey?: string;
  /** OpenAI direct key and routing switch for openai/* models. */
  openAiApiKey?: string;
  openAiRoute?: "direct" | "openrouter";
  /** ScaleDown API key — used when the selected model is a scaledown/ id */
  scaleDownApiKey?: string;
  straitlyApiKey?: string;
  /** Per-task model overrides from AI_TASK_MODELS admin config */
  aiTaskModels?: Record<string, string>;
  /** admin_config.AI_MODEL_POOL from agent-api; enforced before any AI call. */
  modelPool?: unknown;
  /** Server-side Meta route: the PopSG content lease, or PopDAM's own PDF work by default. */
  directPdfVision?: (page: Buffer, model: string) => Promise<string>;
}

export const PDF_SIZE_LIMIT_BYTES = 100 * 1024 * 1024;
export function exceedsPdfSizeLimit(size: number): boolean { return size > PDF_SIZE_LIMIT_BYTES; }

// ── AI vision call ────────────────────────────────────────────────────────────

export async function callAiVision(pngBuffer: Buffer, aiConfig: AiConfig): Promise<string> {
  return callPdfAiVision(pngBuffer, aiConfig, {
    // OTA dist updates may not include the SDK; keep loading it lazily.
    loadAnthropicSdk: () => tryRequire("@anthropic-ai/sdk"),
    // Lease-bound server route for PopSG direct Meta selections; without an
    // active lease the shared cascade fails closed.
    directPdfVision: aiConfig.directPdfVision,
    metaDirectUnavailableMessage: "Direct PDF transcription requires a server-side content lease",
  });
}

// ── Progress reporter (fire-and-forget) ──────────────────────────────────────

async function reportProgress(
  processed: number,
  total: number,
  currentFile: string | null,
  currentStep: string | null,
  fileResults: FileProgressEntry[],
  error?: string,
): Promise<void> {
  try {
    await api.reportPdfTextSampleProgress({
      processed,
      total,
      current_file: currentFile,
      current_step: currentStep,
      file_results: fileResults.slice(-25), // keep last 25 for UI
      ...(error ? { error } : {}),
    });
  } catch (e) {
    logger.warn("PDF text sample: progress report failed (non-fatal)", {
      error: (e as Error).message,
    });
  }
}

// ── Process a single PDF ─────────────────────────────────────────────────────

async function processSinglePdf(
  asset: PdfSampleAsset,
  fullPath: string,
  aiConfig: AiConfig,
  index: number,
  total: number,
  fileResults: FileProgressEntry[],
): Promise<PdfTextSampleResult> {
  // Report: starting this file
  await reportProgress(index, total, asset.filename, "reading", fileResults);

  const fileStat = await stat(fullPath);
  if (exceedsPdfSizeLimit(fileStat.size)) {
    return {
      asset_id: asset.id, filename: asset.filename, relative_path: asset.relative_path,
      extraction_method: "skipped", extracted_text: null, page_count: null,
      char_count: 0, extraction_error: null, skip_reason: "file_over_100mb",
    };
  }

  const buffer = await readFile(fullPath);

  let text = "";
  let numPages: number | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mupdfRef: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mupdfDoc: any = null;

  let pngBuffer: Buffer | null = null;
  try {
    // ── Step 1: mupdf text extraction ───────────────────────────────────
    await reportProgress(index, total, asset.filename, "mupdf", fileResults);
    try {
      mupdfRef = await dynamicImport("mupdf").catch(() => null);
      if (!mupdfRef) throw new Error("mupdf not installed");
      mupdfDoc = mupdfRef.Document.openDocument(buffer, "application/pdf");
      numPages = mupdfDoc.countPages();
      const parts: string[] = [];
      for (let p = 0; p < (numPages ?? 0); p++) {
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
      text = parts.join("\n").trim();
    } catch (mupdfErr) {
      logger.warn("PDF text sample: mupdf text extraction failed", {
        filename: asset.filename,
        error: (mupdfErr as Error).message,
      });
    }

    if (text.length < 100) {
      // ── Step 2: render page 0 to PNG ────────────────────────────────────
      await reportProgress(index, total, asset.filename, "rendering", fileResults);
      try {
        if (!mupdfRef) mupdfRef = await dynamicImport("mupdf").catch(() => null);
        if (mupdfRef) {
          if (!mupdfDoc) {
            mupdfDoc = mupdfRef.Document.openDocument(buffer, "application/pdf");
            numPages = mupdfDoc.countPages();
          }
          const page = mupdfDoc.loadPage(0);
          try {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const pixmap = page.toPixmap([2, 0, 0, 2, 0, 0] as any, mupdfRef.ColorSpace.DeviceRGB, false);
            try {
              pngBuffer = Buffer.from(pixmap.asPNG() as Uint8Array);
            } finally {
              pixmap.destroy?.();
            }
          } finally {
            page.destroy?.();
          }
        }
      } catch (renderErr) {
        logger.warn("PDF text sample: mupdf page render failed", {
          filename: asset.filename, error: (renderErr as Error).message,
        });
      }
    }
  } finally {
    mupdfDoc?.destroy?.();
  }

  const charCount = text.length;

  if (charCount >= 100) {
    // Owner rule 2026-12-09: Indra reads every PDF; only lines it adds are kept.
    const sup = await supplementWithIndra(asset.filename, text, indraPython(), async (max) => renderPdfPagesForIndra(mupdfRef, buffer, max), ocrPngsWithIndra);
    if (sup.error) logger.warn("PDF text: Indra supplement skipped", { filename: asset.filename, error: sup.error });
    logger.info("PDF text sample: extracted via mupdf text", {
      filename: asset.filename, chars: charCount, pages: numPages,
    });
    return {
      asset_id: asset.id, filename: asset.filename, relative_path: asset.relative_path,
      extraction_method: "pdf_text", ocr_engine: sup.ocrEngine, extracted_text: sup.text,
      page_count: numPages, char_count: sup.text.length, extraction_error: null,
    };
  }

  let thumbnailUrl: string | undefined;
  if (pngBuffer) {
    try {
      thumbnailUrl = await uploadPdfPage(asset.id, 0, pngBuffer);
    } catch (uploadErr) {
      logger.warn("PDF text sample: thumbnail upload failed (non-fatal)", {
        filename: asset.filename, error: (uploadErr as Error).message,
      });
    }
  }

  // ── Step 3: OCR via Indra (tesseract.js only where Indra is not installed) ────────────────────────────────────
  let ocrText = "";
  let ocrEngine: "indra" | "tesseract" = "indra";
  let indraRead = false;
  if (pngBuffer) {
    await reportProgress(index, total, asset.filename, "ocr", fileResults);
    const indra = indraPython();
    let indraFailed = false;
    if (indra) {
      try {
        ocrText = await ocrPngWithIndra(indra, pngBuffer);
        indraRead = true;
      } catch (e) {
        indraFailed = true;
        logger.warn("PDF text sample: Indra OCR failed, falling back to tesseract.js", { filename: asset.filename, error: (e as Error).message });
      }
    }
    if (!indra || indraFailed) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const tesseractLib: any = await dynamicImport("tesseract.js").catch(() => null);
        if (!tesseractLib) throw new Error("tesseract.js not installed");
        const worker = await openOcrWorker<any>(tesseractLib.createWorker);
        const ocrResult = await worker.recognize(pngBuffer).finally(() => worker.terminate());
        ocrText = (ocrResult.data.text as string).trim();
        ocrEngine = "tesseract";
      } catch (ocrErr) {
        logger.warn("PDF text sample: OCR failed", { filename: asset.filename, error: (ocrErr as Error).message });
      }
    }
  }

  if (ocrText.length >= 100) {
    logger.info("PDF text sample: extracted via OCR", {
      filename: asset.filename, chars: ocrText.length,
    });
    return {
      asset_id: asset.id, filename: asset.filename, relative_path: asset.relative_path,
      extraction_method: "ocr_text", ocr_engine: ocrEngine, extracted_text: ocrText,
      page_count: numPages, char_count: ocrText.length, extraction_error: null,
      thumbnail_url: thumbnailUrl,
    };
  }

  // ── Step 4: AI vision ───────────────────────────────────────────────
  let aiText = "";
  let aiErrMsg = "";
  const paidAiHeld = pngBuffer ? paidAiHoldReason(indraRead) : null;
  if (paidAiHeld) {
    aiErrMsg = paidAiHeld;
    logger.warn("PDF text sample: AI vision not called", { filename: asset.filename, reason: paidAiHeld });
  } else if (pngBuffer) {
    await reportProgress(index, total, asset.filename, "ai_vision", fileResults);
    try {
      aiText = await callAiVision(pngBuffer, {
        ...aiConfig,
        directPdfVision: aiConfig.directPdfVision ?? ((page, model) => api.transcribePdfPage(asset.id, page, model)),
      });
    } catch (aiErr) {
      aiErrMsg = (aiErr as Error).message;
      logger.warn("PDF text sample: AI vision failed", {
        filename: asset.filename, error: aiErrMsg,
      });
    }
  }

  if (aiText.length > 0) {
    logger.info("PDF text sample: extracted via AI vision", {
      filename: asset.filename, chars: aiText.length,
    });
    return {
      asset_id: asset.id, filename: asset.filename, relative_path: asset.relative_path,
      extraction_method: "ai_vision", ocr_engine: "ai_vision", extracted_text: aiText,
      page_count: numPages, char_count: aiText.length, extraction_error: null,
      thumbnail_url: thumbnailUrl,
    };
  }

  const finalText = ocrText.length > 0 ? ocrText : text;
  const finalCount = finalText.length;
  const method: "pdf_text" | "likely_scanned" | "failed" =
    finalCount >= 100 ? "pdf_text" : finalCount > 0 ? "likely_scanned" : "failed";

  return {
    asset_id: asset.id, filename: asset.filename, relative_path: asset.relative_path,
    extraction_method: method, ocr_engine: ocrText.length > 0 ? ocrEngine : "embedded",
    extracted_text: finalCount > 0 ? finalText : null,
    page_count: numPages, char_count: finalCount,
    extraction_error: aiErrMsg ? aiErrMsg.slice(0, 500) : null,
    thumbnail_url: thumbnailUrl,
  };
}

// ── Main sampler ──────────────────────────────────────────────────────────────

export async function runPdfTextSample(
  assets: PdfSampleAsset[],
  mountRoot: string,
  aiConfig: AiConfig,
): Promise<void> {
  if (assets.length === 0) {
    logger.info("PDF text sample: no assets to process");
    return;
  }

  logger.info("PDF text sample: starting", { count: assets.length, mountRoot });

  await runPdfSampleBatch(assets, {
    resolvePath: (relativePath) => resolveUnderRoot(mountRoot, relativePath),
    process: (asset, fullPath, index, previous) => processSinglePdf(asset, fullPath, aiConfig, index, assets.length, previous),
    progress: reportProgress,
    complete: api.completePdfTextSample,
    describeResult: (asset, result) => {
      return {
        filename: asset.filename,
        status: result.extraction_method === "failed" ? "failed" : "success",
        method: result.extraction_method,
        chars: result.char_count,
        error: result.extraction_error ?? undefined,
      };
    },
  });
}
