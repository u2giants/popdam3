/**
 * One job's turn with the worker: run batches and save after each one, until the
 * job finishes, fails, is stopped, waits on a provider or has used its turn.
 *
 * A save that returns false means someone pressed Stop. Nothing may be saved
 * after it.
 */
import { hashCursorCheckpoint } from "./handlers/style-groups.js";
import { logger } from "./logger.js";
import { dispatch } from "./operation-dispatch.js";
import { detectFailureKillSwitch, mergeProgress } from "./operation-progress.js";
import { anotherJobIsReady } from "./operation-schedule.js";
import {
  classifyError, completedState, CONFIG_KEY, failedState, guardedPersistOpState, heartbeatWhileWaiting, interruptionReason,
  normalizeBatchError, rebuildCursorReceipt, recordStyleGroupTerminalOutcome, runningState, stoppedByErrorState,
  watchErpClassification, type OperationRun,
} from "./operation-state.js";
import {
  heldReceipt, isProtectedExternalJob, keepPreparedPayload, saveProviderJobResult, settleUnfinishedSubmission,
  settleUnsentSubmissionError, submitPreparedBatch, takePreparedPayload, waitsForSubmissionLease,
} from "./operation-submission.js";
import { TURN_LENGTH_MS } from "./operation-turns.js";
import { failClaimedOperation } from "./provider-submission-recovery.js";
import { isStopping } from "./shutdown.js";
import { db } from "./supabase.js";
import type { BatchResult, OpState } from "./types.js";

const INTERRUPT_CHECK_EVERY = 10;
/** Yield after this many batches even when no other job is ready, so the upkeep
 *  between turns still runs. When one is ready, TURN_LENGTH_MS ends the turn first. */
const MAX_BATCHES_PER_TICK = 50;
export const POPSG_BATCHES_PER_TICK = 5;
export function operationBatchLimit(opKey: string): number {
  // Yield after one persisted benchmark page (up to two assets/five models).
  // Tagging keeps its normal full turn so slow benchmarks cannot dominate it.
  if (opKey === "ai-tag-bakeoff") return 1;
  // PopSG pages take ~3 min each; 50 would keep the upkeep between turns
  // waiting for ~2.5 h even when no other job is ready.
  if (opKey === "ai-tag-popsg") return POPSG_BATCHES_PER_TICK;
  return MAX_BATCHES_PER_TICK;
}

function startRun(opKey: string, opState: OpState): OperationRun {
  // Create a mutable copy of opState to avoid mutating the original
  const state = { ...opState };
  if (!state.run_id) state.run_id = Math.random().toString(36).slice(2);
  return { opKey, state, cursor: state.cursor ?? 0, progress: { ...(state.progress ?? {}) }, batches: 0, startedAt: Date.now() };
}

/**
 * Save the job after a batch, only while it is still running and nobody else has
 * saved it since: if two workers ever hold the same job, the one whose save is
 * refused drops it. The new revision is kept for the next save.
 */
async function saveCheckpoint({ opKey, state: current }: OperationRun, state: OpState): Promise<boolean> {
  const saved = await guardedPersistOpState(opKey, state, { expectedRevision: current.state_revision ?? 0 });
  if (saved.ok) current.state_revision = saved.state_revision;
  else logger.info("tick: save refused; the job changed underneath", { opKey, reason: saved.reason });
  return saved.ok;
}

/** Periodic interrupt check (every 10 batches). */
async function stoppedByUser({ opKey, batches }: OperationRun): Promise<boolean> {
  if (batches === 0 || batches % INTERRUPT_CHECK_EVERY !== 0) return false;
  const { data: freshConfig, error: freshErr } = await db()
    .from("admin_config")
    .select("value")
    .eq("key", CONFIG_KEY)
    .maybeSingle();
  if (freshErr) {
    // A failed read is not a Stop; keep going and re-check next interval.
    logger.warn("tick: stop-check read failed; continuing", { opKey, error: freshErr.message });
    return false;
  }
  if (((freshConfig?.value as Record<string, OpState>) || {})[opKey]?.status === "running") return false;
  logger.info("tick: op stopped by user", { opKey, batches });
  return true;
}

/** Run the job's handler for one batch. Null: the round is over and everything is saved. */
async function dispatchBatch(run: OperationRun): Promise<BatchResult | null> {
  const { opKey, state, cursor, progress } = run;
  try {
    if (waitsForSubmissionLease(run)) {
      await heartbeatWhileWaiting(opKey, state);
      return null;
    }
    const receipt = heldReceipt(run);
    const reusablePayload = takePreparedPayload(run);
    const erpRun = opKey === "erp-classify" ? watchErpClassification(state) : undefined;
    try {
      const result = await dispatch(opKey, {
        ...state,
        cursor,
        progress,
        external_job: state.external_job && receipt
          ? { ...state.external_job, lease_token: receipt }
          : state.external_job,
        ...(reusablePayload ? { transient_prepared_batch: reusablePayload } : {}),
      }, erpRun?.check);
      if (erpRun && !await erpRun.check()) return null;
      return result;
    } finally {
      await erpRun?.close();
    }
  } catch (e) {
    if (await settleUnsentSubmissionError(run, e)) return null;
    const errMsg = normalizeBatchError(e, "Dispatch failed without an error message");
    logger.error("tick: dispatch threw", { opKey, error: errMsg });
    await saveFailure(run, stoppedByErrorState(state, classifyError(errMsg), errMsg, {
      cursor, progress, last_successful_cursor: cursor,
    }));
    return null;
  }
}

/** Save a batch error, and record it in the job's history when it ended the job. */
async function saveFailure(run: OperationRun, state: OpState): Promise<void> {
  const persisted = await saveCheckpoint(run, state);
  if (persisted && state.status === "failed") await recordStyleGroupTerminalOutcome(run.opKey, state, "failed");
}

/** Stop the job when this batch means it must not go on. Returns true when it was stopped. */
async function stopOnFailure(run: OperationRun, result: BatchResult): Promise<boolean> {
  const { opKey, state: currentState, cursor, progress, batches: batchCount } = run;
  // Kill switch: stop automatically on systematic or high-rate failures.
  // Scoped to the current run via started_at so restarting resets the window.
  const killReason = detectFailureKillSwitch(progress, currentState.started_at);
  if (killReason) {
    logger.error("tick: failure kill switch triggered", { opKey, reason: killReason, batchCount });
    const stopped = failedState(currentState, "repeated_failure", `Auto-stopped: ${killReason}`, { cursor, progress });
    if (await saveCheckpoint(run, stopped)) await recordStyleGroupTerminalOutcome(opKey, stopped, "failed");
    return true;
  }

  if (!result.ok) {
    const batchErr = normalizeBatchError(result.error);
    const reason = interruptionReason(result);
    logger.error("tick: batch failed", {
      opKey,
      run_id: currentState.run_id,
      error: batchErr,
      reason,
      stage: result.error_stage,
      batchCount,
      page_size: result.retry_page_size ?? currentState.retry_page_size,
      cursor_version: typeof cursor === "string" ? cursor.split(":", 1)[0] : "numeric",
      elapsed_ms: result.elapsed_ms,
      postgres_code: result.postgres_code,
      // The loop cursor reflects the latest operation checkpoint whose save returned true;
      // currentState still holds the prior persisted snapshot until the next iteration.
      ...rebuildCursorReceipt(opKey, currentState, cursor, cursor),
    });
    await saveFailure(run, stoppedByErrorState(currentState, reason, batchErr, {
      cursor,
      progress,
      last_stage: result.error_stage,
      last_stage_started_at: result.last_stage_started_at,
      last_successful_cursor: cursor,
      retry_page_size: result.retry_page_size ?? currentState.retry_page_size,
    }));
    return true;
  }

  // The guarded writer refuses to drop a protected external_job (a live
  // provider job it believes exists: a prepared/submitting/pending/applying
  // phase, a bound provider_batch_id, or an unresolved ambiguity). A handler
  // that asks to clear such a job would make the save a permanent no-op and
  // leave the operation running forever on the same page, so fail it visibly
  // instead of silently stalling.
  //
  // Before this check, persistOpState's refused save read as an external stop,
  // the loop returned, and the next tick re-ran the identical page: a silent
  // infinite loop. Advancing past the page is impossible without dropping the
  // pointer, which shared-db forbids (external_job_protected), so a visible
  // failure is the only safe outcome available to the worker.
  if (result.clear_external_job && isProtectedExternalJob(currentState.external_job)) {
    logger.error("tick: refused to clear a protected external_job; failing the operation", {
      opKey,
      phase: currentState.external_job?.phase,
      provider_batch_id: currentState.external_job?.provider_batch_id,
    });
    const failed = await failClaimedOperation(
      (fn, params) => db().rpc(fn, params),
      opKey,
      { ...currentState, cursor, progress },
      currentState.state_revision ?? 0,
      "protected_external_job_clear_refused",
      "The batch handler asked to clear a live provider job; the operation was failed for operator review instead of stalling",
    );
    await recordStyleGroupTerminalOutcome(opKey, failed, "failed");
    return true;
  }
  return false;
}

/** Move past a good batch and save. Null: Stop was pressed, so nothing more may be saved. */
async function saveBatch(run: OperationRun, result: BatchResult): Promise<OperationRun | null> {
  const { opKey, state: before, cursor: cursorBefore, progress, batches } = run;
  const state: OpState = {
    ...before,
    meta_tag_attempt: result.meta_tag_attempt !== undefined ? result.meta_tag_attempt as OpState["meta_tag_attempt"] : before.meta_tag_attempt,
    external_job: result.clear_external_job
      ? undefined
      : (result.external_job as OpState["external_job"] | undefined) ?? before.external_job,
    error: undefined,
    interruption_reason_code: undefined,
    next_auto_resume_at: undefined,
    retry_page_size: undefined,
    last_stage: result.last_stage,
    last_stage_started_at: result.last_stage_started_at,
    // A long drain meets occasional timeouts; only attempts with no batch
    // finished in between mean it is stuck (#706).
    ...(opKey === "sg-embed-search" || opKey === "erp-classify" ? { auto_resume_attempts: 0 } : {}),
  };

  // Advance cursor
  let cursor = cursorBefore;
  if (result.nextOffset !== undefined && result.nextOffset !== null) {
    cursor = result.nextOffset as number | string;
  } else if (typeof cursor === "number") {
    cursor = cursor + 1;
  }
  const next: OperationRun = { ...run, state, cursor };

  // Save progress after every batch — conditional on status still being "running"
  // so a user stop isn't silently overwritten by the worker's next persist.
  if (!await saveCheckpoint(next, runningState(state, { cursor, progress }, result))) {
    logger.info("tick: op stopped externally — aborting after batch", { opKey, batchCount: batches });
    return null;
  }

  const autoResumeAttempts = before.auto_resume_attempts ?? 0;
  if (opKey === "rebuild-style-groups" && autoResumeAttempts > 0) {
    logger.info("tick: resumed rebuild batch persisted", {
      opKey,
      run_id: state.run_id,
      attempts: autoResumeAttempts,
      ...rebuildCursorReceipt(opKey, state, cursor, cursor),
      operation_cursor_before_sha256: hashCursorCheckpoint("operation", opKey, "cursor", cursorBefore ?? null),
      operation_cursor_after_sha256: hashCursorCheckpoint("operation", opKey, "cursor", cursor ?? null),
    });
  }
  return next;
}

/**
 * Whether this job has had the worker long enough and another job is ready for
 * it. Reads the jobs again, because one may have been started during this turn.
 */
async function turnIsOver({ opKey, batches, startedAt }: OperationRun): Promise<boolean> {
  const turnMs = Date.now() - startedAt;
  if (turnMs < TURN_LENGTH_MS) return false;
  const { data, error } = await db().from("admin_config").select("value").eq("key", CONFIG_KEY).maybeSingle();
  if (error) {
    // Everything is saved, so ending the turn is safe; the next round reads again.
    logger.warn("tick: turn check read failed; ending the turn", { opKey, error: error.message });
    return true;
  }
  if (!anotherJobIsReady(opKey, (data?.value as Record<string, OpState>) || {})) return false;
  logger.info("tick: turn over; another job is ready", { opKey, batches, turn_ms: turnMs });
  return true;
}

/** After a saved batch, decide whether this job's turn ends, and complete the job when it is done. */
async function endsTurn(run: OperationRun, result: BatchResult): Promise<boolean> {
  const { opKey, state, cursor, progress, batches } = run;
  // Reload the database-assigned revision before attempting the submission
  // lease. Continuing in this same loop would claim with the old revision.
  if (result.external_job) {
    keepPreparedPayload(opKey, result);
    return true;
  }

  if (result.done) {
    logger.info("tick: op completed", { opKey, batches, progress });
    const completed = completedState(opKey, state, { cursor, progress }, result);
    if (await saveCheckpoint(run, completed)) await recordStyleGroupTerminalOutcome(opKey, completed, "succeeded");
    return true;
  }

  // The op is waiting on outside work (e.g. a provider batch): give other operations the worker.
  if (result.yield_tick) return true;

  // Yield after MAX_BATCHES_PER_TICK so other operations get a turn
  if (batches >= operationBatchLimit(opKey)) {
    logger.info("tick: yielding after max batches", { opKey, batches, cursor });
    return true; // State already saved above; main loop re-enters tick()
  }
  return turnIsOver(run);
}

/** Run the job's next batch. Returns where the job stands, or null when its turn is over. */
async function runBatch(run: OperationRun): Promise<OperationRun | null> {
  if (isStopping()) {
    logger.info("tick: worker is stopping; the next worker continues this job", { opKey: run.opKey, batches: run.batches });
    return null;
  }
  if (await stoppedByUser(run)) return null;
  if (await settleUnfinishedSubmission(run)) return null;

  let result = await dispatchBatch(run);
  if (!result) return null;
  if (result.state_transition === "claim_submission") {
    const reattached = await submitPreparedBatch(run, result);
    if (!reattached) return null;
    ({ run, result } = reattached);
  }
  if (result.state_transition === "yield_without_save") {
    await heartbeatWhileWaiting(run.opKey, run.state);
    return null;
  }
  if (await saveProviderJobResult(run, result)) return null;

  const counted: OperationRun = { ...run, progress: mergeProgress(run.opKey, run.progress, result), batches: run.batches + 1 };
  if (await stopOnFailure(counted, result)) return null;
  const saved = await saveBatch(counted, result);
  if (!saved || await endsTurn(saved, result)) return null;
  return saved;
}

/** Work on one job until it finishes, stops, waits or has used its turn. */
export async function runOperation(opKey: string, opState: OpState): Promise<void> {
  let run: OperationRun | null = startRun(opKey, opState);
  logger.info("tick: processing op", { opKey, cursor: run.cursor, run_id: opState.run_id });
  while (run) run = await runBatch(run);
}
