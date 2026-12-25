import { useCallback } from "react";
import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { useAdminApi } from "./useAdminApi";
import type { OperationState } from "./usePersistentOperation";

/**
 * The one shared answer to "what are the background jobs doing?" (#2202).
 * Every card and screen reads it through a selector, so the browser asks once
 * per interval however many cards are drawn, and never from a hidden tab.
 */
export type BulkOperations = Record<string, OperationState>;

const CONFIG_KEY = "BULK_OPERATIONS";
const QUERY_KEY = ["bulk-operations"];
const POLL_ACTIVE_MS = 3_000;
export const POLL_IDLE_MS = 30_000;
const CONSECUTIVE_FAILURE_WARN_THRESHOLD = 3;

type AdminCall = ReturnType<typeof useAdminApi>["call"];

/** One browser tab has one shared answer, so one count of failures in a row. */
let consecutiveFailures = 0;

async function readOperations(call: AdminCall): Promise<BulkOperations> {
  try {
    const data = await call("get-config", { keys: [CONFIG_KEY] });
    // An answer without settings says nothing about jobs. Settings without this
    // entry mean no job has ever run.
    if (!data?.config) throw new Error("The server sent no settings");
    consecutiveFailures = 0;
    return (data.config[CONFIG_KEY]?.value ?? data.config[CONFIG_KEY] ?? {}) as BulkOperations;
  } catch (e) {
    consecutiveFailures += 1;
    if (consecutiveFailures >= CONSECUTIVE_FAILURE_WARN_THRESHOLD) {
      console.error(`Background job status: ${consecutiveFailures} consecutive poll failures`, e);
    }
    throw e;
  }
}

export const isBusy = (op: OperationState | undefined) => op?.status === "running" || op?.status === "queued";

/** How long until the next read, for a card that follows a busy job or none. */
export const pollInterval = (followsBusyJob: boolean) => (followsBusyJob ? POLL_ACTIVE_MS : POLL_IDLE_MS);

export function bulkOperationsQuery(call: AdminCall) {
  return queryOptions({
    queryKey: QUERY_KEY,
    queryFn: () => readOperations(call),
    retry: false, // the admin call already retries passing faults
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
    // Failures are reported by the warning above and the last known state stays.
    meta: { showsOwnError: true },
  });
}

/** Saves one job's entry and puts what the server stored into the shared answer. */
export function useSaveBulkOperation() {
  const { call } = useAdminApi();
  const queryClient = useQueryClient();

  return useCallback(async (opKey: string, opState: OperationState, expectedRevision?: number) => {
    const response = await call("update-bulk-op", {
      op_key: opKey,
      op_state: opState,
      expected_revision: expectedRevision,
    });

    // A save with a revision answers with an envelope, one without with the record.
    const saved = response?.operations;
    const all: BulkOperations | undefined = saved?.operation ? saved.operations : saved;
    const entry: OperationState = all?.[opKey] ?? opState;

    // Drop a read that was already on its way: it may hold the state from before
    // this save. Revisions cannot decide it, because a fresh start resets them.
    await queryClient.cancelQueries({ queryKey: QUERY_KEY });
    // Only this entry is new, so the answer as a whole keeps its age.
    const updatedAt = queryClient.getQueryState(QUERY_KEY)?.dataUpdatedAt || undefined;
    queryClient.setQueryData<BulkOperations>(
      QUERY_KEY,
      (known) => ({ ...(known ?? all), [opKey]: entry }),
      { updatedAt },
    );
  }, [call, queryClient]);
}
