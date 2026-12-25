import { channel } from "node:diagnostics_channel";
import type { Worker } from "node:worker_threads";

/**
 * Opens a tesseract.js worker whose failures reach the caller as rejected promises.
 *
 * Without an `errorHandler`, tesseract.js also throws every failure outside any
 * promise, which would restart the agent for one unreadable image. And when its
 * language data cannot be loaded, `createWorker` never settles at all.
 */
type CreateWorker<T> = (langs: string, oem: undefined, options: { errorHandler: (error: unknown) => void }) => Promise<T>;

export async function openOcrWorker<T>(createWorker: CreateWorker<T>): Promise<T> {
  // Tesseract 5 starts its thread synchronously but only returns a handle after
  // initialization. Observe just that call, never other jobs while awaiting it.
  const threads = channel("worker_threads");
  let thread: Worker | undefined;
  const capture = (message: unknown) => { thread = (message as { worker: Worker }).worker; };
  try {
    return await new Promise<T>((resolve, reject) => {
      threads.subscribe(capture);
      try {
        createWorker("eng", undefined, { errorHandler: reject }).then(resolve, reject);
      } finally {
        threads.unsubscribe(capture);
      }
    });
  } catch (error) {
    await thread?.terminate();
    throw error instanceof Error ? error : new Error(String(error));
  }
}
