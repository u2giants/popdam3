import type { StyleGuidePdfTextJob } from "./common/agent-contract.js";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { renderPdfPagesForIndra } from "./common/indra-first.js";
import { indraPython, ocrPngsWithIndra } from "./common/indra-ocr.js";
import { logger } from "./common/logger.js";
import * as api from "./api-client";
import { dynamicImport, processOne } from "./pdf-backfill";
import type { AiConfig } from "./pdf-text-sampler";
import { addInsidePages, needsInsidePages } from "./style-guide-inside-pages";
import { type PdfExtractionLike, toStyleGuidePdfOutcome } from "./style-guide-pdf-outcome";

/**
 * Render jobs wait while this runs. After this long no new batch is claimed; the run
 * stays "running", so the first heartbeat with no render job active continues it.
 */
export const PASS_BUDGET_MS = 10 * 60_000;

async function readInsidePages(cover: PdfExtractionLike, filename: string, resolveFile: () => string): Promise<PdfExtractionLike> {
  if (!needsInsidePages(cover)) return cover;
  const startedAt = Date.now();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let source: Promise<[any, Buffer]> | null = null;
  const result = await addInsidePages(cover, {
    indra: indraPython(),
    render: async (firstPage, maxPages) => {
      source ??= Promise.all([dynamicImport("mupdf"), readFile(resolveFile())]);
      const [mupdf, buffer] = await source;
      return renderPdfPagesForIndra(mupdf, buffer, maxPages, firstPage);
    },
    ocr: ocrPngsWithIndra,
  });
  logger.info("PopSG PDF extraction: inside pages read", {
    filename,
    pages: cover.page_count,
    chars: result.extracted_text?.length ?? 0,
    seconds: Math.round((Date.now() - startedAt) / 1000),
    error: result.extraction_error,
  });
  return result;
}

export async function runStyleGuidePdfBackfill(
  agentId: string,
  resolvePath: (relativePath: string) => string,
  aiConfig: AiConfig,
): Promise<void> {
  logger.info("PopSG PDF extraction: starting");
  const startedAt = Date.now();
  let processed = 0;

  while (Date.now() - startedAt < PASS_BUDGET_MS) {
    let jobs: StyleGuidePdfTextJob[];
    try {
      jobs = await api.claimStyleGuidePdfText(agentId, !!indraPython());
    } catch (error) {
      logger.error("PopSG PDF extraction: claim failed; stopping until the next heartbeat", {
        error: (error as Error).message,
      });
      break;
    }
    if (jobs.length === 0) break;

    // Every cover first: paid AI may read a cover only while the 15-minute claim is
    // live, and the inside pages of ten guides can take longer than that.
    const covers: Array<{ job: StyleGuidePdfTextJob; cover: PdfExtractionLike }> = [];
    for (const job of jobs) {
      if (job.cover) {
        const [method, ...reason] = job.cover.extraction_method.split(": ");
        covers.push({ job, cover: { ...job.cover, extraction_method: method, extraction_error: reason.join(": ") || null } });
        continue;
      }
      try {
        const cover = await processOne(
          {
            id: job.style_guide_file_id,
            filename: basename(job.relative_path),
            relative_path: job.relative_path,
            needs_thumbnail: false,
          },
          resolvePath(job.relative_path),
          { ...aiConfig, directPdfVision: (page, model) => api.transcribeStyleGuidePdfPage(job, page, model) },
          false,
        );
        covers.push({ job, cover });
      } catch (error) {
        covers.push({
          job,
          cover: {
            extraction_method: "failed",
            extracted_text: null,
            page_count: null,
            extraction_error: (error as Error).message.slice(0, 500) || "Unexpected extraction failure",
          },
        });
      }
    }

    try {
      // Saved one by one, so a restart never loses a guide that was already read.
      for (const { job, cover } of covers) {
        const read = await readInsidePages(cover, basename(job.relative_path), () => resolvePath(job.relative_path));
        if (needsInsidePages(cover)) read.extraction_method += "+inside";
        await api.completeStyleGuidePdfText([{
          style_guide_file_id: job.style_guide_file_id,
          content_identity: job.content_identity,
          ...toStyleGuidePdfOutcome(read),
        }]);
        processed += 1;
      }
      logger.info("PopSG PDF extraction: batch committed", { processed, batch: covers.length });
    } catch (error) {
      logger.error("PopSG PDF extraction: completion failed; stopping until the next heartbeat", {
        error: (error as Error).message,
      });
      break;
    }
  }

  logger.info("PopSG PDF extraction: loop exited", { processed });
}
