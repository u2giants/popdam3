/**
 * One worker at a time. During a release Railway starts the new worker before it
 * stops the old one, and the old one may need minutes to finish its batch. Both
 * would otherwise run the same job, so a starting worker waits until the previous
 * one says it has left, or has been silent long enough to be gone.
 */
import { withDependencyTimeout } from "./bounded-dependency.js";
import { logger } from "./logger.js";
import { isStopping, sleepUnlessStopping } from "./shutdown.js";
import { db } from "./supabase.js";
import { WORKER_HEARTBEAT_KEY, WORKER_INSTANCE, type WorkerHeartbeat } from "./worker-heartbeat.js";

/** Two missed one-minute heartbeats and a margin: a worker this quiet was killed. */
export const PREVIOUS_WORKER_SILENT_MS = 150_000;
/** Longer than Railway's drain time (.railway/railway.ts), after which the old worker is killed. */
export const HANDOVER_LIMIT_MS = 12 * 60_000;
const HANDOVER_POLL_MS = 2_000;

/** True while the stored heartbeat shows a different worker that may still be saving work. */
export function previousWorkerActive(beat: WorkerHeartbeat | null, nowMs: number, self = WORKER_INSTANCE): boolean {
  // Older releases have no instance ID and must age out like any other worker.
  if (!beat || beat.instance === self || beat.status === "stopped") return false;
  const at = Date.parse(beat.updated_at);
  return Number.isFinite(at) && nowMs - at < PREVIOUS_WORKER_SILENT_MS;
}

async function readHeartbeat(): Promise<WorkerHeartbeat | null> {
  const { data, error } = await withDependencyTimeout("worker handover check",
    db().from("admin_config").select("value").eq("key", WORKER_HEARTBEAT_KEY).maybeSingle());
  if (error) throw new Error(error.message);
  return (data?.value as WorkerHeartbeat | undefined) ?? null;
}

/** Returns once this worker may take jobs, or a stop was requested. Never waits much past the limit. */
export async function waitForPreviousWorker(
  read: () => Promise<WorkerHeartbeat | null> = readHeartbeat,
  wait: (ms: number) => Promise<void> = sleepUnlessStopping,
  now: () => number = Date.now,
): Promise<void> {
  const startedAt = now();
  let announced = false;
  while (!isStopping()) {
    let active = true;
    try {
      active = previousWorkerActive(await read(), now());
    } catch (error) {
      logger.warn("worker: handover check failed; trying again", { error: String(error) });
    }
    const waitedMs = now() - startedAt;
    if (!active) {
      if (announced) logger.info("worker: previous worker has left", { waited_ms: waitedMs });
      return;
    }
    if (waitedMs >= HANDOVER_LIMIT_MS) {
      logger.error("worker: could not confirm that the previous worker has left; starting anyway", { waited_ms: waitedMs });
      return;
    }
    if (!announced) logger.info("worker: waiting for the previous worker to finish its batch");
    announced = true;
    await wait(HANDOVER_POLL_MS);
  }
}
