import { logger } from "./common/logger.js";

/** Timers ignore return values, so handle a task rejection before it escapes. */
export function backgroundCallback(name: string, work: () => Promise<void>): () => void {
  return () => {
    work().catch((error: unknown) => {
      logger.error(`${name} failed`, {
        error: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
      });
    });
  };
}
