import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAdminApi } from "./useAdminApi";
import { useIsAdmin } from "./useIsAdmin";
import {
  bulkOperationsQuery, isBusy, POLL_IDLE_MS, pollInterval, useSaveBulkOperation, type BulkOperations,
} from "./useBulkOperations";

/**
 * Server-side persistent operation hook.
 *
 * Operations are processed by the Railway worker (apps/worker), which polls
 * admin_config.BULK_OPERATIONS every 5 seconds. The UI just writes "running"
 * state and polls for progress — no client-side batch loops required.
 * All cards share one read of the job record (useBulkOperations.ts).
 */

export interface OperationProgress {
  [key: string]: unknown;
}

export interface OperationState {
  status: "idle" | "running" | "completed" | "completed_with_repair" | "failed" | "interrupted" | "queued";
  cursor?: number | string;
  params?: Record<string, unknown>;
  started_at?: string;
  updated_at?: string;
  progress?: OperationProgress;
  result_message?: string;
  error?: string;
  // Enhanced fields
  interruption_reason_code?: string;
  auto_resume_attempts?: number;
  last_auto_resume_at?: string;
  next_auto_resume_at?: string;
  run_id?: string;
  last_stage?: string;
  last_stage_started_at?: string;
  last_successful_cursor?: number | string;
  retry_page_size?: number;
  last_substage?: string;
  queue_position?: number;
  state_revision?: number;
  external_job?: {
    phase?: string;
    provider_batch_id?: string;
    last_checked_at?: string;
    next_poll_at?: string;
  };
}

export const STATUS_CHECK_FAILED_MESSAGE = "Could not check this job's status. Nothing was changed. Please try again.";

const IDLE: OperationState = { status: "idle" };
const AI_CURSOR_RE = /^ai1:\d+:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UUID_CURSOR_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const POPSG_CONSENSUS_CURSOR_RE = /^consensus:[A-Za-z0-9_-]+$/;

export function isResumableOperationCursor(operationKey: string, cursor: unknown): boolean {
  const isAiTagOperation = operationKey === "ai-tag-untagged" || operationKey === "ai-tag-all" || operationKey === "ai-tag-groups";
  // Cursor 0 is the start of a run (e.g. stopped during its first provider
  // batch, whose saved job must be resumed, not dropped); any other number is a
  // legacy offset.
  if (isAiTagOperation) return cursor === 0 || (typeof cursor === "string" && AI_CURSOR_RE.test(cursor));
  // Style Group profiling keysets by style_groups.id — a bare UUID cursor.
  if (operationKey === "ai-tag-group-profiles") {
    return cursor === 0 || (typeof cursor === "string" && UUID_CURSOR_RE.test(cursor));
  }
  // Fill-missing-licensing reprocessing keysets by assets.id; resume keeps its params.
  if (operationKey === "reprocess-metadata" && typeof cursor === "string") return UUID_CURSOR_RE.test(cursor);
  // Image-embed backfill keysets its stale-asset enumeration by assets.id.
  if (operationKey === "rebuild-image-vectors" && typeof cursor === "string") return UUID_CURSOR_RE.test(cursor);
  // ERP enrichment and classification both use item UUID keyset checkpoints.
  if ((operationKey === "erp-enrichment" || operationKey === "erp-classify") && typeof cursor === "string") {
    return UUID_CURSOR_RE.test(cursor);
  }
  if (operationKey === "tag-popsg-files") {
    return typeof cursor === "string"
      && (UUID_CURSOR_RE.test(cursor) || POPSG_CONSENSUS_CURSOR_RE.test(cursor));
  }
  return typeof cursor === "number" && Number.isFinite(cursor) && cursor >= 0;
}

export function usePersistentOperation(operationKey: string) {
  const { isAdmin, isLoading: isAdminLoading } = useIsAdmin();
  const { call } = useAdminApi();
  const queryClient = useQueryClient();
  const saveOperation = useSaveBulkOperation();

  const select = useCallback((ops: BulkOperations) => ops[operationKey] ?? IDLE, [operationKey]);
  const query = useQuery({
    ...bulkOperationsQuery(call),
    enabled: isAdmin, // the server refuses everyone else
    select,
    refetchInterval: ({ state: { data } }) => pollInterval(isBusy(data?.[operationKey])),
  });
  const state = (isAdmin && query.data) || IDLE;
  const isHydrating = isAdminLoading || (isAdmin && !query.isFetched);
  // Reading the time of the last answer redraws a running card on every answer,
  // which keeps its elapsed time moving. Other cards redraw only when they change.
  if (state.status === "running") void query.dataUpdatedAt;

  /**
   * The state a button acts on. A tab that was hidden may hold an old one, and
   * acting on it could start paid work twice, so an old answer is read again first.
   */
  const readCurrent = useCallback(async () => {
    try {
      const ops = await queryClient.fetchQuery({ ...bulkOperationsQuery(call), staleTime: POLL_IDLE_MS });
      return select(ops);
    } catch (e) {
      toast.error(STATUS_CHECK_FAILED_MESSAGE);
      throw e;
    }
  }, [call, queryClient, select]);

  // ── Atomic persist via update-bulk-op RPC ────────────────────────
  const persistState = useCallback(
    (opState: OperationState) =>
      saveOperation(operationKey, opState, opState.external_job ? opState.state_revision : undefined),
    [saveOperation, operationKey],
  );

  // ── Start a server-side operation ───────────────────────────────
  const start = useCallback(
    async (options?: {
      confirmMessage?: string;
      params?: Record<string, unknown>;
      initialProgress?: OperationProgress;
      forceRestart?: boolean;
    }) => {
      const state = await readCurrent();
      // Allow force restart even when running
      if (state.status === "running" && !options?.forceRestart) return;
      if (options?.confirmMessage && !confirm(options.confirmMessage)) return;

      const shouldResume =
        options?.forceRestart !== true &&
        (state.status === "interrupted" || state.status === "failed") &&
        isResumableOperationCursor(operationKey, state.cursor);

      const now = new Date().toISOString();
      const running: OperationState = {
        status: "running",
        cursor: shouldResume ? state.cursor : 0,
        params: shouldResume ? (state.params ?? options?.params) : options?.params,
        // Reset timing on resume so rate/ETA reflect the current active run,
        // not wall-clock downtime from a previous interrupted session.
        started_at: now,
        updated_at: now,
        progress: shouldResume
          ? (state.progress ?? options?.initialProgress ?? {})
          : (options?.initialProgress ?? {}),
        run_id: state.run_id,
        state_revision: shouldResume ? state.state_revision : undefined,
        external_job: shouldResume ? state.external_job : undefined,
      };
      await persistState(running);
    },
    [readCurrent, persistState, operationKey],
  );

  // ── Add to Queue ────────────────────────────────────────────────
  const queue = useCallback(
    async (options?: {
      params?: Record<string, unknown>;
      initialProgress?: OperationProgress;
      forceRestart?: boolean;
    }) => {
      const state = await readCurrent();
      const shouldResume =
        options?.forceRestart !== true &&
        (state.status === "interrupted" || state.status === "failed") &&
        isResumableOperationCursor(operationKey, state.cursor);

      const now = new Date().toISOString();
      const queued: OperationState = {
        status: "queued",
        cursor: shouldResume ? state.cursor : 0,
        params: shouldResume ? (state.params ?? options?.params) : options?.params,
        started_at: now,
        updated_at: now,
        progress: shouldResume
          ? (state.progress ?? options?.initialProgress ?? {})
          : (options?.initialProgress ?? {}),
        run_id: state.run_id || crypto.randomUUID(),
        queue_position: Date.now(),
        state_revision: shouldResume ? state.state_revision : undefined,
        external_job: shouldResume ? state.external_job : undefined,
      };
      await persistState(queued);
    },
    [readCurrent, persistState, operationKey],
  );

  // ── Stop (mark as interrupted by user) ─────────────────────────
  const stop = useCallback(async () => {
    const interrupted: OperationState = {
      ...(await readCurrent()),
      status: "interrupted",
      interruption_reason_code: "user_stop",
      error: "Stopped by user",
      updated_at: new Date().toISOString(),
    };
    await persistState(interrupted);
  }, [readCurrent, persistState]);

  // ── Reset to idle ───────────────────────────────────────────────
  const reset = useCallback(async () => {
    await persistState(IDLE);
  }, [persistState]);

  const isActive = state.status === "running";
  const isQueued = state.status === "queued";
  const isInterrupted = state.status === "interrupted";
  const isCompletedWithRepair = state.status === "completed_with_repair";

  return { state, start, queue, stop, reset, isActive, isQueued, isInterrupted, isCompletedWithRepair, isHydrating };
}
