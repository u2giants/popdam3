import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAdminApi } from "@/hooks/useAdminApi";

const REFRESH_MS = 5000;
const STALE_RECHECK_MS = 60 * 1000;
// Agents report by files found, not by time: a healthy TIFF scan was silent for
// 12 min 39 s on 2026-12-24 while it crossed folders without TIFFs.
export const SCAN_STALE_AFTER_MS = 30 * 60 * 1000;

export interface AgentScanRequest {
  status?: string;
  error?: string;
  claimed_at?: string;
  updated_at?: string;
  [key: string]: unknown;
}

/** When the agent last showed it was working on the scan, or null if it never did. */
function lastSignOfLife(request: AgentScanRequest): number | null {
  const times = [request.claimed_at, request.updated_at]
    .map((value) => (value ? new Date(value).getTime() : NaN))
    .filter((time) => !Number.isNaN(time));
  return times.length > 0 ? Math.max(...times) : null;
}

/**
 * The one place that knows whether a scan handed to an agent is waiting,
 * running, stale or finished.
 *
 * @param configKey      setting that holds the scan request
 * @param refreshResults reloads the scan's results; must keep the same identity between renders
 * @param staleAfterMs   a claimed scan with no sign of life for this long is stale
 */
export function useAgentScanStatus(
  configKey: string,
  refreshResults: () => unknown,
  staleAfterMs: number = SCAN_STALE_AFTER_MS,
) {
  const { call } = useAdminApi();
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const { data, dataUpdatedAt, refetch: refreshStatus } = useQuery({
    queryKey: ["agent-scan-request", configKey],
    queryFn: () => call("get-config", { keys: [configKey] }),
  });

  // The setting can arrive as { value: ... } or as the plain value.
  const value = (data?.config?.[configKey]?.value ?? data?.config?.[configKey]) as AgentScanRequest | undefined;
  const status = value?.status;

  // The local "started" mark only bridges the gap until the server's next
  // answer. Any newer answer replaces it, so a finished scan always clears it.
  const justStarted = startedAt !== null && dataUpdatedAt <= startedAt;

  // An agent that crashed never reports an end. Progress reports renew
  // claimed_at for TIFF scans but only updated_at for File Hygiene scans, so
  // the later of the two decides; claimed_at alone would call a long, healthy
  // scan stale.
  const seenAt = value && status === "claimed" ? lastSignOfLife(value) : null;
  const isStale = !justStarted && seenAt !== null && Math.max(now, dataUpdatedAt) - seenAt > staleAfterMs;
  const isScanning = justStarted || status === "pending" || (status === "claimed" && !isStale);

  // Ask again every few seconds while scanning. The tick also moves the clock
  // that isStale depends on, even when the server cannot be reached.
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
      setNow(Date.now());
      // Let a slow answer arrive rather than cancelling it every tick.
      refreshStatus({ cancelRefetch: false });
      refreshResults();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [isScanning, refreshResults, refreshStatus]);

  // A stale scan may only be quiet. Keep looking, so the screen recovers by
  // itself when the agent reports again.
  useEffect(() => {
    if (!isStale) return;
    const timer = setInterval(() => refreshStatus({ cancelRefetch: false }), STALE_RECHECK_MS);
    return () => clearInterval(timer);
  }, [isStale, refreshStatus]);

  /** Call after the server accepted a new scan. */
  const markStarted = useCallback(() => {
    setStartedAt(Date.now());
    refreshStatus();
  }, [refreshStatus]);

  return { isScanning, isStale, status, error: value?.error, value, markStarted, refreshStatus };
}
