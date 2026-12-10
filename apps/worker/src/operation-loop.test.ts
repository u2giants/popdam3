import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildResultMessage, classifyError, getLane, interruptionReason, runningTagConflict, isProtectedExternalJob, mergeProgress, nextAutoResumeAt, normalizeBatchError, qualifyRebuildRowCounts, rebuildCursorReceipt, scopeSingleAssetTag, tick, WAIT_HEARTBEAT_MS } from "./operation-loop.js";
import { hashCursorCheckpoint } from "./handlers/style-groups.js";
import type { OpState } from "./types.js";
import { setSharedPopdamKeysForTests } from "./shared-ai-config.js";

test("DAM and PopSG remain independently schedulable in either worker order", () => {
  for (const [next, running] of [
    ["embed-dam-search", "sg-embed-search"],
    ["sg-embed-search", "embed-dam-search"],
  ]) {
    assert.notEqual(getLane(next), getLane(running));
    assert.equal(runningTagConflict(next, [running]), false);
  }
});

test("worker preserves unknown and single-asset tagging lanes and conflicts", () => {
  assert.equal(getLane("future-operation"), "future-operation");
  assert.equal(getLane("ai-tag-single-fixture"), "ai-tagging");
  assert.equal(runningTagConflict("ai-tag-single-fixture", ["ai-tag-parallel"]), true);
  assert.equal(runningTagConflict("ai-tag-parallel", ["ai-tag-single-fixture"]), true);
});

const ASSET_ID = "123e4567-e89b-42d3-a456-426614174000";

test("rebuild operation receipts hash typed cursors and keep only approved watermark metadata", () => {
  const marker = "sentinel-private-asset-uuid-123e4567-e89b-42d3-a456-426614174000";
  const state: OpState = {
    status: "interrupted",
    run_id: "rebuild-safe-run",
    params: {
      watermark_protocol: 1,
      rebuild_mode: "incremental",
      changed_since: "2026-10-14T06:00:00.000Z",
      changed_cutoff: "2026-10-15T06:00:00.000Z",
      private_name: marker,
      private_tag: marker,
    },
  };
  const receipt = rebuildCursorReceipt("rebuild-style-groups", state, marker, null);
  assert.deepEqual(receipt, {
    run_id: "rebuild-safe-run",
    changed_since: "2026-10-14T06:00:00.000Z",
    changed_cutoff: "2026-10-15T06:00:00.000Z",
    rebuild_mode: "incremental",
    operation_cursor_sha256: hashCursorCheckpoint("operation", "rebuild-style-groups", "cursor", marker),
    operation_last_successful_cursor_sha256: hashCursorCheckpoint("operation", "rebuild-style-groups", "last_successful_cursor", null),
  });
  assert.doesNotMatch(JSON.stringify(receipt), /sentinel-private-asset-uuid/);
  const numericZero = hashCursorCheckpoint("operation", "rebuild-style-groups", "cursor", 0);
  const stringZero = hashCursorCheckpoint("operation", "rebuild-style-groups", "cursor", "0");
  const nullCursor = hashCursorCheckpoint("operation", "rebuild-style-groups", "cursor", null);
  assert.notEqual(numericZero, stringZero, "numeric and string cursors must retain distinct identities");
  assert.notEqual(nullCursor, numericZero, "a null cursor must not collide with numeric zero");
  assert.deepEqual(rebuildCursorReceipt("other-operation", state, marker, null), {});
});

test("a live provider job is protected from being cleared; an idle one is not", () => {
  // Live phases the guarded writer refuses to drop (shared-db migration
  // 20260824004025 c_live_phases), a bound provider ID, and an ambiguity verdict.
  for (const phase of ["prepared", "submitting", "pending", "applying"]) {
    assert.equal(isProtectedExternalJob({ phase } as never), true, phase);
  }
  assert.equal(isProtectedExternalJob({ phase: "done", provider_batch_id: "batches/x" } as never), true);
  assert.equal(isProtectedExternalJob({ phase: "done", ambiguous_since: "2026-09-25T00:00:00Z" } as never), true);
  // Nothing to protect: no job, or an idle/terminal phase with no bound ID.
  assert.equal(isProtectedExternalJob(undefined), false);
  assert.equal(isProtectedExternalJob({} as never), false);
  assert.equal(isProtectedExternalJob({ phase: "done" } as never), false);
  assert.equal(isProtectedExternalJob({ phase: "prepared", provider_batch_id: "" } as never), true);
});

test("single-asset operation derives its scope from the operation key", () => {
  const scoped = scopeSingleAssetTag(`ai-tag-single-${ASSET_ID}`, { status: "running" });

  assert.deepEqual(scoped?.params?.asset_ids, [ASSET_ID]);
});

test("single-asset operation key remains authoritative when params disagree", () => {
  const scoped = scopeSingleAssetTag(`ai-tag-single-${ASSET_ID}`, {
    status: "running",
    params: { asset_ids: ["223e4567-e89b-42d3-a456-426614174001"] },
  });

  assert.deepEqual(scoped?.params?.asset_ids, [ASSET_ID]);
});

test("malformed single-asset operation keys are rejected", () => {
  assert.equal(scopeSingleAssetTag("ai-tag-single-not-a-uuid", { status: "running" }), null);
});

test("AI progress persists and reports visual-analysis-unavailable outcomes", () => {
  const progress = mergeProgress(
    "ai-tag-all",
    { tagged: 2, visual_analysis_unavailable: 1 },
    { ok: true, done: false, tagged: 3, visual_analysis_unavailable: 2 },
  );

  assert.equal(progress.tagged, 5);
  assert.equal(progress.visual_analysis_unavailable, 3);
  assert.match(buildResultMessage("ai-tag-all", progress), /3 visual analyses unavailable/);
});

test("style-group rebuild progress sums deletions and preserves the largest pre-delete total", () => {
  const progress = mergeProgress(
    "rebuild-style-groups",
    { groups_deleted: 200, total_groups_before_delete: 10_868 },
    { ok: true, done: false, groups_deleted: 200, total_groups_before_delete: 0 },
  );

  assert.equal(progress.groups_deleted, 400);
  assert.equal(progress.total_groups_before_delete, 10_868);
});

const scheduledRebuild: OpState = { status: "running", params: { watermark_protocol: 1 } };

test("actual rebuild counts survive multiple batches, interrupted persistence and finalization", () => {
  let progress = mergeProgress("rebuild-style-groups", {}, { ok: true, done: false, stage: "delete_groups", groups_deleted: 2 });
  for (const batch of [
    { ok: true, done: false, stage: "rebuild_assets", rows_examined: 3, assets_assigned: 1, assets_ungrouped: 1, total_processed: 3 },
    { ok: true, done: false, stage: "rebuild_assets", rows_examined: 4, assets_assigned: 0, assets_ungrouped: 1, total_processed: 7 },
  ]) progress = mergeProgress("rebuild-style-groups", progress, qualifyRebuildRowCounts(batch, scheduledRebuild));

  // This is the persisted progress restored after an interrupted worker restart.
  progress = JSON.parse(JSON.stringify(progress));
  progress = mergeProgress("rebuild-style-groups", progress, qualifyRebuildRowCounts({
    ok: true, done: false, stage: "rebuild_assets", rows_examined: 2, assets_assigned: 1, assets_ungrouped: 0, total_processed: 9,
  }, scheduledRebuild));
  progress = mergeProgress("rebuild-style-groups", progress, { ok: true, done: true, stage: "finalize_stats", counts_processed: 12 });

  assert.equal(progress.rows_examined, 9, "selected candidates accumulate, including unchanged candidates");
  assert.equal(progress.rows_written, 4, "assignments and ungroup operations accumulate, not all selected candidates");
  assert.equal(progress.groups_deleted, 2);
  assert.equal(progress.total_processed, 9);
  assert.equal(progress.counts_processed, 12);
  assert.match(buildResultMessage("rebuild-style-groups", progress), /9 assets checked, 4 assignments changed/);
});

test("an empty scheduled candidate batch reports exact zero rather than unavailable counts", () => {
  const progress = mergeProgress("rebuild-style-groups", {}, qualifyRebuildRowCounts({
    ok: true, done: false, stage: "rebuild_assets", rows_examined: 0, assets_assigned: 0, assets_ungrouped: 0, total_processed: 0,
  }, scheduledRebuild));
  assert.equal(progress.rebuild_counts_exact, true);
  assert.equal(progress.rows_examined, 0);
  assert.equal(progress.rows_written, 0);
  assert.match(buildResultMessage("rebuild-style-groups", progress), /0 assets checked, 0 assignments changed/);
});

test("legacy batch-size estimates and old interrupted prefixes never become actual run totals", () => {
  const legacy = qualifyRebuildRowCounts({
    ok: true, done: false, stage: "rebuild_assets", rows_examined: 500, assets_assigned: 2, assets_ungrouped: 0,
  }, { status: "running" });
  assert.equal(legacy.ok, true, "the original recovery operation still succeeds");
  assert.equal(legacy.rebuild_counts_exact, false);
  let progress = mergeProgress("rebuild-style-groups", {}, legacy);
  progress = mergeProgress("rebuild-style-groups", JSON.parse(JSON.stringify(progress)), qualifyRebuildRowCounts({
    ok: true, done: false, stage: "rebuild_assets", rows_examined: 3, assets_assigned: 1, assets_ungrouped: 0,
  }, scheduledRebuild));
  assert.equal(progress.rows_examined, null);
  assert.equal(progress.rows_written, null);
  assert.match(buildResultMessage("rebuild-style-groups", progress), /counts unavailable/);
  const oldPrefix = mergeProgress("rebuild-style-groups", { total_processed: 500, assigned: 2 }, qualifyRebuildRowCounts({
    ok: true, done: false, stage: "rebuild_assets", rows_examined: 3, assets_assigned: 1, assets_ungrouped: 0,
  }, scheduledRebuild));
  assert.equal(oldPrefix.rows_examined, null, "missing pre-restart actual counts cannot be inferred from a legacy estimate");
});

test("missing or malformed scheduled counts remain unknown without failing the original batch", () => {
  for (const counts of [
    { assets_assigned: 0, assets_ungrouped: 0 },
    { rows_examined: -1, assets_assigned: 0, assets_ungrouped: 0 },
    { rows_examined: 1.5, assets_assigned: 0, assets_ungrouped: 0 },
    { rows_examined: 1, assets_assigned: "1", assets_ungrouped: 0 },
    { rows_examined: 1, assets_assigned: 1, assets_ungrouped: 1 },
  ]) {
    const batch = qualifyRebuildRowCounts({ ok: true, done: false, stage: "rebuild_assets", ...counts }, scheduledRebuild);
    assert.equal(batch.ok, true);
    assert.equal(batch.done, false);
    const progress = mergeProgress("rebuild-style-groups", {}, batch);
    assert.equal(progress.rebuild_counts_exact, false);
    assert.equal(progress.rows_examined, null);
  }
});

test("a failed rebuild batch advances neither actual counters nor completion", () => {
  const previous = { rows_examined: 3, rows_written: 2, rebuild_counts_exact: true, groups: 4, assigned: 2, cleared: 5, groups_deleted: 3, total_processed: 11 };
  const failed = qualifyRebuildRowCounts({
    ok: false, done: false, stage: "rebuild_assets", error: "statement timeout", rows_examined: 10, assets_assigned: 8, assets_ungrouped: 1, groups_created: 3, cleared_assets: 4, groups_deleted: 2, total_processed: 100,
  }, scheduledRebuild);
  assert.equal(failed.ok, false);
  assert.equal(failed.done, false);
  assert.equal(failed.error, "statement timeout");
  const progress = mergeProgress("rebuild-style-groups", previous, failed);
  assert.equal(progress.rows_examined, 3);
  assert.equal(progress.rows_written, 2);
  assert.equal(progress.rebuild_counts_exact, true);
  assert.equal(progress.groups, 4);
  assert.equal(progress.assigned, 2);
  assert.equal(progress.cleared, 5);
  assert.equal(progress.groups_deleted, 3);
  assert.equal(progress.total_processed, 11);
});

test("blank handler errors are made explicit and are not classified as unknown", () => {
  const error = normalizeBatchError("   ");

  assert.equal(error, "Batch failed (handler supplied no message)");
  assert.equal(classifyError(error), "missing_error_message");
});

test("Postgres timeout codes classify even when the database message is blank", () => {
  const reason = interruptionReason({ ok: false, done: false, error: "code=57014" });

  assert.equal(reason, "statement_timeout");
  assert.ok(nextAutoResumeAt(reason, { status: "interrupted", auto_resume_attempts: 0 }));
});

test("lock timeouts classify as the same transient cap class as statement timeouts (#630)", () => {
  const reason = classifyError("apply_erp_item_updates failed: canceling statement due to lock timeout");

  assert.equal(reason, "statement_timeout");
  assert.ok(nextAutoResumeAt(reason, { status: "interrupted", auto_resume_attempts: 0 }));
});

test("configuration reads fail into a resumable dependency timeout", () => {
  const reason = classifyError("AI task model config read timed out after 10000ms");

  assert.equal(reason, "dependency_timeout");
  assert.ok(nextAutoResumeAt(reason, { status: "interrupted", auto_resume_attempts: 0 }));
});

test("pre-submission thumbnail timeouts remain auto-resumable", () => {
  const reason = classifyError("Gemini thumbnail fetch timed out before submission");
  assert.equal(reason, "dependency_timeout");
  assert.ok(nextAutoResumeAt(reason, { status: "interrupted", auto_resume_attempts: 0 }));
});

test("vendored lease contract keeps ambiguity database-owned and phase changes receipt-protected", () => {
  const migration = readFileSync(new URL("../../../shared-db/supabase/migrations/20260824004025_popdam_terminal_external_job_clear.sql", import.meta.url), "utf8");
  assert.match(migration, /Only this function ever declares a submission ambiguous/);
  assert.match(migration, /v_in_phase[\s\S]*ambiguous_submission[\s\S]*phase_protected/);
  assert.match(migration, /v_token_ok[\s\S]*lease_token/);
});

test("pre-POST failures keep the receipt only for a bounded number of retries that fit inside the lease", async () => {
  const { holdReceiptAfterPreSubmissionFailure, MAX_PRE_SUBMISSION_RETRIES, PRE_SUBMISSION_RETRY_MIN_LEASE_MS } = await import("./operation-loop.js");
  const { PreSubmissionError } = await import("./batch-submission-error.js");
  const { assertProviderSubmissionLeaseBudget } = await import("./batch-provider.js");
  assert.throws(() => assertProviderSubmissionLeaseBudget(new Date(Date.now() + 10_000).toISOString()), PreSubmissionError);
  // The claim grants a 120 s lease; retries must fit well inside it.
  assert.ok(PRE_SUBMISSION_RETRY_MIN_LEASE_MS < 120_000);
  assert.ok(MAX_PRE_SUBMISSION_RETRIES <= 5);
  const error = new PreSubmissionError("transient pre-POST failure");
  const lease = new Date(Date.now() + 110_000).toISOString();
  const { rememberSubmissionReceipt, holdsSubmissionReceipt } = await import("./operation-loop.js");
  rememberSubmissionReceipt("op-pre", "receipt");
  for (let attempt = 0; attempt < MAX_PRE_SUBMISSION_RETRIES; attempt++) {
    assert.equal(holdReceiptAfterPreSubmissionFailure("op-pre", error, lease), true);
    assert.equal(holdsSubmissionReceipt("op-pre"), true);
  }
  // Repeating past the bound, or a permanent failure, fails visibly instead.
  assert.equal(holdReceiptAfterPreSubmissionFailure("op-pre", error, lease), false);
  rememberSubmissionReceipt("op-perm", "receipt");
  assert.equal(holdReceiptAfterPreSubmissionFailure("op-perm", new PreSubmissionError("no usable requests", true), lease), false);
  assert.equal(classifyError("Style group thumbnail fetch temporarily failed before submission"), "dependency_timeout");
});

test("a pre-POST failure with too little lease left takes the not_submitted reset instead of retrying", async () => {
  const { holdReceiptAfterPreSubmissionFailure, rememberSubmissionReceipt, holdsSubmissionReceipt, leaseCoversAnotherAttempt, remainingLeaseMs, PRE_SUBMISSION_RETRY_MIN_LEASE_MS } = await import("./operation-loop.js");
  const { PreSubmissionError } = await import("./batch-submission-error.js");
  const now = Date.parse("2026-09-25T12:00:00Z");
  const short = new Date(now + PRE_SUBMISSION_RETRY_MIN_LEASE_MS - 1).toISOString();
  rememberSubmissionReceipt("op-short", "receipt");
  assert.equal(holdReceiptAfterPreSubmissionFailure("op-short", new PreSubmissionError("transient"), short, now), false);
  assert.equal(holdsSubmissionReceipt("op-short"), true, "the receipt is kept for the governed reset, never dropped first");
  assert.equal(leaseCoversAnotherAttempt(new Date(now + PRE_SUBMISSION_RETRY_MIN_LEASE_MS).toISOString(), now), true);
  assert.equal(leaseCoversAnotherAttempt(undefined, now), false);
  assert.equal(remainingLeaseMs(new Date(now - 1).toISOString(), now), 0);
});

test("provider retry backoff stays strictly below the stale-run guard and waits heartbeat", async () => {
  const { STALE_RUN_MS, WAIT_HEARTBEAT_MS, needsWaitHeartbeat } = await import("./operation-loop.js");
  const { MAX_PROVIDER_RETRY_DELAY_MS, transientPollDelayMs } = await import("./handlers/ai-tagging-batch-state.js");
  assert.ok(MAX_PROVIDER_RETRY_DELAY_MS < STALE_RUN_MS);
  for (let failures = 0; failures < 60; failures++) assert.ok(transientPollDelayMs(failures) < STALE_RUN_MS);
  assert.ok(WAIT_HEARTBEAT_MS < STALE_RUN_MS);
  const now = Date.parse("2026-09-25T12:00:00Z");
  const running = (ageMs: number) => ({ status: "running", updated_at: new Date(now - ageMs).toISOString() }) as OpState;
  assert.equal(needsWaitHeartbeat(running(30_000), now), false);
  assert.equal(needsWaitHeartbeat(running(WAIT_HEARTBEAT_MS), now), true);
  assert.equal(needsWaitHeartbeat({ status: "interrupted", updated_at: new Date(now - STALE_RUN_MS).toISOString() } as OpState, now), false);
});

test("image-unusable per-item failures are counted but never trip the failure kill switch", async () => {
  const { detectFailureKillSwitch } = await import("./operation-loop.js");
  const at = new Date().toISOString();
  const unusable = Array.from({ length: 60 }, () => ({ at, error: "Image unusable for visual analysis: no thumbnail", reason_category: "image_unusable" }));
  let progress: Record<string, unknown> = {};
  progress = mergeProgress("ai-tag-untagged", progress, { ok: true, done: false, failed: 60, image_unusable: 60, failure_samples: unusable });
  assert.equal(progress.failed, 60);
  assert.equal(progress.image_unusable, 60);
  assert.equal(detectFailureKillSwitch(progress), null);
  const real = Array.from({ length: 20 }, () => ({ at, error: "DB write failed: boom" }));
  progress = mergeProgress("ai-tag-untagged", progress, { ok: true, done: false, failed: 20, failure_samples: real });
  assert.match(detectFailureKillSwitch(progress) ?? "", /same error/);
  const groups = mergeProgress("ai-tag-group-profiles", {}, { ok: true, done: false, failed: 2, image_unusable: 2 });
  assert.equal(groups.image_unusable, 2);
});

test("a provider POST whose ID save fails releases the receipt so no rebuild can resubmit", async () => {
  const { releaseReceiptAfterPost, holdsSubmissionReceipt, holdReceiptAfterPreSubmissionFailure, rememberSubmissionReceipt } = await import("./operation-loop.js");
  rememberSubmissionReceipt("op-post", "receipt");
  holdReceiptAfterPreSubmissionFailure("op-post", new Error("pre"), new Date(Date.now() + 110_000).toISOString());
  assert.equal(holdsSubmissionReceipt("op-post"), true, "pre-POST failure keeps the receipt");
  releaseReceiptAfterPost("op-post", new Date(Date.now() + 60_000).toISOString());
  assert.equal(holdsSubmissionReceipt("op-post"), false);
});

test("a temporarily failing not_submitted reset keeps the receipt and lands on retry", async () => {
  const { failNeverSentSubmission, rememberSubmissionReceipt, holdsSubmissionReceipt, awaitsNotSubmittedReset } = await import("./operation-loop.js");
  const lease = new Date(Date.now() + 100_000).toISOString();
  const state = {
    status: "running", cursor: 0, run_id: "r1", state_revision: 4,
    external_job: { phase: "submitting", submission_owner: "railway:r1", lease_expires_at: lease },
  } as unknown as OpState;
  let resetCalls = 0;
  const calls: string[] = [];
  const rpc = async (fn: string) => {
    calls.push(fn);
    if (fn === "reset_bulk_operation_submission_lease") {
      resetCalls++;
      if (resetCalls === 1) return { data: null, error: { message: "upstream connect error" } };
      return { data: { ok: true, state_revision: 5, lease_receipt_issued: false, operation: { status: "running", cursor: 0, external_job: { phase: "prepared" } } }, error: null };
    }
    return { data: { ok: true, state_revision: 6, lease_receipt_issued: false, reason: "applied" }, error: null };
  };
  rememberSubmissionReceipt("op-reset", "receipt-1");
  await assert.rejects(failNeverSentSubmission("op-reset", state, 4, "railway:r1", "receipt-1", new Error("no usable requests"), rpc), /upstream connect error/);
  assert.equal(holdsSubmissionReceipt("op-reset"), true, "a transient reset failure never discards the only receipt");
  assert.equal(awaitsNotSubmittedReset("op-reset"), true, "the next tick retries the reset");
  await failNeverSentSubmission("op-reset", state, 4, "railway:r1", "receipt-1", new Error("no usable requests"), rpc);
  assert.equal(holdsSubmissionReceipt("op-reset"), false);
  assert.equal(awaitsNotSubmittedReset("op-reset"), false);
  assert.deepEqual(calls, ["reset_bulk_operation_submission_lease", "reset_bulk_operation_submission_lease", "update_bulk_operation"]);
});

test("a reset attempted after the lease lapsed releases the receipt to lease reconciliation", async () => {
  const { failNeverSentSubmission, rememberSubmissionReceipt, holdsSubmissionReceipt, awaitsNotSubmittedReset } = await import("./operation-loop.js");
  const state = {
    status: "running", cursor: 0, state_revision: 4,
    external_job: { phase: "submitting", lease_expires_at: new Date(Date.now() - 1_000).toISOString() },
  } as unknown as OpState;
  rememberSubmissionReceipt("op-lapsed", "receipt-1");
  const rpc = async () => ({ data: null, error: { message: "receipt_invalid" } });
  await assert.rejects(failNeverSentSubmission("op-lapsed", state, 4, "railway:r1", "receipt-1", new Error("x"), rpc));
  assert.equal(holdsSubmissionReceipt("op-lapsed"), false);
  assert.equal(awaitsNotSubmittedReset("op-lapsed"), false);
});

test("finishing an interrupted reset clears every in-memory submission artifact for the operation", async () => {
  const { forgetSubmissionState, failNeverSentSubmission, rememberSubmissionReceipt, holdsSubmissionReceipt, awaitsNotSubmittedReset } = await import("./operation-loop.js");
  const state = {
    status: "running", cursor: 0, state_revision: 4,
    external_job: { phase: "submitting", lease_expires_at: new Date(Date.now() + 100_000).toISOString() },
  } as unknown as OpState;
  // The reset lands but the terminal write fails: pending state is retained.
  const rpc = async (fn: string) => fn === "reset_bulk_operation_submission_lease"
    ? { data: { ok: true, state_revision: 5, lease_receipt_issued: false, operation: { status: "running", external_job: { phase: "prepared" } } }, error: null }
    : { data: null, error: { message: "network" } };
  rememberSubmissionReceipt("op-finish", "receipt-1");
  await assert.rejects(failNeverSentSubmission("op-finish", state, 4, "railway:r1", "receipt-1", new Error("x"), rpc));
  assert.equal(awaitsNotSubmittedReset("op-finish"), true);
  // The tick's interrupted-reset finisher then clears it, so a later run is not failed by stale memory.
  forgetSubmissionState("op-finish");
  assert.equal(awaitsNotSubmittedReset("op-finish"), false);
  assert.equal(holdsSubmissionReceipt("op-finish"), false);
  // A fresh receipt also starts clean even if something was left behind.
  rememberSubmissionReceipt("op-finish-2", "r");
  await assert.rejects(failNeverSentSubmission("op-finish-2", state, 4, "railway:r1", "r", new Error("x"), rpc));
  rememberSubmissionReceipt("op-finish-2", "new-receipt");
  assert.equal(awaitsNotSubmittedReset("op-finish-2"), false);
});

test("the tick clears in-memory submission state when it finishes an interrupted reset", () => {
  const source = readFileSync(new URL("./operation-loop.ts", import.meta.url), "utf8");
  assert.match(source, /finishInterruptedReset\([\s\S]{0,400}forgetSubmissionState\(opKey\)/);
});

test("a temporarily failing definitive-rejection reset keeps the receipt and lands on retry", async () => {
  const { failDefinitivelyRejectedSubmission, rememberSubmissionReceipt, holdsSubmissionReceipt, awaitsNotSubmittedReset } = await import("./operation-loop.js");
  const { DefinitiveBatchRejectionError } = await import("./batch-submission-error.js");
  const state = {
    status: "running", cursor: 0, run_id: "r1", state_revision: 4,
    external_job: { phase: "submitting", lease_expires_at: new Date(Date.now() + 100_000).toISOString() },
  } as unknown as OpState;
  let resetCalls = 0;
  const rpc = async (fn: string) => {
    if (fn === "reset_bulk_operation_submission_lease") {
      resetCalls++;
      if (resetCalls === 1) return { data: null, error: { message: "upstream connect error" } };
      return { data: { ok: true, state_revision: 5, lease_receipt_issued: false, operation: { status: "running", cursor: 0, external_job: { phase: "prepared" } } }, error: null };
    }
    return { data: { ok: true, state_revision: 6, lease_receipt_issued: false, reason: "applied" }, error: null };
  };
  const rejection = new DefinitiveBatchRejectionError("OpenRouter", 400, { category: "invalid_request" });
  rememberSubmissionReceipt("op-def", "receipt-1");
  await assert.rejects(failDefinitivelyRejectedSubmission("op-def", state, 4, "railway:r1", "receipt-1", rejection, rpc), /upstream connect error/);
  assert.equal(holdsSubmissionReceipt("op-def"), true, "the only receipt is kept for the retry");
  assert.equal(awaitsNotSubmittedReset("op-def"), true);
  const failed = await failDefinitivelyRejectedSubmission("op-def", state, 4, "railway:r1", "receipt-1", rejection, rpc);
  assert.equal(failed.status, "failed");
  assert.equal(holdsSubmissionReceipt("op-def"), false);
  assert.equal(awaitsNotSubmittedReset("op-def"), false);
});

test("a same-owner lease renewal does not reset the pre-POST retry ceiling", async () => {
  const { holdReceiptAfterPreSubmissionFailure, rememberSubmissionReceipt, MAX_PRE_SUBMISSION_RETRIES } = await import("./operation-loop.js");
  const { PreSubmissionError } = await import("./batch-submission-error.js");
  const lease = new Date(Date.now() + 110_000).toISOString();
  rememberSubmissionReceipt("op-renew", "receipt-1");
  for (let attempt = 0; attempt < MAX_PRE_SUBMISSION_RETRIES; attempt++) {
    assert.equal(holdReceiptAfterPreSubmissionFailure("op-renew", new PreSubmissionError("transient"), lease), true);
    rememberSubmissionReceipt("op-renew", "receipt-1"); // renewal re-remembers the same receipt
  }
  assert.equal(holdReceiptAfterPreSubmissionFailure("op-renew", new PreSubmissionError("transient"), lease), false);
  // A genuinely new receipt starts a fresh count.
  rememberSubmissionReceipt("op-renew", "receipt-2");
  assert.equal(holdReceiptAfterPreSubmissionFailure("op-renew", new PreSubmissionError("transient"), lease), true);
});

test("completion messages report images that were unusable", () => {
  assert.match(buildResultMessage("ai-tag-untagged", { tagged: 3, failed: 2, image_unusable: 2, visual_analysis_unavailable: 1 }), /3 visual analyses unavailable.*2 failed \(2 with unusable images\)/);
  assert.match(buildResultMessage("ai-tag-group-profiles", { profiled: 1, failed: 1, image_unusable: 1 }), /1 without usable representative images.*\(1 with unusable images\)/);
});

test("a completed provider job is cleared immediately while the receipt is still held", async () => {
  const { clearCompletedJobNow, rememberSubmissionReceipt, holdsSubmissionReceipt } = await import("./operation-loop.js");
  const writes: Array<{ state: OpState; revision: number }> = [];
  const stored = {
    status: "running", cursor: "ai1:1:123e4567-e89b-42d3-a456-426614174000", state_revision: 8,
    external_job: { phase: "completed", provider_batch_id: "batch-1", lease_proof: "digest", operation_done_after_clear: false },
  } as unknown as OpState;
  rememberSubmissionReceipt("op-clear", "receipt-1");
  const persist = (async (_key: string, state: OpState, options: { expectedRevision: number }) => {
    writes.push({ state, revision: options.expectedRevision });
    return { ok: true, state_revision: 9, reason: "ok", lease_receipt_issued: false, submission_owner: null, lease_expires_at: null, lease_token: null };
  }) as never;
  assert.equal(await clearCompletedJobNow("op-clear", { ok: true, state_revision: 8, operation: stored }, "receipt-1", persist), true);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].revision, 8);
  const job = writes[0].state.external_job as Record<string, unknown>;
  assert.equal(job.clear_after_reconciliation, true);
  assert.equal(job.lease_token, "receipt-1");
  assert.equal(job.lease_proof, "digest", "the exact stored job is offered back");
  assert.equal(writes[0].state.status, "running");
  assert.equal(holdsSubmissionReceipt("op-clear"), false);
  // Not a completed job: nothing is written.
  assert.equal(await clearCompletedJobNow("op-clear", { ok: true, state_revision: 8, operation: { ...stored, external_job: { phase: "applying", provider_batch_id: "batch-1" } } }, "r", persist), false);
  assert.equal(writes.length, 1);
});

test("receipt-less clear after a crash matches the vendored #3543 contract and treats a repeat clear as done", () => {
  const migration = readFileSync(new URL("../../../shared-db/supabase/migrations/20260930193549_popdam_expired_lease_terminal_external_job_clear.sql", import.meta.url), "utf8");
  assert.match(migration, /no receipt was presented and the submission lease has not expired/);
  assert.match(migration, /v_reason := 'already_cleared'/);
  const source = readFileSync(new URL("./operation-loop.ts", import.meta.url), "utf8");
  assert.match(source, /resultJob\?\.lease_token \|\| resultJob\?\.clear_after_reconciliation/);
  assert.match(source, /saved\.reason === "already_cleared" && resultJob\.clear_after_reconciliation/);
});


test("a state cursor ahead of loop progress never labels the partial sum exact", () => {
  const previous = { rows_examined: 3, rows_written: 2, rebuild_counts_exact: true, total_processed: 3 };
  const progress = mergeProgress("rebuild-style-groups", previous, qualifyRebuildRowCounts({
    ok: true, done: false, stage: "rebuild_assets", rows_examined: 2, assets_assigned: 1, assets_ungrouped: 0, total_processed: 8,
  }, scheduledRebuild));
  assert.equal(progress.total_processed, 8, "the authoritative handler total and job progress are preserved");
  assert.equal(progress.rebuild_counts_exact, false);
  assert.equal(progress.rows_examined, null);
  assert.equal(progress.rows_written, null);
  assert.match(buildResultMessage("rebuild-style-groups", progress), /counts unavailable/);
});
test("missing authoritative scheduled total never becomes an exact run count", () => {
  const progress = mergeProgress("rebuild-style-groups", {}, qualifyRebuildRowCounts({
    ok: true, done: false, stage: "rebuild_assets", rows_examined: 2, assets_assigned: 1, assets_ungrouped: 0,
  }, scheduledRebuild));
  assert.equal(progress.rebuild_counts_exact, false);
  assert.equal(progress.rows_examined, null);
});

test("Meta guarded exact clear advances one asset or persists bounded retry, never malformed or refused state", async () => {
 const {clearCompletedJobNow}=await import("./operation-loop.js");
 const id="123e4567-e89b-42d3-a456-426614174000";
 const stored:OpState={status:"running",cursor:0,params:{asset_ids:[id]},meta_tag_attempt:{asset_id:id,method_index:0,same_model_retry:0},external_job:{provider:"meta-responses",phase:"completed",provider_batch_id:"opaque-id",next_cursor:1,operation_done_after_clear:true,meta_asset_terminal:true,items:[{asset_id:id,custom_id:"x",status:"applied"}]}};
 const writes:OpState[]=[];
 const persist=(async(_key:string,state:OpState)=>{writes.push(state);return {ok:true,state_revision:2,reason:"ok"};}) as never;
 assert.equal(await clearCompletedJobNow("meta",{ok:true,state_revision:1,operation:stored},"receipt",persist),true);
 assert.equal(writes[0].cursor,1);assert.equal(writes[0].meta_tag_attempt,null);assert.equal(writes[0].status,"completed");
 const retry={...stored,external_job:{...stored.external_job!,meta_asset_terminal:false,meta_next_attempt:{asset_id:id,method_index:1,same_model_retry:0}}};
 assert.equal(await clearCompletedJobNow("meta",{ok:true,state_revision:1,operation:retry},"receipt",persist),true);
 assert.equal(writes[1].cursor,0);assert.equal(writes[1].meta_tag_attempt?.method_index,1);assert.equal(writes[1].status,"running");
 assert.equal(await clearCompletedJobNow("meta",{ok:true,state_revision:1,operation:{...stored,external_job:{...stored.external_job!,next_cursor:2}}},"receipt",persist),false);
 assert.equal(await clearCompletedJobNow("meta",{ok:true,state_revision:1,operation:{...retry,external_job:{...retry.external_job!,meta_next_attempt:{asset_id:id,method_index:3,same_model_retry:0}}}},"receipt",persist),false);
 assert.equal(writes.length,2);
 const refused=(async()=>({ok:false,state_revision:1,reason:"revision_conflict"})) as never;
 assert.equal(await clearCompletedJobNow("meta",{ok:true,state_revision:1,operation:stored},"receipt",refused),false);
 assert.equal(stored.cursor,0);assert.equal(stored.external_job?.provider_batch_id,"opaque-id");
});

test("the same error spread thinly over many successes does not stop a run; a burst does", async () => {
  const { detectFailureKillSwitch } = await import("./operation-loop.js");
  const at = new Date().toISOString();
  const error = "AI call error: Model returned invalid structured tag data";
  let progress: Record<string, unknown> = {};
  for (let i = 0; i < 25; i++) progress = mergeProgress("ai-tag-parallel", progress, { ok: true, done: false, tagged: 19, failed: 1, failure_samples: [{ at, error }] });
  assert.equal(detectFailureKillSwitch(progress), null);
  progress = mergeProgress("ai-tag-parallel", progress, { ok: true, done: false, failed: 20, failure_samples: Array.from({ length: 20 }, () => ({ at, error })) });
  assert.match(detectFailureKillSwitch(progress) ?? "", /same error/);
});

test("twenty scattered failures merged in one large batch do not stop a run", async () => {
  const { detectFailureKillSwitch } = await import("./operation-loop.js");
  const at = new Date().toISOString();
  const error = "AI call error: Model returned invalid structured tag data";
  let progress: Record<string, unknown> = {};
  for (let i = 0; i < 3; i++) progress = mergeProgress("ai-tag-parallel", progress, { ok: true, done: false, tagged: 180, failed: 12, failure_samples: Array.from({ length: 12 }, () => ({ at, error })) });
  progress = mergeProgress("ai-tag-parallel", progress, { ok: true, done: false, tagged: 171, failed: 21, failure_samples: Array.from({ length: 21 }, () => ({ at, error })) });
  assert.equal(detectFailureKillSwitch(progress), null);
});

test("small-batch systematic failures at 0.5 share fire even after zero-failure batches", async () => {
  const { detectFailureKillSwitch } = await import("./operation-loop.js");
  const at = new Date().toISOString();
  const error = "AI call error: Model returned invalid structured tag data";

  // 5 failures per 10-item batch over 4 batches = 20/40 = 0.5, preceded by an older isolated failure and clean batches
  let tenBatchProgress = mergeProgress("ai-tag-parallel", {}, { ok: true, done: false, tagged: 9, failed: 1, failure_samples: [{ at, error }] });
  for (let i = 0; i < 10; i++) {
    tenBatchProgress = mergeProgress("ai-tag-parallel", tenBatchProgress, { ok: true, done: false, tagged: 10, failed: 0, failure_samples: [] });
  }
  for (let i = 0; i < 4; i++) {
    tenBatchProgress = mergeProgress("ai-tag-parallel", tenBatchProgress, {
      ok: true,
      done: false,
      tagged: 5,
      failed: 5,
      failure_samples: Array.from({ length: 5 }, () => ({ at, error })),
    });
  }
  assert.match(detectFailureKillSwitch(tenBatchProgress) ?? "", /same error/);

  // 1 failure per 2-item batch over 20 batches = 20/40 = 0.5, preceded by clean batches
  let twoBatchProgress = mergeProgress("ai-tag-parallel", {}, { ok: true, done: false, tagged: 200, failed: 0, failure_samples: [] });
  for (let i = 0; i < 20; i++) {
    twoBatchProgress = mergeProgress("ai-tag-parallel", twoBatchProgress, {
      ok: true,
      done: false,
      tagged: 1,
      failed: 1,
      failure_samples: [{ at, error }],
    });
  }
  assert.match(detectFailureKillSwitch(twoBatchProgress) ?? "", /same error/);
});

test("small-batch spread just below 0.5 share does not fire Tier 1", async () => {
  const { detectFailureKillSwitch } = await import("./operation-loop.js");
  const at = new Date().toISOString();
  const error = "AI call error: Model returned invalid structured tag data";

  // 19 * 2-item batches (1 fail each) + 1 * 3-item batch (1 fail) = 20 / 41 (< 0.5)
  let twoItemNearMiss: Record<string, unknown> = {};
  for (let i = 0; i < 19; i++) {
    twoItemNearMiss = mergeProgress("ai-tag-parallel", twoItemNearMiss, { ok: true, done: false, tagged: 1, failed: 1, failure_samples: [{ at, error }] });
  }
  twoItemNearMiss = mergeProgress("ai-tag-parallel", twoItemNearMiss, { ok: true, done: false, tagged: 2, failed: 1, failure_samples: [{ at, error }] });
  assert.equal(detectFailureKillSwitch(twoItemNearMiss), null);

  // 3 * 10-item batches (5 fails each) + 1 * 11-item batch (5 fails) = 20 / 41 (< 0.5)
  let tenItemNearMiss: Record<string, unknown> = {};
  for (let i = 0; i < 3; i++) {
    tenItemNearMiss = mergeProgress("ai-tag-parallel", tenItemNearMiss, {
      ok: true,
      done: false,
      tagged: 5,
      failed: 5,
      failure_samples: Array.from({ length: 5 }, () => ({ at, error })),
    });
  }
  tenItemNearMiss = mergeProgress("ai-tag-parallel", tenItemNearMiss, {
    ok: true,
    done: false,
    tagged: 6,
    failed: 5,
    failure_samples: Array.from({ length: 5 }, () => ({ at, error })),
  });
  assert.equal(detectFailureKillSwitch(tenItemNearMiss), null);
});

test("missing seen skips Tier 1 on legacy and hybrid windows until 20 stamped failures accumulate", async () => {
  const { detectFailureKillSwitch } = await import("./operation-loop.js");
  const at = new Date().toISOString();
  const error = "AI call error: Model returned invalid structured tag data";

  // Pure legacy samples without `seen`: skipped by Tier 1 (keep failed < 50 so Tier 2 does not trigger)
  const legacyOnly = {
    tagged: 100,
    failed: 20,
    failure_samples: Array.from({ length: 20 }, () => ({ at, error })),
  };
  assert.equal(detectFailureKillSwitch(legacyOnly), null);

  // Hybrid window: 15 legacy unstamped samples + 5 stamped samples -> still skipped until 20 stamped failures exist
  let hybrid: Record<string, unknown> = {
    tagged: 500,
    failed: 15,
    failure_samples: Array.from({ length: 15 }, () => ({ at, error })),
  };
  hybrid = mergeProgress("ai-tag-parallel", hybrid, {
    ok: true,
    done: false,
    tagged: 5,
    failed: 5,
    failure_samples: Array.from({ length: 5 }, () => ({ at, error })),
  });
  assert.equal(detectFailureKillSwitch(hybrid), null);

  // Once 15 more stamped failures arrive (20 stamped in `recent` out of 40 items), Tier 1 fires
  for (let i = 0; i < 3; i++) {
    hybrid = mergeProgress("ai-tag-parallel", hybrid, {
      ok: true,
      done: false,
      tagged: 5,
      failed: 5,
      failure_samples: Array.from({ length: 5 }, () => ({ at, error })),
    });
  }
  assert.match(detectFailureKillSwitch(hybrid) ?? "", /same error/);

  // Pre-`batch_size` samples with `seen` only still fall back cleanly to the prior `seen`
  const seenOnlyBurst = {
    tagged: 120,
    failed: 21,
    failure_samples: [
      { at, error, seen: 100 },
      ...Array.from({ length: 20 }, () => ({ at, error, seen: 140 })),
    ],
  };
  assert.match(detectFailureKillSwitch(seenOnlyBurst) ?? "", /same error/);
});

test("group-profiles, bakeoff, and other structured-failure operations stamp seen and batch_size for Tier 1", async () => {
  const { detectFailureKillSwitch } = await import("./operation-loop.js");
  const at = new Date().toISOString();
  const error = "Provider returned error";

  let groupProfiles = mergeProgress("ai-tag-group-profiles", {}, { ok: true, done: false, profiled: 100, failed: 0, failure_samples: [] });
  for (let i = 0; i < 4; i++) {
    groupProfiles = mergeProgress("ai-tag-group-profiles", groupProfiles, {
      ok: true,
      done: false,
      profiled: 5,
      failed: 5,
      failure_samples: Array.from({ length: 5 }, () => ({ at, error })),
    });
  }
  assert.match(detectFailureKillSwitch(groupProfiles) ?? "", /same error/);

  let bakeoff: Record<string, unknown> = {};
  for (let i = 0; i < 5; i++) {
    bakeoff = mergeProgress("ai-tag-bakeoff", bakeoff, {
      ok: true,
      done: false,
      evaluated: 4,
      failed: 4,
      failure_samples: Array.from({ length: 4 }, () => ({ at, error })),
    });
  }
  assert.match(detectFailureKillSwitch(bakeoff) ?? "", /same error/);

  for (const [opKey, okKey] of [
    ["shorten-item-descriptions", "shortened"],
    ["refresh-group-metadata", "refreshed"],
    ["tag-popsg-files", "processed"],
  ] as const) {
    let progress: Record<string, unknown> = {};
    for (let i = 0; i < 4; i++) {
      progress = mergeProgress(opKey, progress, {
        ok: true,
        done: false,
        [okKey]: 5,
        failed: 5,
        failure_samples: Array.from({ length: 5 }, () => ({ at, error })),
      });
    }
    assert.match(detectFailureKillSwitch(progress) ?? "", /same error/, opKey);
  }
});

test("rich PDF progress drops the yield flag and clears the waiting count after applying results", () => {
  const waiting = mergeProgress("rich-pdf-extract", { yield_tick: true, submitted: 3 }, {
    ok: true, done: false, processed: 0, batch_waiting: 3, yield_tick: true,
  });
  assert.equal(waiting.submitted, 3);
  assert.equal(waiting.batch_waiting, 3);
  assert.equal("yield_tick" in waiting, false);

  const applied = mergeProgress("rich-pdf-extract", waiting, { ok: true, done: false, processed: 3 });
  assert.equal(applied.processed, 3);
  assert.equal(applied.batch_waiting, 0);
});

test("the worker persists successful batch progress before yielding to other operations", () => {
  const source = readFileSync(new URL("./operation-loop.ts", import.meta.url), "utf8");
  const persisted = source.indexOf("const stillRunning = await saveCheckpoint");
  const yielded = source.indexOf("if (result.yield_tick)");
  assert.ok(persisted >= 0 && yielded > persisted);
  assert.match(source.slice(persisted, yielded), /progress,\s*status: "running"/);
});

test("explicit SubQ failure reasons schedule retry without relying on message text", () => {
  for (const error_code of ["rate_limited", "gateway_timeout", "connection_error", "dependency_timeout"]) {
    const reason = interruptionReason({ ok: false, done: false, error: "SubQ request failed", error_code });
    assert.equal(reason, error_code);
    assert.ok(nextAutoResumeAt(reason, { status: "running", cursor: 0 }));
  }
});

test("ERP classification resumes a saved batch, heartbeats, and discards results after Stop", { timeout: 3_000 }, async (t) => {
  const now = Date.parse("2026-12-02T12:00:00Z");
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now });
  const cursor = "123e4567-e89b-42d3-a456-426614173fff";
  let state: OpState = {
    status: "interrupted",
    interruption_reason_code: "gateway_timeout",
    cursor,
    run_id: "erp-test-run",
    state_revision: 4,
    started_at: new Date(now).toISOString(),
    updated_at: new Date(now).toISOString(),
  };
  let predictionWrites = 0;
  let heartbeatWrites = 0;
  let heartbeatSaved!: () => void;
  const heartbeat = new Promise<void>((resolve) => { heartbeatSaved = resolve; });
  const item = {
    id: ASSET_ID, source_id: "ART1", source_system: "coldlion",
    division_code: "SP001", style_number: "ART1", item_description: "Wall art canvas",
  };
  const configs: Record<string, unknown> = {
    AUTO_TAG_NEW_FILES: { enabled: false },
    AI_TASK_MODELS: { erp_classification_batch: "subq-direct/subq-savant-1.4" },
  };
  setSharedPopdamKeysForTests({ subq: "fake-subq-key" });
  t.after(() => setSharedPopdamKeysForTests(null));
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === "api.subq.ai") {
      t.mock.timers.tick(WAIT_HEARTBEAT_MS);
      await heartbeat;
      state = { ...state, status: "interrupted", interruption_reason_code: "user_stop", state_revision: 7 };
      const content = JSON.stringify({ 0: { c: "Wall", p: 1 } });
      const chunk = JSON.stringify({ choices: [{ delta: { content } }] });
      return new Response(`data: ${chunk}\ndata: [DONE]`);
    }
    if (url.hostname !== "localhost") return new Response(null, { status: 503 });
    switch (url.pathname.split("/").at(-1)) {
      case "admin_config": {
        const key = url.searchParams.get("key")?.replace(/^eq\./, "") ?? "";
        const value = key === "BULK_OPERATIONS" ? { "erp-classify": state } : configs[key];
        return Response.json(value === undefined ? [] : [{ value }]);
      }
      case "plm_item_list":
        assert.equal(url.searchParams.get("id"), `gt.${cursor}`);
        return Response.json([item]);
      case "pim_item_picker":
        return Response.json([{ item_id: item.id, item_number: item.source_id, source_system: item.source_system, division_code: item.division_code }]);
      case "assets":
        return Response.json([{ sku: item.style_number, division_code: item.division_code }]);
      case "product_category_predictions":
        if (init?.method === "POST") predictionWrites++;
        return Response.json([]);
      case "update_bulk_operation": {
        const request = JSON.parse(String(init?.body));
        assert.equal(request.p_expected_revision, state.state_revision);
        assert.equal(request.p_op_key, "erp-classify");
        assert.equal(request.p_op_state.cursor, cursor);
        if (state.status === "interrupted") {
          assert.equal(request.p_op_state.status, "running");
        } else {
          assert.equal(request.p_only_if_status, "running");
          assert.equal(request.p_op_state.updated_at, new Date(now + WAIT_HEARTBEAT_MS).toISOString());
          heartbeatWrites++;
          heartbeatSaved();
        }
        const revision = state.state_revision! + 1;
        state = { ...request.p_op_state, state_revision: revision };
        return Response.json({ ok: true, reason: "updated", state_revision: revision, lease_receipt_issued: false });
      }
      default:
        return Response.json([]);
    }
  });

  await tick();
  assert.equal(state.status, "running");
  assert.equal(state.auto_resume_attempts, 1);
  await tick();
  assert.equal(heartbeatWrites, 1);
  assert.equal(predictionWrites, 0);
  assert.equal(state.status, "interrupted");
  assert.equal(state.cursor, cursor);
});
