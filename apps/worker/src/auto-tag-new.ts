// Automatic tagging of newly arrived files (owner request 2026-12-01).
//
// Every few minutes the operation loop asks: are there PopDAM assets or PopSG
// style-guide files that have never been picture-tagged? If so, and the
// matching tagging run is idle, it queues that run. The runs themselves use the
// vision model assigned in the POP Admin Portal.
//
// PopDAM uses its own `ai-tag-new` operation so a stuck historical
// `ai-tag-untagged` record can never block automatic tagging.
// Turn off with admin_config.AUTO_TAG_NEW_FILES = {"enabled": false}.
import { callRpc, db } from "./supabase.js";
import { logger } from "./logger.js";
import { taggingRoute, takeTaggingRestart } from "./meta-refusal.js";
import type { OpState } from "./types.js";
import { isTransientInterruption, isValidAutoResumeCursor } from "./operation-retry.js";
import { alertStalledTagging, popdamWaitingPage, stallAlertDeps, type PopdamWaiting } from "./tagging-stall-alert.js";
import { assignedVisionModels } from "./handlers/ai-tagging.js";
import { isPopSGSampleConfig, loadPopSGVisionStates, popSGVisionDone, POPSG_AI_TAG_CONFIG_KEY, POPSG_VISION_RULE_VERSION } from "./handlers/popsg-ai-tag.js";
import { asJson, storedOperations, type RpcArgs, type RpcName } from "./db-values.js";

export const AUTO_TAG_CHECK_MS = 5 * 60 * 1000;
export const POPDAM_AUTO_OP = "ai-tag-new";
export const POPSG_AUTO_OP = "ai-tag-popsg";
/** How far back new PopSG files are looked for, by the check and by the run it queues. */
const POPSG_LOOKBACK_MS = 14 * 24 * 60 * 60 * 1000;
/** An automatic PopSG run covers the whole library at most this often (#2199). */
const POPSG_FULL_PASS_MS = 7 * 24 * 60 * 60 * 1000;
const ACTIVE = new Set(["running", "queued"]);
/**
 * A run that just finished (failed or completed) is not restarted for 30
 * minutes, so a broken run or a file that can never be tagged cannot spin.
 */
export const FAILED_RETRY_MS = 30 * 60 * 1000;
function idle(opKey: string, op: OpState | undefined, now: number): boolean {
  if (!op) return true;
  if (ACTIVE.has(op.status ?? "")) return false;
  // An owner Stop holds until the owner restarts the run (a restart writes a
  // fresh state without user_stop); auto-tag never clears it itself.
  if (op.interruption_reason_code === "user_stop") return false;
  // An interrupted run keeps its cursor; leave it to the loop's auto-resume,
  // but only when the loop really will resume it (same tests as the loop).
  if (op.status === "interrupted" && op.next_auto_resume_at && new Date(op.next_auto_resume_at).getTime() > now &&
    isTransientInterruption(op.interruption_reason_code) && isValidAutoResumeCursor(opKey, op.cursor, op.params)) return false;
  if (op.updated_at && now - new Date(op.updated_at).getTime() < FAILED_RETRY_MS) return false;
  return true;
}

/** No whole-library pass finished in the last week under the current rule version. */
function fullPassDue(op: OpState | undefined, now: number): boolean {
  const last = op?.progress?.full_pass as { finished_at?: string; rule_version?: string } | undefined;
  const age = now - new Date(last?.finished_at ?? NaN).getTime();
  return last?.rule_version !== POPSG_VISION_RULE_VERSION || !(age >= 0 && age < POPSG_FULL_PASS_MS);
}

/** A tagging run Meta just refused for its account; it can carry on with the next step. */
function refusedByMeta(opKey: string, op: OpState, now: number): boolean {
  return /^ai-tag-(new|untagged|all|groups|single-.+)$/.test(opKey) && op.status === "failed"
    && /^Meta refused the batch submission \(HTTP (401|402|403|429),/.test(op.error ?? "")
    && Boolean(op.updated_at) && now - new Date(op.updated_at!).getTime() < FAILED_RETRY_MS;
}

export interface AutoTagDeps {
  enabled(): Promise<boolean>;
  /** The first page of PopDAM files waiting for a tag. */
  popdamWaiting(): Promise<PopdamWaiting>;
  /** A Meta key, OpenRouter or the backup is left to tag with. */
  nextStepReady(): Promise<boolean>;
  /** A PopSG file added since then lacks a finished picture-tag record. */
  popsgPending(createdSince: string): Promise<boolean>;
  popsgRunId(): Promise<string | null>;
  loadOps(): Promise<Record<string, OpState>>;
  queue(opKey: string, state: OpState, expectedRevision: number): Promise<boolean>;
  alertIfStalled(ops: Record<string, OpState>, popdamWaiting: () => Promise<PopdamWaiting>): Promise<unknown>;
  now(): number;
}

type QueueRpc = (fn: RpcName, params: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
type QueueLog = (message: string, meta: Record<string, unknown>) => void;

/**
 * Queue a run through the guarded writer. A refusal is logged (u2giants/popdam3#1951):
 * a silent `external_job_protected` refusal once stopped automatic tagging unnoticed.
 */
export async function queueThroughGuardedWrite(
  opKey: string,
  state: OpState,
  expectedRevision: number,
  rpc: QueueRpc = callRpc,
  warn: QueueLog = (message, meta) => logger.warn(message, meta),
): Promise<boolean> {
  const { data, error } = await rpc("update_bulk_operation", { p_op_key: opKey, p_op_state: asJson(state), p_expected_revision: expectedRevision } satisfies RpcArgs<"update_bulk_operation">);
  if (error) { warn("auto-tag: queue failed", { opKey, error: error.message }); return false; }
  const envelope = data as { ok?: boolean; reason?: string } | null;
  if (envelope?.ok) return true;
  warn("auto-tag: queue refused by the guarded writer", { opKey, reason: envelope?.reason ?? "no_envelope", expectedRevision });
  return false;
}

let lastCheckAt = 0;
export function resetAutoTagForTests(): void { lastCheckAt = 0; }

export function freshQueuedState(runId: string, nowIso: string, previous?: OpState): OpState {
  return {
    status: "queued",
    run_id: runId,
    params: {},
    progress: {},
    // The loop fails any running op without a cursor; 0 is the Start button's value.
    cursor: 0,
    last_successful_cursor: undefined,
    auto_resume_attempts: 0,
    error: undefined,
    interruption_reason_code: undefined,
    started_at: nowIso,
    updated_at: nowIso,
    queue_position: Number.MAX_SAFE_INTEGER,
    state_revision: previous?.state_revision,
  };
}

/** Returns the operation keys it queued (for tests and logs). */
export async function maybeQueueAutoTagging(deps: AutoTagDeps = defaultDeps): Promise<string[]> {
  const now = deps.now();
  if (!takeTaggingRestart() && now - lastCheckAt < AUTO_TAG_CHECK_MS) return [];
  lastCheckAt = now;
  const nowIso = new Date(now).toISOString();
  const enabled = await deps.enabled();
  const ops = await deps.loadOps();
  const queued: string[] = [];
  // The refused file was never sent, so the run continues from the same place.
  const refused = Object.entries(ops).filter(([opKey, op]) =>
    (enabled || opKey !== POPDAM_AUTO_OP) && refusedByMeta(opKey, op, now));
  if (refused.length && await deps.nextStepReady()) {
    for (const [opKey, op] of refused) {
      const state = { ...freshQueuedState(`next-step-${nowIso}`, nowIso, op), params: op.params ?? {}, progress: op.progress ?? {}, cursor: op.cursor ?? 0 };
      if (await deps.queue(opKey, state, op.state_revision ?? 0)) { queued.push(opKey); ops[opKey] = state; }
    }
  }
  if (!enabled) return queued;
  // Read at most once per check (#2529): with nothing waiting this is the slowest
  // read here, and the alert and the queue decision need the same answer.
  let waiting: Promise<PopdamWaiting> | undefined;
  const popdamWaiting = () => waiting ??= deps.popdamWaiting();
  // A failed check or alert never stops the tagging it watches.
  try {
    await deps.alertIfStalled(ops, popdamWaiting);
  } catch (error) {
    logger.warn("auto-tag: stalled-tagging check failed", { error: error instanceof Error ? error.message : String(error) });
  }
  const popdam = ops[POPDAM_AUTO_OP];
  // A failed PopDAM read must not hold back PopSG; the check still reports it at the end.
  let popdamFailure: { error: unknown } | undefined;
  try {
    if (idle(POPDAM_AUTO_OP, popdam, now) && (await popdamWaiting()).length > 0) {
      const state = freshQueuedState(`auto-${nowIso}`, nowIso, popdam);
      if (await deps.queue(POPDAM_AUTO_OP, state, popdam?.state_revision ?? 0)) queued.push(POPDAM_AUTO_OP);
    }
  } catch (error) {
    popdamFailure = { error };
  }

  const popsg = ops[POPSG_AUTO_OP];
  const createdSince = new Date(now - POPSG_LOOKBACK_MS).toISOString();
  const fullPass = fullPassDue(popsg, now);
  if (idle(POPSG_AUTO_OP, popsg, now)) {
    // The PopSG handler only runs when its run_id matches AI_TAG_POPSG_RUN.
    const runId = await deps.popsgRunId();
    if (runId && (fullPass || await deps.popsgPending(createdSince))) {
      const state = freshQueuedState(runId, nowIso, popsg);
      // The window is fixed here, so a resumed run keeps it. The weekly full pass
      // has none and picks up older files that were missed.
      state.params = { automatic: true, ...(fullPass ? { rule_version: POPSG_VISION_RULE_VERSION } : { created_since: createdSince }) };
      if (popsg?.progress?.full_pass) state.progress = { full_pass: popsg.progress.full_pass };
      if (await deps.queue(POPSG_AUTO_OP, state, popsg?.state_revision ?? 0)) queued.push(POPSG_AUTO_OP);
    } else if (!runId && fullPass) {
      logger.warn("auto-tag: PopSG full pass is due but AI_TAG_POPSG_RUN has no discover run");
    }
  }
  if (queued.length) logger.info("auto-tag: queued automatic tagging", { ops: queued });
  if (popdamFailure) throw popdamFailure.error;
  return queued;
}

export async function popsgRunId(): Promise<string | null> {
  const { data, error } = await db().from("admin_config").select("value").eq("key", POPSG_AI_TAG_CONFIG_KEY).maybeSingle();
  if (error) throw new Error(`auto-tag PopSG run check: ${error.message}`);
  const config = data?.value as Record<string, unknown> | null | undefined;
  if (isPopSGSampleConfig(config) || config?.discover !== true
    || (config.mode !== undefined && config.mode !== "discover")) return null;
  return typeof config.run_id === "string" && config.run_id ? config.run_id : null;
}

const defaultDeps: AutoTagDeps = {
  async enabled() {
    const { data, error } = await db().from("admin_config").select("value").eq("key", "AUTO_TAG_NEW_FILES").maybeSingle();
    if (error) throw new Error(`auto-tag switch check: ${error.message}`);
    return (data?.value as { enabled?: boolean } | null)?.enabled !== false;
  },
  popdamWaiting: () => popdamWaitingPage(),
  async nextStepReady() {
    return !(await taggingRoute(await assignedVisionModels())).stuck;
  },
  async popsgPending(createdSince) {
    const { data: files, error } = await db().from("style_guide_files").select("id")
      .eq("is_active", true).not("thumbnail_url", "is", null).gte("created_at", createdSince).order("created_at", { ascending: false }).limit(1000);
    if (error) throw new Error(`auto-tag PopSG check: ${error.message}`);
    const ids = (files ?? []).map(f => f.id as string);
    for (let i = 0; i < ids.length; i += 200) {
      const slice = ids.slice(i, i + 200);
      const states = await loadPopSGVisionStates(slice);
      if (slice.some(id => !popSGVisionDone(states.get(id)))) return true;
    }
    return false;
  },
  popsgRunId,
  async loadOps() {
    const { data, error } = await db().from("admin_config").select("value").eq("key", "BULK_OPERATIONS").maybeSingle();
    if (error) throw new Error(`auto-tag load: ${error.message}`);
    return storedOperations(data?.value);
  },
  queue: (opKey, state, expectedRevision) => queueThroughGuardedWrite(opKey, state, expectedRevision),
  alertIfStalled: (ops, popdamWaiting) => alertStalledTagging(stallAlertDeps(opKey => ops[opKey]?.error, popdamWaiting)),
  now: () => Date.now(),
};
