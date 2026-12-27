import type { CommandDeferral } from "./maintenance-lease";
/**
 * Cloud API client for Windows Render Agent.
 * Handles registration, heartbeat, claim-render, and complete-render.
 *
 * Transport (fetch + auth-failure backoff) lives in
 * packages/agent-common/src/agent-api-transport.ts. The Windows policy is
 * single-shot with a 30s limit, longer for the actions in SLOW_ACTION_LIMITS_MS
 * (#2187); the bridge agent uses the same engine with 5 attempts (#708).
 * The endpoint functions below are Windows-specific.
 */

import { config } from "./config";
import { logger } from "./common/logger.js";
import { createAgentApiTransport } from "./common/agent-api-transport.js";
import type { IndraStatus } from "./indra-provision";

// ── Time limits (#2187) ─────────────────────────────────────────────
// The slowest successful call measured over a day took 19s. These actions do
// more work, or cost more to lose, than the default allows for.
const DEFAULT_LIMIT_MS = 30_000;
const SLOW_ACTION_LIMITS_MS: Record<string, number> = {
  // Paid. The server gives up on the provider at 55s; never send it twice.
  "transcribe-pdf-page": 60_000,
  "transcribe-style-guide-pdf-page": 60_000,
  // The TIFF queue has no lease: a claim whose answer is lost stays claimed.
  "claim-tiff-job": 60_000,
  "complete-tiff-job": 60_000,
  "claim-pdf-backfill-batch": 60_000,
  "claim-style-guide-pdf-text": 60_000,
  "complete-style-guide-pdf-text": 60_000,
  "complete-pdf-text-sample": 60_000,
  "complete-factory-approval-form": 60_000,
  "report-tiff-scan": 60_000,
  "report-hygiene-findings": 60_000,
  "complete-pdf-backfill-batch": 120_000,
};

// ── Auth-failure backoff (issue #141) ───────────────────────────────
// A stale/revoked agent key is permanent until re-paired. Restarting or
// retrying every 30s only creates a steady 401 stream in production.
const transport = createAgentApiTransport({
  getUrl: () => config.agentApiUrl,
  getKey: () => config.agentKey,
  maxAttempts: 1,
  defaultTimeoutMs: DEFAULT_LIMIT_MS,
});

export function suggestedHeartbeatDelayMs(): number {
  return transport.suggestedHeartbeatDelayMs();
}

export function isAuthFailure(): boolean {
  return transport.isAuthFailure();
}

export function callApi(action: string, payload: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  return transport.callApi(action, payload, SLOW_ACTION_LIMITS_MS[action]);
}

// ── Public API ───────────────────────────────────────────────

export async function register(agentName: string): Promise<string> {
  const data = await callApi("register", {
    agent_name: agentName,
    agent_type: "windows-render",
    agent_key: config.agentKey,
  });
  return data.agent_id as string;
}

export interface WindowsHeartbeatResponse {
  command_deferral?: CommandDeferral;
  ok: boolean;
  config?: {
    do_spaces?: {
      key: string;
      secret: string;
      bucket: string;
      region: string;
      endpoint: string;
    };
    windows_agent?: {
      nas_host: string;
      nas_share: string;
      nas_username?: string;
      nas_password?: string;
      nas_mount_path?: string;
      sg_nas_host?: string;
      sg_nas_share?: string;
      sg_nas_mount_path?: string;
      sg_nas_username?: string;
      sg_nas_password?: string;
      render_concurrency?: number;
    };
    ai?: {
      anthropic_api_key?: string;
      google_ai_api_key?: string;
      openai_api_key?: string;
      straitly_api_key?: string;
      openrouter_api_key?: string;
      openai_route?: "direct" | "openrouter";
      scaledown_api_key?: string;
      key_status?: Record<string, string>;
      key_errors?: Record<string, string>;
      models?: Array<{ id: string; provider: string; apiModel: string; capabilities: string[] }>;
      ai_task_models?: Record<string, string>;
      pdf_extraction?: { ai_vision_model_id?: string } | null;
    };
  };
  commands?: {
    trigger_update?: boolean;
    trigger_pdf_text_sample?: boolean;
    pdf_text_sample_assets?: unknown[];
    trigger_pdf_backfill?: boolean;
    trigger_popsg_pdf_backfill?: boolean;
    force_restart?: boolean;
    force_apply_update?: boolean;
    force_stop_jobs?: boolean;
    repair_pairing_code?: string | null;
    audit_compat_thumbnails?: boolean;
    audit_compat_preview?: boolean;
    browse_dir?: { request_id: string; path: string } | null;
  };
}

export interface AgentHealthPayload {
  healthy: boolean;
  nasHealthy: boolean;
  lastPreflightError: string | null;
  lastPreflightAt: string | null;
}

export interface WindowsVersionInfo {
  build_sha?: string | null;
  version: string;
  update_available: boolean;
  latest_version: string | null;
  last_update_check: string | null;
  updating: boolean;
  update_error: string | null;
  runtime_id: string;
  node_version: string;
  installer_needed: boolean;
}

export async function heartbeat(
  agentId: string,
  lastError?: string,
  health?: AgentHealthPayload,
  versionInfo?: WindowsVersionInfo,
  logTail?: string[],
  ocrIndra?: IndraStatus,
  commandDeferral?: CommandDeferral,
): Promise<WindowsHeartbeatResponse> {
  const data = await callApi("heartbeat", {
    agent_id: agentId,
    counters: {},
    command_deferral: commandDeferral,
    last_error: lastError,
    health: health ?? undefined,
    version_info: versionInfo ?? undefined,
    log_tail: logTail ?? undefined,
    ocr_indra: ocrIndra ?? undefined,
  });
  return data as unknown as WindowsHeartbeatResponse;
}

export interface RenderJob {
  job_id: string;
  asset_id: string;
  relative_path: string;
  file_type: string;
  filename: string;
  /** NAS-reported size and modified time, used to pick the 8.3 name Windows lists. */
  file_size?: number | null;
  modified_at?: string | null;
}

export interface SgRenderJob {
  job_id: string;
  style_guide_file_id: string;
  relative_path: string;
  file_type: string;
  filename: string;
}

export async function claimRender(agentId: string): Promise<RenderJob | null> {
  const data = await callApi("claim-render", { agent_id: agentId });
  const job = data.job as RenderJob | null;
  if (!job || !job.job_id) return null;
  return job;
}

export async function completeRender(
  jobId: string,
  success: boolean,
  thumbnailUrl?: string,
  error?: string,
  hiresUrl?: string,
  size?: { width: number; height: number },
): Promise<void> {
  await callApi("complete-render", {
    job_id: jobId,
    success,
    thumbnail_url: thumbnailUrl,
    hires_url: hiresUrl,
    ...size,
    error,
  });
}

export async function claimSgRender(agentId: string): Promise<SgRenderJob | null> {
  const data = await callApi("claim-sg-render", { agent_id: agentId });
  const job = data.job as SgRenderJob | null;
  if (!job || !job.job_id) return null;
  return job;
}

export async function completeSgRender(
  jobId: string,
  success: boolean,
  thumbnailUrl?: string,
  error?: string,
): Promise<void> {
  await callApi("complete-sg-render", {
    job_id: jobId,
    success,
    thumbnail_url: thumbnailUrl,
    error,
  });
}

export async function completePdfTextSample(results: unknown[]): Promise<void> {
  await callApi("complete-pdf-text-sample", { results });
}

export async function reportPdfTextSampleProgress(payload: Record<string, unknown>): Promise<void> {
  await callApi("pdf-text-sample-progress", payload);
}

// ── Full-library PDF/.ai backfill (self-claim loop) ──────────────────────────
// Same agent-type-agnostic endpoints the bridge agent uses; routed here once the
// Windows agent is the designated backfill processor (see agent-api trigger_pdf_backfill).

export interface BackfillAsset {
  id: string;
  filename: string;
  relative_path: string;
  needs_thumbnail: boolean;
}

export interface BackfillResult {
  asset_id: string;
  filename: string;
  relative_path: string;
  extraction_method: string;
  extracted_text: string | null;
  ocr_engine?: string | null;
  page_count: number | null;
  char_count: number;
  extraction_error: string | null;
  sample_thumbnail_url: string | null;
  asset_thumbnail_url: string | null;
}

export async function claimPdfBackfillBatch(): Promise<{
  assets: BackfillAsset[];
  remaining: number;
  total: number;
  status: string;
  mode?: string;
}> {
  const data = await callApi("claim-pdf-backfill-batch", {});
  return data as { assets: BackfillAsset[]; remaining: number; total: number; status: string; mode?: string };
}

export async function completePdfBackfillBatch(
  results: BackfillResult[],
  mode?: string,
): Promise<{ remaining: number }> {
  const data = await callApi("complete-pdf-backfill-batch", { results, ...(mode ? { mode } : {}) });
  return { remaining: (data.remaining as number) ?? 0 };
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

export interface StyleGuidePdfTextJob {
  style_guide_file_id: string;
  root_label: string;
  relative_path: string;
  content_identity: string;
  attempts: number;
  cover?: { extracted_text: string; extraction_method: string; page_count: number };
}

export interface StyleGuidePdfTextResult {
  style_guide_file_id: string;
  content_identity: string;
  status: "extracted" | "failed" | "skipped";
  extraction_method: string | null;
  extracted_text: string | null;
  page_count: number | null;
  terminal_reason: string | null;
}

export async function claimStyleGuidePdfText(agentId: string, insidePages: boolean): Promise<StyleGuidePdfTextJob[]> {
  const data = await callApi("claim-style-guide-pdf-text", { agent_id: agentId, inside_pages: insidePages });
  return (data.jobs as StyleGuidePdfTextJob[]) ?? [];
}

export async function completeStyleGuidePdfText(results: StyleGuidePdfTextResult[]): Promise<void> {
  await callApi("complete-style-guide-pdf-text", { results });
}

/** Server-side Meta transcription of one PopDAM page. One attempt: every retry would be another paid call. */
export async function transcribePdfPage(assetId: string, page: Buffer, model: string): Promise<string> {
  const data = await callApi("transcribe-pdf-page", {
    asset_id: assetId,
    model,
    image_base64: page.toString("base64"),
  });
  if (typeof data.text !== "string" || !data.text.trim()) throw new Error("PDF transcription returned no readable text");
  return data.text;
}

export async function transcribeStyleGuidePdfPage(job: StyleGuidePdfTextJob, page: Buffer, model: string): Promise<string> {
  const data = await callApi("transcribe-style-guide-pdf-page", {
    style_guide_file_id: job.style_guide_file_id,
    content_identity: job.content_identity,
    model,
    image_base64: page.toString("base64"),
  });
  if (typeof data.text !== "string" || !data.text.trim()) throw new Error("PopSG PDF transcription returned no readable text");
  return data.text;
}

/**
 * Update an asset's fields (e.g. pdf_page2_url after PDF rendering).
 */
export async function updateAsset(
  assetId: string,
  fields: Record<string, unknown>,
): Promise<void> {
  await callApi("update-asset", { asset_id: assetId, ...fields });
}

export interface DirEntry {
  name: string;
  is_dir: boolean;
  size?: number;
  modified?: string;
}

export async function reportDirBrowse(
  requestId: string,
  path: string,
  entries: DirEntry[],
  error?: string,
): Promise<void> {
  await callApi("report-dir-browse", { request_id: requestId, path, entries, error });
}

// ── Pairing (unauthenticated — uses one-time pairing code) ─────

export async function pair(
  pairingCode: string,
  agentName: string,
): Promise<{ agent_id: string; agent_key: string }> {
  const maskedCode = pairingCode.length > 4 ? `${pairingCode.slice(0, 4)}-****-****-****` : "****";
  const endpoint = config.agentApiUrl;

  logger.info("Attempting pairing", { endpoint, pairingCode: maskedCode });

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "pair",
        pairing_code: pairingCode,
        agent_name: agentName,
      }),
      signal: AbortSignal.timeout(DEFAULT_LIMIT_MS),
    });
  } catch (fetchErr) {
    const msg = (fetchErr as Error).message;
    logger.error("Pairing fetch failed (network-level error)", {
      endpoint,
      error: msg,
      stack: (fetchErr as Error).stack,
    });
    throw new Error(`Pairing network error: ${msg}`);
  }

  logger.info("Pairing response received", {
    status: res.status,
    statusText: res.statusText,
    contentType: res.headers.get("content-type"),
  });

  // Read raw body first to handle non-JSON responses
  let rawBody: string;
  try {
    rawBody = await res.text();
  } catch (readErr) {
    throw new Error(`Pairing failed: could not read response body (HTTP ${res.status})`);
  }

  if (!res.ok) {
    logger.error("Pairing HTTP error", {
      status: res.status,
      statusText: res.statusText,
      body: rawBody.slice(0, 500),
    });
    // Try to parse JSON error message
    try {
      const errData = JSON.parse(rawBody);
      throw new Error(errData.error || `Pairing failed with HTTP ${res.status}`);
    } catch (parseErr) {
      if ((parseErr as Error).message.startsWith("Pairing")) throw parseErr;
      throw new Error(`Pairing failed with HTTP ${res.status}: ${rawBody.slice(0, 200)}`);
    }
  }

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(rawBody);
  } catch {
    logger.error("Pairing response is not valid JSON", {
      status: res.status,
      body: rawBody.slice(0, 500),
    });
    throw new Error(`Pairing failed: response is not JSON (HTTP ${res.status})`);
  }

  if (!data.ok) {
    logger.error("Pairing rejected by server", {
      error: data.error,
      fullResponse: rawBody.slice(0, 500),
    });
    throw new Error(
      (data.error as string) || `Pairing rejected by server (no error message in response)`,
    );
  }

  logger.info("Pairing succeeded", {
    agentId: data.agent_id,
    agentType: data.agent_type,
  });
  return { agent_id: data.agent_id as string, agent_key: data.agent_key as string };
}

// ── Self-update API ────────────────────────────────────────

export interface LatestBuildInfo {
  latest_version: string;
  download_url: string;
  checksum_sha256: string;
  release_notes?: string;
  published_at?: string;
  runtime_id?: string | null;
}

export async function getLatestBuild(): Promise<LatestBuildInfo> {
  const data = await callApi("get-latest-build", { agent_type: "windows-render" });
  return data as unknown as LatestBuildInfo;
}

export interface UpdateStatusPayload {
  agent_id: string;
  status: "restarting" | "completed" | "failed" | "rolled_back" | "installer_required";
  old_version: string;
  new_version: string;
  error?: string;
}

export async function reportUpdateStatus(payload: UpdateStatusPayload): Promise<void> {
  await callApi("report-update-status", payload as unknown as Record<string, unknown>);
}

// ── Compat Audit ────────────────────────────────────────────────────────────

export interface CompatAuditAsset {
  id: string;
  relative_path: string;
  thumbnail_url?: string;
}

export async function getCompatAuditBatch(afterId: string | null): Promise<{ assets: CompatAuditAsset[]; batch_size: number }> {
  const data = await callApi("get-compat-audit-batch", afterId ? { after_id: afterId } : {});
  return data as { assets: CompatAuditAsset[]; batch_size: number };
}

export async function clearCompatThumbnails(assetIds: string[]): Promise<void> {
  await callApi("clear-compat-thumbnails", { asset_ids: assetIds });
}

export async function completeCompatAudit(scanned: number, cleared: number, error?: string): Promise<void> {
  await callApi("complete-compat-audit", { scanned, cleared, error });
}

export interface CompatAuditPreviewFlagged {
  id: string;
  thumbnail_url: string;
  relative_path: string;
}

export async function updateCompatAuditPreview(
  scanned: number,
  flagged: CompatAuditPreviewFlagged[],
): Promise<void> {
  await callApi("update-compat-audit-preview", { scanned, flagged });
}

export async function completeCompatAuditPreview(
  scanned: number,
  flagged: CompatAuditPreviewFlagged[],
  error?: string,
): Promise<void> {
  await callApi("complete-compat-audit-preview", { scanned, flagged, error });
}

// ── Legacy bootstrap compat ────────────────────────────

export async function bootstrap(
  bootstrapToken: string,
  agentName: string,
): Promise<{ agent_id: string; agent_key: string }> {
  return pair(bootstrapToken, agentName);
}

// ── Factory approval forms (Disney FAMA / NBCU LMS, shared-db#7070) ──────────

export interface FactoryApprovalFormJob {
  id: string;
  /** "disney" or "nbcu"; anything else is refused by the parser. */
  program: string;
  file_name: string | null;
  download_url: string;
  /** Claims so far, this one included (older edge functions omit it: treat as 1). */
  attempts?: number;
}

export async function claimFactoryApprovalForms(limit = 10): Promise<FactoryApprovalFormJob[]> {
  const data = await callApi("claim-factory-approval-forms", { limit });
  if (!Array.isArray(data.forms)) return [];
  return (data.forms as unknown[]).filter((f): f is FactoryApprovalFormJob => {
    const o = f as Record<string, unknown> | null;
    return !!o && typeof o.id === "string" && typeof o.download_url === "string";
  });
}

export async function completeFactoryApprovalForm(result: {
  form_id: string;
  ocr_text: string | null;
  name: string | null;
  number: string | null;
  expires_on: string | null;
  issued_on: string | null;
  form_reference: string | null;
  aliases: string[] | null;
  error: string | null;
}): Promise<void> {
  await callApi("complete-factory-approval-form", result as unknown as Record<string, unknown>);
}
