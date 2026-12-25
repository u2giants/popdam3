/**
 * After an uncaught exception the program may be in any state, so it saves what
 * only it knows and exits for Railway to restart it. A rejected promise is
 * different: timeouts abandon slow work on purpose, so late rejections are
 * expected here. They are logged and the worker carries on.
 */
import { logger } from "./logger.js";
import { requestStop } from "./shutdown.js";

export const CRASH_SAVE_LIMIT_MS = 5_000;

export function installCrashHandlers(saveBeforeExit: () => Promise<void>): void {
  process.on("unhandledRejection", (reason) => {
    logger.error("worker: unhandled promise rejection (loop kept alive)", {
      error: reason instanceof Error ? reason.message : String(reason),
      stack: reason instanceof Error ? reason.stack : undefined,
    });
  });
  let crashing = false;
  process.on("uncaughtException", (err) => {
    logger.error("worker: uncaught exception; restarting", { error: err?.message ?? String(err), stack: err?.stack });
    if (crashing) return;
    crashing = true;
    // Also covers the main loop reaching its own exit first: Railway restarts only a failed exit.
    process.exitCode = 1;
    requestStop();
    setTimeout(() => process.exit(1), CRASH_SAVE_LIMIT_MS);
    void Promise.resolve().then(saveBeforeExit)
      .catch((e) => logger.error("worker: save before restart failed", { error: String(e) }))
      .finally(() => process.exit(1));
  });
}
