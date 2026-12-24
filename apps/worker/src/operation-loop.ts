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


import { AmbiguousBatchSubmissionError, DefinitiveBatchRejectionError, PreSubmissionError } from "./batch-submission-error.js";
import { handleStyleGroupProfiles } from "./handlers/ai-style-group-profile.js";
import { handleAiTagBakeoff } from "./handlers/ai-tag-bakeoff.js";
import { handleBulkAiTag } from "./handlers/ai-tagging.js";
import { handleEmbedSearch } from "./handlers/embed-search.js";
import { handleEmbedSgSearch } from "./handlers/embed-sg-search.js";
import { handleApplyErpEnrichment, handleClassifyErpCategories } from "./handlers/erp.js";
import { handleLegacyPropagationAlias, handleRefreshGroupMetadata } from "./handlers/group-metadata-refresh.js";
import { handleImageEmbedBackfill } from "./handlers/image-embed-backfill.js";
import { handleShortenItemDescriptions } from "./handlers/item-short-description.js";
import { handleReprocessMetadata } from "./handlers/metadata-reprocess.js";
import { handlePopSGAiTag } from "./handlers/popsg-ai-tag.js";
import { handlePopSGFileTags } from "./handlers/popsg-tags.js";
import { handleRelinkOrphanedAssets } from "./handlers/relink-orphaned.js";
import { handleRichPdfExtract } from "./handlers/rich-pdf.js";
import { handleCleanupMegaGroupTags, handleRebuildStyleGroups, handleReconcileStyleGroupStats, hashCursorCheckpoint } from "./handlers/style-groups.js";
import { logger } from "./logger.js";
import { buildResultMessage, mergeProgress, qualifyRebuildRowCounts } from "./operation-progress.js";
import { isTransientInterruption } from "./operation-retry.js";
import {
  chooseRun, loadOperations, markStaleRuns, promoteQueued, resumeInterrupted, runMaintenance, yieldParallelTagging,
} from "./operation-schedule.js";
import {
  classifyError, CONFIG_KEY, guardedPersistOpState, heartbeatWhileWaiting, interruptionReason, nextAutoResumeAt,
  normalizeBatchError, persistOpState, providerJobErrorState, rebuildCursorReceipt, recordStyleGroupTerminalOutcome,
  watchErpClassification,
} from "./operation-state.js";
import {
  acceptedBindingReceipts, boundProviderReceipt, clearCompletedJobNow, failDefinitivelyRejectedSubmission,
  failNeverSentSubmission, forgetSubmissionState, holdReceiptAfterPreSubmissionFailure, isProtectedExternalJob,
  leaseCoversAnotherAttempt, pendingNotSubmittedResets, preparedPayloads, preSubmissionRetries,
  refreshBoundProviderAccount, remainingLeaseMs, rememberSubmissionReceipt, saveAcceptedAcknowledgement,
  submissionLeaseRetryAfter, submissionLeaseTokens, submissionOwnerForRun,
} from "./operation-submission.js";
import { awaitsDefinitiveRejectionFailure, failClaimedOperation, finishInterruptedReset, type AcceptedProviderAcknowledgement } from "./provider-submission-recovery.js";
import { db } from "./supabase.js";
import type { BatchResult, OpState } from "./types.js";

export { buildResultMessage, mergeProgress, qualifyRebuildRowCounts } from "./operation-progress.js";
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

const INTERRUPT_CHECK_EVERY = 10;
/** Yield after this many batches so the round-robin can serve other operations.
 *  Under the old 45s edge function, 5 was the max that fit safely. The persistent
 *  worker has no timeout, so 50 keeps ops running hot while still yielding often
 *  enough to check for user interruptions and serve other lanes. */
const MAX_BATCHES_PER_TICK = 50;
export const POPSG_BATCHES_PER_TICK = 5;
export function operationBatchLimit(opKey: string): number {
  // Yield after one persisted benchmark page (up to two assets/five models).
  // Tagging keeps its normal full turn so slow benchmarks cannot dominate it.
  if (opKey === "ai-tag-bakeoff") return 1;
  // PopSG pages take ~3 min each; 50 would hold the single worker loop for
  // ~2.5 h and starve the whole-library run. Five pages (~15 min) take turns.
  if (opKey === "ai-tag-popsg") return POPSG_BATCHES_PER_TICK;
  return MAX_BATCHES_PER_TICK;
}

// ── Failure kill switch ───────────────────────────────────────────────────────

// Tier 1: if the last N failures are all the same error, stop immediately.
// Catches systematic breakage (missing column, bad API key) without waiting
// for a large sample. Does not require failures to be consecutive — skips
// and successes in between don't reset it.
const KILL_SAME_ERROR_COUNT = 20;
// ...but only when those failures are a burst: at least this share of the items
// processed across them failed. Rare per-item failures spread over many successes never stop a run.
const KILL_SAME_ERROR_MIN_SHARE = 0.5;

// Tier 2: if the overall failure rate exceeds this threshold once a minimum
// number of assets have been processed, stop. Catches high-rate mixed errors
// that tier 1 misses (e.g. several different timeout messages).
const KILL_RATE_THRESHOLD = 0.80;   // 80% failure rate
const KILL_RATE_MIN_SAMPLE = 50;    // need at least this many processed first

/**
 * Returns a human-readable reason string if the kill switch should fire,
 * otherwise null. Two independent tiers — either can trigger.
 * Only considers failures that occurred on or after startedAt (current run).
 */
export function detectFailureKillSwitch(progress: Record<string, unknown>, startedAt?: string): string | null {
  const allSamples = progress.failure_samples as Array<{ at?: string; error?: string; reason_category?: string; seen?: number; batch_size?: number }> | undefined;
  const startMs = startedAt ? new Date(startedAt).getTime() : 0;

  // Only consider failures from the current run (filter by started_at). Items
  // whose image is unusable are per-item data problems, not systematic
  // breakage: they are recorded and skipped past, never a reason to stop.
  const runSamples = allSamples?.filter(
    (s): s is { at?: string; error?: string; reason_category?: string; seen?: number; batch_size?: number } =>
      Boolean(s) && typeof s === "object" && (!s.at || new Date(s.at).getTime() >= startMs),
  );
  const samples = runSamples?.filter((s) => s.reason_category !== "image_unusable");

  const failed  = Math.max(0, ((progress.failed as number) || 0) - ((progress.image_unusable as number) || 0));
  const tagged  = (progress.tagged  as number) || 0;
  const skipped = (progress.skipped as number) || 0;
  const total   = tagged + skipped + failed;

  // Tier 1: last N failures share the same error (non-consecutive — just the last N in the sample list)
  if (samples && samples.length >= KILL_SAME_ERROR_COUNT) {
    const recent = samples.slice(-KILL_SAME_ERROR_COUNT);
    const normalize = (e?: string) => (e ?? "").slice(0, 120).trim();
    const first = normalize(recent[0].error);
    // Require every sample in the 20-failure window to carry a finite `seen`
    // count before firing Tier 1. Skipping the burst gate on legacy/hybrid
    // windows (where pre-deploy samples lack `seen`) avoids false positives
    // when scattered pre-deploy failures precede a single post-deploy error;
    // Tier 2 still guards overall failure rate, and Tier 1 resumes as soon
    // as 20 stamped failures accumulate.
    const allStamped = recent.every((s) => typeof s.seen === "number" && Number.isFinite(s.seen));
    if (first && allStamped && recent.every((s) => normalize(s.error) === first)) {
      const firstSeen = recent[0].seen as number;
      const lastSeen = recent[recent.length - 1].seen as number;
      const firstBatchSize = recent[0].batch_size;
      // `seen` is the running total at the end of the failure's batch, and
      // `batch_size` is the item count of that batch. Using `firstSeen - firstBatchSize`
      // starts the window at the exact beginning of `recent[0]`'s batch even when
      // earlier batches had zero failures (or were truncated from the sample buffer).
      // If `recent[0]` is a pre-`batch_size` sample with `seen` only, fall back to
      // the highest earlier `seen` in this run (or 0).
      let windowStart: number;
      if (typeof firstBatchSize === "number" && Number.isFinite(firstBatchSize) && firstBatchSize >= 0) {
        windowStart = Math.max(0, firstSeen - firstBatchSize);
      } else {
        const older = (runSamples ?? [])
          .map((s) => s.seen)
          .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v < firstSeen);
        windowStart = older.length ? Math.max(...older) : 0;
      }
      const processed = Math.max(KILL_SAME_ERROR_COUNT, lastSeen - windowStart);
      if (KILL_SAME_ERROR_COUNT / processed >= KILL_SAME_ERROR_MIN_SHARE) {
        return `Last ${KILL_SAME_ERROR_COUNT} failures share the same error: "${first.slice(0, 200)}"`;
      }
    }
  }

  // Tier 2: overall failure rate too high across a meaningful sample
  if (total >= KILL_RATE_MIN_SAMPLE && failed / total >= KILL_RATE_THRESHOLD) {
    return `Failure rate ${Math.round((failed / total) * 100)}% (${failed} failed out of ${total} processed)`;
  }

  return null;
}

// ── Dispatcher ────────────────────────────────────────────────────────────────

const SINGLE_AI_TAG_PREFIX = "ai-tag-single-";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function scopeSingleAssetTag(opKey: string, opState: OpState): OpState | null {
  if (!opKey.startsWith(SINGLE_AI_TAG_PREFIX)) return null;
  const assetId = opKey.slice(SINGLE_AI_TAG_PREFIX.length);
  if (!UUID_PATTERN.test(assetId)) return null;
  return {
    ...opState,
    params: { ...opState.params, asset_ids: [assetId] },
  };
}

export async function dispatch(opKey: string, opState: OpState, canApplyErpResults?: () => Promise<boolean>): Promise<BatchResult> {
  // Handle dynamic single-asset tagging keys (ai-tag-single-{uuid})
  if (opKey.startsWith("ai-tag-single-")) {
    const scopedState = scopeSingleAssetTag(opKey, opState);
    if (!scopedState) {
      return { ok: false, done: true, error: "Single-asset tag operation has an invalid asset ID" };
    }
    return handleBulkAiTag(scopedState, true, {}, true);
  }

  switch (opKey) {
    case "ai-tag-untagged":
    case "ai-tag-new":
      return handleBulkAiTag(opState, false);
    case "ai-tag-all":
    case "ai-tag-groups":
      return handleBulkAiTag(opState, true);
    case "ai-tag-parallel":
      return handleBulkAiTag(opState, true, {}, true, true);
    case "ai-tag-bakeoff":
      return handleAiTagBakeoff(opState);
    case "ai-tag-group-profiles":
      return handleStyleGroupProfiles(opState);
    case "rebuild-style-groups":
      return qualifyRebuildRowCounts(await handleRebuildStyleGroups(opState), opState);
    case "reconcile-style-group-stats":
      return handleReconcileStyleGroupStats(opState);
    case "propagate-group-tags":
      return handleLegacyPropagationAlias(opState);
    case "refresh-group-metadata":
      return handleRefreshGroupMetadata(opState);
    case "cleanup-mega-group-tags":
      return handleCleanupMegaGroupTags(opState);
    case "relink-orphaned-assets":
      return handleRelinkOrphanedAssets(opState);
    case "erp-enrichment":
      return handleApplyErpEnrichment(opState);
    case "erp-classify":
      return handleClassifyErpCategories(opState, canApplyErpResults);
    case "shorten-item-descriptions":
      return handleShortenItemDescriptions(opState);
    case "rich-pdf-extract":
      return handleRichPdfExtract(opState);
    case "tag-popsg-files":
      return handlePopSGFileTags(opState);
    case "ai-tag-popsg":
      return handlePopSGAiTag(opState);
    case "embed-dam-search":
      return handleEmbedSearch(opState);
    case "sg-embed-search":
      return handleEmbedSgSearch(opState);
    case "rebuild-image-vectors":
      return handleImageEmbedBackfill(opState);
    case "reprocess-metadata":
      return handleReprocessMetadata(opState);
    default:
      return { ok: false, done: false, error: `Unknown operation: ${opKey}` };
  }
}

// ── Main tick — called every POLL_INTERVAL_MS ─────────────────────────────────

export async function tick(): Promise<void> {
  await runMaintenance();
  const loaded = await loadOperations();
  if (!loaded) return;
  const afterStale = await markStaleRuns(loaded);
  const ops = await resumeInterrupted(afterStale, loaded);
  const parallelYield = await yieldParallelTagging(ops);
  if (parallelYield === "yielded") return;
  const running = await promoteQueued(ops);
  const chosen = await chooseRun(running, loaded, parallelYield === "refused");
  if (!chosen) return;
  await runOperation(...chosen);
}

/** Work on one job until it finishes, stops, waits or has used its turn. */
async function runOperation(opKey: string, opState: OpState): Promise<void> {
  // Create a mutable copy of opState to avoid mutating the original
  let currentState = { ...opState };
  if (!currentState.run_id) {
    currentState = { ...currentState, run_id: Math.random().toString(36).slice(2) };
  }

  let cursor = currentState.cursor ?? 0;
  let progress = { ...(currentState.progress ?? {}) };
  let batchCount = 0;
  const saveCheckpoint = async (state: OpState) => {
    if (opKey !== "erp-classify") return persistOpState(opKey, state, true);
    const saved = await guardedPersistOpState(opKey, state, { expectedRevision: currentState.state_revision ?? 0 });
    if (saved.ok) currentState.state_revision = saved.state_revision;
    return saved.ok;
  };

  logger.info("tick: processing op", { opKey, cursor, run_id: opState.run_id });

  // Process batches until done or user stops
  while (true) {
    // Periodic interrupt check (every 10 batches)
    if (batchCount > 0 && batchCount % INTERRUPT_CHECK_EVERY === 0) {
      const { data: freshConfig, error: freshErr } = await db()
        .from("admin_config")
        .select("value")
        .eq("key", CONFIG_KEY)
        .maybeSingle();
      if (freshErr) {
        // A failed read is not a Stop; keep going and re-check next interval.
        logger.warn("tick: stop-check read failed; continuing", { opKey, error: freshErr.message });
      } else if (((freshConfig?.value as Record<string, OpState>) || {})[opKey]?.status !== "running") {
        logger.info("tick: op stopped by user", { opKey, batches: batchCount });
        return;
      }
    }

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
      return;
    }

    const heldRetryToken = submissionLeaseTokens.get(opKey);
    const heldSubmittingJob = currentState.external_job;
    if (heldRetryToken && heldSubmittingJob?.phase === "submitting" && !heldSubmittingJob.provider_batch_id
      && (pendingNotSubmittedResets.has(opKey) || !leaseCoversAnotherAttempt(heldSubmittingJob.lease_expires_at))) {
      preSubmissionRetries.delete(opKey);
      if (remainingLeaseMs(heldSubmittingJob.lease_expires_at) === 0) {
        submissionLeaseTokens.delete(opKey);
        pendingNotSubmittedResets.delete(opKey);
        // Already lapsed: the governed reset requires a live receipt, so only
        // the database's lease reconciliation can resolve it now.
        logger.error("tick: held submission lease lapsed before a pre-POST retry; leaving it to lease reconciliation", { opKey });
        return;
      }
      const pendingReset = pendingNotSubmittedResets.get(opKey);
      if (pendingReset?.kind === "definitive_rejection") {
        const failed = await failDefinitivelyRejectedSubmission(
          opKey, currentState, currentState.state_revision ?? 0,
          submissionOwnerForRun(currentState.run_id), heldRetryToken, pendingReset.rejection,
        );
        await recordStyleGroupTerminalOutcome(opKey, failed, "failed");
        return;
      }
      // A pre-POST retry is pending but the held lease can no longer cover a
      // rebuild plus renewal. Reset it as never-submitted while it is live.
      await failNeverSentSubmission(
        opKey, currentState, currentState.state_revision ?? 0,
        submissionOwnerForRun(currentState.run_id), heldRetryToken,
        new PreSubmissionError("Submission lease cannot cover another preparation attempt"),
      );
      return;
    }

    let result: BatchResult;
    try {
      const retryAfter = submissionLeaseRetryAfter.get(opKey) ?? 0;
      if (currentState.external_job && !submissionLeaseTokens.has(opKey) && !boundProviderReceipt(opKey, currentState) && retryAfter > Date.now()) {
        await heartbeatWhileWaiting(opKey, currentState);
        return;
      }
      const rememberedLeaseToken = boundProviderReceipt(opKey, currentState) ?? submissionLeaseTokens.get(opKey);
      const cachedPayload = preparedPayloads.get(opKey);
      preparedPayloads.delete(opKey);
      const reusablePayload = cachedPayload && currentState.external_job?.phase === "prepared"
        && cachedPayload.preparedAt === currentState.external_job.prepared_at
        ? cachedPayload.payload
        : undefined;
      const erpRun = opKey === "erp-classify" ? watchErpClassification(currentState) : undefined;
      try {
        result = await dispatch(opKey, {
          ...currentState,
          cursor,
          progress,
          external_job: currentState.external_job && rememberedLeaseToken
            ? { ...currentState.external_job, lease_token: rememberedLeaseToken }
            : currentState.external_job,
          ...(reusablePayload ? { transient_prepared_batch: reusablePayload } : {}),
        }, erpRun?.check);
        if (erpRun && !await erpRun.check()) return;
      } finally {
        await erpRun?.close();
      }
    } catch (e) {
      const heldJob = currentState.external_job;
      const heldReceiptToken = submissionLeaseTokens.get(opKey);
      if (heldReceiptToken && heldJob?.phase === "submitting" && !heldJob.provider_batch_id) {
        // With a held receipt on an unbound submitting job, this dispatch only
        // rebuilds the payload; no provider request was sent.
        if (!holdReceiptAfterPreSubmissionFailure(opKey, e, heldJob.lease_expires_at)) {
          await failNeverSentSubmission(
            opKey, currentState, currentState.state_revision ?? 0,
            submissionOwnerForRun(currentState.run_id), heldReceiptToken, e,
          );
        }
        return;
      }
      const errMsg = normalizeBatchError(e, "Dispatch failed without an error message");
      const reason = classifyError(errMsg);
      logger.error("tick: dispatch threw", { opKey, error: errMsg });
      const failureState: OpState = {
        ...currentState,
        cursor,
        progress,
        status: isTransientInterruption(reason) ? "interrupted" : "failed",
        interruption_reason_code: reason,
        error: errMsg,
        last_stage: currentState.last_stage,
        last_stage_started_at: currentState.last_stage_started_at,
        last_successful_cursor: cursor,
        next_auto_resume_at: nextAutoResumeAt(reason, currentState),
        updated_at: new Date().toISOString(),
      };
      const persisted = await saveCheckpoint(failureState);
      if (persisted && failureState.status === "failed") await recordStyleGroupTerminalOutcome(opKey, failureState, "failed");
      return;
    }

    if (result.state_transition === "claim_submission") {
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
        return;
      }
      const claimedState = claim.operation as OpState;
      submissionLeaseRetryAfter.delete(opKey);
      rememberSubmissionReceipt(opKey, leaseToken);
      try {
        result = await dispatch(opKey, {
          ...claimedState,
          external_job: { ...claimedState.external_job!, lease_token: leaseToken },
          // This payload was fully built before claiming the one-time receipt.
          // It exists only for this in-process dispatch and is never persisted.
          transient_prepared_batch: result.transient_prepared_batch,
        });
      } catch (error) {
        if (error instanceof PreSubmissionError) {
          if (!holdReceiptAfterPreSubmissionFailure(opKey, error, claimedState.external_job?.lease_expires_at)) {
            await failNeverSentSubmission(opKey, claimedState, claim.state_revision, owner, leaseToken, error);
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
          const failed = await failDefinitivelyRejectedSubmission(opKey, claimedState, claim.state_revision, owner, leaseToken, error);
          if (failed.status === "failed") {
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
        return;
      }
      if (!result.ok) {
        // Previously this threw straight out of tick(). index.ts only logs, so
        // the operation stayed "running" in admin_config with no error visible
        // in the UI and with this worker still holding the submission lease.
        // Persist the same interrupted state the dispatch-throw path writes.
        const errMsg = normalizeBatchError(result.error, "Provider batch submission failed without an error message");
        const reason = classifyError(errMsg);
        submissionLeaseTokens.delete(opKey);
        logger.error("tick: provider batch submission failed", { opKey, error: errMsg });
        await persistOpState(opKey, {
          ...claimedState,
          cursor,
          progress,
          status: "interrupted",
          interruption_reason_code: reason,
          error: errMsg,
          last_successful_cursor: cursor,
          next_auto_resume_at: nextAutoResumeAt(reason, claimedState),
          updated_at: new Date().toISOString(),
        }, { onlyIfRunning: true });
        return;
      }
      if (claimedState.external_job?.provider_batch_id) {
        // A reattached known-ID job was polled/applied, not submitted. Its
        // returned phase may already be completed, so it must use the normal
        // receipt-proven phase writer below, not the new-POST acknowledgement
        // binder (which requires the old state to be unbound/submitting).
        // Continue from the freshly claimed revision; never reuse the pre-claim
        // revision or mint another submission acknowledgement for this job.
        currentState = claimedState;
      } else {
        const submittedState: OpState = {
          ...claimedState,
          status: result.done ? "completed" : "running",
          cursor: (result.nextOffset as number | string | undefined) ?? claimedState.cursor,
          progress: mergeProgress(opKey, progress, result),
          external_job: result.external_job as OpState["external_job"],
          updated_at: new Date().toISOString(),
        };
        const acknowledgement: AcceptedProviderAcknowledgement = { opKey, claimed: structuredClone(claimedState), submitted: structuredClone(submittedState), leaseToken, owner, attempts: 0 };
        const savedAcknowledgement = await saveAcceptedAcknowledgement(acknowledgement,
          (fn, params) => db().rpc(fn, params),
          async () => {
            const { data, error } = await db().from("admin_config").select("value").eq("key", CONFIG_KEY).maybeSingle();
            if (error) throw new Error("Accepted acknowledgement read failed");
            return (data?.value as Record<string, OpState> | undefined)?.[opKey] ?? null;
          });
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
        return;
      }
    }
    if (result.state_transition === "yield_without_save") {
      await heartbeatWhileWaiting(opKey, currentState);
      return;
    }

    const resultJob = result.external_job as OpState["external_job"] | undefined;
    if (!result.ok && currentState.external_job) {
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
      return;
    }
    // A receipt-proven write, or the governed receipt-less clear of a completed
    // job whose lease expired after a crash (shared-db #3543).
    if ((resultJob?.lease_token || resultJob?.clear_after_reconciliation) && currentState.external_job) {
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
        return;
      }
      if (!saved.ok) throw new Error(`Protected provider state save refused: ${saved.reason}`);
      refreshBoundProviderAccount(opKey, currentState, guardedState, saved);
      if (result.done || resultJob.clear_after_reconciliation) {
        acceptedBindingReceipts.delete(opKey);
        submissionLeaseTokens.delete(opKey);
        return;
      }
      if (resultJob.phase === "completed" && resultJob.lease_token) {
        // Clear right away while this worker still holds the receipt. The
        // database only clears a stored "completed" job with a live receipt and
        // never re-issues one for it, so waiting for the next tick would leave a
        // restart in between with a job that can never be cleared.
        await clearCompletedJobNow(opKey, saved, resultJob.lease_token);
      }
      return;
    }

    progress = mergeProgress(opKey, progress, result);
    batchCount++;

    // Kill switch: stop automatically on systematic or high-rate failures.
    // Scoped to the current run via started_at so restarting resets the window.
    const killReason = detectFailureKillSwitch(progress, currentState.started_at);
    if (killReason) {
      logger.error("tick: failure kill switch triggered", { opKey, reason: killReason, batchCount });
      const failureState: OpState = {
        ...currentState,
        cursor,
        progress,
        status: "failed",
        interruption_reason_code: "repeated_failure",
        error: `Auto-stopped: ${killReason}`,
        updated_at: new Date().toISOString(),
      };
      if (await persistOpState(opKey, failureState, { onlyIfRunning: true })) await recordStyleGroupTerminalOutcome(opKey, failureState, "failed");
      return;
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
      const failureState: OpState = {
        ...currentState,
        cursor,
        progress,
        status: isTransientInterruption(reason) ? "interrupted" : "failed",
        interruption_reason_code: reason,
        error: batchErr,
        last_stage: result.error_stage,
        last_stage_started_at: result.last_stage_started_at,
        last_successful_cursor: cursor,
        retry_page_size: result.retry_page_size ?? currentState.retry_page_size,
        next_auto_resume_at: nextAutoResumeAt(reason, currentState),
        updated_at: new Date().toISOString(),
      };
      const persisted = await saveCheckpoint(failureState);
      if (persisted && failureState.status === "failed") await recordStyleGroupTerminalOutcome(opKey, failureState, "failed");
      return;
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
      return;
    }

    const operationCursorBeforeBatch = cursor;
    const wasAutoResumed = opKey === "rebuild-style-groups" && (currentState.auto_resume_attempts ?? 0) > 0;
    const autoResumeAttempts = currentState.auto_resume_attempts ?? 0;
    currentState = {
      ...currentState,
      meta_tag_attempt: result.meta_tag_attempt !== undefined ? result.meta_tag_attempt as OpState["meta_tag_attempt"] : currentState.meta_tag_attempt,
      external_job: result.clear_external_job
        ? undefined
        : (result.external_job as OpState["external_job"] | undefined) ?? currentState.external_job,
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
    if (result.nextOffset !== undefined && result.nextOffset !== null) {
      cursor = result.nextOffset as number | string;
    } else if (typeof cursor === "number") {
      cursor = cursor + 1;
    }

    // Save progress after every batch — conditional on status still being "running"
    // so a user stop isn't silently overwritten by the worker's next persist.
    const stillRunning = await saveCheckpoint({
      ...currentState,
      cursor,
      progress,
      status: "running",
      error: undefined,
      interruption_reason_code: undefined,
      next_auto_resume_at: undefined,
      retry_page_size: undefined,
      last_stage: result.last_stage,
      last_stage_started_at: result.last_stage_started_at,
      last_successful_cursor: cursor,
      updated_at: new Date().toISOString(),
    });
    if (!stillRunning) {
      logger.info("tick: op stopped externally — aborting after batch", { opKey, batchCount });
      return;
    }

    if (wasAutoResumed) {
      logger.info("tick: resumed rebuild batch persisted", {
        opKey,
        run_id: currentState.run_id,
        attempts: autoResumeAttempts,
        ...rebuildCursorReceipt(opKey, currentState, cursor, cursor),
        operation_cursor_before_sha256: hashCursorCheckpoint("operation", opKey, "cursor", operationCursorBeforeBatch ?? null),
        operation_cursor_after_sha256: hashCursorCheckpoint("operation", opKey, "cursor", cursor ?? null),
      });
    }

    // Reload the database-assigned revision before attempting the submission
    // lease. Continuing in this same loop would claim with the old revision.
    if (result.external_job) {
      const preparedJob = result.external_job as OpState["external_job"];
      if (preparedJob?.phase === "prepared" && preparedJob.prepared_at && result.transient_prepared_batch) {
        preparedPayloads.set(opKey, { preparedAt: preparedJob.prepared_at, payload: result.transient_prepared_batch });
      }
      return;
    }

    if (result.done) {
      logger.info("tick: op completed", { opKey, batches: batchCount, progress });
      const completedState: OpState = {
        ...currentState,
        cursor,
        progress,
        status: "completed",
        error: undefined,
        interruption_reason_code: undefined,
        next_auto_resume_at: undefined,
        retry_page_size: undefined,
        last_stage: result.last_stage,
        last_stage_started_at: result.last_stage_started_at,
        last_successful_cursor: cursor,
        result_message: buildResultMessage(opKey, progress),
        updated_at: new Date().toISOString(),
      };
      if (await saveCheckpoint(completedState)) await recordStyleGroupTerminalOutcome(opKey, completedState, "succeeded");
      return;
    }

    // The op is waiting on outside work (e.g. a provider batch): give other operations the worker.
    if (result.yield_tick) {
      return;
    }

    // Yield after MAX_BATCHES_PER_TICK so other operations get a turn
    if (batchCount >= operationBatchLimit(opKey)) {
      logger.info("tick: yielding after max batches", { opKey, batches: batchCount, cursor });
      return; // State already saved above; main loop re-enters tick()
    }
  }
}
