/**
 * PopDAM Cloud Worker — entry point.
 *
 * Runs a continuous polling loop:
 *   1. Check admin_config.BULK_OPERATIONS for running/queued ops
 *   2. Dispatch to the appropriate handler
 *   3. Process batches until done or user stops
 *   4. Sleep WORKER_POLL_INTERVAL_MS, repeat
 *
 * On SIGTERM or SIGINT it finishes and saves the batch in progress, then exits.
 */

import { config } from "./config.js";
import { logger } from "./logger.js";
import { flushOpenRouterCallLog } from "./openrouter-call-log.js";
import { flushProviderHealth } from "./provider-health.js";
import { tick } from "./operation-loop.js";
import { maybeEmbedPendingSearchDocuments } from "./handlers/embed-search.js";
import { maybeAutoStartErpClassify } from "./handlers/erp-auto-classify.js";
import { withDependencyTimeout } from "./bounded-dependency.js";
import { installCrashHandlers } from "./crash.js";
import { saveHeldAcknowledgements } from "./operation-submission.js";
import { isStopping, requestStop, sleepUnlessStopping } from "./shutdown.js";
import { waitForPreviousWorker } from "./worker-handover.js";
import { maybeWriteWorkerHeartbeat, reportWorkerStopped, startHeartbeatTimer } from "./worker-heartbeat.js";
import { refreshSharedAiConfig, SHARED_AI_CONFIG_REFRESH_MS } from "./shared-ai-config.js";

function shutdown(signal: string) {
  logger.info("worker: shutdown signal received", { signal });
  requestStop();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

let savedBeforeExit: Promise<void> | undefined;
/** Runs once: after a crash the main loop may also reach its end while the crash handler saves. */
function saveBeforeExit(): Promise<void> {
  return (savedBeforeExit ??= saveOwnState());
}

/** Save what only this process knows, before it ends for any reason. */
async function saveOwnState(): Promise<void> {
  flushOpenRouterCallLog(Date.now(), true);
  await saveHeldAcknowledgements().catch((e) => logger.error("worker: held acknowledgement save failed", { error: String(e) }));
  await withDependencyTimeout("provider health flush", flushProviderHealth()).catch(() => undefined);
  await withDependencyTimeout("worker stopped report", reportWorkerStopped())
    .catch((e) => logger.warn("worker: stopped report failed; the next worker waits until this one has been silent", { error: String(e) }));
}

installCrashHandlers(saveBeforeExit);

async function main() {
  logger.info("worker: starting", {
    supabase_url: config.supabaseUrl,
    poll_interval_ms: config.pollIntervalMs,
    ai_batch_size: config.aiBatchSize,
    ai_batch_concurrency: config.aiBatchConcurrency,
  });

  // Verify Supabase connection
  const { db } = await import("./supabase.js");
  const { error: pingErr } = await withDependencyTimeout(
    "worker startup Supabase check",
    db().from("admin_config").select("key").limit(1),
  );
  if (pingErr) {
    logger.error("worker: Supabase connection failed", { error: pingErr.message });
    process.exit(1);
  }
  // Until the previous worker has left, the heartbeat record is its record.
  await waitForPreviousWorker();
  if (isStopping()) {
    logger.info("worker: shutdown complete");
    process.exit();
  }
  // A bulk operation runs inline inside tick(), so the loop-top heartbeat write
  // can stay unwritten for the whole operation and trip the 5-minute production
  // canary (#836). Keep the heartbeat fresh on an independent timer instead. It
  // keeps running while the last batch finishes, so the next worker keeps waiting.
  const heartbeatTimer = startHeartbeatTimer();
  logger.info("worker: connected to Supabase — polling loop started");
  await withDependencyTimeout("worker shared AI config warmup", refreshSharedAiConfig()).catch(() => null);
  const sharedAiRefreshTimer = setInterval(() => {
    void refreshSharedAiConfig();
  }, SHARED_AI_CONFIG_REFRESH_MS);
  sharedAiRefreshTimer.unref();
  await withDependencyTimeout("worker heartbeat", maybeWriteWorkerHeartbeat());

  while (!isStopping()) {
    try {
      await withDependencyTimeout("worker heartbeat", maybeWriteWorkerHeartbeat());
      await tick();
      if (isStopping()) break;
      await withDependencyTimeout("search embedding maintenance", maybeEmbedPendingSearchDocuments());
      await withDependencyTimeout("ERP auto-classify check", maybeAutoStartErpClassify());
    } catch (e) {
      logger.error("worker: unhandled error in tick", {
        error: e instanceof Error ? e.message : String(e),
        stack: e instanceof Error ? e.stack : undefined,
      });
    }
    await sleepUnlessStopping(config.pollIntervalMs);
  }

  heartbeatTimer.stop();
  await saveBeforeExit();
  logger.info("worker: shutdown complete");
  // Abandoned work may still hold the process open past the drain time.
  process.exit();
}

main().catch((e) => {
  logger.error("worker: fatal error", { error: e instanceof Error ? e.message : String(e) });
  process.exit(1);
});
