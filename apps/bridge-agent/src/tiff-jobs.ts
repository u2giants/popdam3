/** The queue behind Settings → File Health → TIFF Compression, one job at a time. */
import { shouldSkipPath } from "@popdam/path-filters";
import type { TiffJob } from "./api-client.js";
import { resolveUnderRoot } from "./common/path-containment.js";
import { logger } from "./common/logger.js";
import { compressTiff, deleteKeptOriginal, failed, type TiffJobResult } from "./tiff-compress.js";

const TIFF_POLL_MS = 10_000;

export async function runTiffJob(job: TiffJob, mountRoot: string): Promise<TiffJobResult> {
  if (shouldSkipPath(job.relative_path, logger.warn)) return failed("Skipped: excluded by path filter");
  let filePath: string;
  try {
    filePath = resolveUnderRoot(mountRoot, job.relative_path);
  } catch (e) {
    return failed((e as Error).message.slice(0, 500));
  }
  if (job.mode === "delete") return await deleteKeptOriginal(filePath);
  if (job.mode !== "test" && job.mode !== "process") return failed(`Unknown kind of job: ${job.mode}`);
  const result = await compressTiff(filePath, job.mode);
  // This server cannot read a creation date, but a rewrite in place never changes it.
  return result.success && job.file_created_at ? { ...result, new_file_created_at: job.file_created_at } : result;
}

export interface TiffQueue {
  claim(afterStart: boolean): Promise<TiffJob | null>;
  complete(job: TiffJob, result: TiffJobResult): Promise<void>;
}

/** Take and run jobs until none is left. The first claim after a start also releases jobs the last run left behind. */
export function createTiffWorker(queue: TiffQueue, mountRoot: () => string, setBusy: (busy: boolean) => void) {
  let afterStart = true;
  return async () => {
    for (;;) {
      const job = await queue.claim(afterStart);
      afterStart = false;
      if (!job) return;
      setBusy(true);
      try {
        logger.info("TIFF job started", { jobId: job.id, mode: job.mode });
        const result = await runTiffJob(job, mountRoot());
        await queue.complete(job, result);
        logger.info("TIFF job finished", { jobId: job.id, mode: job.mode, success: result.success, error: result.error });
      } finally {
        setBusy(false);
      }
    }
  };
}

export function startTiffJobs(work: () => Promise<void>): void {
  const loop = async () => {
    try {
      await work();
    } catch (e) {
      logger.warn("TIFF jobs paused", { error: (e as Error).message });
    }
    setTimeout(loop, TIFF_POLL_MS);
  };
  setTimeout(loop, TIFF_POLL_MS);
}
