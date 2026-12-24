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
