import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { reportError } from "@/lib/report-error";

export type AgentOnlineStatus = "online" | "offline";

export interface ScanCounters {
  files_checked: number;
  candidates_found: number;
  ingested_new: number;
  moved_detected: number;
  updated_existing: number;
  errors: number;
  roots_invalid: number;
  roots_unreadable: number;
  dirs_skipped_permission: number;
  dirs_skipped_excluded?: number;
  files_stat_failed: number;
  files_total_encountered?: number;
  rejected_wrong_type?: number;
  rejected_junk_file?: number;
  noop_unchanged?: number;
  rejected_subfolder?: number;
  skipped_before_min_date?: number;
  retired_missing?: number;
  unresolved_licensor?: number;
  unresolved_property?: number;
}

export interface AgentRecord {
  id: string;
  agent_name: string;
  agent_type: string;
  last_heartbeat: string | null;
  isOnline: boolean;
  lastError: string | null;
  lastCounters: ScanCounters | null;
  /** Most recent counter_history entry timestamp */
  lastActivityAt: string | null;
  /** Whether force_stop is set on this agent */
  forceStop: boolean;
}

export interface AgentStatusInfo {
  bridgeStatus: AgentOnlineStatus | "none";
  agents: AgentRecord[];
  status: "online" | "degraded" | "offline" | "none";
  agentCount: number;
  onlineCount: number;
  /** True if any bridge agent has force_stop or scan_abort set */
  scanBlocked: boolean;
  /** Reason scanning is blocked, if any */
  scanBlockedReason: string | null;
}

const TWO_MIN = 2 * 60 * 1000;

function isOnline(hb: string | null): boolean {
  return !!hb && Date.now() - new Date(hb).getTime() < TWO_MIN;
}

function parseCounters(raw: unknown): ScanCounters | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  return {
    files_checked: Number(r.files_checked ?? 0),
    candidates_found: Number(r.candidates_found ?? 0),
    ingested_new: Number(r.ingested_new ?? 0),
    moved_detected: Number(r.moved_detected ?? 0),
    updated_existing: Number(r.updated_existing ?? 0),
    errors: Number(r.errors ?? 0),
    roots_invalid: Number(r.roots_invalid ?? 0),
    roots_unreadable: Number(r.roots_unreadable ?? 0),
    dirs_skipped_permission: Number(r.dirs_skipped_permission ?? 0),
    dirs_skipped_excluded: Number(r.dirs_skipped_excluded ?? 0),
    files_stat_failed: Number(r.files_stat_failed ?? 0),
    files_total_encountered: Number(r.files_total_encountered ?? 0),
    rejected_wrong_type: Number(r.rejected_wrong_type ?? 0),
    rejected_junk_file: Number(r.rejected_junk_file ?? 0),
    noop_unchanged: Number(r.noop_unchanged ?? 0),
    rejected_subfolder: Number(r.rejected_subfolder ?? 0),
    skipped_before_min_date: Number(r.skipped_before_min_date ?? 0),
    retired_missing: Number(r.retired_missing ?? 0),
    unresolved_licensor: Number(r.unresolved_licensor ?? 0),
    unresolved_property: Number(r.unresolved_property ?? 0),
  };
}

const DEFAULT_STATUS: AgentStatusInfo = {
  bridgeStatus: "none",
  agents: [],
  status: "none",
  agentCount: 0,
  onlineCount: 0,
  scanBlocked: true,
  scanBlockedReason: "Loading agent status...",
};

// Name only the parts this hook reads: the whole `metadata` value carries each
// agent's log and counter history (about 60 KB). A new field must be added here.
// Use `->` (JSON), not `->>` (text): the stop flags must stay real booleans.
const AGENT_STATUS_COLUMNS =
  "id, agent_name, agent_type, last_heartbeat, " +
  "last_error:metadata->last_error, last_counters:metadata->last_counters, " +
  "force_stop:metadata->force_stop, scan_abort:metadata->scan_abort, " +
  "last_history:metadata->counter_history->-1";

interface AgentStatusRow {
  id: string;
  agent_name: string;
  agent_type: string;
  last_heartbeat: string | null;
  last_error: unknown;
  last_counters: unknown;
  force_stop: unknown;
  scan_abort: unknown;
  last_history: unknown;
}

async function fetchAgentStatus(): Promise<AgentStatusInfo> {
  const { data, error } = await supabase
    .from("agent_registrations")
    .select(AGENT_STATUS_COLUMNS)
    .overrideTypes<AgentStatusRow[], { merge: false }>();

  if (error || !data) {
    return {
      ...DEFAULT_STATUS,
      scanBlockedReason: "Failed to load agent status",
    };
  }

  const agents: AgentRecord[] = data.map((a) => {
    const lastEntry = a.last_history as Record<string, unknown> | null;

    return {
      id: a.id,
      agent_name: a.agent_name,
      agent_type: a.agent_type,
      last_heartbeat: a.last_heartbeat,
      isOnline: isOnline(a.last_heartbeat),
      lastError: (a.last_error as string) || null,
      lastCounters: parseCounters(a.last_counters) ?? parseCounters(lastEntry),
      lastActivityAt: typeof lastEntry?.ts === "string" ? lastEntry.ts : null,
      forceStop: a.force_stop === true || a.scan_abort === true,
    };
  });

  const bridgeAgents = agents.filter((a) => a.agent_type === "bridge");
  const bridgeStatus: AgentOnlineStatus | "none" =
    bridgeAgents.length === 0 ? "none" : bridgeAgents.some((a) => a.isOnline) ? "online" : "offline";

  const online = agents.filter((a) => a.isOnline).length;

  const blockedBridge = bridgeAgents.find((a) => a.forceStop);
  const scanBlocked = bridgeStatus === "none" || (bridgeStatus === "offline" && bridgeAgents.length > 0) || !!blockedBridge;
  let scanBlockedReason: string | null = null;
  if (bridgeStatus === "none") {
    scanBlockedReason = "No Bridge Agent registered. Go to Settings → Setup to connect one.";
  } else if (bridgeStatus === "offline") {
    scanBlockedReason = "Bridge Agent is offline. Check that the Docker container is running on your NAS.";
  } else if (blockedBridge) {
    scanBlockedReason = "Scanning was force-stopped. Clicking Sync will auto-clear this and start a new scan.";
  }

  return {
    bridgeStatus,
    agents,
    agentCount: data.length,
    onlineCount: online,
    status: data.length === 0 ? "none" : online === data.length ? "online" : online > 0 ? "degraded" : "offline",
    scanBlocked,
    scanBlockedReason,
  };
}

/**
 * Reads agent_registrations directly via Supabase JS client.
 * Realtime subscription pushes invalidations on any change — no polling.
 */
export function useAgentStatus(enabled = true): AgentStatusInfo {
  const queryClient = useQueryClient();

  const { data } = useQuery({
    queryKey: ["agent-status"],
    queryFn: fetchAgentStatus,
    enabled,
    staleTime: Infinity,
    // isOnline is derived from last_heartbeat at fetch time; a dead agent
    // produces no row changes, so re-evaluate periodically.
    refetchInterval: 60_000,
    placeholderData: DEFAULT_STATUS,
  });

  useEffect(() => {
    if (!enabled) return;

    const channel = supabase
      // Unique topic per mount: supabase.channel() reuses an existing channel by
      // topic, so a shared name lets one unmount tear down another consumer's
      // live subscription.
      .channel(`agent-status-realtime-${crypto.randomUUID()}`)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "agent_registrations",
      }, () => { void queryClient.invalidateQueries({ queryKey: ["agent-status"] }); })
      .subscribe();

    return () => { supabase.removeChannel(channel).catch(reportError); };
  }, [enabled, queryClient]);

  return data ?? DEFAULT_STATUS;
}
