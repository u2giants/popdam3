import { randomUUID } from "node:crypto";
import { db } from "./supabase.js";
import { logger } from "./logger.js";
import { withDependencyTimeout } from "./bounded-dependency.js";
import { asJson } from "./db-values.js";

const HEARTBEAT_INTERVAL_MS = 60_000;
let lastHeartbeatAt = 0;

export const WORKER_HEARTBEAT_KEY = "WORKER_HEARTBEAT";
/** This process. A restart or a release is a new instance. */
export const WORKER_INSTANCE = randomUUID();

export interface WorkerHeartbeat {
  status: "running" | "stopped";
  sha: string | null;
  /** Absent in heartbeats written before December 2026. */
  instance?: string;
  updated_at: string;
}

async function writeHeartbeat(status: WorkerHeartbeat["status"], now: Date): Promise<void> {
  const updatedAt = now.toISOString();
  const value: WorkerHeartbeat = {
    status,
    sha: process.env.RAILWAY_GIT_COMMIT_SHA || process.env.GIT_COMMIT_SHA || null,
    instance: WORKER_INSTANCE,
    updated_at: updatedAt,
  };
  const { error } = await db().from("admin_config").upsert({ key: WORKER_HEARTBEAT_KEY, value: asJson(value), updated_at: updatedAt });
  if (error) throw new Error(`Worker heartbeat failed: ${error.message}`);
}

/**
 * Tell the next worker that this one has saved everything and takes no more jobs.
 * A worker that never took over leaves the record alone: it is the previous worker's.
 */
export async function reportWorkerStopped(): Promise<void> {
  if (lastHeartbeatAt !== 0) await writeHeartbeat("stopped", new Date());
}

export function heartbeatDue(nowMs: number, previousMs = lastHeartbeatAt): boolean {
  return previousMs === 0 || nowMs - previousMs >= HEARTBEAT_INTERVAL_MS;
}

export async function maybeWriteWorkerHeartbeat(now = new Date()): Promise<void> {
  if (!heartbeatDue(now.getTime())) return;
  await writeHeartbeat("running", now);
  lastHeartbeatAt = now.getTime();
}

export interface WorkerHeartbeatTimer {
  stop(): void;
}

/**
 * Keep the worker heartbeat fresh independently of the operation loop. A bulk
 * operation runs inline inside tick(), so the loop-top heartbeat write can stay
 * unwritten for the whole operation and trip the 5-minute production canary
 * (#836). This timer refreshes it even while a tick never returns.
 */
export function startHeartbeatTimer(
  write: () => Promise<void> = maybeWriteWorkerHeartbeat,
  intervalMs = HEARTBEAT_INTERVAL_MS,
): WorkerHeartbeatTimer {
  const timer = setInterval(() => {
    void withDependencyTimeout("worker heartbeat", write())
      .catch((error) => logger.warn("worker: interval heartbeat failed", { error: String(error) }));
  }, intervalMs);
  timer.unref?.();
  return { stop: () => clearInterval(timer) };
}
