import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAdminApi } from "@/hooks/useAdminApi";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { bulkOperationsQuery, isBusy, pollInterval, type BulkOperations } from "@/hooks/useBulkOperations";
import type { OperationState } from "@/hooks/usePersistentOperation";
import type { ConflictState } from "./ConflictDialog";
import { OP_CONFLICTS, OP_NAMES, getLane, type RequestOpFn } from "./types";

export const CHECK_FAILED_MESSAGE =
  "Could not check for running jobs. Nothing was started. Please try again.";

type QueuedItems = [string, OperationState][];
const NO_QUEUED: QueuedItems = [];

const selectQueued = (ops: BulkOperations): QueuedItems =>
  Object.entries(ops)
    .filter(([, op]) => op.status === "queued")
    .sort(([, a], [, b]) => (a.queue_position || 0) - (b.queue_position || 0));

const anyQueued = (ops: BulkOperations | undefined) =>
  Object.values(ops ?? {}).some((op) => op.status === "queued");

/**
 * The one place that decides whether a job may start from a Settings screen,
 * and the queued-jobs list shown beside it.
 */
export function useOperationLauncher() {
  const { call } = useAdminApi();
  const queryClient = useQueryClient();
  const { isAdmin } = useIsAdmin();
  const [conflictState, setConflictState] = useState<ConflictState | null>(null);
  const [showQueue, setShowQueue] = useState(false);
  const { data: queuedItems = NO_QUEUED } = useQuery({
    ...bulkOperationsQuery(call),
    enabled: isAdmin, // the server refuses everyone else
    select: selectQueued,
    refetchInterval: ({ state: { data } }) => pollInterval(anyQueued(data)),
  });

  const requestOp: RequestOpFn = useCallback(async (opKey, opName, startFn, queueFn) => {
    // Paid work may start from this read, so it never uses the shared answer as it stands.
    let ops: BulkOperations;
    try {
      ops = await queryClient.fetchQuery({ ...bulkOperationsQuery(call), staleTime: 0 });
    } catch (e) {
      // "Could not check" is not "no conflict": never start here.
      console.error(`Could not check for running jobs before ${opKey}:`, e);
      toast.error(CHECK_FAILED_MESSAGE);
      return;
    }

    const entries = Object.entries(ops);
    const crossLane: readonly string[] = OP_CONFLICTS[opKey] ?? [];
    // Another job in this lane first, then one in a lane that cannot run alongside it.
    const active =
      entries.find(([key, op]) => key !== opKey && getLane(key) === getLane(opKey) && isBusy(op)) ??
      entries.find(([key, op]) => crossLane.includes(key) && isBusy(op));

    if (!active) {
      startFn();
      return;
    }
    setConflictState({
      isOpen: true,
      newOpKey: opKey,
      newOpName: opName,
      activeOpKey: active[0],
      activeOpName: OP_NAMES[active[0]] || active[0],
      onStart: startFn,
      onQueue: queueFn,
    });
  }, [call, queryClient]);

  return { requestOp, conflictState, setConflictState, queuedItems, showQueue, setShowQueue };
}
