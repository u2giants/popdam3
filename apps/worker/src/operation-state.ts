/**
 * Reading, classifying and saving one operation's state in
 * admin_config.BULK_OPERATIONS. Shared by the scheduling stages, the paid
 * submission path and the batch loop.
 */
import { withDependencyTimeout } from "./bounded-dependency.js";
import { hashCursorCheckpoint, safeRebuildWatermark } from "./handlers/style-groups.js";
import { logger } from "./logger.js";
import { hasSubmissionLeaseReceipt, isGuardedEnvelope } from "./operation-lease.js";
import { buildResultMessage } from "./operation-progress.js";
import { getNextAutoResumeAt, isTransientInterruption } from "./operation-retry.js";
import { db } from "./supabase.js";
import { alertTerminalFailure, appendTerminalRun, type TerminalRun } from "./terminal-outcomes.js";
import type { BatchResult, OpState } from "./types.js";
import { asJson, storedOperations, type RpcArgs } from "./db-values.js";

export const CONFIG_KEY = "BULK_OPERATIONS";
/**
 * While an operation only waits (a provider batch that is not yet due, or a
 * paused apply), refresh its updated_at at least this often so the stale guard
 * never mistakes a healthy wait for a dead run. Well under STALE_RUN_MS.
 */
export const WAIT_HEARTBEAT_MS = 2 * 60 * 1000;
export const AUTO_RESUME_MAX_ATTEMPTS = 10;

export function rebuildCursorReceipt(opKey: string, state: OpState, cursor: number | string | null | undefined, lastSuccessful: number | string | null | undefined) {
  if (opKey !== "rebuild-style-groups") return {};
  const safeWatermark = safeRebuildWatermark(state);
  return {
    ...safeWatermark,
    operation_cursor_sha256: hashCursorCheckpoint("operation", opKey, "cursor", cursor ?? null),
    operation_last_successful_cursor_sha256: hashCursorCheckpoint("operation", opKey, "last_successful_cursor", lastSuccessful ?? null),
  };
}

export async function recordStyleGroupTerminalOutcome(
  opKey: string,
  state: OpState,
  status: "succeeded" | "failed",
): Promise<void> {
  if (opKey !== "rebuild-style-groups" || !state.run_id || !state.started_at) return;
  const run: TerminalRun = {
    operation: opKey,
    run_id: state.run_id,
    status: status === "succeeded" ? "completed" : "failed",
    source_status: status === "succeeded" ? "completed" : "failed",
    stage: state.last_stage,
    error: state.error,
    reason_code: state.interruption_reason_code,
    // The live schema classifies `completed` as successful only when the
    // terminal row carries an explicit numeric zero-failure counter.
    progress: status === "succeeded"
      ? { ...(state.progress ?? {}), failed: Number(state.progress?.failed ?? 0) }
      : (state.progress ?? {}),
    started_at: state.started_at,
    ended_at: state.updated_at ?? new Date().toISOString(),
  };
  await appendTerminalRun(db(), run);
  await alertTerminalFailure(run);
}

// ── Error classifier ─────────────────────────────────────────────────────────

/** Map a raw error message to a known reason_code. */
export function normalizeBatchError(error: unknown, fallback = "Batch failed (handler supplied no message)"): string {
  if (typeof error === "string" && error.trim()) return error.trim();
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return fallback;
}

/**
 * State for a provider-batch handler error. A provider batch that finished as
 * failed/cancelled/expired (`provider_terminal`) will never produce results, so
 * the operation fails durably instead of being left resumable to re-poll the
 * same dead batch forever. Other errors stay interrupted.
 */
export function providerJobErrorState(
  currentState: OpState,
  result: BatchResult,
  resultJob: OpState["external_job"] | undefined,
  cursor: OpState["cursor"],
  progress: OpState["progress"],
): OpState {
  const terminal = result.error_code === "provider_terminal";
  return {
    ...currentState,
    status: terminal ? "failed" : "interrupted",
    cursor,
    progress,
    error: result.error ?? "Provider batch failed",
    interruption_reason_code: terminal ? "provider_terminal" : interruptionReason(result),
    ...(terminal ? { next_auto_resume_at: undefined } : {}),
    external_job: resultJob ?? currentState.external_job,
    updated_at: new Date().toISOString(),
  };
}

export function classifyError(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes("thumbnail fetch timed out before submission")) return "dependency_timeout";
  if (m.includes("thumbnail fetch temporarily failed before submission")) return "dependency_timeout";
  if (m.includes("config read timed out") || m.includes("dependency timed out")) return "dependency_timeout";
  if (m === "erp classification checkpoint unavailable") return "dependency_timeout";
  if (m.includes("57014") || m.includes("statement timeout")) return "statement_timeout";
  // Postgres raises lock timeouts as "canceling statement due to lock timeout"
  // (also 57014): same transient cap class as a statement timeout (#630). Left
  // unclassified they land as "unknown" and the op terminally "fails", which
  // auto-resume skips.
  if (m.includes("lock timeout")) return "statement_timeout";
  if (m.includes("handler supplied no message")) return "missing_error_message";
  if (m.includes("bad gateway") || m.includes("502") || m.includes("503") || m.includes("504")) return "gateway_timeout";
  if (m.includes("too many connections") || m.includes("connection refused")) return "connection_error";
  if (m.includes("rate limit") || m.includes("429")) return "rate_limited";
  return "unknown";
}

export function interruptionReason(result: BatchResult): string {
  const code = result.error_code;
  if (code && (isTransientInterruption(code) || code === "legacy_cursor" || code === "invalid_cursor")) {
    return code;
  }
  return classifyError(normalizeBatchError(result.error));
}

export function nextAutoResumeAt(reason: string, op: OpState): string | undefined {
  if (!isTransientInterruption(reason)) return undefined;
  if ((op.auto_resume_attempts ?? 0) >= AUTO_RESUME_MAX_ATTEMPTS) return undefined;
  return getNextAutoResumeAt(Date.now(), op.auto_resume_attempts ?? 0);
}

// ── The state to save at each turning point ───────────────────────────────────

/** One job's turn with the worker: its stored state, and its position and counts after the last batch. */
export interface OperationRun {
  opKey: string;
  state: OpState;
  cursor: number | string;
  progress: Record<string, unknown>;
  batches: number;
  startedAt: number;
}

/** The job ended in failure. `fields` are the only other fields that change. */
export function failedState(state: OpState, reason: string, error: string, fields: Partial<OpState> = {}): OpState {
  return { ...state, ...fields, status: "failed", interruption_reason_code: reason, error, updated_at: new Date().toISOString() };
}

/** The job stopped but may be resumed, automatically when the reason is a passing one. */
export function interruptedState(state: OpState, reason: string, error: string, fields: Partial<OpState> = {}): OpState {
  return {
    ...state,
    ...fields,
    status: "interrupted",
    interruption_reason_code: reason,
    error,
    next_auto_resume_at: nextAutoResumeAt(reason, state),
    updated_at: new Date().toISOString(),
  };
}

/** A batch error: interrupted when it is a passing problem, failed otherwise. */
export function stoppedByErrorState(state: OpState, reason: string, error: string, fields: Partial<OpState>): OpState {
  return isTransientInterruption(reason)
    ? interruptedState(state, reason, error, fields)
    : failedState(state, reason, error, { ...fields, next_auto_resume_at: undefined });
}

/** The checkpoint after a good batch: any earlier error is cleared. */
export function runningState(state: OpState, at: Pick<OperationRun, "cursor" | "progress">, result: BatchResult): OpState {
  return {
    ...state,
    ...at,
    status: "running",
    error: undefined,
    interruption_reason_code: undefined,
    next_auto_resume_at: undefined,
    retry_page_size: undefined,
    last_stage: result.last_stage,
    last_stage_started_at: result.last_stage_started_at,
    last_successful_cursor: at.cursor,
    updated_at: new Date().toISOString(),
  };
}

/** The job is done. */
export function completedState(opKey: string, state: OpState, at: Pick<OperationRun, "cursor" | "progress">, result: BatchResult): OpState {
  return { ...runningState(state, at, result), status: "completed", result_message: buildResultMessage(opKey, at.progress) };
}

// ── Persist single op state ───────────────────────────────────────────────────

/**
 * Persist op state. When onlyIfRunning=true, passes p_only_if_status="running"
 * so the write is a no-op if the user has stopped the op in the meantime.
 * Returns true if the state was successfully written (or if onlyIfRunning=false).
 * Returns false if the write was rejected because the op is no longer "running".
 * With an expected revision, an applied write also puts the new revision on opState.
 */
interface PersistOptions {
  onlyIfRunning?: boolean;
  expectedRevision?: number;
  submissionOwner?: string;
  leaseSeconds?: number;
  requireLeaseReceipt?: boolean;
}

export async function guardedPersistOpState(
  opKey: string,
  opState: OpState,
  options: { expectedRevision: number; submissionOwner?: string; leaseSeconds?: number },
) {
  const params: RpcArgs<"update_bulk_operation"> = {
    p_op_key: opKey,
    p_op_state: asJson(opState),
    p_only_if_status: "running",
    p_expected_revision: options.expectedRevision,
  };
  if (options.submissionOwner) params.p_submission_owner = options.submissionOwner;
  if (options.leaseSeconds) params.p_lease_seconds = options.leaseSeconds;
  const { data, error }: { data: unknown; error: { message: string } | null } = await db().rpc("update_bulk_operation", params);
  if (error) throw new Error(`Protected operation save failed: ${error.message}`);
  if (!isGuardedEnvelope(data)) throw new Error("Protected operation save returned no proof");
  return data;
}

export async function persistOpState(
  opKey: string,
  opState: OpState,
  onlyIfRunningOrOptions: boolean | PersistOptions = false,
): Promise<boolean> {
  const options: PersistOptions = typeof onlyIfRunningOrOptions === "boolean"
    ? { onlyIfRunning: onlyIfRunningOrOptions }
    : onlyIfRunningOrOptions;
  const client = db();
  const params: RpcArgs<"update_bulk_operation"> = {
    p_op_key: opKey,
    p_op_state: asJson(opState),
  };
  if (options.onlyIfRunning) {
    params.p_only_if_status = "running";
  }
  if (options.expectedRevision !== undefined) params.p_expected_revision = options.expectedRevision;
  if (options.submissionOwner !== undefined) params.p_submission_owner = options.submissionOwner;
  if (options.leaseSeconds !== undefined) params.p_lease_seconds = options.leaseSeconds;
  const { data, error } = await client.rpc("update_bulk_operation", params);
  if (error) {
    logger.error("persist operation failed", { opKey, error: error.message });
    return false;
  }

  const guarded = options.expectedRevision !== undefined || options.submissionOwner !== undefined;
  if (guarded) {
    if (!isGuardedEnvelope(data) || !data.ok) return false;
    // A successful lease extension is not proof of ownership. Only the one caller
    // receiving the one-time receipt may submit a provider job.
    if (options.requireLeaseReceipt && !hasSubmissionLeaseReceipt(data)) return false;
    // A job that was just resumed or promoted runs in this same round, so its
    // next save must name the revision this one created.
    opState.state_revision = data.state_revision;
    return true;
  }

  if (!data) return false;
  if (!options.onlyIfRunning) return true;
  // Check if our write was applied: the returned state should carry the exact
  // status we persisted — "running" for checkpoint saves, a terminal status
  // for completion/failure writes. Comparing to the persisted status (not a
  // hardcoded "running") is what lets an applied terminal save return true so
  // its outcome row is recorded; a concurrent user Stop leaves a different
  // status and still correctly reads as refused (#863).
  const allOps = storedOperations(data);
  return allOps[opKey]?.status === opState.status;
}

/** True when a waiting running operation needs a heartbeat to stay clear of the stale guard. */
export function needsWaitHeartbeat(op: OpState, nowMs = Date.now()): boolean {
  if (op.status !== "running" || !op.updated_at) return false;
  const updated = new Date(op.updated_at).getTime();
  return !Number.isFinite(updated) || nowMs - updated >= WAIT_HEARTBEAT_MS;
}

/**
 * Keep a waiting operation alive. A revision-guarded, non-claiming save that
 * carries the stored state (and its external_job) forward unchanged except for
 * updated_at; the database refuses it if anything moved underneath us.
 */
export async function heartbeatWhileWaiting(opKey: string, state: OpState): Promise<void> {
  if (!needsWaitHeartbeat(state)) return;
  try {
    // A handler may have saved several pages since this snapshot was read.
    // Heartbeat only the latest exact-run checkpoint, never the caller's copy.
    const { data, error } = await withDependencyTimeout("Waiting operation checkpoint read", db().from("admin_config").select("value").eq("key", CONFIG_KEY).maybeSingle());
    if (error) throw new Error("Waiting operation checkpoint unavailable");
    const fresh = (data?.value as Record<string, OpState> | undefined)?.[opKey];
    if (!fresh || fresh.run_id !== state.run_id || !needsWaitHeartbeat(fresh)) return;
    state = fresh;
    const { lease_token: _leaseToken, ...storedJob } = state.external_job ?? ({} as NonNullable<OpState["external_job"]>);
    const heartbeat: OpState = {
      ...state,
      external_job: state.external_job ? storedJob as OpState["external_job"] : undefined,
      updated_at: new Date().toISOString(),
    };
    delete (heartbeat as { transient_prepared_batch?: unknown }).transient_prepared_batch;
    const saved = await guardedPersistOpState(opKey, heartbeat, { expectedRevision: state.state_revision ?? 0 });
    if (!saved.ok) logger.info("tick: wait heartbeat not applied", { opKey, reason: saved.reason });
  } catch (error) {
    logger.warn("tick: wait heartbeat failed", { opKey, error: normalizeBatchError(error, "heartbeat failed").slice(0, 200) });
  }
}

export function watchErpClassification(state: OpState) {
  let active = true;
  let pending: Promise<boolean> | undefined;

  const refresh = async () => {
    if (!active) return false;
    const { data, error } = await withDependencyTimeout("ERP classification dependency", db()
      .from("admin_config").select("value").eq("key", CONFIG_KEY).maybeSingle());
    if (error) throw new Error("ERP classification checkpoint unavailable");
    const fresh = (data?.value as Record<string, OpState> | undefined)?.["erp-classify"];
    const expectedRevision = state.state_revision ?? 0;
    if (fresh?.status !== "running" || (fresh.state_revision ?? 0) !== expectedRevision ||
        fresh.started_at !== state.started_at || (fresh.run_id && fresh.run_id !== state.run_id)) {
      active = false;
      return false;
    }
    if (!needsWaitHeartbeat(fresh)) return true;
    const saved = await withDependencyTimeout("ERP classification dependency", guardedPersistOpState(
      "erp-classify", { ...fresh, updated_at: new Date().toISOString() }, { expectedRevision },
    )).catch(() => { throw new Error("ERP classification checkpoint unavailable"); });
    if (!saved.ok) {
      active = false;
      return false;
    }
    state.state_revision = saved.state_revision;
    return true;
  };

  const startCheck = () => pending = refresh().finally(() => { pending = undefined; });
  const timer = setInterval(() => {
    if (!pending) void startCheck().catch(() => logger.warn("erp-classify: operation heartbeat unavailable"));
  }, WAIT_HEARTBEAT_MS);

  return {
    async check() {
      // Wait for an in-flight heartbeat, then read again before authorizing a write.
      await pending;
      return startCheck();
    },
    async close() {
      clearInterval(timer);
      await pending?.catch(() => undefined);
    },
  };
}
