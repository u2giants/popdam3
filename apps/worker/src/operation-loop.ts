/**
 * Operation loop — polls admin_config.BULK_OPERATIONS, dispatches to handlers,
 * persists state after each batch.
 *
 * Ports orchestration logic from supabase/functions/bulk-job-runner/index.ts.
 *
 * Key differences from bulk-job-runner:
 *   - No 45s time budget — processes until done or stopped
 *   - Bounded, persisted auto-resume backoff for transient failures
 *   - No HTTP round-trips to admin-api or ai-tag edge functions
 *   - Checks for user interruption every 10 batches (same threshold)
 *   - Stale lock detection: same 10-minute threshold
 */

import { logger } from "./logger.js";
import { runOperation } from "./operation-run.js";
import {
  chooseRun, loadOperations, markStaleRuns, promoteQueued, resumeInterrupted, runMaintenance, yieldParallelTagging,
} from "./operation-schedule.js";
import { activeJobs, beginTurn, endTurn, setTurnLimit } from "./operation-turns.js";
import { isStopping } from "./shutdown.js";

export { dispatch, scopeSingleAssetTag } from "./operation-dispatch.js";
export { buildResultMessage, detectFailureKillSwitch, mergeProgress, qualifyRebuildRowCounts } from "./operation-progress.js";
export { operationBatchLimit } from "./operation-run.js";
export { getLane, runningTagConflict, STALE_RUN_MINUTES, STALE_RUN_MS } from "./operation-schedule.js";
export {
  classifyError, interruptionReason, needsWaitHeartbeat, nextAutoResumeAt, normalizeBatchError, persistOpState,
  providerJobErrorState, rebuildCursorReceipt, WAIT_HEARTBEAT_MS,
} from "./operation-state.js";
export {
  awaitsNotSubmittedReset, boundProviderReceipt, clearCompletedJobNow, failDefinitivelyRejectedSubmission,
  failNeverSentSubmission, forgetSubmissionState, holdReceiptAfterPreSubmissionFailure, holdsAcceptedAcknowledgement,
  holdsSubmissionReceipt, isProtectedExternalJob, leaseCoversAnotherAttempt, MAX_PRE_SUBMISSION_RETRIES,
  PRE_SUBMISSION_RETRY_MIN_LEASE_MS, reconcileHeldAcknowledgement, refreshBoundProviderAccount, releaseReceiptAfterPost,
  remainingLeaseMs, rememberSubmissionReceipt, saveAcceptedAcknowledgement, submissionOwnerForRun,
} from "./operation-submission.js";

// ── Scheduling pass ──────────────────────────────────────────────────────────

const activeRuns = new Set<Promise<void>>();

/**
 * One scheduling pass: the work between turns, then at most one more job
 * started. Returns that job's turn, or null when nothing was started. Passes
 * must not overlap each other; they may overlap active jobs.
 */
async function schedulePass(): Promise<{ opKey: string; turn: Promise<void> } | null> {
  await runMaintenance();
  if (isStopping()) return null;
  // A job that was active at any moment since the jobs were read is left alone
  // for this whole pass: what was read may be older than its last save, and
  // running it from there could repeat a page that was already paid for.
  const busy = new Set(activeJobs());
  const loaded = await loadOperations(busy);
  if (!loaded) return null;
  const afterStale = await markStaleRuns(loaded, busy);
  const ops = await resumeInterrupted(afterStale, loaded, busy);
  const parallelYield = await yieldParallelTagging(ops, busy);
  if (parallelYield === "yielded") return null;
  const running = await promoteQueued(ops, busy);
  const chosen = await chooseRun(running, loaded, parallelYield === "refused", busy);
  if (!chosen || isStopping()) return null;
  const [opKey, state] = chosen;
  beginTurn(opKey);
  const turn = runOperation(opKey, state).finally(() => endTurn(opKey));
  return { opKey, turn };
}

/** One pass, and the whole turn of the job it starts. */
export async function tick(): Promise<void> {
  await (await schedulePass())?.turn;
}

/**
 * Called every POLL_INTERVAL_MS. Starts a job when fewer than `limit` are
 * active, without waiting for it. False: the worker is full and nothing was done.
 */
export async function startReadyJob(limit: number): Promise<boolean> {
  setTurnLimit(limit);
  if (activeRuns.size >= limit) return false;
  const started = await schedulePass();
  if (!started) return true;
  // One job failing never stops another, or the worker.
  const run = started.turn.catch((e) => {
    logger.error("worker: unhandled error in a job's turn", {
      opKey: started.opKey,
      error: e instanceof Error ? e.message : String(e),
      stack: e instanceof Error ? e.stack : undefined,
    });
  }).finally(() => { activeRuns.delete(run); });
  activeRuns.add(run);
  return true;
}

/** Resolves when every active job has finished and saved its batch. For shutdown: call after a stop request. */
export async function activeJobsFinished(): Promise<void> {
  await Promise.all(activeRuns);
}
