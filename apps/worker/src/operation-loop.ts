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

import { runOperation } from "./operation-run.js";
import {
  chooseRun, loadOperations, markStaleRuns, promoteQueued, resumeInterrupted, runMaintenance, yieldParallelTagging,
} from "./operation-schedule.js";
import { recordTurn } from "./operation-turns.js";
import { isStopping } from "./shutdown.js";

export { dispatch, scopeSingleAssetTag } from "./operation-dispatch.js";
export { buildResultMessage, detectFailureKillSwitch, mergeProgress, qualifyRebuildRowCounts } from "./operation-progress.js";
export { operationBatchLimit, POPSG_BATCHES_PER_TICK } from "./operation-run.js";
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

// ── Main tick — called every POLL_INTERVAL_MS ─────────────────────────────────

export async function tick(): Promise<void> {
  await runMaintenance();
  if (isStopping()) return;
  const loaded = await loadOperations();
  if (!loaded) return;
  const afterStale = await markStaleRuns(loaded);
  const ops = await resumeInterrupted(afterStale, loaded);
  const parallelYield = await yieldParallelTagging(ops);
  if (parallelYield === "yielded") return;
  const running = await promoteQueued(ops);
  const chosen = await chooseRun(running, loaded, parallelYield === "refused");
  if (!chosen) return;
  try {
    await runOperation(...chosen);
  } finally {
    recordTurn(chosen[0]);
  }
}
