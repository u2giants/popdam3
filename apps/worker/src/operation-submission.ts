/**
 * The paid provider submission path: the one-time receipts and accepted
 * acknowledgements this worker holds in memory, and how each is given up.
 *
 * These maps are the only copy. A second copy could let a batch that the
 * provider already accepted be sent, and paid for, again.
 */
import { isDeepStrictEqual } from "node:util";
import { AmbiguousBatchSubmissionError, DefinitiveBatchRejectionError, PreSubmissionError } from "./batch-submission-error.js";
import { advanceMetaCapabilityRejection, metaCompletedTransition } from "./handlers/meta-tag-response-state.js";
import { logger } from "./logger.js";
import { MetaCapabilityRejectionError } from "./meta-model-api.js";
import { isMetaAccountRefusal, requestTaggingRestart } from "./meta-refusal.js";
import { dispatch } from "./operation-dispatch.js";
import { mergeProgress } from "./operation-progress.js";
import {
  classifyError, CONFIG_KEY, guardedPersistOpState, interruptedState, normalizeBatchError, persistOpState,
  providerJobErrorState, recordStyleGroupTerminalOutcome, type OperationRun,
} from "./operation-state.js";
import {
  alreadyBoundAcceptedAcknowledgement, awaitsDefinitiveRejectionFailure, createSubmissionOwnerFactory, failClaimedOperation,
  failOperationAfterDefinitiveRejection, failOperationAfterNotSubmitted, failOperationWithoutResetContract,
  failOperationWithoutResetContractNotSubmitted, finishInterruptedReset, persistAcceptedProviderAcknowledgement,
  ResetContractUnavailableError, type AcceptedProviderAcknowledgement, type RpcCall,
} from "./provider-submission-recovery.js";
import { db } from "./supabase.js";
import type { BatchResult, OpState } from "./types.js";

const submissionLeaseTokens = new Map<string, string>();
export const submissionOwnerForRun = createSubmissionOwnerFactory();
// RAM only; a known acknowledgement may never return to the submission path.
const acceptedAcknowledgements = new Map<string, AcceptedProviderAcknowledgement>();
// Accepted receipts prove only this exact bound job; they cannot authorize creation.
const acceptedBindingReceipts = new Map<string, AcceptedProviderAcknowledgement>();
function boundGroupIdentity(value: unknown): unknown {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some(item => !item || typeof item !== "object" || typeof item.style_group_id !== "string" || typeof item.custom_id !== "string")) return null;
  return value.map(item => [item.style_group_id, item.custom_id, item.sku]);
}
export function boundProviderReceipt(opKey: string, current: OpState): string | undefined {
  const ack = acceptedBindingReceipts.get(opKey);
  const original = ack?.submitted;
  const job = current.external_job;
  const bound = original?.external_job;
  if (!ack || !original || !job?.provider_batch_id || job.provider_batch_id !== bound?.provider_batch_id ||
      current.run_id !== original.run_id || current.started_at !== original.started_at ||
      (current.cursor !== original.cursor && !(job.phase === "completed" && bound.next_cursor !== undefined && current.cursor === bound.next_cursor)) ||
      !isDeepStrictEqual(current.params, original.params) || !isDeepStrictEqual(current.meta_tag_attempt, original.meta_tag_attempt) ||
      job.provider !== bound.provider || job.model !== bound.model || job.prepared_at !== bound.prepared_at ||
      job.page_cursor !== bound.page_cursor || job.submission_owner !== ack.claimed.external_job?.submission_owner ||
      job.lease_proof !== ack.claimed.external_job?.lease_proof ||
      job.account_fingerprint !== bound.account_fingerprint || job.output_method !== bound.output_method ||
      job.next_cursor !== bound.next_cursor || job.provider_pin !== bound.provider_pin ||
      boundGroupIdentity(job.group_items) === null || boundGroupIdentity(bound.group_items) === null ||
      !isDeepStrictEqual(boundGroupIdentity(job.group_items), boundGroupIdentity(bound.group_items)) ||
      !isDeepStrictEqual(job.meta_character_catalog_ids, bound.meta_character_catalog_ids) ||
      !isDeepStrictEqual(job.items?.map(item => [item.asset_id, item.custom_id]), bound.items?.map(item => [item.asset_id, item.custom_id]))) return undefined;
  return ack.leaseToken;
}
/** Called exclusively after a successful receipt-proven guarded phase write. */
export function refreshBoundProviderAccount(opKey: string, before: OpState, offered: OpState, saved: { ok: boolean; operation?: unknown }): boolean {
  const ack = acceptedBindingReceipts.get(opKey);
  const token = boundProviderReceipt(opKey, before);
  const next = offered.external_job?.account_fingerprint;
  const stored = saved.operation as OpState | undefined;
  if (!ack || !token || (ack.submitted.external_job?.provider !== undefined && ack.submitted.external_job.provider !== "openrouter") || !saved.ok || offered.external_job?.lease_token !== token || typeof next !== "string" || !next || !stored) return false;
  const check = (state: OpState) => boundProviderReceipt(opKey, { ...state, external_job: { ...state.external_job!, account_fingerprint: ack.submitted.external_job?.account_fingerprint } }) === token;
  if (!check(offered) || !check(stored) || stored.external_job?.account_fingerprint !== next) return false;
  ack.submitted = { ...ack.submitted, external_job: { ...ack.submitted.external_job!, account_fingerprint: next } };
  return true;
}
function retainBoundAcknowledgement(ack: AcceptedProviderAcknowledgement): void {
  acceptedBindingReceipts.set(ack.opKey, ack);
  submissionLeaseTokens.delete(ack.opKey);
  submissionLeaseRetryAfter.delete(ack.opKey);
  preSubmissionRetries.delete(ack.opKey);
  acceptedAcknowledgements.delete(ack.opKey);
}
export function holdsAcceptedAcknowledgement(opKey: string): boolean { return acceptedAcknowledgements.has(opKey); }
/** Drops an answer that could not be saved once its lease has lapsed; the job is then a lost submission. */
export function dropLapsedAcknowledgement(opKey: string): void {
  const held = acceptedAcknowledgements.get(opKey);
  if (held && remainingLeaseMs(held.claimed.external_job?.lease_expires_at) <= 0) forgetLostSubmission(opKey);
}
/** Drop everything held in memory for a submission the database has released. */
export function forgetLostSubmission(opKey: string): void {
  forgetSubmissionState(opKey);
  acceptedAcknowledgements.delete(opKey);
}
export function reconcileHeldAcknowledgement(opKey: string, current: OpState): boolean {
  const held = acceptedAcknowledgements.get(opKey);
  if (held && alreadyBoundAcceptedAcknowledgement(held, current)) retainBoundAcknowledgement(held);
  return acceptedAcknowledgements.has(opKey);
}
export async function saveAcceptedAcknowledgement(
  ack: AcceptedProviderAcknowledgement,
  rpc: RpcCall,
  read: () => Promise<OpState | null>,
) {
  const held = acceptedAcknowledgements.get(ack.opKey);
  if (held && held !== ack) return { saved: false, reason: "acknowledgement_already_held" };
  acceptedAcknowledgements.set(ack.opKey, ack);
  submissionLeaseTokens.delete(ack.opKey); // One-time creation authority is consumed.
  submissionLeaseRetryAfter.delete(ack.opKey);
  const result = await persistAcceptedProviderAcknowledgement(rpc, read, ack);
  if (result.saved) retainBoundAcknowledgement(ack);
  return result;
}
async function readOperation(opKey: string): Promise<OpState | null> {
  const { data, error } = await db().from("admin_config").select("value").eq("key", CONFIG_KEY).maybeSingle();
  if (error) throw new Error("Accepted acknowledgement read failed");
  return (data?.value as Record<string, OpState> | undefined)?.[opKey] ?? null;
}
/** Last chance before this process ends: a provider accepted this paid work and only this process knows its ID. */
export async function saveHeldAcknowledgements(): Promise<void> {
  for (const [opKey, ack] of [...acceptedAcknowledgements]) {
    const { saved, reason } = await saveAcceptedAcknowledgement(ack, (fn, params) => db().rpc(fn, params), () => readOperation(opKey));
    logger[saved ? "info" : "error"]("worker: held provider acknowledgement at exit", { opKey, saved, reason });
  }
}
const submissionLeaseRetryAfter = new Map<string, number>();
// Pre-POST local failures while this worker holds a live receipt (count only
// for logging). The receipt is never discarded for these: nothing was sent, so
// giving it up would let the lease lapse into a false ambiguous_submission.
const preSubmissionRetries = new Map<string, number>();
// A never-sent submission whose governed not_submitted reset has not landed yet
// (e.g. a temporary RPC failure). The receipt is kept and the reset retried on
// the next tick while the lease is live; it is never silently discarded.
type PendingReset =
  | { kind: "not_submitted"; message: string }
  | { kind: "definitive_rejection"; rejection: DefinitiveBatchRejectionError };
const pendingNotSubmittedResets = new Map<string, PendingReset>();
// The provider payload built together with a new prepared job, handed to the
// very next submission claim in memory so the normal path never rebuilds it.
const preparedPayloads = new Map<string, { preparedAt: string; payload: unknown }>();

/** After any provider POST attempt, the receipt may never drive another POST. */
export function releaseReceiptAfterPost(opKey: string, leaseExpiresAt: string | undefined): void {
  preSubmissionRetries.delete(opKey);
  submissionLeaseTokens.delete(opKey);
  const leaseEnd = leaseExpiresAt ? new Date(leaseExpiresAt).getTime() : Number.NaN;
  submissionLeaseRetryAfter.set(opKey, Number.isFinite(leaseEnd) ? leaseEnd + 250 : Date.now() + 120_000);
}

/** Record the one-time receipt this worker was issued (never persisted). */
export function rememberSubmissionReceipt(opKey: string, leaseToken: string): void {
  // A same-owner renewal keeps the incumbent receipt: its retry count and any
  // pending reset carry over, so the retry ceiling cannot be reset by renewing.
  if (submissionLeaseTokens.get(opKey) === leaseToken) return;
  submissionLeaseTokens.set(opKey, leaseToken);
  // A newly minted receipt starts clean: no earlier reset or retry state applies.
  pendingNotSubmittedResets.delete(opKey);
  preSubmissionRetries.delete(opKey);
}

/** Drop every in-memory submission artifact for an operation that has ended. */
export function forgetSubmissionState(opKey: string): void {
  acceptedBindingReceipts.delete(opKey);
  submissionLeaseTokens.delete(opKey);
  submissionLeaseRetryAfter.delete(opKey);
  pendingNotSubmittedResets.delete(opKey);
  preSubmissionRetries.delete(opKey);
  preparedPayloads.delete(opKey);
}

/** True while this worker holds an in-memory receipt for the operation. */
export function holdsSubmissionReceipt(opKey: string): boolean {
  return submissionLeaseTokens.has(opKey);
}

/**
 * Phases the guarded writer treats as a live provider job. Mirrors c_live_phases
 * in shared-db migration 20260824004025 (popdam_terminal_external_job_clear).
 */
const PROTECTED_EXTERNAL_JOB_PHASES = ["prepared", "submitting", "pending", "applying"] as const;
const EXTERNAL_JOB_AMBIGUITY_MARKERS = ["ambiguous_since", "ambiguous_reason", "ambiguous_prior_phase", "ambiguous_prior_owner"] as const;

/**
 * True when the database would refuse to drop this external_job: it names a
 * provider job, is in a live phase, or carries an unresolved ambiguity verdict.
 * Clearing such a job through any writer is a permanent no-op, so the caller
 * must never attempt it.
 */
export function isProtectedExternalJob(job: OpState["external_job"] | undefined): boolean {
  if (!job) return false;
  if (typeof job.provider_batch_id === "string" && job.provider_batch_id.length > 0) return true;
  if (typeof job.phase === "string" && (PROTECTED_EXTERNAL_JOB_PHASES as readonly string[]).includes(job.phase)) return true;
  return EXTERNAL_JOB_AMBIGUITY_MARKERS.some((marker) => (job as Record<string, unknown>)[marker] != null);
}

/**
 * Keep the receipt after a failure that provably happened before any provider
 * request. Returns true while retries remain.
 */
export const MAX_PRE_SUBMISSION_RETRIES = 3;
/**
 * A pre-POST retry rebuilds the payload under the CURRENT lease and then renews
 * it. Retry only while this much lease remains (a bounded rebuild plus the
 * renewal fit well inside it); otherwise take the governed not_submitted reset
 * while the receipt is still live, never let the lease lapse into a false
 * ambiguous_submission.
 */
export const PRE_SUBMISSION_RETRY_MIN_LEASE_MS = 75_000;

/** Remaining submission lease, or 0 when unknown/expired. */
export function remainingLeaseMs(leaseExpiresAt: string | undefined, nowMs = Date.now()): number {
  const deadline = leaseExpiresAt ? new Date(leaseExpiresAt).getTime() : Number.NaN;
  return Number.isFinite(deadline) ? Math.max(0, deadline - nowMs) : 0;
}

/** True when the held lease can still cover one more bounded pre-POST attempt. */
export function leaseCoversAnotherAttempt(leaseExpiresAt: string | undefined, nowMs = Date.now()): boolean {
  return remainingLeaseMs(leaseExpiresAt, nowMs) >= PRE_SUBMISSION_RETRY_MIN_LEASE_MS;
}

/**
 * Decide what a proven pre-POST failure does. true: keep the receipt and retry
 * through the same-owner renewal. false: the failure is permanent (or has
 * repeated too often); the caller fails the operation visibly on its current
 * revision. The receipt is never silently discarded into a false ambiguity.
 */
export function holdReceiptAfterPreSubmissionFailure(
  opKey: string,
  error: unknown,
  leaseExpiresAt: string | undefined,
  nowMs = Date.now(),
): boolean {
  const attempts = (preSubmissionRetries.get(opKey) ?? 0) + 1;
  const message = normalizeBatchError(error, "Pre-submission failure without an error message").slice(0, 300);
  const permanent = error instanceof PreSubmissionError && error.permanent;
  if (!permanent && attempts <= MAX_PRE_SUBMISSION_RETRIES && leaseCoversAnotherAttempt(leaseExpiresAt, nowMs)) {
    preSubmissionRetries.set(opKey, attempts);
    logger.warn("tick: provider batch not sent; keeping the receipt and retrying after a same-owner lease renewal", { opKey, attempts, error: message });
    return true;
  }
  preSubmissionRetries.delete(opKey);
  // The receipt stays held until the governed reset lands (failNeverSentSubmission).
  logger.error("tick: provider batch was never sent and cannot be prepared; failing the operation visibly", { opKey, attempts, error: message });
  return false;
}

/** True while a never-sent reset for this operation still has to land. */
export function awaitsNotSubmittedReset(opKey: string): boolean {
  return pendingNotSubmittedResets.has(opKey);
}

/**
 * Fail a never-sent submission through the governed not_submitted reset. The
 * receipt is released only once a terminal write has landed; if the reset
 * fails transiently while the lease is still live, the receipt is kept and the
 * reset is retried on the next tick instead of letting the lease lapse into a
 * false ambiguous_submission.
 */
export async function failNeverSentSubmission(
  opKey: string,
  state: OpState,
  revision: number,
  owner: string,
  leaseToken: string | undefined,
  error: unknown,
  rpc: RpcCall = (fn, params) => db().rpc(fn, params),
): Promise<void> {
  const pending = pendingNotSubmittedResets.get(opKey);
  const message = pending?.kind === "not_submitted"
    ? pending.message
    : `Provider batch was never sent: ${normalizeBatchError(error, "pre-submission failure").slice(0, 200)}`;
  try {
    await failNeverSentSubmissionOnce(opKey, state, revision, owner, leaseToken, message, rpc);
  } catch (resetError) {
    if (leaseToken && remainingLeaseMs(state.external_job?.lease_expires_at) > 0) {
      pendingNotSubmittedResets.set(opKey, { kind: "not_submitted", message });
      logger.error("tick: never-sent reset did not land; keeping the receipt to retry it", {
        opKey, error: normalizeBatchError(resetError, "reset failed").slice(0, 200),
      });
    } else {
      pendingNotSubmittedResets.delete(opKey);
      submissionLeaseTokens.delete(opKey);
    }
    throw resetError;
  }
  pendingNotSubmittedResets.delete(opKey);
  preSubmissionRetries.delete(opKey);
  submissionLeaseTokens.delete(opKey);
}

/**
 * Consume the receipt after a parsed definitive provider rejection and fail the
 * operation. Like the never-sent path, the receipt is released only once a
 * terminal write lands; a transient reset failure while the lease is live keeps
 * it and retries next tick.
 */
export async function failDefinitivelyRejectedSubmission(
  opKey: string,
  state: OpState,
  revision: number,
  owner: string,
  leaseToken: string,
  rejection: DefinitiveBatchRejectionError,
  rpc: RpcCall = (fn, params) => db().rpc(fn, params),
): Promise<OpState> {
  let outcome: { state: OpState };
  try {
    try {
      const advanced = rejection instanceof MetaCapabilityRejectionError ? await advanceMetaCapabilityRejection(rpc, { opKey, expectedRevision: revision, submissionOwner: owner, leaseToken }, state, rejection) : null;
      if (advanced) outcome = { state: advanced };
      else outcome = await failOperationAfterDefinitiveRejection(
        rpc,
        { opKey, expectedRevision: revision, submissionOwner: owner, leaseToken },
        rejection,
      );
    } catch (resetError) {
      if (!(resetError instanceof ResetContractUnavailableError)) throw resetError;
      // Deploy-ordering gap: the governed RPC is not live yet. Fail the
      // operation visibly under a named reason rather than sit ambiguous.
      outcome = { state: await failOperationWithoutResetContract(rpc, opKey, state, revision, rejection) };
    }
  } catch (resetError) {
    if (remainingLeaseMs(state.external_job?.lease_expires_at) > 0) {
      pendingNotSubmittedResets.set(opKey, { kind: "definitive_rejection", rejection });
      logger.error("tick: definitive-rejection reset did not land; keeping the receipt to retry it", {
        opKey, error: normalizeBatchError(resetError, "reset failed").slice(0, 200),
      });
    } else {
      pendingNotSubmittedResets.delete(opKey);
      submissionLeaseTokens.delete(opKey);
    }
    throw resetError;
  }
  pendingNotSubmittedResets.delete(opKey);
  preSubmissionRetries.delete(opKey);
  submissionLeaseTokens.delete(opKey);
  return outcome.state;
}

async function failNeverSentSubmissionOnce(
  opKey: string,
  state: OpState,
  revision: number,
  owner: string,
  leaseToken: string | undefined,
  message: string,
  rpc: RpcCall,
): Promise<void> {
  // Nothing was POSTed, so the governed reset accepts this as `not_submitted`
  // (NULL http status, fixed category) and returns the job to `prepared` on the
  // next revision; we then fail it durably. The RPC still requires the current
  // live unbound receipt, so a lost or expired lease falls back to a plain
  // visible failure that carries the stored job forward unchanged.
  if (leaseToken && state.external_job?.phase === "submitting" && !state.external_job.provider_batch_id) {
    try {
      const outcome = await failOperationAfterNotSubmitted(
        rpc,
        { opKey, expectedRevision: revision, submissionOwner: owner, leaseToken },
        message,
      );
      await recordStyleGroupTerminalOutcome(opKey, outcome.state, "failed");
      logger.error("tick: provider batch was never sent; failed the operation after a governed lease reset", { opKey });
      return;
    } catch (resetError) {
      if (!(resetError instanceof ResetContractUnavailableError)) throw resetError;
      const failed = await failOperationWithoutResetContractNotSubmitted(rpc, opKey, state, revision, message);
      await recordStyleGroupTerminalOutcome(opKey, failed, "failed");
      return;
    }
  }
  const failed = await failClaimedOperation(rpc, opKey, state, revision, "pre_submission_failed", message);
  await recordStyleGroupTerminalOutcome(opKey, failed, "failed");
}

/**
 * Second half of finishing a provider job: the receipt-proven terminal clear of
 * the exact stored "completed" job, issued immediately after it was saved.
 * Returns true when the job was cleared.
 */
export async function clearCompletedJobNow(
  opKey: string,
  saved: { ok: boolean; state_revision: number; operation?: unknown },
  leaseToken: string,
  persist: typeof guardedPersistOpState = guardedPersistOpState,
): Promise<boolean> {
  const stored = saved.operation as OpState | undefined;
  const storedJob = stored?.external_job;
  if (!stored || storedJob?.phase !== "completed" || !storedJob.provider_batch_id) return false;
  const metaTransition = storedJob.provider === "meta-responses" ? metaCompletedTransition(stored) : {};
  if (!metaTransition) return false;
  const clearState: OpState = {
    ...stored,
    status: storedJob.operation_done_after_clear === true ? "completed" : "running",
    ...metaTransition,
    external_job: { ...storedJob, lease_token: leaseToken, clear_after_reconciliation: true },
    updated_at: new Date().toISOString(),
  };
  try {
    const cleared = await persist(opKey, clearState, { expectedRevision: saved.state_revision });
    if (!cleared.ok) {
      logger.warn("tick: immediate clear of a completed provider job was refused; the next tick retries it", { opKey, reason: cleared.reason });
      return false;
    }
  } catch (error) {
    logger.warn("tick: immediate clear of a completed provider job failed; the next tick retries it", { opKey, error: normalizeBatchError(error, "clear failed").slice(0, 200) });
    return false;
  }
  submissionLeaseTokens.delete(opKey);
  acceptedBindingReceipts.delete(opKey);
  return true;
}

// ── The submission lease, as the batch loop uses it ───────────────────────────

/** True while a provider job this worker holds no receipt for must wait for its lease to settle. */
export function waitsForSubmissionLease({ opKey, state }: OperationRun): boolean {
  const retryAfter = submissionLeaseRetryAfter.get(opKey) ?? 0;
  return Boolean(state.external_job) && !submissionLeaseTokens.has(opKey) &&
    !boundProviderReceipt(opKey, state) && retryAfter > Date.now();
}

/** The receipt this worker holds for the job, handed only to the handler and never saved. */
export function heldReceipt({ opKey, state }: OperationRun): string | undefined {
  return boundProviderReceipt(opKey, state) ?? submissionLeaseTokens.get(opKey);
}

/** Take the payload built with this exact prepared job. It is handed out once. */
export function takePreparedPayload({ opKey, state }: OperationRun): unknown {
  const cachedPayload = preparedPayloads.get(opKey);
  preparedPayloads.delete(opKey);
  return cachedPayload && state.external_job?.phase === "prepared"
    && cachedPayload.preparedAt === state.external_job.prepared_at
    ? cachedPayload.payload
    : undefined;
}

/** Keep the payload built with a newly prepared job for the very next submission claim. */
export function keepPreparedPayload(opKey: string, result: BatchResult): void {
  const preparedJob = result.external_job as OpState["external_job"];
  if (preparedJob?.phase === "prepared" && preparedJob.prepared_at && result.transient_prepared_batch) {
    preparedPayloads.set(opKey, { preparedAt: preparedJob.prepared_at, payload: result.transient_prepared_batch });
  }
}

/**
 * Finish what an earlier round left half done before any new work: a reset whose
 * failure was not saved, or a held receipt that can no longer cover another try.
 * Returns true when it did, and the round must stop.
 */
export async function settleUnfinishedSubmission(run: OperationRun): Promise<boolean> {
  const { opKey, state: currentState, cursor, progress } = run;
  if (awaitsDefinitiveRejectionFailure(currentState)) {
    // The receipt was reset (provider rejection or never-submitted) but the
    // failure write did not land (crash or refused save). Finish it under the
    // reason the database recorded, instead of resubmitting a payload that is
    // known to be rejected or a batch we already gave up preparing.
    const outcome = await finishInterruptedReset(
      (fn, params) => db().rpc(fn, params),
      opKey,
      { ...currentState, cursor, progress },
      currentState.state_revision ?? 0,
    )!;
    // The receipt was consumed by the reset; nothing in memory may carry over.
    forgetSubmissionState(opKey);
    await recordStyleGroupTerminalOutcome(opKey, outcome.state, "failed");
    logger.error("tick: completed the durable failure for a reset batch submission", { opKey });
    return true;
  }

  const heldRetryToken = submissionLeaseTokens.get(opKey);
  const heldSubmittingJob = currentState.external_job;
  if (!heldRetryToken || heldSubmittingJob?.phase !== "submitting" || heldSubmittingJob.provider_batch_id) return false;
  if (!pendingNotSubmittedResets.has(opKey) && leaseCoversAnotherAttempt(heldSubmittingJob.lease_expires_at)) return false;

  preSubmissionRetries.delete(opKey);
  if (remainingLeaseMs(heldSubmittingJob.lease_expires_at) === 0) {
    submissionLeaseTokens.delete(opKey);
    pendingNotSubmittedResets.delete(opKey);
    // Already lapsed: the governed reset requires a live receipt, so only
    // the database's lease reconciliation can resolve it now.
    logger.error("tick: held submission lease lapsed before a pre-POST retry; leaving it to lease reconciliation", { opKey });
    return true;
  }
  const pendingReset = pendingNotSubmittedResets.get(opKey);
  if (pendingReset?.kind === "definitive_rejection") {
    const failed = await failDefinitivelyRejectedSubmission(
      opKey, currentState, currentState.state_revision ?? 0,
      submissionOwnerForRun(currentState.run_id), heldRetryToken, pendingReset.rejection,
    );
    await recordStyleGroupTerminalOutcome(opKey, failed, "failed");
    return true;
  }
  // A pre-POST retry is pending but the held lease can no longer cover a
  // rebuild plus renewal. Reset it as never-submitted while it is live.
  await failNeverSentSubmission(
    opKey, currentState, currentState.state_revision ?? 0,
    submissionOwnerForRun(currentState.run_id), heldRetryToken,
    new PreSubmissionError("Submission lease cannot cover another preparation attempt"),
  );
  return true;
}

/**
 * A handler threw while this worker held a receipt for a batch that was not sent
 * yet. Returns false when that is not the case, and the error is an ordinary one.
 */
export async function settleUnsentSubmissionError({ opKey, state }: OperationRun, error: unknown): Promise<boolean> {
  const heldJob = state.external_job;
  const heldReceiptToken = submissionLeaseTokens.get(opKey);
  if (!heldReceiptToken || heldJob?.phase !== "submitting" || heldJob.provider_batch_id) return false;
  // With a held receipt on an unbound submitting job, this dispatch only
  // rebuilds the payload; no provider request was sent.
  if (!holdReceiptAfterPreSubmissionFailure(opKey, error, heldJob.lease_expires_at)) {
    await failNeverSentSubmission(
      opKey, state, state.state_revision ?? 0,
      submissionOwnerForRun(state.run_id), heldReceiptToken, error,
    );
  }
  return true;
}

/** A prepared batch this worker alone may send, once. */
interface ClaimedSubmission {
  state: OpState;
  revision: number;
  owner: string;
  leaseToken: string;
}

/** Claim the one-time receipt for sending the prepared batch. Null: it was not issued to this worker. */
async function claimSubmissionLease(run: OperationRun): Promise<ClaimedSubmission | null> {
  const { opKey, state: currentState, cursor, progress } = run;
  const owner = submissionOwnerForRun(currentState.run_id);
  const claimState: OpState = {
    ...currentState,
    cursor,
    progress,
    external_job: {
      ...currentState.external_job!,
      phase: currentState.external_job?.phase === "prepared" ? "submitting" : currentState.external_job!.phase,
    },
    updated_at: new Date().toISOString(),
  };
  const claim = await guardedPersistOpState(opKey, claimState, {
    expectedRevision: currentState.state_revision ?? 0,
    submissionOwner: owner,
    leaseSeconds: 120,
  });
  // A same-owner renewal over our own live lease keeps the incumbent receipt
  // (the database never re-mints it); only the worker that still holds that
  // receipt in memory may continue with it.
  const heldToken = submissionLeaseTokens.get(opKey);
  const renewedHeldReceipt = Boolean(claim.ok && !claim.lease_receipt_issued && heldToken
    && claim.submission_owner === owner && !claim.provider_batch_id
    && currentState.external_job?.phase === "submitting");
  const leaseToken = renewedHeldReceipt ? heldToken! : claim.lease_token;
  if (!leaseToken || (!renewedHeldReceipt && (!claim.ok || !claim.lease_receipt_issued))) {
    const retryAt = claim.lease_expires_at ? new Date(claim.lease_expires_at).getTime() : Date.now() + 30_000;
    submissionLeaseRetryAfter.set(opKey, Number.isFinite(retryAt) ? retryAt + 250 : Date.now() + 30_000);
    logger.info("tick: submission lease was not issued to this worker", { opKey, reason: claim.reason });
    return null;
  }
  submissionLeaseRetryAfter.delete(opKey);
  rememberSubmissionReceipt(opKey, leaseToken);
  return { state: claim.operation as OpState, revision: claim.state_revision, owner, leaseToken };
}

/** Decide what a throw during the send proves: never sent, refused by the provider, or unknown. */
async function settleSendError(opKey: string, claimed: ClaimedSubmission, error: unknown): Promise<void> {
  const { state: claimedState, revision, owner, leaseToken } = claimed;
  if (error instanceof PreSubmissionError) {
    if (!holdReceiptAfterPreSubmissionFailure(opKey, error, claimedState.external_job?.lease_expires_at)) {
      await failNeverSentSubmission(opKey, claimedState, revision, owner, leaseToken, error);
    }
    return;
  }
  if (error instanceof DefinitiveBatchRejectionError) {
    // The provider itself parsed and refused the payload (validation 400/
    // 422 or auth/billing/rate-limit 401/402/403/429), so no batch exists.
    // Consume this receipt through the governed reset RPC, then fail the
    // operation durably on the next revision (exactly once: both writes are
    // revision- and receipt-guarded). The receipt is kept until that lands.
    preSubmissionRetries.delete(opKey);
    const failed = await failDefinitivelyRejectedSubmission(opKey, claimedState, revision, owner, leaseToken, error);
    if (failed.status === "failed") {
      if (isMetaAccountRefusal(error)) requestTaggingRestart();
      await recordStyleGroupTerminalOutcome(opKey, failed, "failed");
      logger.error("tick: provider definitively rejected the batch submission", { opKey, error: failed.error });
    } else {
      logger.info("tick: advancing Meta structured-output method after a definitive rejection", { opKey });
    }
    return;
  }
  submissionLeaseTokens.delete(opKey);
  preSubmissionRetries.delete(opKey);
  // Everything else -- a timeout, disconnect, 5xx, any other status, an
  // unparseable response, or an unexpected error that is not a proven
  // pre-POST failure -- cannot prove the provider created nothing.
  // Never reset the lease here.
  if (!(error instanceof AmbiguousBatchSubmissionError)) {
    logger.error("tick: provider submission failed after the receipt was minted; treating as ambiguous", {
      opKey,
      error: normalizeBatchError(error, "Provider batch submission failed without an error message").slice(0, 300),
    });
  }
  const leaseEnd = claimedState.external_job?.lease_expires_at
    ? new Date(claimedState.external_job.lease_expires_at).getTime()
    : Date.now() + 120_000;
  submissionLeaseRetryAfter.set(opKey, Number.isFinite(leaseEnd) ? leaseEnd + 250 : Date.now() + 120_000);
  // Preserve the database-owned `submitting` state. After this receipt's
  // lease expires, the next guarded claim is what durably transitions it
  // to ambiguous_submission; callers are forbidden from creating it.
  logger.error("tick: provider batch submission outcome indeterminate; waiting for database lease reconciliation", { opKey });
}

/** Save the provider's answer that it accepted the batch. Until it is saved, it stays in memory. */
async function saveAcceptedSubmission(run: OperationRun, claimed: ClaimedSubmission, result: BatchResult): Promise<void> {
  const { opKey, progress } = run;
  const submittedState: OpState = {
    ...claimed.state,
    status: result.done ? "completed" : "running",
    cursor: (result.nextOffset as number | string | undefined) ?? claimed.state.cursor,
    progress: mergeProgress(opKey, progress, result),
    external_job: result.external_job as OpState["external_job"],
    updated_at: new Date().toISOString(),
  };
  const acknowledgement: AcceptedProviderAcknowledgement = {
    opKey, claimed: structuredClone(claimed.state), submitted: structuredClone(submittedState),
    leaseToken: claimed.leaseToken, owner: claimed.owner, attempts: 0,
  };
  const savedAcknowledgement = await saveAcceptedAcknowledgement(acknowledgement,
    (fn, params) => db().rpc(fn, params),
    () => readOperation(opKey));
  if (!savedAcknowledgement.saved) {
    logger.error("tick: accepted provider acknowledgement remains held in memory; no new submission is authorized", { attempts: acknowledgement.attempts, reason: savedAcknowledgement.reason });
    return;
  }
  preSubmissionRetries.delete(opKey);
  if (result.done) submissionLeaseTokens.delete(opKey);
  logger.info("tick: durable provider batch saved", {
    opKey,
    batchId: submittedState.external_job?.provider_batch_id,
  });
}

/**
 * Send a prepared batch to the provider, exactly once, under a one-time receipt.
 * Null: the round is over. Otherwise the provider job already existed and was
 * polled or applied; the caller saves that result from the claimed state.
 */
export async function submitPreparedBatch(
  run: OperationRun,
  prepared: BatchResult,
): Promise<{ run: OperationRun; result: BatchResult } | null> {
  const { opKey, cursor, progress } = run;
  const claimed = await claimSubmissionLease(run);
  if (!claimed) return null;
  let result: BatchResult;
  try {
    result = await dispatch(opKey, {
      ...claimed.state,
      external_job: { ...claimed.state.external_job!, lease_token: claimed.leaseToken },
      // This payload was fully built before claiming the one-time receipt.
      // It exists only for this in-process dispatch and is never persisted.
      transient_prepared_batch: prepared.transient_prepared_batch,
    });
  } catch (error) {
    await settleSendError(opKey, claimed, error);
    return null;
  }
  if (!result.ok) {
    // Previously this threw straight out of tick(). index.ts only logs, so
    // the operation stayed "running" in admin_config with no error visible
    // in the UI and with this worker still holding the submission lease.
    // Persist the same interrupted state the dispatch-throw path writes.
    const errMsg = normalizeBatchError(result.error, "Provider batch submission failed without an error message");
    submissionLeaseTokens.delete(opKey);
    logger.error("tick: provider batch submission failed", { opKey, error: errMsg });
    await persistOpState(opKey, interruptedState(claimed.state, classifyError(errMsg), errMsg, {
      cursor, progress, last_successful_cursor: cursor,
    }), { onlyIfRunning: true });
    return null;
  }
  // A reattached known-ID job was polled/applied, not submitted. Its
  // returned phase may already be completed, so it must use the normal
  // receipt-proven phase writer, not the new-POST acknowledgement
  // binder (which requires the old state to be unbound/submitting).
  // Continue from the freshly claimed revision; never reuse the pre-claim
  // revision or mint another submission acknowledgement for this job.
  if (claimed.state.external_job?.provider_batch_id) return { run: { ...run, state: claimed.state }, result };
  await saveAcceptedSubmission(run, claimed, result);
  return null;
}

/**
 * Save a result that belongs to a provider job. Returns false when the result
 * is an ordinary batch and nothing was saved here.
 */
export async function saveProviderJobResult(run: OperationRun, result: BatchResult): Promise<boolean> {
  const { opKey, state: currentState, cursor, progress } = run;
  if (!currentState.external_job) return false;
  const resultJob = result.external_job as OpState["external_job"] | undefined;
  if (!result.ok) {
    // Items applied before the stop are checkpointed on the job; count them.
    const protectedErrorState = providerJobErrorState(currentState, result, resultJob, cursor, mergeProgress(opKey, progress, result));
    const saved = await guardedPersistOpState(opKey, protectedErrorState, {
      expectedRevision: currentState.state_revision ?? 0,
    });
    if (!saved.ok) throw new Error(`Protected provider failure save refused: ${saved.reason}`);
    refreshBoundProviderAccount(opKey, currentState, protectedErrorState, saved);
    // The guarded write only applies to a still-running operation at the
    // expected revision, so the terminal outcome is recorded exactly once.
    if (protectedErrorState.status === "failed") await recordStyleGroupTerminalOutcome(opKey, protectedErrorState, "failed");
    return true;
  }
  // A receipt-proven write, or the governed receipt-less clear of a completed
  // job whose lease expired after a crash (shared-db #3543).
  if (!resultJob?.lease_token && !resultJob?.clear_after_reconciliation) return false;
  const guardedState: OpState = {
    ...currentState,
    status: result.done ? "completed" : "running",
    cursor: (result.nextOffset as number | string | undefined) ?? cursor,
    progress: mergeProgress(opKey, progress, result),
    meta_tag_attempt: result.meta_tag_attempt !== undefined ? result.meta_tag_attempt as OpState["meta_tag_attempt"] : currentState.meta_tag_attempt,
    external_job: resultJob,
    updated_at: new Date().toISOString(),
  };
  const saved = await guardedPersistOpState(opKey, guardedState, {
    expectedRevision: currentState.state_revision ?? 0,
  });
  if (!saved.ok && saved.reason === "already_cleared" && resultJob.clear_after_reconciliation) {
    acceptedBindingReceipts.delete(opKey);
    // Idempotent repeat clear: another tick already cleared this job.
    submissionLeaseTokens.delete(opKey);
    return true;
  }
  if (!saved.ok) throw new Error(`Protected provider state save refused: ${saved.reason}`);
  refreshBoundProviderAccount(opKey, currentState, guardedState, saved);
  if (result.done || resultJob.clear_after_reconciliation) {
    acceptedBindingReceipts.delete(opKey);
    submissionLeaseTokens.delete(opKey);
    return true;
  }
  if (resultJob.phase === "completed" && resultJob.lease_token) {
    // Clear right away while this worker still holds the receipt. The
    // database only clears a stored "completed" job with a live receipt and
    // never re-issues one for it, so waiting for the next tick would leave a
    // restart in between with a job that can never be cleared.
    await clearCompletedJobNow(opKey, saved, resultJob.lease_token);
  }
  return true;
}
