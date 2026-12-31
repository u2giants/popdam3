/**
 * What the worker does each round before it processes any batch: optional
 * maintenance, then loading every job, marking stale runs, resuming interrupted
 * ones, letting parallel tagging step aside, promoting queued jobs and choosing
 * the next job to work on. schedulePass() calls these in this order.
 *
 * Each stage takes the job list and returns the updated list, or says to stop
 * this round. No stage changes the list it was given.
 *
 * `busy` are the jobs that have a turn at the same time. Their own turn saves
 * them, so no stage saves or starts them; they still hold their lanes and
 * conflicts, whatever their saved status says.
 */
import { conflictsFor, getOperationLane } from "../../../supabase/functions/_shared/operation-policy.js";
import { isStopping, trackBackgroundWork } from "./shutdown.js";
import { maybeQueueAutoTagging } from "./auto-tag-new.js";
import { withDependencyTimeout } from "./bounded-dependency.js";
import { maybeSuggestCharacters } from "./handlers/character-prefill.js";
import { maybeRefreshFileSearchNames } from "./handlers/coldlion-licensing.js";
import { maybeFillLateLicensing, maybeFollowColdLion } from "./handlers/late-licensing.js";
import { processPendingPopSGTags } from "./handlers/popsg-tags.js";
import { maybeMirrorSeaDrive } from "./handlers/seadrive-mirror.js";
import { maybeRefreshSupersededLabels } from "./handlers/superseded-labels.js";
import { logger } from "./logger.js";
import { observePausedMetaResponse, synchronizeMetaReservations } from "./meta-model-api.js";
import { isTransientInterruption, isValidAutoResumeCursor } from "./operation-retry.js";
import {
  AUTO_RESUME_MAX_ATTEMPTS, CONFIG_KEY, failedState, heartbeatWhileWaiting, interruptedState, persistOpState,
  rebuildCursorReceipt, recordStyleGroupTerminalOutcome,
} from "./operation-state.js";
import {
  dropLapsedAcknowledgement, forgetLostSubmission, holdsAcceptedAcknowledgement, reconcileHeldAcknowledgement,
} from "./operation-submission.js";
import { META_KEY_IDS } from "./meta-refusal.js";
import { getSharedPopdamKey } from "./shared-ai-config.js";
import { ableToSaveSince, activeJobs, longestWaitingFirst, recordTurn } from "./operation-turns.js";
import { db } from "./supabase.js";
import type { OpState } from "./types.js";
import { storedOperations } from "./db-values.js";

/** Every job by its key, in the order the database returned them. */
export type Operations = Record<string, OpState>;
export type OperationEntry = [opKey: string, state: OpState];

export const STALE_RUN_MINUTES = 10;
export const STALE_RUN_MS = STALE_RUN_MINUTES * 60 * 1000;

export function runningTagConflict(opKey: string, running: Iterable<string>): boolean {
  const normalized = opKey.startsWith("ai-tag-single-") ? "ai-tag-all" : opKey;
  const keys = [...running];
  return (normalized === "ai-tag-parallel" && keys.some(key => key.startsWith("ai-tag-single-"))) ||
    conflictsFor(opKey).some(key => keys.includes(key));
}

export function getLane(opKey: string): string {
  if (opKey.startsWith("ai-tag-single-")) return "ai-tagging";
  // The table puts it beside embed-dam-search; the worker runs it in its own lane so neither waits for the other.
  if (opKey === "sg-embed-search") return opKey;
  return getOperationLane(opKey);
}

const NONE: ReadonlySet<string> = new Set();

/** Whether a job may not run beside the jobs that have a turn now. */
function blockedByBusy(opKey: string, busy: ReadonlySet<string>): boolean {
  return [...busy].some(key => key === opKey || getLane(key) === getLane(opKey) ||
    runningTagConflict(opKey, [key]) || runningTagConflict(key, [opKey]));
}

/** Running, able to save, and silent for too long. Time spent waiting for another job does not count. */
function detectStaleRun(opKey: string, op: OpState): boolean {
  if (op.status !== "running") return false;
  if (!op.updated_at) return false;
  return Date.now() - ableToSaveSince(opKey, new Date(op.updated_at).getTime()) > STALE_RUN_MS;
}

// Share the retry predicate with checkpoint yielding: neither a user stop nor
// an ineligible retry may take the tagging lane away.
function isDueAutoResume(opKey: string, op: OpState): boolean {
  return op.status === "interrupted" &&
    op.interruption_reason_code !== "user_stop" &&
    isTransientInterruption(op.interruption_reason_code) &&
    isValidAutoResumeCursor(opKey, op.cursor, op.params) &&
    (!op.next_auto_resume_at || new Date(op.next_auto_resume_at).getTime() <= Date.now()) &&
    (op.auto_resume_attempts ?? 0) < AUTO_RESUME_MAX_ATTEMPTS;
}

function runningOnly(ops: Operations): OperationEntry[] {
  return Object.entries(ops).filter(([, op]) => op.status === "running");
}

/** Optional upkeep. Each part has a time budget and never blocks or breaks the job loop. */
export async function runMaintenance(): Promise<void> {
  // Best-effort, self-throttled (weekly) — never blocks or breaks the op loop.
  try {
    await withDependencyTimeout("SeaDrive mirror maintenance", maybeMirrorSeaDrive());
  } catch (error) {
    logger.warn("tick: SeaDrive maintenance exceeded its budget; continuing to queued operations", { error: String(error) });
  }
  try {
    // That job writes the same tags.
    if (isStopping()) return;
    if (!activeJobs().has("tag-popsg-files")) {
      await withDependencyTimeout("PopSG pending-tag maintenance", trackBackgroundWork(processPendingPopSGTags()));
    }
  } catch (error) {
    logger.warn("tick: PopSG maintenance exceeded its budget; continuing to queued operations", { error: String(error) });
  }

  try {
    if (isStopping()) return;
    await withDependencyTimeout("Automatic tagging of new files", trackBackgroundWork(maybeQueueAutoTagging()));
  } catch (error) {
    logger.warn("tick: automatic new-file tagging check failed; continuing", { error: String(error) });
  }
  if (isStopping()) return;
  maybeSuggestCharacters();
  maybeFillLateLicensing();
  maybeFollowColdLion();
  maybeRefreshFileSearchNames();
  maybeRefreshSupersededLabels();
}

/**
 * Owner ruling 2026-12-24 (#2091): a submission with an unknown outcome never holds
 * tagging. The database drops its receipt, so a late answer cannot be applied, and
 * sends the same page once more (a page lost twice is skipped).
 */
async function releaseLostSubmissions(ops: Operations, busy: ReadonlySet<string>): Promise<boolean> {
  let released = false;
  for (const [opKey, op] of Object.entries(ops)) {
    if (busy.has(opKey)) continue;
    if (op.external_job?.phase !== "ambiguous_submission" || op.external_job.provider_batch_id) continue;
    const { data, error } = await db().rpc("reconcile_ambiguous_bulk_operation", {
      p_op_key: opKey, p_expected_revision: op.state_revision ?? 0, p_reason: "submission outcome unknown",
    });
    const outcome = data as { ok?: boolean; reason?: string; basis?: string } | null;
    if (error || !outcome?.ok) {
      logger.warn("tick: lost submission was not released", { opKey, reason: error?.message ?? outcome?.reason ?? "no proof" });
      continue;
    }
    forgetLostSubmission(opKey);
    logger.warn("tick: released a lost submission; tagging continues", { opKey, basis: outcome.basis });
    released = true;
  }
  return released;
}

/**
 * Load every job and match it to what this worker holds in memory. Null stops this round:
 * the read failed, or a lost submission was released and its job has a new revision.
 */
export async function loadOperations(busy = NONE): Promise<Operations | null> {
  const { data: configRow, error: configErr } = await withDependencyTimeout("Bulk operation acknowledgement reconciliation", db()
    .from("admin_config")
    .select("value")
    .eq("key", CONFIG_KEY)
    .maybeSingle());

  if (configErr) {
    logger.error("tick: failed to load BULK_OPERATIONS", { error: configErr.message });
    return null;
  }

  const allOps = storedOperations(configRow?.value);
  for (const [key, state] of Object.entries(allOps)) if (!busy.has(key)) reconcileHeldAcknowledgement(key, state);
  if (await releaseLostSubmissions(allOps, busy)) return null;
  synchronizeMetaReservations(allOps);
  for (const id of META_KEY_IDS) await observePausedMetaResponse(allOps, await getSharedPopdamKey(id) ?? "");
  return allOps;
}

/** Mark running jobs that stopped saving as interrupted. */
export async function markStaleRuns(loaded: Operations, busy = NONE): Promise<Operations> {
  const ops = { ...loaded };
  const staleUpdates: Operations = {};
  for (const [key, op] of Object.entries(loaded)) {
    if (!blockedByBusy(key, busy) && detectStaleRun(key, op)) {
      logger.warn("tick: stale lock detected", { opKey: key, last_updated: op.updated_at });
      ops[key] = interruptedState(op, "stale_run", `No progress for ${STALE_RUN_MINUTES}+ minutes — marked as stale`);
      staleUpdates[key] = ops[key];
    }
  }

  // Persist stale lock changes
  // Revision-guarded: a newer save (e.g. a user Stop) must not be clobbered.
  for (const [key, op] of Object.entries(staleUpdates)) {
    const original = loaded[key];
    const saved = await persistOpState(key, op, { expectedRevision: original?.state_revision ?? 0 });
    if (!saved) {
      logger.info("tick: stale-run save refused; state changed underneath", { opKey: key });
      ops[key] = original;
    }
  }
  return ops;
}

/**
 * Auto-resume interrupted ops (e.g. after a deploy killed the previous worker).
 * Only resume ops that were NOT stopped by the user and have a valid cursor.
 * Cap at AUTO_RESUME_MAX_ATTEMPTS to prevent infinite crash loops.
 * `loaded` is the list as read from the database: its revisions guard each save.
 */
export async function resumeInterrupted(current: Operations, loaded: Operations, busy = NONE): Promise<Operations> {
  const ops = { ...current };
  const resumed: Operations = {};
  const runningKeys = new Set(runningOnly(current).map(([key]) => key));
  for (const [key, op] of Object.entries(current)) {
    const lane = getLane(key);
    const laneBusy = [...runningKeys].some((runningKey) => getLane(runningKey) === lane);
    const crossLaneBusy = runningTagConflict(key, runningKeys);
    if (
      isDueAutoResume(key, op) &&
      !blockedByBusy(key, busy) &&
      !laneBusy &&
      !crossLaneBusy
    ) {
      const attempts = (op.auto_resume_attempts ?? 0) + 1;
      logger.info("tick: auto-resuming interrupted op", {
        opKey: key,
        attempts,
        reason: op.interruption_reason_code,
        ...(key === "rebuild-style-groups" ? { run_id: op.run_id, ...rebuildCursorReceipt(key, op, op.cursor, op.last_successful_cursor) } : {}),
      });
      ops[key] = {
        ...op,
        status: "running",
        auto_resume_attempts: attempts,
        last_auto_resume_at: new Date().toISOString(),
        next_auto_resume_at: undefined,
        updated_at: new Date().toISOString(),
      };
      resumed[key] = ops[key];
      runningKeys.add(key);
    }
  }
  for (const [key, op] of Object.entries(resumed)) {
    const original = loaded[key];
    const saved = await persistOpState(key, op, { expectedRevision: original?.state_revision ?? 0 });
    if (!saved) {
      logger.info("tick: auto-resume save refused; state changed underneath", { opKey: key });
      ops[key] = original;
    }
  }
  return ops;
}

/**
 * Whether whole-library tagging should step aside for grouping. A timed-out
 * grouping cannot auto-resume while tagging holds its conflicting lane, so it
 * counts as waiting once its original retry is due and tagging is the only
 * thing in its way.
 */
function groupingWaitsForTagging(ops: Operations): boolean {
  if (ops["ai-tag-parallel"]?.status !== "running") return false;
  const grouping = ops["rebuild-style-groups"];
  if (!grouping) return false;
  if (grouping.status === "queued") return true;
  const otherRunningKeys = runningOnly(ops).map(([key]) => key).filter(key => key !== "ai-tag-parallel");
  return isDueAutoResume("rebuild-style-groups", grouping) &&
    !otherRunningKeys.some(key => getLane(key) === getLane("rebuild-style-groups")) &&
    !runningTagConflict("rebuild-style-groups", otherRunningKeys);
}

/** Whether another job, without a turn of its own, could use the worker if this one's turn ended now. */
export function anotherJobIsReady(opKey: string, ops: Operations): boolean {
  // The nightly grouping takes its turn between two tagging batches.
  if (opKey === "ai-tag-parallel" && groupingWaitsForTagging(ops)) return true;
  return Object.entries(ops).some(([key, op]) => key !== opKey && !activeJobs().has(key) && (
    op.status === "running" ||
    ((op.status === "queued" || isDueAutoResume(key, op)) &&
      getLane(key) !== getLane(opKey) && !runningTagConflict(key, [opKey]))
  ));
}

/**
 * Nightly grouping must not wait days behind a whole-library tagging run.
 * The run steps aside at its checkpoint and resumes from its cursor after grouping.
 *
 * "yielded": it stepped aside, stop this round. "refused": it was asked to but
 * the save did not apply. "not_needed": nothing is waiting for it.
 */
export async function yieldParallelTagging(ops: Operations, busy = NONE): Promise<"yielded" | "refused" | "not_needed"> {
  // Its own turn ends first (anotherJobIsReady), so no answer in progress is lost.
  if (busy.has("ai-tag-parallel")) return "not_needed";
  const parallelRun = ops["ai-tag-parallel"];
  if (!parallelRun || !groupingWaitsForTagging(ops)) return "not_needed";
  const yielded: OpState = {...parallelRun, status: "queued", queue_position: Number.MAX_SAFE_INTEGER, updated_at: new Date().toISOString()};
  if (!await persistOpState("ai-tag-parallel", yielded, {onlyIfRunning: true, expectedRevision: parallelRun.state_revision ?? 0})) return "refused";
  logger.info("tick: parallel tagging yielded to style group rebuild");
  return "yielded";
}

/** Promote queued ops into empty lanes. Returns every running job, newly promoted ones last. */
export async function promoteQueued(ops: Operations, busy = NONE): Promise<OperationEntry[]> {
  const running = runningOnly(ops);
  const activeLanes = new Set(running.map(([k]) => getLane(k)));
  const runningKeys = new Set(running.map(([k]) => k));

  const queuedEntries = Object.entries(ops)
    .filter(([, op]) => op.status === "queued")
    .sort((a, b) => {
      const posA = a[1].queue_position ?? Number.MAX_SAFE_INTEGER;
      const posB = b[1].queue_position ?? Number.MAX_SAFE_INTEGER;
      if (posA !== posB) return posA - posB;
      return new Date(a[1].updated_at || 0).getTime() - new Date(b[1].updated_at || 0).getTime();
    });

  for (const [nextOpKey, nextOp] of queuedEntries) {
    const lane = getLane(nextOpKey);
    if (activeLanes.has(lane) || blockedByBusy(nextOpKey, busy)) continue;

    // Cross-lane conflict check: skip if any currently-running op conflicts with this one
    const hasConflict = runningTagConflict(nextOpKey, runningKeys);
    if (hasConflict) continue;

    logger.info("tick: promoting queued op", { opKey: nextOpKey, lane });
    const promoted: OpState = {
      ...nextOp,
      status: "running",
      started_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const saved = await persistOpState(nextOpKey, promoted, { expectedRevision: nextOp.state_revision ?? 0 });
    if (!saved) {
      logger.info("tick: queue promotion refused; state changed underneath", { opKey: nextOpKey });
      continue;
    }
    running.push([nextOpKey, promoted]);
    runningKeys.add(nextOpKey);
    activeLanes.add(lane);
  }
  return running;
}

/**
 * Take turns: pick the running job that has waited longest. Null: nothing may be
 * processed this round. `loaded` is the list as read from the database.
 */
export async function chooseRun(
  running: OperationEntry[],
  loaded: Operations,
  parallelYieldRefused: boolean,
  busy = NONE,
): Promise<OperationEntry | null> {
  // A refused yield can mean tagging changed after the snapshot. Keep its
  // lane reserved until the next read and dispatch only independent work.
  const nextRun = longestWaitingFirst(running).find(([key]) => !blockedByBusy(key, busy) && (!parallelYieldRefused || key !== "ai-tag-parallel"));
  if (!nextRun) return null;
  const [opKey, opState] = nextRun;

  // A promotion or retry save assigned a new revision. Pick it up on the next
  // tick before ERP classification checks that revision to authorize writes.
  if (opKey === "erp-classify" && loaded[opKey]?.status !== "running") return null;

  // From here on this is the job's turn, even when it can only wait: otherwise
  // it would be chosen again every round and hold up the others.
  recordTurn(opKey);

  // Old UI bundles can create an already-running manual tag through the RPC.
  // Queue it before any dispatch; it promotes normally after the parallel run.
  if (opKey.startsWith("ai-tag-single-") && running.some(([key]) => key === "ai-tag-parallel")) {
    await persistOpState(opKey, {...opState, status: "queued", updated_at: new Date().toISOString()}, {
      onlyIfRunning: true, expectedRevision: opState.state_revision ?? 0,
    });
    return null;
  }

  // A failed known-ID save is never re-dispatched or re-POSTed. Keep its original
  // receipt/acknowledgement in RAM for owned reconciliation, even after three CASes.
  // Once its lease has lapsed it can no longer be saved, so it becomes a lost submission.
  dropLapsedAcknowledgement(opKey);
  if (holdsAcceptedAcknowledgement(opKey)) {
    await heartbeatWhileWaiting(opKey, opState);
    return null;
  }

  // Legacy op: no cursor — it cannot be resumed safely.
  if (opState.cursor === undefined) {
    const failed = failedState(opState, "legacy_format", "Operation state has no cursor and cannot be resumed safely", {
      run_id: opState.run_id ?? crypto.randomUUID(),
    });
    if (await persistOpState(opKey, failed, { onlyIfRunning: true })) await recordStyleGroupTerminalOutcome(opKey, failed, "failed");
    logger.warn("tick: legacy op failed", { opKey });
    return null;
  }
  return nextRun;
}
