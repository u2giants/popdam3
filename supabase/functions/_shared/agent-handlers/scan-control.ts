/**
 * The file-server scan: its progress, and the folder checks an administrator asks for.
 */
import type { OkReply, ReportDirBrowseReply, ScanProgressReply } from "../agent-contract.ts";
import { changeAgentRecord } from "../agent-metadata.ts";
import { answer, finish, heldBy, progress, wakeForNext } from "../agent-requests.ts";
import { okOrThrow, rowOrThrow } from "../db-result.ts";
import { err, json } from "../http.ts";
import { appendScanHistory, buildScanHistoryEntry, SCAN_HISTORY_KEY, TERMINAL_SCAN_STATUSES } from "../scan-history.ts";
import { serviceClient } from "../service-client.ts";
import type { Json } from "../typed-client.ts";
import { objectList, optionalObject, optionalString, requireString, stringList } from "../validators.ts";
import { readRequest } from "./stored-config.ts";

/** As often as the fastest screen that polls the scan (Scan Diagnostics). */
const SCAN_PROGRESS_SAVE_MS = 10_000;

/** A scan without a report for this long has stopped; the screens call it stale then too. */
export const SCAN_SILENT_MS = 3 * 60_000;

/** False for a missing, unreadable or future time. */
export function savedWithin(savedAt: unknown, ms: number): boolean {
  const age = Date.now() - Date.parse(String(savedAt));
  return age >= 0 && age < ms;
}

// ── Route: scan-progress ────────────────────────────────────────────

export async function handleScanProgress(body: Record<string, unknown>, agentId: string) {
  const sessionId = requireString(body, "session_id");
  const status = requireString(body, "status");
  const counters = optionalObject(body, "counters");
  const currentPath = optionalString(body, "current_path");
  const reportedError = optionalString(body, "error");
  const skippedDirs = stringList(body, "skipped_dirs", Infinity);

  const db = serviceClient();

  // The progress saved so far for this session. When it cannot be read the agent repeats
  // the report: a late "running" must never replace a finished status.
  const stored = await readRequest(db, "SCAN_PROGRESS");
  const prev = stored?.session_id === sessionId ? stored : {};

  // ── Guard: never regress a terminal status back to "running" ──
  // Fire-and-forget "running" updates from the agent can arrive after
  // the final "completed/failed" call due to HTTP pipelining races.
  const TERMINAL_STATUSES = TERMINAL_SCAN_STATUSES;
  if (status === "running" && TERMINAL_STATUSES.has(prev.status as string)) {
    return json<ScanProgressReply>({ ok: true, skipped: "terminal_status_already_set" });
  }

  // The bridge reports every 2 to 3 seconds. A scan already shown as running is saved
  // again only when the saved report is due (shared-db#8159). A change of scan or of
  // status, and any error, is saved at once.
  if (status === "running" && prev.status === "running" && !reportedError && savedWithin(prev.updated_at, SCAN_PROGRESS_SAVE_MS)) {
    return json<ScanProgressReply>({ ok: true, skipped: "saved_recently" });
  }

  const progressValue: Record<string, unknown> = {
    session_id: sessionId,
    status,
    counters: counters || {},
    current_path: currentPath,
    updated_at: new Date().toISOString(),
  };
  const scanError = status === "failed" ? (reportedError || synthesizeScanFailure(counters, currentPath ?? undefined)) : reportedError;
  if (scanError) progressValue.error = scanError;
  // Keep the first-seen time for this session so finished runs record a duration.
  const startedAt = typeof prev.started_at === "string" ? prev.started_at : progressValue.updated_at as string;
  progressValue.started_at = startedAt;
  // Include skipped_dirs if present in this update, else keep those of an earlier one
  if (skippedDirs.length > 0) progressValue.skipped_dirs = skippedDirs;
  else if (Array.isArray(prev.skipped_dirs)) progressValue.skipped_dirs = prev.skipped_dirs;

  const row = { key: "SCAN_PROGRESS", value: progressValue as NonNullable<Json>, updated_at: new Date().toISOString() };
  const { error } = status === "running" && prev.status === "running"
    // Only over a running status: the final report may have been saved since it was read above.
    ? await db.from("admin_config").update(row).eq("key", row.key).eq("value->>status", "running")
    : await db.from("admin_config").upsert(row);

  if (error) return err(error.message, 500);

  // A scan the agent started by itself has no request.
  const held = await heldBy(db, { id: agentId }, "SCAN");
  const request = held?.id === sessionId ? held : null;
  if (request && status === "running") await progress(db, request, { id: agentId });

  if (TERMINAL_STATUSES.has(status)) {
    // Run history is telemetry: a failure here must not fail the final report.
    try {
      const historyRow = rowOrThrow(
        await db.from("admin_config").select("value").eq("key", SCAN_HISTORY_KEY).maybeSingle(),
        "the scan history",
      );
      const entry = buildScanHistoryEntry(sessionId, status, startedAt, progressValue.updated_at as string, counters, scanError);
      okOrThrow(
        await db.from("admin_config").upsert({
          key: SCAN_HISTORY_KEY,
          value: appendScanHistory(historyRow?.value, entry) as unknown as NonNullable<Json>,
          updated_at: new Date().toISOString(),
        }, { onConflict: "key" }),
        "the scan history",
      );
    } catch (e) {
      console.warn("[scan-progress] failed to record scan history", (e as Error).message);
    }

    if (request) {
      await finish(
        db,
        request,
        { id: agentId },
        status === "failed" ? { error: scanError ?? "Scan failed" } : { result: { status, counters: counters ?? {} } },
      );
    }

    // Clear stale scan_abort / force_stop flags from agent metadata so future
    // auto-scans aren't incorrectly aborted by a previous manual Stop Scan action.
    // These flags are set by handleStopScan and are only cleared by handleTriggerScan
    // for manual scans; without this cleanup, auto-scans are always aborted immediately
    // after a Stop Scan, showing as "failed" until the user manually triggers a new scan.
    // A failure answers 500: the agent repeats the final report, and every write above
    // is safe to repeat for the same session.
    const cleared = await changeAgentRecord(db, "scan-progress", agentId, { set: { scan_abort: false, force_stop: false } });
    if (cleared instanceof Response) return cleared;
  }

  return json<ScanProgressReply>({ ok: true });
}

function synthesizeScanFailure(counters: Record<string, unknown> | undefined, currentPath?: string): string {
  const count = (key: string) => {
    const value = counters?.[key];
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
  };

  const rootsInvalid = count("roots_invalid");
  const rootsUnreadable = count("roots_unreadable");
  if (rootsInvalid > 0 || rootsUnreadable > 0) {
    return `Scan root validation failed (${rootsInvalid} invalid, ${rootsUnreadable} unreadable).`;
  }

  const filesChecked = count("files_checked");
  if (filesChecked === 0) {
    return "Scan checked 0 files. Verify SCAN_ROOTS, SCAN_ALLOWED_SUBFOLDERS, and SCAN_MIN_DATE.";
  }

  const errors = count("errors");
  if (errors > 0) {
    return `Scan failed after ${filesChecked} files checked with ${errors} error(s).`;
  }

  if (currentPath) {
    return `Scan failed while processing: ${currentPath}`;
  }

  return "Scan failed before the agent reported a detailed cause. This usually means the bridge-agent process stopped abruptly or an older agent build omitted the error field.";
}

// ── Route: report-path-test ─────────────────────────────────────────

export async function handleReportPathTest(body: Record<string, unknown>, agentId: string) {
  const requestId = requireString(body, "request_id");
  const results = optionalObject(body, "results");
  if (!results) return err("Missing 'results' object");

  const db = serviceClient();
  if (await answer(db, agentId, requestId, results)) await wakeForNext(db, "PATH_TEST");
  return json<OkReply>({ ok: true });
}

// ── Route: report-dir-browse ─────────────────────────────────────────

export async function handleReportDirBrowse(body: Record<string, unknown>, agentId: string) {
  const requestId = requireString(body, "request_id");
  const path = optionalString(body, "path") ?? "";
  const error = optionalString(body, "error");
  if (!body.entries) return err("Missing 'entries' array");
  const entries = objectList(body, "entries", Infinity);

  const db = serviceClient();
  const stored = await answer(db, agentId, requestId, { path, entries, ...(error ? { error } : {}) });
  if (stored) await wakeForNext(db, "DIR_BROWSE");
  return json<ReportDirBrowseReply>({ ok: true, stored });
}

// ── Route: clear-checkpoint ─────────────────────────────────────────

export async function handleClearCheckpoint() {
  const db = serviceClient();
  okOrThrow(await db.from("admin_config").delete().eq("key", "SCAN_CHECKPOINT"), "SCAN_CHECKPOINT");
  return json<OkReply>({ ok: true });
}
