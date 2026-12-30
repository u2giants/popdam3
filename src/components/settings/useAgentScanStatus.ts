import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAdminApi } from "@/hooks/useAdminApi";

const REFRESH_MS = 5000;

export interface AgentScanRequest {
  status?: string;
  error?: string | null;
  [key: string]: unknown;
}

/**
 * The one place that knows whether a scan by an agent is waiting, running or
 * finished. A scan whose agent stopped is waiting again: the server offers it anew.
 *
 * @param kind           the kind of request, e.g. TIFF_SCAN
 * @param refreshResults reloads the scan's results; must keep the same identity between renders
 */
export function useAgentScanStatus(kind: string, refreshResults: () => unknown) {
  const { call } = useAdminApi();
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const { data, dataUpdatedAt, refetch: refreshStatus } = useQuery({
    queryKey: ["agent-scan-request", kind],
    queryFn: () => call("get-scan-request", { kind }),
  });

  const value = (data?.request ?? undefined) as AgentScanRequest | undefined;
  const status = value?.status;

  // The local "started" mark only bridges the gap until the server's next
  // answer. Any newer answer replaces it, so a finished scan always clears it.
  const justStarted = startedAt !== null && dataUpdatedAt <= startedAt;

  const isScanning = justStarted || status === "pending" || status === "claimed";

  // Ask again every few seconds while scanning.
  const wasScanning = useRef(false);
  useEffect(() => {
    if (!isScanning) {
      if (wasScanning.current) {
        wasScanning.current = false;
        refreshResults();
      }
      return;
    }
    wasScanning.current = true;
    const timer = setInterval(() => {
      // Let a slow answer arrive rather than cancelling it every tick.
      refreshStatus({ cancelRefetch: false });
      refreshResults();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [isScanning, refreshResults, refreshStatus]);

  /** Call after the server accepted a new scan. */
  const markStarted = useCallback(() => {
    setStartedAt(Date.now());
    refreshStatus();
  }, [refreshStatus]);

  return { isScanning, status, error: value?.error, value, markStarted, refreshStatus };
}
