/**
 * PopDAM Cloud Worker — entry point.
 *
 * Runs a continuous polling loop:
 *   1. Check admin_config.BULK_OPERATIONS for running/queued ops
 *   2. Dispatch to the appropriate handler
 *   3. Process batches until done or user stops
 *   4. Sleep WORKER_POLL_INTERVAL_MS, repeat
 *
 * Handles graceful shutdown on SIGTERM/SIGINT.
 */

import { config } from "./config.js";
import { logger } from "./logger.js";
import { flushOpenRouterCallLog } from "./openrouter-call-log.js";
import { flushProviderHealth } from "./provider-health.js";
import { tick } from "./operation-loop.js";
import { maybeEmbedPendingSearchDocuments } from "./handlers/embed-search.js";
import { maybeAutoStartErpClassify } from "./handlers/erp-auto-classify.js";
import { withDependencyTimeout } from "./bounded-dependency.js";
import { maybeWriteWorkerHeartbeat, startHeartbeatTimer } from "./worker-heartbeat.js";
import { refreshSharedAiConfig, SHARED_AI_CONFIG_REFRESH_MS } from "./shared-ai-config.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let running = true;

function shutdown(signal: string) {
  logger.info("worker: shutdown signal received", { signal });
  running = false;
  heartbeatTimer.stop();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// Timeout wrappers (withDependencyTimeout) abandon still-running work, so a
// late rejection or throw from that work must not kill the polling loop.
process.on("unhandledRejection", (reason) => {
  logger.error("worker: unhandled promise rejection (loop kept alive)", {
    error: reason instanceof Error ? reason.message : String(reason),
    stack: reason instanceof Error ? reason.stack : undefined,
  });
});
process.on("uncaughtException", (err) => {
  logger.error("worker: uncaught exception (loop kept alive)", {
    error: err.message,
    stack: err.stack,
  });
});

// A bulk operation runs inline inside tick(), so the loop-top heartbeat write
// can stay unwritten for the whole operation and trip the 5-minute production
// canary (#836). Keep the heartbeat fresh on an independent timer instead.
const heartbeatTimer = startHeartbeatTimer();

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
  logger.info("worker: connected to Supabase — polling loop started");
  await withDependencyTimeout("worker shared AI config warmup", refreshSharedAiConfig()).catch(() => null);
  const sharedAiRefreshTimer = setInterval(() => {
    void refreshSharedAiConfig();
  }, SHARED_AI_CONFIG_REFRESH_MS);
  sharedAiRefreshTimer.unref();
  await withDependencyTimeout("worker heartbeat", maybeWriteWorkerHeartbeat());

  while (running) {
    try {
      await withDependencyTimeout("worker heartbeat", maybeWriteWorkerHeartbeat());
      await tick();
      await withDependencyTimeout("search embedding maintenance", maybeEmbedPendingSearchDocuments());
      await withDependencyTimeout("ERP auto-classify check", maybeAutoStartErpClassify());
    } catch (e) {
      logger.error("worker: unhandled error in tick", {
        error: e instanceof Error ? e.message : String(e),
        stack: e instanceof Error ? e.stack : undefined,
      });
    }
    await sleep(config.pollIntervalMs);
  }

  flushOpenRouterCallLog(Date.now(), true);
  await withDependencyTimeout("provider health flush", flushProviderHealth()).catch(() => undefined);
  logger.info("worker: shutdown complete");
}

main().catch((e) => {
  logger.error("worker: fatal error", { error: e instanceof Error ? e.message : String(e) });
  process.exit(1);
});
