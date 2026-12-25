/**
 * Opens a tesseract.js worker whose failures reach the caller as rejected promises.
 *
 * Without an `errorHandler`, tesseract.js also throws every failure outside any
 * promise, which would restart the agent for one unreadable image. And when its
 * language data cannot be loaded, `createWorker` never settles at all.
 */
type CreateWorker<T> = (langs: string, oem: undefined, options: { errorHandler: (error: unknown) => void }) => Promise<T>;

/** A worker that failed to open cannot be closed, so failed attempts are kept rare. */
export const OCR_REOPEN_DELAY_MS = 10 * 60_000;
let lastFailure: { at: number; error: Error } | null = null;

export async function openOcrWorker<T>(createWorker: CreateWorker<T>, now: () => number = Date.now): Promise<T> {
  if (lastFailure && now() - lastFailure.at < OCR_REOPEN_DELAY_MS) throw lastFailure.error;
  try {
    return await new Promise<T>((resolve, reject) => {
      createWorker("eng", undefined, { errorHandler: reject }).then(resolve, reject);
    });
  } catch (error) {
    lastFailure = { at: now(), error: error instanceof Error ? error : new Error(String(error)) };
    throw lastFailure.error;
  }
}
