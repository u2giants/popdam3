import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useAdminApi } from "@/hooks/useAdminApi";
import type { OperationState } from "@/hooks/usePersistentOperation";
import type { ConflictState } from "./ConflictDialog";
import { OP_CONFLICTS, OP_NAMES, getLane, type RequestOpFn } from "./types";

export const CHECK_FAILED_MESSAGE =
  "Could not check for running jobs. Nothing was started. Please try again.";

const QUEUE_REFRESH_MS = 5000;

type Operations = Record<string, OperationState>;

const isBusy = (op: OperationState) => op.status === "running" || op.status === "queued";

/**
 * The one place that decides whether a job may start from a Settings screen,
 * and the queued-jobs list shown beside it.
 */
export function useOperationLauncher() {
  const { call } = useAdminApi();
  const [conflictState, setConflictState] = useState<ConflictState | null>(null);
  const [showQueue, setShowQueue] = useState(false);
  const [queuedItems, setQueuedItems] = useState<[string, OperationState][]>([]);

  const readOperations = useCallback(async (): Promise<Operations> => {
    const res = await call("get-config", { keys: ["BULK_OPERATIONS"] });
    // An answer without settings says nothing about running jobs. Settings
    // without this entry mean no job has ever run.
    if (!res?.config) throw new Error("The server sent no settings");
    return (res.config.BULK_OPERATIONS?.value ?? res.config.BULK_OPERATIONS ?? {}) as Operations;
  }, [call]);

  const requestOp: RequestOpFn = useCallback(async (opKey, opName, startFn, queueFn) => {
    let ops: Operations;
    try {
      ops = await readOperations();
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
  }, [readOperations]);

  useEffect(() => {
    let mounted = true;
    const refresh = async () => {
      try {
        const ops = await readOperations();
        if (!mounted) return;
        setQueuedItems(
          Object.entries(ops)
            .filter(([, op]) => op.status === "queued")
            .sort(([, a], [, b]) => (a.queue_position || 0) - (b.queue_position || 0)),
        );
      } catch {
        // Keep the last known list; the next refresh is seconds away.
      }
    };
    refresh();
    const timer = setInterval(refresh, QUEUE_REFRESH_MS);
    return () => { mounted = false; clearInterval(timer); };
  }, [readOperations]);

  return { requestOp, conflictState, setConflictState, queuedItems, setQueuedItems, showQueue, setShowQueue };
}
