/**
 * The paid provider submission path: the one-time receipts and accepted
 * acknowledgements this worker holds in memory, and how each is given up.
 *
 * These maps are the only copy. A second copy could let a batch that the
 * provider already accepted be sent, and paid for, again.
 */
import { isDeepStrictEqual } from "node:util";
import { DefinitiveBatchRejectionError, PreSubmissionError } from "./batch-submission-error.js";
import { advanceMetaCapabilityRejection, metaCompletedTransition } from "./handlers/meta-tag-response-state.js";
import { logger } from "./logger.js";
import { MetaCapabilityRejectionError } from "./meta-model-api.js";
import { guardedPersistOpState, normalizeBatchError, recordStyleGroupTerminalOutcome } from "./operation-state.js";
import {
  alreadyBoundAcceptedAcknowledgement, createSubmissionOwnerFactory, failClaimedOperation,
  failOperationAfterDefinitiveRejection, failOperationAfterNotSubmitted, failOperationWithoutResetContract,
  failOperationWithoutResetContractNotSubmitted, persistAcceptedProviderAcknowledgement,
  ResetContractUnavailableError, type AcceptedProviderAcknowledgement, type RpcCall,
} from "./provider-submission-recovery.js";
import { db } from "./supabase.js";
import type { OpState } from "./types.js";

export const submissionLeaseTokens = new Map<string, string>();
export const submissionOwnerForRun = createSubmissionOwnerFactory();
// RAM only; a known acknowledgement may never return to the submission path.
const acceptedAcknowledgements = new Map<string, AcceptedProviderAcknowledgement>();
// Accepted receipts prove only this exact bound job; they cannot authorize creation.
export const acceptedBindingReceipts = new Map<string, AcceptedProviderAcknowledgement>();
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
export const submissionLeaseRetryAfter = new Map<string, number>();
// Pre-POST local failures while this worker holds a live receipt (count only
// for logging). The receipt is never discarded for these: nothing was sent, so
// giving it up would let the lease lapse into a false ambiguous_submission.
export const preSubmissionRetries = new Map<string, number>();
// A never-sent submission whose governed not_submitted reset has not landed yet
// (e.g. a temporary RPC failure). The receipt is kept and the reset retried on
// the next tick while the lease is live; it is never silently discarded.
type PendingReset =
  | { kind: "not_submitted"; message: string }
  | { kind: "definitive_rejection"; rejection: DefinitiveBatchRejectionError };
export const pendingNotSubmittedResets = new Map<string, PendingReset>();
// The provider payload built together with a new prepared job, handed to the
// very next submission claim in memory so the normal path never rebuilds it.
export const preparedPayloads = new Map<string, { preparedAt: string; payload: unknown }>();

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
