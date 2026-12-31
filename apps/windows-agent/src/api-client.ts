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
import type {
  AgentAction,
  AgentMessages,
  AssetPicture,
  BackfillResult,
  CommandDeferral,
  CompleteFactoryApprovalFormRequest,
  DirEntry,
  FactoryApprovalFormJob,
  GetLatestBuildReply,
  HeartbeatReply,
  HeartbeatRequest,
  PdfTextSampleProgressRequest,
  PdfTextSampleResult,
  RenderJob,
  ReportUpdateStatusRequest,
  SgRenderJob,
  StyleGuidePdfTextJob,
  StyleGuidePdfTextResult,
  UpdateAssetRequest,
} from "./common/agent-contract.js";
import type { IndraStatus } from "./indra-provision";

// ── Time limits (#2187) ─────────────────────────────────────────────
// The slowest successful call measured over a day took 19s. These actions do
// more work, or cost more to lose, than the default allows for.
const DEFAULT_LIMIT_MS = 30_000;
const SLOW_ACTION_LIMITS_MS: Partial<Record<AgentAction, number>> = {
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

export function callApi<A extends AgentAction>(action: A, payload: AgentMessages[A]["request"]): Promise<AgentMessages[A]["reply"]> {
  return transport.callApi(action, payload, SLOW_ACTION_LIMITS_MS[action]);
}

// ── Public API ───────────────────────────────────────────────

export async function register(agentName: string): Promise<string> {
  const data = await callApi("register", {
    agent_name: agentName,
    agent_type: "windows-render",
    agent_key: config.agentKey,
  });
  return data.agent_id;
}

export async function heartbeat(
  agentId: string,
  lastError?: string,
  health?: HeartbeatRequest["health"],
  versionInfo?: HeartbeatRequest["version_info"],
  logTail?: string[],
  ocrIndra?: IndraStatus,
  commandDeferral?: CommandDeferral,
): Promise<HeartbeatReply> {
  return callApi("heartbeat", {
    agent_id: agentId,
    counters: {},
    command_deferral: commandDeferral,
    last_error: lastError,
    health: health ?? undefined,
    version_info: versionInfo ?? undefined,
    log_tail: logTail ?? undefined,
    ocr_indra: ocrIndra ?? undefined,
  });
}

export async function claimRender(agentId: string): Promise<RenderJob | null> {
  const data = await callApi("claim-render", { agent_id: agentId });
  const job = data.job;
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
  const job = data.job;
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

export async function completePdfTextSample(results: PdfTextSampleResult[]): Promise<void> {
  await callApi("complete-pdf-text-sample", { results });
}

export async function reportPdfTextSampleProgress(payload: PdfTextSampleProgressRequest): Promise<void> {
  await callApi("pdf-text-sample-progress", payload);
}

// ── Full-library PDF/.ai backfill (self-claim loop) ──────────────────────────
// Same agent-type-agnostic endpoints the bridge agent uses; routed here once the
// Windows agent is the designated backfill processor (see agent-api trigger_pdf_backfill).

export function claimPdfBackfillBatch(): Promise<AgentMessages["claim-pdf-backfill-batch"]["reply"]> {
  return callApi("claim-pdf-backfill-batch", {});
}

export async function completePdfBackfillBatch(
  results: BackfillResult[],
  mode?: string,
): Promise<{ remaining: number }> {
  const data = await callApi("complete-pdf-backfill-batch", { results, ...(mode ? { mode } : {}) });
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

export async function claimStyleGuidePdfText(agentId: string, insidePages: boolean): Promise<StyleGuidePdfTextJob[]> {
  const data = await callApi("claim-style-guide-pdf-text", { agent_id: agentId, inside_pages: insidePages });
  return data.jobs ?? [];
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
  fields: Omit<UpdateAssetRequest, "asset_id">,
): Promise<void> {
  await callApi("update-asset", { asset_id: assetId, ...fields });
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

export function getLatestBuild(): Promise<GetLatestBuildReply> {
  return callApi("get-latest-build", { agent_type: "windows-render" });
}

export async function reportUpdateStatus(payload: ReportUpdateStatusRequest): Promise<void> {
  await callApi("report-update-status", payload);
}

// ── Compat Audit ────────────────────────────────────────────────────────────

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

// ── Legacy bootstrap compat ────────────────────────────

export async function bootstrap(
  bootstrapToken: string,
  agentName: string,
): Promise<{ agent_id: string; agent_key: string }> {
  return pair(bootstrapToken, agentName);
}

// ── Factory approval forms (Disney FAMA / NBCU LMS, shared-db#7070) ──────────

export async function claimFactoryApprovalForms(limit = 10): Promise<FactoryApprovalFormJob[]> {
  const data = await callApi("claim-factory-approval-forms", { limit });
  if (!Array.isArray(data.forms)) return [];
  return data.forms.filter((form) => typeof form?.id === "string" && typeof form.download_url === "string");
}

export async function completeFactoryApprovalForm(result: CompleteFactoryApprovalFormRequest): Promise<void> {
  await callApi("complete-factory-approval-form", result);
}
