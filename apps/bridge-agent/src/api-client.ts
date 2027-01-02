/**
 * Cloud API client — all outbound HTTPS calls to agent-api edge function.
 * No inbound networking required per PROJECT_BIBLE §2.
 *
 * Transport (fetch + auth-failure backoff + retry policy) lives in
 * packages/agent-common/src/agent-api-transport.ts. The bridge policy is
 * 5 attempts with exponential backoff on 5xx/network errors and a hard 30s
 * default timeout; the Windows agent uses the same engine single-shot (#708).
 * The endpoint functions below are bridge-specific.
 */

import { config } from "./config.js";
import { logger } from "./common/logger.js";
import { createAgentApiTransport } from "./common/agent-api-transport.js";
import type {
  AgentAction,
  AgentMessages,
  AiSentinelScanResult,
  AssetPicture,
  BackfillResult,
  BlankThumbCleanupResult,
  CheckChangedFile,
  CheckinVerificationItem,
  CompleteStyleGuideCrawlReply,
  DirEntry,
  HeartbeatReply,
  HeartbeatRequest,
  IngestReply,
  IngestRequest,
  MarkAiIgnoredRequest,
  PdfTextSampleProgressRequest,
  PdfTextSampleResult,
  ReportCheckinVerificationRequest,
  ReportPathTestRequest,
  ReportSnapshotRestoreRequest,
  ReportSnapshotVersionsRequest,
  ReportUpdateStatusRequest,
  SiblingImage,
  SiblingScanJob,
  StyleGuideFile,
  TiffJob,
} from "./common/agent-contract.js";
import type { TiffJobResult } from "./tiff-compress.js";

// ── Auth-failure backoff (issue #141) ───────────────────────────────
// A stale/revoked agent key is permanent until re-paired. Hammering every 30s
// only creates a steady 401 stream in production. Track auth failures and slow
// the heartbeat instead.
const transport = createAgentApiTransport({
  getUrl: () => config.agentApiUrl,
  getKey: () => config.agentKey,
  maxAttempts: 5,
  defaultTimeoutMs: 30_000,
});

export function suggestedHeartbeatDelayMs(): number {
  return transport.suggestedHeartbeatDelayMs();
}

function callApi<A extends AgentAction>(
  action: A,
  payload: AgentMessages[A]["request"],
  timeoutMs = 30_000,
  attempts?: number,
): Promise<AgentMessages[A]["reply"]> {
  return transport.callApi(action, payload, timeoutMs, attempts);
}

/** Server-side Meta transcription of one PopDAM page. One attempt: every retry would be another paid call. */
export async function transcribePdfPage(assetId: string, page: Buffer, model: string): Promise<string> {
  const data = await callApi("transcribe-pdf-page", {
    asset_id: assetId,
    model,
    image_base64: page.toString("base64"),
  }, 60_000, 1);
  if (typeof data.text !== "string" || !data.text.trim()) throw new Error("PDF transcription returned no readable text");
  return data.text;
}

// ── Public API ──────────────────────────────────────────────────

export async function register(agentName: string): Promise<string> {
  const data = await callApi("register", {
    agent_name: agentName,
    agent_type: "bridge",
    agent_key: config.agentKey,
  });
  return data.agent_id;
}

// ── Pairing (unauthenticated — uses one-time pairing code) ─────

export async function pair(
  pairingCode: string,
  agentName: string,
): Promise<{ agent_id: string; agent_key: string }> {
  const res = await fetch(config.agentApiUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "pair",
      pairing_code: pairingCode,
      agent_name: agentName,
    }),
    signal: AbortSignal.timeout(30_000),
  });

  const data = await res.json();
  if (!data.ok) throw new Error(data.error || "Pairing failed");
  return { agent_id: data.agent_id, agent_key: data.agent_key };
}

export interface Counters {
  files_checked: number;
  candidates_found: number;
  ingested_new: number;
  moved_detected: number;
  updated_existing: number;
  errors: number;
  roots_invalid: number;
  roots_unreadable: number;
  dirs_skipped_permission: number;
  dirs_skipped_excluded: number;
  files_stat_failed: number;
  files_total_encountered: number;
  rejected_wrong_type: number;
  rejected_junk_file: number;
  noop_unchanged: number;
  rejected_subfolder: number;
  skipped_before_min_date: number;
  rejected_ai_has_pdf_sibling: number;
  unresolved_licensor: number;
  unresolved_property: number;
  retired_missing: number;
  flagged_missing: number;
}

export async function heartbeat(
  agentId: string,
  counters: Counters,
  lastError?: string,
  versionInfo?: HeartbeatRequest["version_info"],
  diagnostics?: Record<string, unknown>,
  logTail?: string[],
): Promise<HeartbeatReply> {
  // Heartbeat runs 4+ parallel DB queries server-side and can hit Supabase cold starts.
  // Use a 60s timeout (vs. 30s for other calls) so slow responses don't abort prematurely
  // and cause the force_scan command to never reach the agent.
  return callApi("heartbeat", {
    agent_id: agentId,
    counters: { ...counters },
    last_error: lastError,
    version_info: versionInfo,
    diagnostics,
    log_tail: logTail ?? undefined,
  }, 60_000);
}

export function ingest(payload: IngestRequest): Promise<IngestReply> {
  return callApi("ingest", payload);
}

export async function retireStaleAsset(assetId: string, survivingAssetId: string, confirmedAbsentPath: string): Promise<{ retired: boolean; reason?: string }> {
  const data = await callApi("retire-stale-asset", {
    asset_id: assetId,
    surviving_asset_id: survivingAssetId,
    confirmed_absent_path: confirmedAbsentPath,
  });
  return { retired: data.retired, reason: data.reason };
}

export async function scanProgress(
  sessionId: string,
  status: "running" | "completed" | "completed_with_warnings" | "completed_with_errors" | "failed",
  counters: Counters,
  currentPath?: string,
  skippedDirs?: string[],
  errorDetail?: string,
): Promise<void> {
  await callApi("scan-progress", {
    session_id: sessionId,
    status,
    counters: { ...counters },
    current_path: currentPath,
    ...(errorDetail ? { error: errorDetail } : status === "failed" && currentPath ? { error: currentPath } : {}),
    ...(skippedDirs && skippedDirs.length > 0 ? { skipped_dirs: skippedDirs } : {}),
  });
}


export async function queueRender(assetId: string, reason: string): Promise<string | null> {
  const data = await callApi("queue-render", { asset_id: assetId, reason });
  return data.job_id;
}

export async function reportPathTest(
  requestId: string,
  results: ReportPathTestRequest["results"],
): Promise<void> {
  await callApi("report-path-test", { request_id: requestId, results });
}

export async function reportDirBrowse(
  requestId: string,
  path: string,
  entries: DirEntry[],
  error?: string,
): Promise<void> {
  await callApi("report-dir-browse", { request_id: requestId, path, entries, error });
}

export async function reportSnapshotVersions(requestId: string, result: Omit<ReportSnapshotVersionsRequest, "request_id">): Promise<void> {
  await callApi("report-snapshot-versions", { request_id: requestId, ...result });
}

export async function reportSnapshotRestore(requestId: string, result: Omit<ReportSnapshotRestoreRequest, "request_id">): Promise<void> {
  await callApi("report-snapshot-restore", { request_id: requestId, ...result });
}

export type CheckChangedResult = Omit<AgentMessages["check-changed"]["reply"], "ok">;

export async function checkChanged(files: CheckChangedFile[]): Promise<CheckChangedResult> {
  // The lookup covers up to 500 paths; give a slow database room before retrying.
  const data = await callApi("check-changed", { files }, 120_000);
  return {
    changed: data.changed || [],
    old_sheets: data.old_sheets || [],
    needs_thumbnail: data.needs_thumbnail || [],
    existing_content_identities: data.existing_content_identities || [],
    existing_thumbnails: data.existing_thumbnails || [],
  };
}

export async function listLiveAssetPaths(afterId: string | null): Promise<{
  assets: AgentMessages["list-live-asset-paths"]["reply"]["assets"];
  next_after_id: string | null;
}> {
  const data = await callApi("list-live-asset-paths", afterId ? { after_id: afterId } : {}, 120_000);
  return {
    assets: data.assets || [],
    next_after_id: data.next_after_id ?? null,
  };
}

export async function retireMissingAssets(
  assets: Array<{ asset_id: string; confirmed_absent_path: string }>,
  clearMissingFlags: string[] = [],
  scanMissingIds: string[] = [],
): Promise<{ retired: number; kept: number; flagged: number; cleared: number; error?: string }> {
  const data = await callApi("retire-missing-assets", { assets, clear_missing_flags: clearMissingFlags, scan_missing_ids: scanMissingIds }, 120_000);
  return {
    retired: Number(data.retired ?? 0),
    // Records left live because no surviving copy proved the file moved (#1198);
    // those carry the "no longer on the NAS" mark (file_missing_at).
    kept: Number(data.kept ?? 0),
    flagged: Number(data.flagged ?? 0),
    cleared: Number(data.cleared ?? 0),
    ...(data.partial ? { error: String(data.error ?? "partial retirement") } : {}),
  };
}

export async function clearCheckpoint(): Promise<void> {
  await callApi("clear-checkpoint", {});
}

export async function reportUpdateStatus(
  status: ReportUpdateStatusRequest,
): Promise<void> {
  await callApi("report-update-status", status);
}

// ── Sibling scan requests ──────────────────────────────────────────

export async function claimSiblingScan(): Promise<SiblingScanJob | null> {
  const data = await callApi("claim-sibling-scan", {});
  const req = data.request;
  if (!req || !req.request_id) return null;
  return req;
}

export async function completeSiblingScan(
  requestId: string,
  status: "completed" | "failed",
  images: SiblingImage[],
  errorMessage?: string,
): Promise<void> {
  await callApi("complete-sibling-scan", {
    request_id: requestId,
    status,
    images,
    error_message: errorMessage,
  });
}

// ── Style Guide Crawl ──────────────────────────────────────────────

export async function claimStyleGuideCrawl(): Promise<{ run_id: string; roots: string[] } | null> {
  const data = await callApi("claim-style-guide-crawl", {});
  if (!data.run_id) return null;
  return { run_id: data.run_id, roots: data.roots || [] };
}

export async function completeStyleGuideCrawl(
  runId: string,
  files: StyleGuideFile[],
  done: boolean,
  totalFiles?: number,
  error?: string,
  inaccessibleRoots?: string[],
): Promise<CompleteStyleGuideCrawlReply> {
  return callApi("complete-style-guide-crawl", {
    run_id: runId,
    files,
    done,
    total_files: totalFiles,
    error,
    inaccessible_roots: inaccessibleRoots?.length ? inaccessibleRoots : undefined,
  });
}

// ── PDF Text Sample ────────────────────────────────────────────────

export async function completePdfTextSample(
  results: PdfTextSampleResult[],
): Promise<void> {
  await callApi("complete-pdf-text-sample", { results }, 60_000);
}

export async function reportPdfTextSampleProgress(payload: PdfTextSampleProgressRequest): Promise<void> {
  await callApi("pdf-text-sample-progress", payload);
}

// ── Compat Audit ────────────────────────────────────────────────────

export function getCompatAuditBatch(afterId: string | null): Promise<AgentMessages["get-compat-audit-batch"]["reply"]> {
  return callApi("get-compat-audit-batch", afterId ? { after_id: afterId } : {});
}

export async function clearCompatThumbnails(assetIds: string[]): Promise<void> {
  await callApi("clear-compat-thumbnails", { asset_ids: assetIds });
}

export async function completeCompatAudit(scanned: number, cleared: number, error?: string): Promise<void> {
  await callApi("complete-compat-audit", { scanned, cleared, error });
}

export async function updateCompatAuditPreview(
  scanned: number,
  flagged: AssetPicture[],
): Promise<void> {
  await callApi("update-compat-audit-preview", { scanned, flagged });
}

export async function completeCompatAuditPreview(
  scanned: number,
  flagged: AssetPicture[],
  error?: string,
): Promise<void> {
  await callApi("complete-compat-audit-preview", { scanned, flagged, error });
}

// ── PDF Backfill ────────────────────────────────────────────────────

export function claimPdfBackfillBatch(): Promise<AgentMessages["claim-pdf-backfill-batch"]["reply"]> {
  return callApi("claim-pdf-backfill-batch", {});
}

export async function completePdfBackfillBatch(
  results: BackfillResult[],
): Promise<{ remaining: number }> {
  const data = await callApi("complete-pdf-backfill-batch", { results }, 120_000);
  return { remaining: data.remaining ?? 0 };
}

export async function reportPdfBackfillProgress(
  processed: number,
  total: number,
  currentFile: string | null,
  currentStep: string,
): Promise<void> {
  try {
    await callApi("pdf-backfill-progress", { processed, total, current_file: currentFile, current_step: currentStep });
  } catch (e) {
    logger.warn("PDF backfill: progress report failed (non-fatal)", { error: (e as Error).message });
  }
}

// ── AI ignore list ──────────────────────────────────────────────────

/** Load all permanently ignored .ai relative paths from the cloud DB. */
export async function loadAiIgnoreList(): Promise<Set<string>> {
  try {
    const data = await callApi("load-ai-ignore-list", {});
    return new Set((data.ignores ?? []).map((r) => r.relative_path));
  } catch (e) {
    logger.warn("Failed to load AI ignore list (proceeding without it)", { error: (e as Error).message });
    return new Set();
  }
}

/**
 * Permanently mark an .ai file as ignored.
 * Fire-and-forget safe — caller should not rely on success.
 */
export async function markAiIgnored(relativePath: string, reason: MarkAiIgnoredRequest["reason"]): Promise<void> {
  try {
    await callApi("mark-ai-ignored", { relative_path: relativePath, reason });
  } catch (e) {
    logger.warn("Failed to record AI ignore entry", { path: relativePath, reason, error: (e as Error).message });
  }
}

// ── Check-in receipt verification ──────────────────────────────────

export async function claimCheckinVerifications(limit = 25): Promise<CheckinVerificationItem[]> {
  const data = await callApi("claim-checkin-verifications", { limit });
  return data.items ?? [];
}

export async function reportCheckinVerification(params: ReportCheckinVerificationRequest): Promise<void> {
  await callApi("report-checkin-verification", params);
}

export async function completeAiSentinelScan(results: AiSentinelScanResult[]): Promise<void> {
  await callApi("complete-ai-sentinel-scan", { results }, 60_000);
}

export async function completeBlankThumbCleanup(results: BlankThumbCleanupResult[]): Promise<void> {
  await callApi("complete-blank-thumb-cleanup", { results }, 60_000);
}

/** `interrupted`: this agent had the job already and did not finish it. */
export type ClaimedTiffJob = Pick<TiffJob, "id" | "relative_path" | "file_created_at" | "mode"> & { interrupted?: boolean };

export async function claimTiffJob(recover: boolean): Promise<ClaimedTiffJob | null> {
  const data = await callApi("claim-tiff-job", { batch_size: 1, after_start: recover });
  const job = data.jobs?.[0];
  return job ? { ...job, interrupted: data.interrupted === true } : null;
}

export async function completeTiffJob(job: ClaimedTiffJob, result: TiffJobResult): Promise<void> {
  await callApi("complete-tiff-job", { job_id: job.id, mode: job.mode, ...result });
}
