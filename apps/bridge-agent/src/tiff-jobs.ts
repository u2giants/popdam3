/** The queue behind Settings → File Health → TIFF Compression, one job at a time. */
import { shouldSkipPath } from "@popdam/path-filters";
import type { TiffJob } from "./api-client.js";
import { resolveUnderRoot } from "./common/path-containment.js";
import { logger } from "./common/logger.js";
import { compressTiff, deleteKeptOriginal, failed, recoverInterrupted, type TiffJobResult } from "./tiff-compress.js";

const TIFF_POLL_MS = 10_000;

/** Tells the sync that a compressed file changed (#2543); null when no network login is set. */
export type TellSync = ((relativePath: string) => Promise<void>) | null;

export async function runTiffJob(job: TiffJob, mountRoot: string, tellSync: TellSync = null): Promise<TiffJobResult> {
  if (shouldSkipPath(job.relative_path, logger.warn)) return failed("Skipped: excluded by path filter");
  let filePath: string;
  try {
    filePath = resolveUnderRoot(mountRoot, job.relative_path);
  } catch (e) {
    return failed((e as Error).message.slice(0, 500));
  }
  if (job.interrupted && job.mode !== "delete") return await recoverInterrupted(filePath);
  if (job.interrupted) return failed("The agent restarted during this job. Run it again");
  if (job.mode === "delete") return await deleteKeptOriginal(filePath);
  if (job.mode !== "test" && job.mode !== "process") return failed(`Unknown kind of job: ${job.mode}`);
  const result = await compressTiff(filePath, job.mode);
  if (result.success && tellSync) {
    // The file itself is right, so the job did not fail. The second server follows at the next save.
    await tellSync(job.relative_path).catch((e) =>
      logger.warn("The second file server was not told about a compressed TIFF", { jobId: job.id, error: (e as Error).message }));
  }
  // This server cannot read a creation date, but a rewrite in place never changes it.
  return result.success && job.file_created_at ? { ...result, new_file_created_at: job.file_created_at } : result;
}

export interface TiffQueue {
  claim(recover: boolean): Promise<TiffJob | null>;
  complete(job: TiffJob, result: TiffJobResult): Promise<void>;
}

/**
 * Take and run jobs until none is left. After a start, or a claim whose answer was lost,
 * the next claim first asks for a job this agent left unfinished. A result is kept until
 * the server has taken it: without it, the original that a test kept would be forgotten.
 */
export function createTiffWorker(
  queue: TiffQueue, mountRoot: () => string, setBusy: (busy: boolean) => void, tellSync: TellSync = null,
) {
  let recover = true;
  let unreported: { job: TiffJob; result: TiffJobResult } | null = null;
  return async () => {
    for (;;) {
      if (unreported) {
        const { job, result } = unreported;
        try {
          await queue.complete(job, result);
          logger.info("TIFF job finished", { jobId: job.id, mode: job.mode, success: result.success, error: result.error });
        } catch (e) {
          if ((e as { status?: number }).status !== 400) throw e;
          logger.error("The server refused the result of a TIFF job", { jobId: job.id, error: (e as Error).message });
        }
        unreported = null;
      }
      const asked = recover;
      recover = true;
      const job = await queue.claim(asked);
      recover = job?.interrupted === true;
      if (!job) return;
      setBusy(true);
      try {
        logger.info("TIFF job started", { jobId: job.id, mode: job.mode, interrupted: job.interrupted === true });
        unreported = { job, result: await runTiffJob(job, mountRoot(), tellSync) };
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
