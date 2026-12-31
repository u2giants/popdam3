import { useEffect, useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { reportError } from "@/lib/report-error";
import type { ScanCounters } from "./useAgentStatus";

export type ScanProgressStatus = "idle" | "queued" | "running" | "completed" | "completed_with_warnings" | "completed_with_errors" | "failed" | "stale";

export interface ScanProgress {
  status: ScanProgressStatus;
  session_id?: string;
  counters?: ScanCounters;
  current_path?: string;
  error?: string;
  updated_at?: string;
  skipped_dirs?: string[];
}

const STALE_THRESHOLD_MS = 3 * 60 * 1000; // 3 minutes

const DEFAULT_PROGRESS: ScanProgress = { status: "idle" };

async function fetchScanProgress(): Promise<ScanProgress> {
  const { data, error } = await supabase
    .from("admin_config")
    .select("value")
    .eq("key", "SCAN_PROGRESS")
    .maybeSingle();

  if (error) throw error;
  if (!data?.value || typeof data.value !== "object") return DEFAULT_PROGRESS;

  const progress = data.value as unknown as ScanProgress;
  const status = progress.status || "idle";
  // A running scan that no longer reports.
  const stale = status === "running" && !!progress.updated_at &&
    Date.now() - new Date(progress.updated_at).getTime() > STALE_THRESHOLD_MS;
  return { ...progress, status: stale ? "stale" : status };
}

/**
 * Reads SCAN_PROGRESS directly from admin_config via Supabase JS client.
 * Realtime subscription pushes invalidations on any change — no polling.
 * admin_config has USING (true) SELECT RLS so all authenticated users can read it.
 */
export function useScanProgress(): ScanProgress & { pollNow: () => void } {
  const queryClient = useQueryClient();

  const { data } = useQuery({
    queryKey: ["scan-progress"],
    queryFn: fetchScanProgress,
    staleTime: Infinity,
    // "stale" is judged from updated_at at fetch time; a crashed agent stops
    // writing SCAN_PROGRESS, so re-evaluate periodically.
    refetchInterval: 60_000,
    placeholderData: DEFAULT_PROGRESS,
  });

  useEffect(() => {
    const refresh = () => { void queryClient.invalidateQueries({ queryKey: ["scan-progress"] }); };
    const channel = supabase
      // Unique topic per mount: supabase.channel() reuses an existing channel by
      // topic, so a shared name lets one unmount tear down another consumer's
      // live subscription.
      .channel(`scan-progress-realtime-${crypto.randomUUID()}`)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "admin_config",
        filter: "key=eq.SCAN_PROGRESS",
      }, refresh)
      .subscribe();

    return () => { supabase.removeChannel(channel).catch(reportError); };
  }, [queryClient]);

  const pollNow = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["scan-progress"] });
  }, [queryClient]);

  // Same object until the progress changes, so effects can depend on it.
  return useMemo(() => ({ ...(data ?? DEFAULT_PROGRESS), pollNow }), [data, pollNow]);
}
