export function isPdfBackfillComplete(remaining: number): boolean {
  return remaining <= 0;
}

/** PDF_BACKFILL.mode = "indra_rescan" re-OCRs every PDF instead of filling unsampled ones. */
export function isPdfRescanMode(config: Record<string, unknown> | null | undefined): boolean {
  return config?.mode === "indra_rescan";
}

/** The rescan yields from 12:30 to 3:00 AM New York time, around the 1:00 AM nightly grouping. */
export function isPdfRescanQuietHour(now: Date): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  const minute = Number(parts.find((p) => p.type === "minute")?.value);
  const minutes = hour * 60 + minute;
  return minutes >= 30 && minutes < 180;
}

/** How often a finished PDF backfill re-checks for newly arrived tech packs / licensing sheets. */
export const PDF_BACKFILL_AUTO_RECHECK_MS = 60 * 60 * 1000;

/**
 * A finished (not paused, not rescan) backfill is due to re-count new eligible PDFs once
 * an hour, so files added after a run are read without anyone pressing Start.
 */
export function isPdfBackfillAutoRecheckDue(
  config: Record<string, unknown> | null | undefined,
  now: Date,
): boolean {
  if (!config || config.status !== "completed" || isPdfRescanMode(config)) return false;
  const last = Date.parse(String(config.last_auto_check_at ?? config.completed_at ?? ""));
  return !Number.isFinite(last) || now.getTime() - last >= PDF_BACKFILL_AUTO_RECHECK_MS;
}

/** A finished PopSG PDF run is due again once a style-guide crawl completes after it started. */
export function isPopSgPdfRestartDue(backfill: unknown, crawl: unknown): boolean {
  const run = backfill as Record<string, unknown> | null | undefined;
  const latest = crawl as Record<string, unknown> | null | undefined;
  if (run?.status !== "completed" || latest?.status !== "completed") return false;
  return Date.parse(String(latest.completed_at)) > Date.parse(String(run.started_at));
}

/** The one agent type that reads the PDF backfill now: Windows when capable, otherwise the bridge. */
export function pdfBackfillAgentType(windowsBackfillCapable: boolean): "windows-render" | "bridge" {
  return windowsBackfillCapable ? "windows-render" : "bridge";
}

/** After a failed count, wait this long before counting again. */
export const PDF_BACKFILL_AUTO_RETRY_MS = 15 * 60 * 1000;

/** Next PDF_BACKFILL value after an auto re-check. `remaining` is null when the count failed. */
export function pdfBackfillAfterRecheck(
  config: Record<string, unknown>,
  remaining: number | null,
  now: Date,
): Record<string, unknown> {
  if (remaining === null) {
    return { ...config, last_auto_check_at: new Date(now.getTime() - PDF_BACKFILL_AUTO_RECHECK_MS + PDF_BACKFILL_AUTO_RETRY_MS).toISOString() };
  }
  const nowIso = now.toISOString();
  if (remaining <= 0) return { ...config, last_auto_check_at: nowIso };
  return {
    status: "running",
    started_at: nowIso,
    completed_at: null,
    total: remaining,
    processed: 0,
    remaining,
    last_batch_at: null,
    claimed_by_agent_id: null,
    claimed_by_agent_name: null,
    stats: {},
    files_used_added: 0,
    auto_started: true,
  };
}

/** Whether this asset's page is PDF work this agent is doing now, so it may use paid transcription. */
export function isActivePdfWork(
  assetId: string,
  agentId: string,
  backfill: Record<string, unknown> | null | undefined,
  needsBackfill: boolean,
  sampleRequest: Record<string, unknown> | null | undefined,
): boolean {
  const inBackfill = needsBackfill && backfill?.status === "running" && !isPdfRescanMode(backfill) &&
    backfill.claimed_by_agent_id === agentId && Number(backfill.claim_expires_at_ms) > Date.now() &&
    Object.hasOwn(backfill.claimed_files ?? {}, assetId);
  const sampleAssets = Array.isArray(sampleRequest?.assets) ? sampleRequest.assets as Array<{ id?: unknown }> : [];
  const inSample = sampleRequest?.status === "processing" && sampleRequest.claimed_by_agent_id === agentId &&
    sampleAssets.some((a) => a?.id === assetId);
  return inBackfill || inSample;
}
