/**
 * PopDAM Windows Render Agent — Main Entry Point
 *
 * Lifecycle:
 *   1. Check for agent key — if missing, bootstrap with one-time token
 *   2. Register with cloud API as agent_type = 'windows-render'
 *   3. Run preflight health checks (NAS access)
 *   4. Start heartbeat timer (every 30s)
 *   5. Poll render_queue for pending jobs (every 3s, up to N concurrent)
 *      — only if healthy
 *
 * Rendering uses Sharp + Ghostscript. Hygiene scans use Illustrator ExtendScript.
 */

import { toSmbClientRelativePath } from "./smb-names";
import { resolveExistingSmbPath } from "./smb-resolve";
import { config } from "./config";
import { ClaimAccounting, maintenancePausesClaims, currentCommandDeferral, heartbeatDelivery } from "./maintenance-lease";
import { getLogTail, logger } from "./common/logger.js";
import { applyCentralAiKeys, type HeartbeatAiKeys } from "./common/central-ai-keys.js";
import * as api from "./api-client";
import { type CompatWorker, type PdfRenderResult, renderFile, renderNativeImage } from "./renderer";
import { reinitializeS3Client, uploadHires, uploadPdfPage, uploadSgThumbnail, uploadThumbnail } from "./uploader";
import { type HealthStatus, runPreflight } from "./preflight";
import { getUpdateState, initUpdater, postRestartHealthCheck, RESTART_EXIT_CODE, triggerImmediateUpdate } from "./updater";
import { compressTiff, deleteOriginalBackup, scanTiffFiles, setTimestampConfig, type TiffScanResult } from "./tiff-optimizer";
import { inspectAiFile } from "./ai-raster-inspector";
import { captureTimestamps } from "./tiff-timestamps";
import { createNasMountGuard, ensureNasMapped } from "./nas-mapper";
import { nasReadyForClaim, sgReadyForClaim } from "./claim-gate";
import { resetSkipWarnings, shouldSkipFolder, shouldSkipPath } from "@popdam/path-filters";
import { startJanitor } from "./janitor";
import path from "node:path";
import { writeFile } from "node:fs/promises";
import { type AiModelDef, type PdfSampleAsset, runPdfTextSample } from "./pdf-text-sampler";
import { runPdfBackfill } from "./pdf-backfill";
import { runFactoryApprovalOcr } from "./factory-approval-ocr";
import { runStyleGuidePdfBackfill } from "./style-guide-pdf-backfill";
import { assertSafeRelativePath } from "./common/path-containment.js";
import { createCompatAuditWorker, runCompatAudit, runCompatAuditPreview } from "./compat-audit";
import { dispatchCommands } from "./commands/dispatch";
import { createWindowsCommandHandlers } from "./commands/heartbeat-commands";
import { handleDirBrowse } from "./handlers/dir-browse";
import { beginProvisioningStatus, checkIndra, provisionIndra, type IndraStatus } from "./indra-provision";

// ── State ───────────────────────────────────────────────────────

let agentId: string = "";
let activeJobs = 0;
const claimAccounting = new ClaimAccounting();
let auxiliaryWork = 0;

// Lazily-initialized Tesseract worker for inline compat-alert OCR checks.
// Created on first AI render job, kept alive for the process lifetime.
let compatWorker: CompatWorker | undefined;
async function getCompatWorker(): Promise<CompatWorker | undefined> {
  if (!compatWorker) {
    try {
      compatWorker = await createCompatAuditWorker();
      logger.info("Tesseract compat worker initialized");
    } catch (e) {
      logger.warn("Failed to initialize Tesseract compat worker — inline OCR check disabled", {
        error: (e as Error).message,
      });
    }
  }
  return compatWorker;
}
let isSamplingPdfText = false;
let isBackfillingPdfText = false;
let isBackfillingSgPdfText = false;
let isRunningCompatAudit = false;
let isRunningCompatAuditPreview = false;
let lastError: string | undefined;
let jobsCompleted = 0;
let jobsFailed = 0;
let configReceived = false;
let stopAcceptingJobs = false;
let consecutiveHeartbeatFailures = 0;

// ── Health state ────────────────────────────────────────────────

let healthStatus: HealthStatus = {
  healthy: false,
  nasHealthy: false,
  lastPreflightError: "Preflight not yet run",
  lastPreflightAt: null,
};

function canStartAuxiliaryClaim(alreadyRunning: boolean): boolean {
  const paused = maintenancePausesClaims(
    activeJobs,
    claimAccounting.inFlight + heartbeatDelivery.inFlight + auxiliaryWork,
    isBackfillingPdfText || isBackfillingSgPdfText || isSamplingPdfText ||
      isRunningCompatAudit || isRunningCompatAuditPreview || getUpdateState().updating,
  );
  return !paused && configReceived && healthStatus.healthy && !alreadyRunning;
}

const PREFLIGHT_RECHECK_MS = 60_000; // Re-check every 60s if unhealthy

// ── Cloud config overrides (updated from heartbeat) ─────────────

let cloudNasHost = config.nasHost;
let cloudNasShare = config.nasShare;
let cloudNasMountPath = config.nasMountPath;
// Separate NAS config for style guide files (may be a different server from the main NAS).
let cloudSgNasMountPath = "";
let cloudSgNasHost = "";
let cloudSgNasShare = "";
let cloudSgNasUsername = "";
let cloudSgNasPassword = "";
let cloudSpacesBucket = config.doSpacesBucket;
let cloudSpacesRegion = config.doSpacesRegion;
let cloudSpacesEndpoint = config.doSpacesEndpoint;
let cloudSpacesKey = config.doSpacesKey;
let cloudSpacesSecret = config.doSpacesSecret;
let cloudNasUsername = "";
let cloudNasPassword = "";
let cloudAnthropicApiKey = "";
let cloudGoogleAiApiKey = "";
let cloudOpenRouterApiKey = "";
let cloudOpenAiApiKey = "";
let cloudOpenAiRoute: "direct" | "openrouter" = "direct";
let cloudMetaApiKey = "";
let cloudScaleDownApiKey = "";
let cloudStraitlyApiKey = "";
let cloudAiModels: AiModelDef[] = [];
let cloudAiTaskModels: Record<string, string> = {};
let cloudModelPool: unknown = null;
let cloudPdfExtractionConfig: { ai_vision_model_id: string } | null = null;

// Indra OCR engine status — checked at startup, reported on every heartbeat so
// the admin panel can show whether OCR runs on Indra or degrades to tesseract.
let indraStatus: IndraStatus = checkIndra();
let indraProvisioning: Promise<IndraStatus> | null = null;

// ── Pairing ─────────────────────────────────────────────────────

async function doPairing() {
  logger.info("No agent key found — pairing with cloud using pairing code");

  const result = await api.pair(config.pairingCode, config.agentName);

  // Merge pairing result into existing agent-config.json (preserve drive_letter, nas_unc, etc.)
  try {
    const { mkdir, readFile } = await import("node:fs/promises");
    await mkdir(config.agentConfigDir, { recursive: true });

    // Read existing config if present (tolerate parse errors)
    let existing: Record<string, unknown> = {};
    try {
      const raw = await readFile(config.agentConfigPath, "utf-8");
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        existing = parsed as Record<string, unknown>;
      }
    } catch {
      // File doesn't exist or is invalid JSON — start fresh
    }

    // Merge in pairing fields, preserving all others (drive_letter, nas_unc, server_url, etc.)
    const merged: Record<string, unknown> = {
      ...existing,
      agent_id: result.agent_id,
      agent_key: result.agent_key,
      paired_at: new Date().toISOString(),
    };

    // Clear consumed pairing code (no longer needed after successful pairing)
    if (merged.pairing_code) {
      delete merged.pairing_code;
    }

    await writeFile(config.agentConfigPath, JSON.stringify(merged, null, 2), "utf-8");

    logger.info("Agent config merged successfully", {
      preservedKeys: Object.keys(existing).filter((k) => !["agent_id", "agent_key", "paired_at", "pairing_code"].includes(k)),
    });
  } catch (e) {
    logger.error("Failed to persist agent config — key will be lost on restart", {
      path: config.agentConfigPath,
      error: (e as Error).message,
    });
    // Fallback: also write to legacy location
    try {
      const legacyPath = path.join(path.dirname(process.execPath), "agent-key.cfg");
      await writeFile(legacyPath, result.agent_key, "utf-8");
    } catch { /* best effort */ }
  }

  // Apply to runtime
  (config as { agentKey: string }).agentKey = result.agent_key;
  agentId = result.agent_id;
  logger.info("Pairing complete — agent key saved", {
    agentId,
    configPath: config.agentConfigPath,
  });
}

// ── Path construction ───────────────────────────────────────────

/**
 * Convert a canonical relative_path (POSIX, no leading slash)
 * to a Windows UNC path using NAS_HOST and NAS_SHARE config.
 */
function toUncPath(relativePath: string): string {
  assertSafeRelativePath(relativePath);
  // Samba (catia) shows forbidden Windows characters as private-use code points.
  const windowsPath = toSmbClientRelativePath(relativePath).replace(/\//g, "\\");

  // If a local mount path is configured (e.g. Z:), use it
  const mountPath = (cloudNasMountPath || "").trim()
    .replace(/\\+$/, ""); // strip trailing backslash
  if (mountPath) {
    return `${mountPath}\\${windowsPath}`;
  }

  // Fall back to UNC path
  const host = cloudNasHost.replace(/^\\+/, "");
  const share = cloudNasShare.replace(/^\\+/, "").replace(/^\/+/, "");
  return `\\\\${host}\\${share}\\${windowsPath}`;
}

/**
 * Convert a style guide relative_path to a Windows path using the
 * sg_nas_mount_path config (falls back to the main NAS mount if unset).
 */
function toSgUncPath(relativePath: string): string {
  assertSafeRelativePath(relativePath);
  // Samba (catia) shows forbidden Windows characters as private-use code points.
  const windowsPath = toSmbClientRelativePath(relativePath).replace(/\//g, "\\");
  const mountPath = (cloudSgNasMountPath || cloudNasMountPath || "").trim()
    .replace(/\\+$/, "");
  if (mountPath) {
    return `${mountPath}\\${windowsPath}`;
  }
  const host = cloudNasHost.replace(/^\\+/, "");
  const share = cloudNasShare.replace(/^\\+/, "").replace(/^\/+/, "");
  return `\\\\${host}\\${share}\\${windowsPath}`;
}

// ── Preflight ───────────────────────────────────────────────────

async function runHealthCheck() {
  healthStatus = await runPreflight({
    mountPath: cloudNasMountPath,
    nasHost: cloudNasHost,
    nasShare: cloudNasShare,
    nasUsername: cloudNasUsername,
    nasPassword: cloudNasPassword,
  });
}

function startPreflightRecheck() {
  const loop = async () => {
    if (!healthStatus.healthy) {
      logger.info("Re-running preflight (currently unhealthy)...");
      // Attempt to re-map NAS before re-running preflight
      if (cloudNasHost) {
        const remapResult = await ensureNasMapped(cloudNasMountPath, {
          host: cloudNasHost,
          share: cloudNasShare,
          username: cloudNasUsername,
          password: cloudNasPassword,
        });
        if (!remapResult.ok) {
          logger.warn("NAS remap failed during health recovery", { error: remapResult.error });
        }
      }
      await runHealthCheck();
    }
    setTimeout(loop, PREFLIGHT_RECHECK_MS);
  };
  setTimeout(loop, PREFLIGHT_RECHECK_MS);
}

// ── Heartbeat ───────────────────────────────────────────────────

async function applyCloudConfig(response: api.WindowsHeartbeatResponse) {
  if (response.config?.windows_agent) {
    const wa = response.config.windows_agent;
    const oldMountPath = cloudNasMountPath;
    const oldHost = cloudNasHost;
    const oldShare = cloudNasShare;

    if (wa.nas_host) cloudNasHost = wa.nas_host;
    if (wa.nas_share) cloudNasShare = wa.nas_share;
    if (wa.nas_username) cloudNasUsername = wa.nas_username;
    if (wa.nas_password) cloudNasPassword = wa.nas_password;
    if (wa.nas_mount_path !== undefined) cloudNasMountPath = wa.nas_mount_path;
    if (wa.sg_nas_host !== undefined) cloudSgNasHost = wa.sg_nas_host;
    if (wa.sg_nas_share !== undefined) cloudSgNasShare = wa.sg_nas_share;
    if (wa.sg_nas_mount_path !== undefined) cloudSgNasMountPath = wa.sg_nas_mount_path;
    if (wa.sg_nas_username !== undefined) cloudSgNasUsername = wa.sg_nas_username;
    if (wa.sg_nas_password !== undefined) cloudSgNasPassword = wa.sg_nas_password;
    if (wa.render_concurrency && wa.render_concurrency > 0) {
      (config as { renderConcurrency: number }).renderConcurrency = wa.render_concurrency;
    }

    logger.debug("Cloud config received for windows_agent", {
      nas_host: wa.nas_host || "(empty)",
      nas_share: wa.nas_share || "(empty)",
      nas_mount_path: wa.nas_mount_path ?? "(not set)",
      nas_username: wa.nas_username ? "(set)" : "(empty)",
      nas_password: wa.nas_password ? "(set)" : "(empty)",
    });

    // If NAS config changed, re-run preflight
    if (cloudNasMountPath !== oldMountPath || cloudNasHost !== oldHost || cloudNasShare !== oldShare) {
      logger.info("NAS config changed via heartbeat — re-running preflight");
      await runHealthCheck();
    }
  } else {
    logger.debug("Heartbeat response did not contain windows_agent config block");
  }
  if (response.config?.do_spaces) {
    const sp = response.config.do_spaces;
    if (sp.bucket) cloudSpacesBucket = sp.bucket;
    if (sp.region) cloudSpacesRegion = sp.region;
    if (sp.endpoint) cloudSpacesEndpoint = sp.endpoint;
    if (sp.key) cloudSpacesKey = sp.key;
    if (sp.secret) cloudSpacesSecret = sp.secret;

    reinitializeS3Client({
      key: cloudSpacesKey,
      secret: cloudSpacesSecret,
      bucket: cloudSpacesBucket,
      region: cloudSpacesRegion,
      endpoint: cloudSpacesEndpoint,
    });
  }

  // Mark config as received when all required values are present
  const wasConfigReceived = configReceived;
  if (cloudNasHost && cloudSpacesKey && cloudSpacesSecret) {
    configReceived = true;
    if (!wasConfigReceived) {
      logger.info("All required cloud config received — agent will begin claiming jobs", {
        nasHost: cloudNasHost,
        nasShare: cloudNasShare,
        nasMountPath: cloudNasMountPath || "(UNC mode)",
      });
    }
  } else if (!configReceived) {
    logger.warn("Still waiting for cloud config", {
      nasHost: cloudNasHost || "(missing)",
      spacesKey: cloudSpacesKey ? "(set)" : "(missing)",
      spacesSecret: cloudSpacesSecret ? "(set)" : "(missing)",
    });
  }

  // Update AI config
  if (response.config?.ai) {
    const ai = response.config.ai;
    // Central-only keys: with key_status present, "" clears a stale key (logged by name).
    const keys = applyCentralAiKeys(
      {
        anthropic: cloudAnthropicApiKey, google: cloudGoogleAiApiKey, openai: cloudOpenAiApiKey,
        openrouter: cloudOpenRouterApiKey, meta: cloudMetaApiKey, scaledown: cloudScaleDownApiKey, straitly: cloudStraitlyApiKey,
      },
      ai as HeartbeatAiKeys,
      logger,
    );
    cloudAnthropicApiKey = keys.anthropic;
    cloudGoogleAiApiKey = keys.google;
    cloudOpenRouterApiKey = keys.openrouter;
    cloudOpenAiApiKey = keys.openai;
    cloudMetaApiKey = keys.meta;
    cloudScaleDownApiKey = keys.scaledown;
    cloudStraitlyApiKey = keys.straitly ?? "";
    cloudOpenAiRoute = ai.openai_route === "openrouter" ? "openrouter" : "direct";
    if (Array.isArray(ai.models) && ai.models.length > 0) cloudAiModels = ai.models as AiModelDef[];
    if (ai.ai_task_models && typeof ai.ai_task_models === "object") cloudAiTaskModels = ai.ai_task_models as Record<string, string>;
    if ("model_pool" in ai) cloudModelPool = (ai as { model_pool?: unknown }).model_pool ?? null;
    if (ai.pdf_extraction !== undefined) {
      cloudPdfExtractionConfig = (ai.pdf_extraction as { ai_vision_model_id: string } | null) ?? null;
    }
  }
}

// ── Heartbeat command dispatch table (#234) ─────────────────────
// Handlers live in commands/heartbeat-commands.ts; agent state stays here and
// is exposed through accessors so the table reads/writes the same variables.
const heartbeatCommandHandlers = createWindowsCommandHandlers({
  flags: {
    get isSamplingPdfText() { return isSamplingPdfText; },
    set isSamplingPdfText(v) { isSamplingPdfText = v; },
    get isBackfillingPdfText() { return isBackfillingPdfText; },
    set isBackfillingPdfText(v) { isBackfillingPdfText = v; },
    get isBackfillingSgPdfText() { return isBackfillingSgPdfText; },
    set isBackfillingSgPdfText(v) { isBackfillingSgPdfText = v; },
    get isRunningCompatAudit() { return isRunningCompatAudit; },
    set isRunningCompatAudit(v) { isRunningCompatAudit = v; },
    get isRunningCompatAuditPreview() { return isRunningCompatAuditPreview; },
    set isRunningCompatAuditPreview(v) { isRunningCompatAuditPreview = v; },
    get stopAcceptingJobs() { return stopAcceptingJobs; },
    set stopAcceptingJobs(v) { stopAcceptingJobs = v; },
    get activeJobs() { return activeJobs; },
  },
  logger,
  runPdfTextSample: (assets) => {
    const mountRoot = cloudNasMountPath.trim() || `\\\\${cloudNasHost}\\${cloudNasShare}`;
    return runPdfTextSample(assets, mountRoot, {
      models: cloudAiModels,
      pdf_extraction: cloudPdfExtractionConfig,
      googleApiKey: cloudGoogleAiApiKey,
      anthropicApiKey: cloudAnthropicApiKey,
      openRouterApiKey: cloudOpenRouterApiKey,
      openAiApiKey: cloudOpenAiApiKey,
      openAiRoute: cloudOpenAiRoute,
      metaApiKey: cloudMetaApiKey,
      scaleDownApiKey: cloudScaleDownApiKey, straitlyApiKey: cloudStraitlyApiKey,
      aiTaskModels: cloudAiTaskModels, modelPool: cloudModelPool,
    });
  },
  // The backfill can outlive a heartbeat, so read keys when vision uses them.
  runPdfBackfill: () => {
    const mountRoot = cloudNasMountPath.trim() || `\\\\${cloudNasHost}\\${cloudNasShare}`;
    return runPdfBackfill(mountRoot, {
      models: cloudAiModels,
      pdf_extraction: cloudPdfExtractionConfig,
      get googleApiKey() { return cloudGoogleAiApiKey; },
      get anthropicApiKey() { return cloudAnthropicApiKey; },
      get openRouterApiKey() { return cloudOpenRouterApiKey; },
      get openAiApiKey() { return cloudOpenAiApiKey; },
      openAiRoute: cloudOpenAiRoute,
      get metaApiKey() { return cloudMetaApiKey; },
      get scaleDownApiKey() { return cloudScaleDownApiKey; },
      get straitlyApiKey() { return cloudStraitlyApiKey; },
      aiTaskModels: cloudAiTaskModels, modelPool: cloudModelPool,
    });
  },
  runStyleGuidePdfBackfill: () => runStyleGuidePdfBackfill(agentId, toSgUncPath, {
    models: cloudAiModels,
    pdf_extraction: cloudPdfExtractionConfig,
    googleApiKey: cloudGoogleAiApiKey,
    anthropicApiKey: cloudAnthropicApiKey,
    openRouterApiKey: cloudOpenRouterApiKey,
    openAiApiKey: cloudOpenAiApiKey,
    openAiRoute: cloudOpenAiRoute,
    metaApiKey: cloudMetaApiKey,
    scaleDownApiKey: cloudScaleDownApiKey, straitlyApiKey: cloudStraitlyApiKey,
    aiTaskModels: cloudAiTaskModels, modelPool: cloudModelPool,
  }),
  triggerImmediateUpdate: (force) => (force ? triggerImmediateUpdate(agentId, true) : triggerImmediateUpdate(agentId)),
  forceRestart: () => process.exit(RESTART_EXIT_CODE),
  waitForIdleThenRestart: () => waitForIdleThenRestart(),
  setPairingCode: (code) => { (config as Record<string, unknown>).pairingCode = code; },
  doPairing: () => doPairing(),
  runCompatAudit: () => runCompatAudit(),
  runCompatAuditPreview: () => runCompatAuditPreview(),
  handleDirBrowse: (cmd) => handleDirBrowse(cmd, () => (cloudNasMountPath || "").trim() || `\\\\${cloudNasHost}\\${cloudNasShare}`),
});


function startHeartbeat() {
  const HEARTBEAT_MS = 30_000;
  const loop = async () => {
    let nextScheduled = false;
    const scheduleNext = () => {
      if (!nextScheduled) {
        nextScheduled = true;
        setTimeout(loop, api.suggestedHeartbeatDelayMs());
      }
    };
    try {
      const updateState = getUpdateState();
      const deferral = currentCommandDeferral();
      await heartbeatDelivery.deliver(deferral, () => api.heartbeat(agentId, lastError, healthStatus, {
        version: config.version,
        build_sha: config.buildSha,
        update_available: updateState.updateAvailable,
        latest_version: updateState.latestVersion,
        last_update_check: updateState.lastCheckAt,
        updating: updateState.updating,
        update_error: updateState.lastError,
      }, getLogTail(50), indraStatus, deferral), async (response) => {
      applyCloudConfig(response);
      consecutiveHeartbeatFailures = 0;
      // HTTP has completed; keep regular authenticated heartbeats/config flowing
      // while this delivery remains counted through any long command operation.
      scheduleNext();
      await dispatchCommands(response.commands, heartbeatCommandHandlers);
      });

      logger.debug("Heartbeat sent");
    } catch (e) {
      consecutiveHeartbeatFailures++;
      const authFailure = api.isAuthFailure();
      logger.error("Heartbeat failed", {
        error: (e as Error).message,
        consecutiveFailures: consecutiveHeartbeatFailures,
        authFailure,
      });
      // Restart after 10 consecutive failures — likely a stuck state.
      // Skip restart on auth failures: a bad key survives restart and the
      // restart loop itself hammers agent-api with 401s (issue #141).
      if (consecutiveHeartbeatFailures >= 10 && !authFailure) {
        logger.error("10 consecutive heartbeat failures — restarting agent to recover");
        process.exit(RESTART_EXIT_CODE);
      }
    }
    // Slow down after repeated auth failures instead of retrying every 30s.
    scheduleNext();
  };
  setTimeout(loop, api.suggestedHeartbeatDelayMs());
  logger.info("Heartbeat started (30s interval, backs off on auth failures)");
}

/**
 * Stop claiming new jobs, wait for in-flight jobs to finish (up to 60s), then restart.
 */
function waitForIdleThenRestart() {
  const MAX_WAIT_MS = 60_000;
  const CHECK_INTERVAL_MS = 5_000;
  const start = Date.now();

  const check = () => {
    if (activeJobs === 0) {
      logger.info("All jobs drained — restarting after force_stop_jobs");
      process.exit(RESTART_EXIT_CODE);
    }
    if (Date.now() - start >= MAX_WAIT_MS) {
      logger.warn("Timeout waiting for jobs to drain — forcing restart", { activeJobs });
      process.exit(RESTART_EXIT_CODE);
    }
    logger.info("Waiting for jobs to drain before restart", { activeJobs });
    setTimeout(check, CHECK_INTERVAL_MS);
  };
  check();
}

// ── Job processing ──────────────────────────────────────────────

/** A libvips/Ghostscript hang must fail the job instead of pinning an activeJobs slot forever. */
const RENDER_JOB_TIMEOUT_MS = 10 * 60 * 1000;
function withRenderTimeout<T>(p: Promise<T>, label: string): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p,
    new Promise<T>((_, reject) => {
      t = setTimeout(() => reject(new Error(`${label} timed out after ${RENDER_JOB_TIMEOUT_MS}ms`)), RENDER_JOB_TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(t));
}

async function processJob(job: api.RenderJob): Promise<void> {
  let uncPath: string;
  try {
    const expected = typeof job.file_size === "number" && job.modified_at
      ? { size: job.file_size, mtimeMs: Date.parse(job.modified_at) }
      : undefined;
    uncPath = resolveExistingSmbPath(toUncPath(job.relative_path), expected);
  } catch (e) {
    logger.warn("Rejected unsafe render path", { jobId: job.job_id, relativePath: job.relative_path });
    await api.completeRender(job.job_id, false, undefined, (e as Error).message.slice(0, 500));
    return;
  }
  logger.info("Processing render job", {
    jobId: job.job_id,
    assetId: job.asset_id,
    relativePath: job.relative_path,
    uncPath,
  });

  // Centralized path exclusion check (covers all junk files, excluded dirs, system artifacts)
  if (shouldSkipPath(job.relative_path, logger.warn)) {
    logger.info("Skipping excluded path", { relativePath: job.relative_path });
    await api.completeRender(job.job_id, false, undefined, "Skipped: excluded by path filter");
    return;
  }

  const filename = path.basename(job.relative_path);

  // Skip temp/autosave files (filename-level, not folder-level)
  if (filename.startsWith("~") || filename.startsWith("._")) {
    logger.info("Skipping junk file", { relativePath: job.relative_path });
    await api.completeRender(job.job_id, false, undefined, "Skipped: junk/temp file");
    return;
  }

  try {
    const fileType = (job.file_type === "psd") ? "psd" : (job.file_type === "pdf") ? "pdf" : "ai" as const;
    const cw = fileType === "ai" ? await getCompatWorker() : undefined;
    const result = await withRenderTimeout(renderFile(uncPath, fileType, cw), `render ${job.relative_path}`);
    const thumbnailUrl = await uploadThumbnail(job.asset_id, result.buffer);
    // A source with no larger rendition is finished. Failed uploads remain retryable.
    let hiresUrl = result.hiresBuffer ? undefined : thumbnailUrl;
    if (result.hiresBuffer) {
      try {
        hiresUrl = await uploadHires(job.asset_id, result.hiresBuffer);
      } catch (e) {
        logger.warn("Hi-res upload failed", { assetId: job.asset_id, error: (e as Error).message });
      }
    }

    // For PDFs, upload hi-res page images
    if ("hiresPage1Buffer" in result) {
      const pdfResult = result as PdfRenderResult;
      // The hi-res page 1 doubles as the AI tagging rendition (popdam3#1272).
      hiresUrl = await uploadPdfPage(job.asset_id, 1, pdfResult.hiresPage1Buffer);
      if (pdfResult.hiresPage2Buffer) {
        const page2Url = await uploadPdfPage(job.asset_id, 2, pdfResult.hiresPage2Buffer);
        // Update asset with page 2 URL via separate update call
        try {
          await api.updateAsset(job.asset_id, { pdf_page2_url: page2Url });
        } catch (e) {
          logger.warn("Failed to set pdf_page2_url", { assetId: job.asset_id, error: (e as Error).message });
        }
      }
    }

    await api.completeRender(job.job_id, true, thumbnailUrl, undefined, hiresUrl, {
      width: result.width, height: result.height,
    });
    jobsCompleted++;
    logger.info("Render job completed", { jobId: job.job_id, assetId: job.asset_id, thumbnailUrl });
  } catch (e) {
    const errorMsg = (e as Error).message;
    jobsFailed++;
    lastError = errorMsg;
    logger.error("Render job failed", { jobId: job.job_id, assetId: job.asset_id, error: errorMsg });
    try {
      await api.completeRender(job.job_id, false, undefined, errorMsg);
    } catch (reportErr) {
      logger.error("Failed to report render failure", { jobId: job.job_id, error: (reportErr as Error).message });
    }
  }
}

async function ensureSgNasMapped(): Promise<boolean> {
  if (!cloudSgNasShare && !cloudSgNasMountPath) return true; // no SG NAS configured, skip
  const result = await ensureNasMapped(cloudSgNasMountPath || undefined, {
    host: cloudSgNasHost || cloudNasHost,
    share: cloudSgNasShare || cloudNasShare,
    username: cloudSgNasUsername || cloudNasUsername,
    password: cloudSgNasPassword || cloudNasPassword,
  });
  if (!result.ok) {
    logger.warn("SG NAS map failed", { error: result.error });
  }
  return result.ok;
}

async function processSgJob(job: api.SgRenderJob): Promise<void> {
  let uncPath: string;
  try {
    uncPath = toSgUncPath(job.relative_path);
  } catch (e) {
    logger.warn("Rejected unsafe SG render path", { jobId: job.job_id, relativePath: job.relative_path });
    await api.completeSgRender(job.job_id, false, undefined, (e as Error).message.slice(0, 500));
    return;
  }
  logger.info("Processing SG render job", {
    jobId: job.job_id,
    fileId: job.style_guide_file_id,
    relativePath: job.relative_path,
    uncPath,
  });

  // Don't apply the shared shouldSkipPath filter here. The SG crawler is the
  // gatekeeper — if it ingested a file into style_guide_files, the render agent
  // should render it. The shared blocklist (e.g. "_old") is for PopDAM scanner
  // exclusions and should not override the crawler's decision.
  const filename = path.basename(job.relative_path);
  if (filename.startsWith("~") || filename.startsWith("._")) {
    logger.info("Skipping junk SG file", { relativePath: job.relative_path });
    await api.completeSgRender(job.job_id, false, undefined, "Skipped: junk/temp file");
    return;
  }

  try {
    const ext = (job.file_type || "").toLowerCase();
    const NATIVE_IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "tif", "tiff"]);
    const result = await withRenderTimeout(NATIVE_IMAGE_EXTS.has(ext)
      ? renderNativeImage(uncPath)
      : renderFile(uncPath, ext === "psd" ? "psd" : ext === "pdf" ? "pdf" : ext === "eps" ? "eps" : "ai"), `sg render ${job.relative_path}`);
    const thumbnailUrl = await uploadSgThumbnail(job.style_guide_file_id, result.buffer);
    await api.completeSgRender(job.job_id, true, thumbnailUrl);
    jobsCompleted++;
    logger.info("SG render job completed", { jobId: job.job_id, fileId: job.style_guide_file_id, thumbnailUrl });
  } catch (e) {
    const errorMsg = (e as Error).message;
    jobsFailed++;
    lastError = errorMsg;
    logger.error("SG render job failed", { jobId: job.job_id, fileId: job.style_guide_file_id, error: errorMsg });
    try {
      await api.completeSgRender(job.job_id, false, undefined, errorMsg);
    } catch (reportErr) {
      logger.error("Failed to report SG render failure", { jobId: job.job_id, error: (reportErr as Error).message });
    }
  }
}

// ── Concurrent polling loop ─────────────────────────────────────

function startPolling() {
  const maxConcurrency = config.renderConcurrency;

  // Backoff + remount-on-change for the main Z: share (see nas-mapper.ts).
  const cloudNasGuard = createNasMountGuard();
  const loop = async () => {
    if (!configReceived) {
      logger.debug("Skipping poll — waiting for cloud config (NAS host + Spaces credentials)");
    } else if (stopAcceptingJobs) {
      logger.debug("Skipping poll — job claiming halted (force_stop_jobs active)");
    } else if (
      isBackfillingPdfText || isBackfillingSgPdfText || isSamplingPdfText ||
      isRunningCompatAudit || isRunningCompatAuditPreview
    ) {
      logger.debug("Skipping render claims — an exclusive maintenance workload is active");
    } else {
      // Fill all available slots — try PopDAM jobs first, then SG jobs
      while (activeJobs < maxConcurrency) {
        if (maintenancePausesClaims(activeJobs, claimAccounting.inFlight + heartbeatDelivery.inFlight + auxiliaryWork, isBackfillingPdfText || isBackfillingSgPdfText || isSamplingPdfText || isRunningCompatAudit || isRunningCompatAuditPreview || getUpdateState().updating)) break;
        try {
          // Never claim a PopDAM job against a dead Z: mapping. ensureNasMapped is a
          // cheap access check while the share is reachable; when the SMB session has
          // dropped (for example after the NAS password was rotated) it remaps with the
          // credentials the latest heartbeat delivered from admin_config. If that still
          // fails, no PopDAM job is claimed (so none is consumed as a failure).
          const zGate = await nasReadyForClaim(cloudNasHost, () =>
            cloudNasGuard(cloudNasMountPath, {
              host: cloudNasHost,
              share: cloudNasShare,
              username: cloudNasUsername,
              password: cloudNasPassword,
            }));
          if (!zGate.ready) {
            // Skip only PopDAM claims; PopSG jobs use their own share and still run.
            // The gate retries the remap on every poll with the latest credentials.
            logger.warn("Main NAS unavailable — skipping PopDAM claims until remap succeeds", { error: zGate.error });
            healthStatus = { ...healthStatus, healthy: false, nasHealthy: false, lastPreflightError: zGate.error || null };
          } else if (!healthStatus.healthy) {
            healthStatus = { ...healthStatus, healthy: true, nasHealthy: true, lastPreflightError: null };
          }
          if (maintenancePausesClaims(activeJobs, claimAccounting.inFlight + heartbeatDelivery.inFlight + auxiliaryWork, isBackfillingPdfText || isBackfillingSgPdfText || isSamplingPdfText || isRunningCompatAudit || isRunningCompatAuditPreview || getUpdateState().updating)) break;
          const job = zGate.ready ? await claimAccounting.claim(() => api.claimRender(agentId), (claimed) => { if (claimed) activeJobs++; }) : null;
          if (job) {
            if (!job.relative_path) {
              logger.error("Claimed job missing relative_path", { jobId: job.job_id });
              try { await api.completeRender(job.job_id, false, undefined, "Asset missing relative_path"); } finally { activeJobs--; }
              continue;
            }
            processJob(job)
              .catch((e) => logger.error("Uncaught job error", { error: (e as Error).message }))
              .finally(() => {
                activeJobs--;
              });
            continue;
          }

          // No PopDAM job — try SG job (ensure SG NAS is mapped first)
          // Health is per share: the main-NAS gate above guards PopDAM claims, and
          // PopSG claims are guarded by their own share mapping here.
          const sgReady = await sgReadyForClaim(
            // toSgUncPath reads from the PopSG mount only when one is set; otherwise
            // it builds the path on the main mount/host, so readiness follows that.
            Boolean((cloudSgNasMountPath || "").trim()), zGate.ready, ensureSgNasMapped);
          if (maintenancePausesClaims(activeJobs, claimAccounting.inFlight + heartbeatDelivery.inFlight + auxiliaryWork, isBackfillingPdfText || isBackfillingSgPdfText || isSamplingPdfText || isRunningCompatAudit || isRunningCompatAuditPreview || getUpdateState().updating)) break;
          const sgJob = sgReady ? await claimAccounting.claim(() => api.claimSgRender(agentId), (claimed) => { if (claimed) activeJobs++; }) : null;
          if (sgJob) {
            if (!sgJob.relative_path) {
              logger.error("Claimed SG job missing relative_path", { jobId: sgJob.job_id });
              try { await api.completeSgRender(sgJob.job_id, false, undefined, "File missing relative_path"); } finally { activeJobs--; }
              continue;
            }
            processSgJob(sgJob)
              .catch((e) => logger.error("Uncaught SG job error", { error: (e as Error).message }))
              .finally(() => {
                activeJobs--;
              });
            continue;
          }

          // Nothing available
          if (activeJobs === 0) logger.debug("No render jobs available");
          break;
        } catch (e) {
          logger.error("Polling error", { error: (e as Error).message });
          break;
        }
      }
    }

    setTimeout(loop, config.pollIntervalMs);
  };

  setTimeout(loop, config.pollIntervalMs);

  logger.info("Polling started", {
    intervalMs: config.pollIntervalMs,
    maxConcurrency,
  });
}

// ── Main ────────────────────────────────────────────────────────

// Process-level safety nets: a fault in a background job (e.g. the PDF backfill loop) must
// NOT take down the whole agent — heartbeat, rendering, and updates have to keep running.
// An unhandled rejection here previously crash-looped the bridge agent (exit 1) on every
// backfill trigger.
process.on("unhandledRejection", (reason) => {
  logger.error("Unhandled promise rejection (kept alive)", {
    error: reason instanceof Error ? reason.message : String(reason),
  });
});
process.on("uncaughtException", (err) => {
  logger.error("Uncaught exception (kept alive)", { error: err.message, stack: err.stack });
});

async function main() {
  // Validate critical config before anything else
  if (!config.supabaseUrl) {
    throw new Error(
      "Missing required: POPDAM_SERVER_URL or SUPABASE_URL.\n" +
        "Set one of these in your .env file next to the agent executable.",
    );
  }

  logger.info("PopDAM Windows Render Agent starting", {
    nasHost: config.nasHost,
    nasShare: config.nasShare,
    nasMountPath: config.nasMountPath || null,
    renderConcurrency: config.renderConcurrency,
    pollIntervalMs: config.pollIntervalMs,
    paired: config.isPaired,
    rendering: "Sharp + Ghostscript (no Illustrator)",
    indraOcr: indraStatus.state,
    indraDetail: indraStatus.detail,
  });

  // Self-heal Indra OCR: OTA updates swap code only, so a box installed before
  // Indra existed would silently OCR with tesseract.js forever. Provisioning
  // always runs once per start (background, single-flight): a healthy engine
  // is verified (model load) and kept, a missing/broken one is (re)installed.
  // Report "installing" for the whole window — a startup check that looked
  // ready can still fall through to a full reprovision (broken engine), and
  // the panel must not keep saying ready while that runs.
  if (!indraProvisioning) {
    indraStatus = beginProvisioningStatus(indraStatus);
    indraProvisioning = provisionIndra((detail) => {
      indraStatus = { ...indraStatus, state: "installing", detail, checked_at: new Date().toISOString() };
    })
      .then((status) => {
        indraStatus = status;
        logger.info("Indra OCR startup check finished", { state: status.state, detail: status.detail });
        return status;
      })
      .catch((error) => {
        // provisionIndra() is written not to reject; this guard keeps a bug
        // there from taking the process down (Node treats it as fatal).
        const message = String((error as Error)?.message ?? error).slice(0, 300);
        indraStatus = {
          state: "error",
          python: null,
          models_dir: null,
          detail: message,
          checked_at: new Date().toISOString(),
        };
        logger.error("Indra OCR startup check crashed", { error: message });
        return indraStatus;
      });
  }

  // 1. Pair if no agent key — retry with exponential backoff
  if (!config.agentKey) {
    if (!config.pairingCode) {
      throw new Error(
        "No agent key and no pairing code. " +
          "Set POPDAM_SERVER_URL and POPDAM_PAIRING_CODE in your .env, " +
          "or restore %ProgramData%\\PopDAM\\agent-config.json with agent_key.",
      );
    }

    const MAX_PAIRING_RETRIES = 5;
    const BASE_DELAY_MS = 3_000; // 3s, 6s, 12s, 24s, 48s

    for (let attempt = 1; attempt <= MAX_PAIRING_RETRIES; attempt++) {
      try {
        logger.info(`Pairing attempt ${attempt}/${MAX_PAIRING_RETRIES}`);
        await doPairing();
        break; // success
      } catch (e) {
        const msg = (e as Error).message;
        const stack = (e as Error).stack;

        if (msg.includes("Invalid or expired")) {
          throw new Error(
            "Pairing code is invalid or expired. " +
              "Generate a new pairing code and update POPDAM_PAIRING_CODE.",
          );
        }

        logger.error(`Pairing attempt ${attempt} failed`, {
          error: msg,
          stack,
          attempt,
          maxRetries: MAX_PAIRING_RETRIES,
        });

        if (attempt === MAX_PAIRING_RETRIES) {
          throw new Error(
            `Pairing failed after ${MAX_PAIRING_RETRIES} attempts. ` +
              "Likely causes: server URL unreachable, pairing expired, or outbound HTTPS blocked.",
          );
        }

        const delay = BASE_DELAY_MS * Math.pow(2, attempt - 1);
        logger.info(`Retrying pairing in ${delay / 1000}s...`);
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }

  // 2. Register with cloud (if not already registered via pairing)
  if (!agentId) {
    if (config.savedAgentId) {
      agentId = config.savedAgentId;
      logger.info("Using saved agent ID", { agentId });
    } else {
      try {
        agentId = await api.register(config.agentName);
        logger.info("Registered with cloud API", { agentId });
      } catch (e) {
        throw new Error(`Failed to register with cloud API: ${(e as Error).message}`);
      }
    }
  }

  // 3. First heartbeat — fetch cloud config before processing
  try {
    const initialResponse = await api.heartbeat(agentId, undefined, healthStatus, undefined, undefined, indraStatus);
    applyCloudConfig(initialResponse);
    logger.info("Initial cloud config applied", {
      nasHost: cloudNasHost,
      nasShare: cloudNasShare,
      spacesBucket: cloudSpacesBucket,
    });
  } catch (e) {
    logger.warn("Initial heartbeat failed — will retry on timer", { error: (e as Error).message });
  }

  // Start heartbeat early
  startHeartbeat();

  // Factory approval forms (FAMA / LMS) uploaded in DesignFlow: read every 2 minutes.
  setInterval(() => { void runFactoryApprovalOcr(); }, 120_000);
  void runFactoryApprovalOcr();

  if (!cloudNasHost) {
    logger.warn(
      "NAS_HOST not configured. Set it in PopDAM Settings → Windows Agent. " +
        "Render jobs will be skipped until configured.",
    );
  }

  // 4. Post-restart health check (handles rollback if update failed)
  await postRestartHealthCheck(agentId);

  // 5. Run preflight health checks
  await runHealthCheck();

  // 6. Start polling for render jobs (guarded by health check)
  startPolling();

  // 7. Start periodic preflight re-check for unhealthy agents
  startPreflightRecheck();

  // 8. Initialize self-updater
  initUpdater({
    getActiveJobs: () => activeJobs + claimAccounting.inFlight + auxiliaryWork,
    agentId,
  });

  // 9. Start TIFF job polling
  startTiffPolling();

  // 10. Check for TIFF scan requests periodically
  startTiffScanChecker();

  // 11. Start date re-inspection polling for already-processed TIFFs
  startTiffReinspectPolling();

  // 12. Start temp janitor (cleanup stale render artifacts)
  startJanitor();

  // 13. Start hygiene scan checker (AI raster inspection)
  startHygieneScanChecker();

  logger.info("Windows Render Agent ready", {
    healthy: healthStatus.healthy,
    concurrency: config.renderConcurrency,
    version: config.version,
  });
}

// ── TIFF Scan Request Checker ───────────────────────────────────

let tiffScanRunning = false;

function startTiffScanChecker() {
  const TIFF_SCAN_CHECK_MS = 30_000;

  const loop = async () => {
    if (!canStartAuxiliaryClaim(tiffScanRunning)) {
      setTimeout(loop, TIFF_SCAN_CHECK_MS);
      return;
    }

    auxiliaryWork++; // Before claim HTTP; held through all returned work/completion.
    try {
      const resp = await api.callApi("claim-tiff-scan", {});
      const reqValue = (resp?.request as Record<string, unknown> | null) ?? null;
      if (!reqValue) {
        setTimeout(loop, TIFF_SCAN_CHECK_MS);
        return;
      }

      tiffScanRunning = true;
      const sessionId = reqValue.request_id || crypto.randomUUID();
      logger.info("Starting TIFF filesystem scan", { sessionId });

      // Ensure NAS is mapped/authenticated before scanning
      const nasMapResult = await ensureNasMapped(cloudNasMountPath, {
        host: cloudNasHost,
        share: cloudNasShare,
        username: cloudNasUsername,
        password: cloudNasPassword,
      });

      if (!nasMapResult.ok) {
        logger.error("TIFF scan aborted — NAS not accessible", {
          error: nasMapResult.error,
          mountPath: cloudNasMountPath || "(UNC mode)",
          nasHost: cloudNasHost,
          nasShare: cloudNasShare,
        });
        await api.callApi("report-tiff-scan", {
          files: [],
          session_id: sessionId,
          done: true,
          error: nasMapResult.error,
        });
        tiffScanRunning = false;
        setTimeout(loop, TIFF_SCAN_CHECK_MS);
        return;
      }

      const mountPath = (cloudNasMountPath || "").trim().replace(/\\+$/, "");
      const scanRoot = mountPath || `\\\\${cloudNasHost}\\${cloudNasShare}`;

      logger.info("TIFF scan root resolved", { scanRoot, sessionId });

      await api.callApi("report-tiff-scan", {
        files: [],
        session_id: sessionId,
        done: false,
        status: "claimed",
      });

      const batch: TiffScanResult[] = [];
      const BATCH_SIZE = 100;
      let totalFound = 0;
      let dirsScanned = 0;
      let currentDir = "";
      const scanStarted = Date.now();

      for await (
        const file of scanTiffFiles(scanRoot, scanRoot, {
          onProgress: (dir?: string) => {
            dirsScanned++;
            if (dir) currentDir = dir;
          },
        })
      ) {
        batch.push(file);
        totalFound++;

        if (batch.length >= BATCH_SIZE) {
          await api.callApi("report-tiff-scan", {
            files: batch,
            session_id: sessionId,
            done: false,
            progress: {
              dirs_scanned: dirsScanned,
              files_found: totalFound,
              current_dir: currentDir,
              elapsed_ms: Date.now() - scanStarted,
            },
          });
          batch.length = 0;
        }
      }

      await api.callApi("report-tiff-scan", {
        files: batch,
        session_id: sessionId,
        done: true,
        progress: {
          dirs_scanned: dirsScanned,
          files_found: totalFound,
          elapsed_ms: Date.now() - scanStarted,
        },
      });

      logger.info("TIFF scan complete", { totalFound, dirsScanned, sessionId });
    } catch (e) {
      logger.error("TIFF scan failed", { error: (e as Error).message });
    } finally {
      auxiliaryWork--;
      tiffScanRunning = false;
    }

    setTimeout(loop, TIFF_SCAN_CHECK_MS);
  };

  setTimeout(loop, TIFF_SCAN_CHECK_MS);
}

// ── TIFF Job Polling ────────────────────────────────────────────

function startTiffPolling() {
  const TIFF_POLL_MS = 5_000;

  const loop = async () => {
    if (!canStartAuxiliaryClaim(tiffScanRunning)) {
      setTimeout(loop, TIFF_POLL_MS);
      return;
    }

    auxiliaryWork++; // Before claim HTTP; held through all returned work/completion.
    try {
      const resp = await api.callApi("claim-tiff-job", {
        agent_id: agentId,
        batch_size: 1,
      });

      const jobs = resp?.jobs as Array<Record<string, unknown>>;
      if (jobs && jobs.length > 0) {
        for (const job of jobs) {
          const jobId = job.id as string;
          const relativePath = job.relative_path as string;
          const mode = job.mode as "test" | "process";
          const fileModifiedAt = new Date(job.file_modified_at as string);
          const fileCreatedAt = job.file_created_at ? new Date(job.file_created_at as string) : null;

          logger.info("Processing TIFF job", { jobId, relativePath, mode });

          // Centralized path exclusion check
          if (shouldSkipPath(relativePath, logger.warn)) {
            logger.info("Skipping excluded TIFF path", { jobId, relativePath });
            await api.callApi("complete-tiff-job", {
              job_id: jobId,
              success: false,
              error: "Skipped: excluded by path filter",
            });
            continue;
          }

          let filePath: string;
          try {
            filePath = toUncPath(relativePath);
          } catch (e) {
            logger.warn("Rejected unsafe TIFF path", { jobId, relativePath });
            await api.callApi("complete-tiff-job", {
              job_id: jobId,
              success: false,
              error: (e as Error).message.slice(0, 500),
            });
            continue;
          }

          try {
            const result = await compressTiff(filePath, mode, fileModifiedAt, fileCreatedAt, jobId);

            await api.callApi("complete-tiff-job", {
              job_id: jobId,
              success: result.success,
              error: result.error,
              error_code: result.error_code,
              new_file_size: result.new_file_size,
              new_filename: result.new_filename,
              new_file_modified_at: result.new_file_modified_at,
              new_file_created_at: result.new_file_created_at,
              original_backed_up: result.original_backed_up,
              original_deleted: result.original_deleted,
              timestamp_restore_status: result.timestamp_restore_status,
              creation_time_restored: result.creation_time_restored,
              mtime_restored: result.mtime_restored,
              verification_details: result.verification_details,
            });

            if (result.success) {
              logger.info("TIFF job completed", {
                jobId,
                mode,
                newSize: result.new_file_size,
                timestamp_restore_status: result.timestamp_restore_status,
                mtime_restored: result.mtime_restored,
                creation_time_restored: result.creation_time_restored,
              });
            } else {
              logger.warn("TIFF job failed", {
                jobId,
                error: result.error,
                error_code: result.error_code,
                timestamp_restore_status: result.timestamp_restore_status,
              });
            }
          } catch (e) {
            logger.error("TIFF job error", { jobId, error: (e as Error).message });
            await api.callApi("complete-tiff-job", {
              job_id: jobId,
              success: false,
              error: (e as Error).message,
            }).catch(() => {});
          }
        }
      }
    } catch (e) {
      if (!(e as Error).message?.includes("Unknown action")) {
        logger.debug("TIFF poll error", { error: (e as Error).message });
      }
    } finally { auxiliaryWork--; }

    setTimeout(loop, TIFF_POLL_MS);
  };

  setTimeout(loop, TIFF_POLL_MS);
  logger.info("TIFF job polling started (5s interval)");
}

function startTiffReinspectPolling() {
  const REINSPECT_POLL_MS = 7_000;

  const loop = async () => {
    if (!canStartAuxiliaryClaim(tiffScanRunning)) {
      setTimeout(loop, REINSPECT_POLL_MS);
      return;
    }

    auxiliaryWork++; // Before claim HTTP; held through all returned work/completion.
    try {
      const resp = await api.callApi("claim-tiff-reinspect", {
        agent_id: agentId,
        batch_size: 50,
      });

      const jobs = (resp?.jobs as Array<Record<string, unknown>> | undefined) ?? [];
      if (jobs.length === 0) {
        setTimeout(loop, REINSPECT_POLL_MS);
        return;
      }

      // Ensure NAS is mapped/authenticated before reading timestamps
      const nasMapResult = await ensureNasMapped(cloudNasMountPath, {
        host: cloudNasHost,
        share: cloudNasShare,
        username: cloudNasUsername,
        password: cloudNasPassword,
      });

      if (!nasMapResult.ok) {
        const msg = `Re-inspection aborted — NAS not accessible: ${nasMapResult.error}`;
        logger.error(msg);
        for (const job of jobs) {
          await api.callApi("complete-tiff-reinspect", {
            job_id: job.id,
            success: false,
            error: msg,
          }).catch(() => {});
        }
        setTimeout(loop, REINSPECT_POLL_MS);
        return;
      }

      for (const job of jobs) {
        const jobId = job.id as string;
        const relativePath = job.relative_path as string;

        if (shouldSkipPath(relativePath, logger.warn)) {
          await api.callApi("complete-tiff-reinspect", {
            job_id: jobId,
            success: false,
            error: "Skipped: excluded by path filter",
          }).catch(() => {});
          continue;
        }

        let filePath: string;
        try {
          filePath = toUncPath(relativePath);
        } catch (e) {
          logger.warn("Rejected unsafe TIFF reinspect path", { jobId, relativePath });
          await api.callApi("complete-tiff-reinspect", {
            job_id: jobId,
            success: false,
            error: (e as Error).message.slice(0, 500),
          }).catch(() => {});
          continue;
        }
        try {
          const ts = await captureTimestamps(filePath, jobId);
          await api.callApi("complete-tiff-reinspect", {
            job_id: jobId,
            success: true,
            new_file_modified_at: ts.mtime.toISOString(),
            new_file_created_at: ts.creationTime?.toISOString() ?? null,
          });
        } catch (e) {
          await api.callApi("complete-tiff-reinspect", {
            job_id: jobId,
            success: false,
            error: (e as Error).message,
          }).catch(() => {});
        }
      }
    } catch (e) {
      if (!(e as Error).message?.includes("Unknown action")) {
        logger.debug("TIFF re-inspection poll error", { error: (e as Error).message });
      }
    } finally { auxiliaryWork--; }

    setTimeout(loop, REINSPECT_POLL_MS);
  };

  setTimeout(loop, REINSPECT_POLL_MS);
  logger.info("TIFF date re-inspection polling started (7s interval)");
}

// ── Hygiene Scan Checker (AI Raster Inspection) ─────────────────

let hygieneScanRunning = false;

function startHygieneScanChecker() {
  const CHECK_MS = 30_000;

  const loop = async () => {
    if (!canStartAuxiliaryClaim(hygieneScanRunning)) {
      setTimeout(loop, CHECK_MS);
      return;
    }

    auxiliaryWork++; // Before claim HTTP; held through all returned work/completion.
    try {
      const resp = await api.callApi("claim-hygiene-scan", {});
      const reqValue = (resp?.request as Record<string, unknown> | null) ?? null;
      if (!reqValue) {
        setTimeout(loop, CHECK_MS);
        return;
      }

      hygieneScanRunning = true;
      const sessionId = (reqValue.request_id as string) || crypto.randomUUID();
      const checkTypes = (reqValue.check_types as string[]) || ["ai_embedded_raster"];
      logger.info("Starting hygiene scan", { sessionId, checkTypes });

      const nasMapResult = await ensureNasMapped(cloudNasMountPath, {
        host: cloudNasHost,
        share: cloudNasShare,
        username: cloudNasUsername,
        password: cloudNasPassword,
      });

      if (!nasMapResult.ok) {
        logger.error("Hygiene scan aborted — NAS not accessible", { error: nasMapResult.error });
        await api.callApi("report-hygiene-findings", {
          findings: [],
          session_id: sessionId,
          done: true,
          error: nasMapResult.error,
        });
        hygieneScanRunning = false;
        setTimeout(loop, CHECK_MS);
        return;
      }

      const mountPath = (cloudNasMountPath || "").trim().replace(/\\+$/, "");
      const scanRoot = mountPath || `\\\\${cloudNasHost}\\${cloudNasShare}`;

      // Walk filesystem looking for .ai files
      const { readdir, stat: fsStat } = await import("node:fs/promises");
      const findings: Array<Record<string, unknown>> = [];
      const BATCH_SIZE = 50;
      let totalChecked = 0;
      let totalDirs = 0;
      let totalSkipped = 0;
      let totalErrors = 0;
      let currentFile = "";
      let cancelled = false;
      const scanStarted = Date.now();

      function makeProgress() {
        return {
          files_checked: totalChecked,
          dirs_scanned: totalDirs,
          findings_count: findings.length,
          current_file: currentFile,
          elapsed_ms: Date.now() - scanStarted,
          errors: totalErrors,
          skipped: totalSkipped,
        };
      }

      async function walkDir(dir: string) {
        if (cancelled) return;
        let entries;
        try {
          entries = await readdir(dir, { withFileTypes: true });
        } catch (e) {
          totalSkipped++;
          logger.debug("Hygiene scan: dir unreadable", { dir, error: (e as Error).message });
          return;
        }
        totalDirs++;

        for (const entry of entries) {
          if (cancelled) return;
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (shouldSkipFolder(entry.name)) continue;
            await walkDir(fullPath);
          } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".ai")) {
            const relativePath = fullPath.slice(scanRoot.length).replace(/\\/g, "/").replace(/^\//, "");
            if (shouldSkipPath(relativePath, () => {})) continue;

            totalChecked++;
            currentFile = relativePath;
            try {
              const result = await inspectAiFile(fullPath);
              if (result.exceedsThreshold) {
                findings.push({
                  relative_path: relativePath,
                  filename: entry.name,
                  check_type: "ai_embedded_raster",
                  severity: result.totalEmbeddedBytes > 20 * 1024 * 1024 ? "critical" : "warning",
                  details: {
                    embedded_count: result.embeddedCount,
                    total_embedded_bytes: result.totalEmbeddedBytes,
                    largest_raster_bytes: result.largestRasterBytes,
                    inspection_method: result.inspectionMethod,
                    raster_items: result.rasterItems.slice(0, 10),
                  },
                });

                if (findings.length >= BATCH_SIZE) {
                  const resp = await api.callApi("report-hygiene-findings", {
                    findings,
                    session_id: sessionId,
                    done: false,
                    progress: makeProgress(),
                  });
                  if (resp?.cancelled) {
                    cancelled = true;
                    return;
                  }
                  findings.length = 0;
                }
              }

              // Report progress every 5 files (more frequent updates)
              if (totalChecked % 5 === 0) {
                const resp = await api.callApi("report-hygiene-findings", {
                  findings: [],
                  session_id: sessionId,
                  done: false,
                  progress: makeProgress(),
                });
                if (resp?.cancelled) {
                  cancelled = true;
                  return;
                }
              }
            } catch (e) {
              totalErrors++;
              logger.debug("AI inspection error", { file: relativePath, error: (e as Error).message });
            }
          }
        }
      }

      await walkDir(scanRoot);

      await api.callApi("report-hygiene-findings", {
        findings,
        session_id: sessionId,
        done: true,
        progress: makeProgress(),
        ...(cancelled ? { error: "Scan cancelled by user" } : {}),
      });

      logger.info(cancelled ? "Hygiene scan cancelled by user" : "Hygiene scan complete", {
        totalChecked,
        totalErrors,
        findingsReported: findings.length,
        sessionId,
      });
    } catch (e) {
      logger.error("Hygiene scan failed", { error: (e as Error).message });
    } finally {
      auxiliaryWork--;
      hygieneScanRunning = false;
    }

    setTimeout(loop, CHECK_MS);
  };

  setTimeout(loop, CHECK_MS);
  logger.info("Hygiene scan checker started (30s interval)");
}

// ── Global error handlers ────────────────────────────────────────

process.on("uncaughtException", (err) => {
  logger.error("Uncaught exception — restarting agent to recover", {
    error: err.message,
    stack: err.stack,
  });
  // Exit with restart code so launcher.bat restarts us immediately
  process.exit(RESTART_EXIT_CODE);
});

process.on("unhandledRejection", (reason) => {
  const msg = reason instanceof Error ? reason.message : String(reason);
  const stack = reason instanceof Error ? reason.stack : undefined;
  logger.error("Unhandled promise rejection (process will continue)", {
    error: msg,
    stack,
  });
});

// ── Startup with resilient retry (no launcher crash-loop) ──────

const MAIN_RETRY_BASE_MS = 10_000; // backoff base
const MAIN_RETRY_MAX_MS = 300_000; // cap at 5 minutes

// ── Multi-tenant entry: if TENANTS env is set and we are NOT a child, run supervisor ──
import { parseTenants, runSupervisor } from "./tenant-supervisor";

(async () => {
  if (!process.env.POPDAM_TENANT_CHILD) {
    let tenants;
    try {
      tenants = parseTenants();
    } catch (e) {
      logger.error("Invalid TENANTS configuration — exiting", { error: (e as Error).message });
      process.exit(1);
    }
    if (tenants && tenants.length > 0) {
      runSupervisor(tenants);
      return; // supervisor manages children
    }
  } else {
    logger.info("Running as tenant child", {
      tenant: process.env.POPDAM_TENANT_NAME,
      configFile: process.env.POPDAM_DATA_FILE,
    });
  }

  // Single-tenant fallback (legacy behavior) with resilient retry
  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      await main();
      return;
    } catch (e) {
      const msg = (e as Error).message;
      logger.error(`main() failed (attempt ${attempt})`, {
        error: msg,
        stack: (e as Error).stack,
      });

      const likelyConfigIssue = msg.includes("No agent key and no pairing code") ||
        msg.includes("invalid or expired") ||
        msg.includes("Missing required: POPDAM_SERVER_URL or SUPABASE_URL");

      const delay = likelyConfigIssue ? 60_000 : Math.min(MAIN_RETRY_MAX_MS, MAIN_RETRY_BASE_MS * Math.pow(2, Math.min(attempt - 1, 8)));

      logger.warn("Startup blocked; agent will retry automatically (process stays alive)", {
        retryInSeconds: Math.round(delay / 1000),
        likelyConfigIssue,
      });

      await new Promise((r) => setTimeout(r, delay));
    }
  }
})();
