import {
  handleClaimTiffJob,
  handleClaimTiffReinspect,
  handleClaimTiffScan,
  handleCompleteTiffJob,
  handleCompleteTiffReinspect,
  handleReportTiffScan,
} from "../_shared/agent-handlers/tiff.ts";
import { corsServe, err, json } from "../_shared/http.ts";
import { serviceClient } from "../_shared/service-client.ts";
import type { Database } from "../_shared/typed-client.ts";
import { claimScan } from "../_shared/agent-requests.ts";
import { sha256Hex } from "../_shared/crypto.ts";
import { handleRetireMissingAssets } from "../_shared/retire-missing-handler.ts";
import { handleClaimFactoryApprovalForms, handleCompleteFactoryApprovalForm } from "./factory-approval.ts";
import { reportSnapshot } from "../_shared/snapshot-requests.ts";
import { handleTranscribePdfPage } from "../_shared/agent-handlers/pdf-pages.ts";
import {
  handleClaimSgRender,
  handleClaimStyleGuideCrawl,
  handleClaimStyleGuidePdfText,
  handleCompleteSgRender,
  handleCompleteStyleGuideCrawl,
  handleCompleteStyleGuidePdfText,
  handleTranscribeStyleGuidePdfPage,
} from "../_shared/agent-handlers/style-guides.ts";
import { handleClaimPdfBackfillBatch, handleCompletePdfBackfillBatch, handlePdfBackfillProgress } from "../_shared/agent-handlers/pdf-backfill.ts";
import { handleCompletePdfTextSample, handlePdfTextSampleProgress } from "../_shared/agent-handlers/pdf-text-sample.ts";
import {
  handleCompleteAiSentinelScan,
  handleCompleteBlankThumbCleanup,
  handleLoadAiIgnoreList,
  handleMarkAiIgnored,
} from "../_shared/agent-handlers/maintenance-scans.ts";
import {
  handleClearCompatThumbnails,
  handleCompleteCompatAudit,
  handleCompleteCompatAuditPreview,
  handleGetCompatAuditBatch,
  handleUpdateCompatAuditPreview,
} from "../_shared/agent-handlers/compat-audit.ts";
import { handleClaimCheckinVerifications, handleReportCheckinVerification } from "../_shared/agent-handlers/checkin-verification.ts";
import { logAuth401 } from "../_shared/agent-handlers/auth-log.ts";
import { handlePair, handleRegister } from "../_shared/agent-handlers/registration.ts";
import { handleGetLatestBuild, handleReportUpdateStatus } from "../_shared/agent-handlers/agent-updates.ts";
import { handleCheckChanged, handleListLiveAssetPaths, handleRetireStaleAsset, handleUpdateAsset } from "../_shared/agent-handlers/asset-changes.ts";
import { handleClaimRender, handleCompleteRender, handleQueueRender } from "../_shared/agent-handlers/render-queue.ts";
import { handleClearCheckpoint, handleReportDirBrowse, handleReportPathTest, handleScanProgress } from "../_shared/agent-handlers/scan-control.ts";
import { handleClaimSiblingScan, handleCompleteSiblingScan, handleReportHygieneFindings } from "../_shared/agent-handlers/sibling-hygiene.ts";
import { handleIngest } from "../_shared/agent-handlers/ingest.ts";
import { handleHeartbeat } from "../_shared/agent-handlers/heartbeat.ts";

async function authenticateAgent(
  req: Request,
  body: Record<string, unknown>,
  action: string,
): Promise<{ agentId: string; agentName: string; agentType: string } | Response> {
  const agentKey = req.headers.get("x-agent-key");
  if (!agentKey) {
    logAuth401("missing_agent_key", action, body, {
      content_length: req.headers.get("content-length"),
    });
    return err("Missing x-agent-key header", 401);
  }

  const db = serviceClient();
  const hashHex = await sha256Hex(agentKey);

  const { data, error } = await db
    .from("agent_registrations")
    .select("id, agent_name, agent_type")
    .eq("agent_key_hash", hashHex)
    .maybeSingle();

  if (error) return err(`Auth lookup failed: ${error.message}`, 500);
  if (!data) {
    logAuth401("invalid_agent_key", action, body, {
      key_hash_prefix: hashHex.slice(0, 8),
      content_length: req.headers.get("content-length"),
    });
    return err("Invalid agent key", 401);
  }
  return { agentId: data.id, agentName: data.agent_name, agentType: data.agent_type };
}

corsServe(async (req: Request) => {
  if (req.method !== "POST") {
    return err("Method not allowed", 405);
  }

  const url = new URL(req.url);
  const pathSegments = url.pathname.split("/").filter(Boolean);
  const route = pathSegments[pathSegments.length - 1] || "";

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return err("Invalid JSON body");
  }

  const action = (body.action as string) || route;

  try {
    // Register requires the agent's current x-agent-key (checked inside, #210)
    if (action === "register") {
      return await handleRegister(body, () => authenticateAgent(req, body, "register"));
    }

    // Pairing has no x-agent-key yet: the one-time code is the proof
    if (action === "pair") {
      return await handlePair(body);
    }

    // get-latest-build is read-only (returns public GitHub release URLs) — no auth needed.
    // Keeping it unauthenticated ensures OTA updates work even during transient DB auth failures.
    if (action === "get-latest-build") {
      return await handleGetLatestBuild(body, "");
    }

    // All other routes require agent authentication
    const authResult = await authenticateAgent(req, body, action);
    if (authResult instanceof Response) return authResult;
    const { agentId, agentType, agentName } = authResult;

    switch (action) {
      case "heartbeat":
        return await handleHeartbeat(body, agentId, agentType, agentName);
      case "report-update-status":
        return await handleReportUpdateStatus(body, agentId, agentType);
      case "ingest":
        return await handleIngest(body, agentId);
      case "retire-stale-asset":
        return await handleRetireStaleAsset(body);
      case "update-asset":
        return await handleUpdateAsset(body);
      case "scan-progress":
        return await handleScanProgress(body, agentId);
      case "queue-render":
        return await handleQueueRender(body);
      case "claim-render":
        return await handleClaimRender(body, agentId);
      case "complete-render":
        return await handleCompleteRender(body);
      case "report-path-test":
        return await handleReportPathTest(body, agentId);
      case "report-dir-browse":
        return await handleReportDirBrowse(body, agentId);
      case "report-snapshot-versions":
      case "report-snapshot-restore": {
        const r = await reportSnapshot(serviceClient(), agentId, body);
        return json(r.body, r.status);
      }
      case "list-live-asset-paths":
        return await handleListLiveAssetPaths(body);
      case "retire-missing-assets":
        return await handleRetireMissingAssets(body);
      case "check-changed":
        return await handleCheckChanged(body);
      case "clear-checkpoint":
        return await handleClearCheckpoint();
      // get-latest-build handled above (before auth)
      case "claim-tiff-scan":
        return await handleClaimTiffScan(body, agentId);
      case "report-tiff-scan":
        return await handleReportTiffScan(body, agentId);
      case "claim-tiff-job":
        return await handleClaimTiffJob(body, agentId, agentType);
      case "claim-tiff-reinspect":
        return await handleClaimTiffReinspect(body, agentId);
      case "complete-tiff-job":
        return await handleCompleteTiffJob(body);
      case "complete-tiff-reinspect":
        return await handleCompleteTiffReinspect(body);
      case "claim-sibling-scan":
        return await handleClaimSiblingScan(agentId);
      case "complete-sibling-scan":
        return await handleCompleteSiblingScan(body, agentId);
      case "claim-hygiene-scan":
        return json({ ok: true, request: await claimScan(serviceClient(), agentId, "HYGIENE_SCAN") });
      case "report-hygiene-findings":
        return await handleReportHygieneFindings(body, agentId);
      case "claim-style-guide-crawl":
        return await handleClaimStyleGuideCrawl(agentId);
      case "complete-style-guide-crawl":
        return await handleCompleteStyleGuideCrawl(body, agentId);
      case "claim-sg-render":
        return await handleClaimSgRender(body, agentId);
      case "complete-sg-render":
        return await handleCompleteSgRender(body);
      case "claim-style-guide-pdf-text":
        return await handleClaimStyleGuidePdfText(agentId, agentType, body.inside_pages === true);
      case "transcribe-style-guide-pdf-page":
        return await handleTranscribeStyleGuidePdfPage(body, agentId, agentType);
      case "transcribe-pdf-page":
        return await handleTranscribePdfPage(body, agentId);
      case "complete-style-guide-pdf-text":
        return await handleCompleteStyleGuidePdfText(body);
      case "claim-factory-approval-forms":
        return await handleClaimFactoryApprovalForms(body, agentId, agentType, { serviceClient, json, err });
      case "complete-factory-approval-form":
        return await handleCompleteFactoryApprovalForm(body, agentId, agentType, { serviceClient, json, err });
      case "claim-pdf-backfill-batch":
        return await handleClaimPdfBackfillBatch(agentId, agentType);
      case "complete-pdf-backfill-batch":
        return await handleCompletePdfBackfillBatch(body);
      case "pdf-backfill-progress":
        return await handlePdfBackfillProgress(body);
      case "complete-pdf-text-sample":
        return await handleCompletePdfTextSample(body, agentId);
      case "pdf-text-sample-progress":
        return await handlePdfTextSampleProgress(body, agentId);
      case "get-compat-audit-batch":
        return await handleGetCompatAuditBatch(body, agentId);
      case "clear-compat-thumbnails":
        return await handleClearCompatThumbnails(body);
      case "complete-compat-audit":
        return await handleCompleteCompatAudit(body, agentId);
      case "update-compat-audit-preview":
        return await handleUpdateCompatAuditPreview(body, agentId);
      case "complete-compat-audit-preview":
        return await handleCompleteCompatAuditPreview(body, agentId);
      case "load-ai-ignore-list":
        return await handleLoadAiIgnoreList();
      case "mark-ai-ignored":
        return await handleMarkAiIgnored(body);
      case "complete-ai-sentinel-scan": {
        return await handleCompleteAiSentinelScan(body, agentId);
      }
      case "complete-blank-thumb-cleanup":
        return await handleCompleteBlankThumbCleanup(body, agentId);
      case "claim-checkin-verifications":
        return await handleClaimCheckinVerifications(body);
      case "report-checkin-verification":
        return await handleReportCheckinVerification(body);
      default:
        console.warn(`[agent-api] refused unknown action ${JSON.stringify(String(action).slice(0, 64))} from agent ${agentId}`);
        return err(`Unknown action: ${action}`, 404);
    }
  } catch (e) {
    console.error("agent-api error:", e);
    return err(
      e instanceof Error ? e.message : "Internal server error",
      500,
    );
  }
});
