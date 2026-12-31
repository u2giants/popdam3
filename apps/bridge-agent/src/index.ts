/**
 * PopDAM Bridge Agent — Main Entry Point
 *
 * Lifecycle:
 *   1. Validate config (fail-fast on missing env vars)
 *   2. Register with cloud API (get agent_id)
 *   3. Start heartbeat timer (every 30s — fallback command channel)
 *   4. Start Realtime watcher (instant SCAN_REQUEST delivery via Supabase Realtime)
 *   5. When scan requested: validate roots → scan → hash → thumbnail → upload → ingest
 *   6. Report progress throughout
 *
 * Per PROJECT_BIBLE: outbound HTTPS only, no inbound networking.
 */

import { setNasFileActivity } from "./handlers/saved-by-nas.js";
import { renderQueueReason, requestRender } from "./render-queue-request.js";
import { createErrorCollector } from "./scan-error-detail.js";
import { retireConfirmedStaleRecords } from "./stale-record-retirement.js";
import { isSkippedByScanCutoff, pickOldSheets, runCheckChangedPreflight, reusableThumbnailId } from "./check-changed-preflight.js";
import { reconcileMissingFiles } from "./missing-file-reconciliation.js";
import { recheckStatePath, runWithDailyRecheck } from "./missing-recheck-state.js";
import { config } from "./config.js";
import { getLogTail, logger } from "./common/logger.js";
import { applyCentralAiKeys, type HeartbeatAiKeys } from "./common/central-ai-keys.js";
import * as api from "./api-client.js";
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { createLivenessWatchdog, startEventLoopBackstop, setActivity, getActivity, withTimeout } from "./liveness-watchdog.js";
import { exec } from "node:child_process";
import { stat, readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { setIngestionRules, validateScanRoots, scanFiles, type FileCandidate, type ScanCallbacks } from "./scanner.js";
import { contentHashForIngest } from "./content-sha256.js";
import { computeQuickHash } from "./hasher.js";
import { generateThumbnail, isAiWithoutPdfCompat, isBlankThumbnail, type PdfThumbnailResult } from "./thumbnailer.js";
import { uploadThumbnail, uploadHires, uploadPdfPage, reinitializeS3Client } from "./uploader.js";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { dirname, join, basename } from "node:path";
import { startRealtimeWatcher } from "./realtime-watcher.js";
import { crawlStyleGuides } from "./style-guide-crawler.js";
import { runPdfTextSample, type PdfSampleAsset, type AiModelDef } from "./pdf-text-sampler.js";
import { runPdfBackfill } from "./pdf-backfill.js";
import { runAiSentinelScan } from "./ai-sentinel-scanner.js";
import { verifyPendingCheckins } from "./checkin-verifier.js";
import { SkuSerialQueue, skuFromRelativePath } from "./sku-serial-queue.js";
import { askUpdater } from "./updater-client.js";
import { dispatchCommands } from "./commands/dispatch.js";
import { createCoalescedReporter } from "./coalesced-progress.js";
import { createBridgeCommandHandlers } from "./commands/heartbeat-commands.js";
import { runCompatAudit, runCompatAuditPreview } from "./handlers/compat-audit.js";
import { processSiblingScanRequests } from "./handlers/sibling-scan.js";
import { handlePathTest, handleDirBrowse } from "./handlers/path-tools.js";
import { handleSnapshotRestore, handleSnapshotVersions } from "./handlers/snapshot-commands.js";
import { createTiffWorker, startTiffJobs } from "./tiff-jobs.js";
import { openOverNetwork } from "./sync-notice.js";

// ── State ───────────────────────────────────────────────────────

let agentId: string = "";
let isScanning = false;
// Loaded from scanner_ai_ignores at the start of each scan. .ai files whose
// relative_path is in this set are skipped immediately, before hashing or thumbnailing.
let aiIgnoreSet: Set<string> = new Set();
let abortRequested = false;
let lastError: string | undefined;
// Per-file error strings for the final scan report (#1195).
const fileErrors = createErrorCollector();
const MAX_SKIPPED_DIRS = 500;
let skippedDirs: string[] = [];
let isCrawlingStyleGuides = false;
let isSamplingPdfText = false;
let isPdfBackfilling = false;
let isAuditingCompatThumbnails = false;
let isPreviewingCompatThumbnails = false;
let isAiSentinelScanning = false;
let isBlankThumbCleanupRunning = false;
let isTiffJobRunning = false;
let isStopping = false;
let scanContentIdentitySeen: Set<string> = new Set();
let styleGroupQueue = new SkuSerialQueue();

function bytesToMb(bytes: number): number {
  return Math.round((bytes / 1024 / 1024) * 10) / 10;
}

function kbToMb(kb: number): number {
  return Math.round((kb / 1024) * 10) / 10;
}

function logScanMemory(stage: string, meta: Record<string, unknown> = {}) {
  const usage = process.memoryUsage();
  const resource = process.resourceUsage();
  logger.info("Scan memory checkpoint", {
    stage,
    rss_mb: bytesToMb(usage.rss),
    heap_used_mb: bytesToMb(usage.heapUsed),
    external_mb: bytesToMb(usage.external),
    max_rss_mb: kbToMb(resource.maxRSS),
    ...meta,
  });
}

// ── Version info ──
// Build identity (git sha + image tag) is read from an IMMUTABLE file baked into the
// image at build time — deliberately NOT from env vars. Earlier self-update code
// cloned the previous container's env, which could override the new image's baked
// POPDAM_BUILD_SHA/POPDAM_IMAGE_TAG and freeze the reported build identity
// (see docs/KNOWN_QUIRKS.md #26). A file in the image layer cannot be overridden by
// env-cloning, so the agent always reports the sha of the image it is actually
// running, and the sha-based drift detector stays trustworthy. Env vars are kept
// only as a fallback for pre-1.16.4 images / local dev.
function readBuildInfo(): { build_sha: string; image_tag: string } {
  for (const loc of [new URL("../build-info.json", import.meta.url), "./build-info.json"]) {
    try {
      const info = JSON.parse(readFileSync(loc, "utf-8"));
      if (info && (info.build_sha || info.image_tag)) {
        return {
          build_sha: info.build_sha || process.env.POPDAM_BUILD_SHA || "unknown",
          image_tag: info.image_tag || process.env.POPDAM_IMAGE_TAG || "unknown",
        };
      }
    } catch { /* try next location, then fall back to env */ }
  }
  return {
    build_sha: process.env.POPDAM_BUILD_SHA || "unknown",
    image_tag: process.env.POPDAM_IMAGE_TAG || "unknown",
  };
}
const { build_sha: buildSha, image_tag: imageTag } = readBuildInfo();
let packageVersion = "unknown";
try {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf-8"));
  packageVersion = pkg.version || "unknown";
} catch { /* running from dist — try relative */ 
  try {
    const pkg = JSON.parse(readFileSync("./package.json", "utf-8"));
    packageVersion = pkg.version || "unknown";
  } catch { /* leave as unknown */ }
}

const counters: api.Counters = {
  files_checked: 0,
  candidates_found: 0,
  ingested_new: 0,
  moved_detected: 0,
  updated_existing: 0,
  errors: 0,
  roots_invalid: 0,
  roots_unreadable: 0,
  dirs_skipped_permission: 0,
  dirs_skipped_excluded: 0,
  files_stat_failed: 0,
  files_total_encountered: 0,
  rejected_wrong_type: 0,
  rejected_junk_file: 0,
  noop_unchanged: 0,
  rejected_subfolder: 0,
  skipped_before_min_date: 0,
  rejected_ai_has_pdf_sibling: 0,
  unresolved_licensor: 0,
  unresolved_property: 0,
  retired_missing: 0,
  flagged_missing: 0,
};

function resetCounters() {
  counters.files_checked = 0;
  counters.candidates_found = 0;
  counters.ingested_new = 0;
  counters.moved_detected = 0;
  counters.updated_existing = 0;
  counters.errors = 0;
  counters.roots_invalid = 0;
  counters.roots_unreadable = 0;
  counters.dirs_skipped_permission = 0;
  counters.dirs_skipped_excluded = 0;
  counters.files_stat_failed = 0;
  counters.files_total_encountered = 0;
  counters.rejected_wrong_type = 0;
  counters.rejected_junk_file = 0;
  counters.noop_unchanged = 0;
  counters.rejected_subfolder = 0;
  counters.skipped_before_min_date = 0;
  counters.rejected_ai_has_pdf_sibling = 0;
  counters.unresolved_licensor = 0;
  counters.unresolved_property = 0;
  counters.retired_missing = 0;
  counters.flagged_missing = 0;
}

// ── Cloud Config State (overridden by heartbeat config sync) ────────

let cloudScanRoots: string[] | null = null; // null = use env fallback
let cloudMountRoot: string | null = null;
let cloudNasHostPath: string | null = null; // NAS host-side path (e.g. /volume1/mac), used for Docker-based marker writes
let cloudBatchSize: number | null = null;
let cloudConcurrency: number | null = null;
let cloudScanMinDate: string | null = null;
/** Sheets older than cloudScanMinDate that this scan may still ingest (#2022). */
let oldSheetsThisScan: Set<string> = new Set();
let cloudStyleGuideRoots: string[] = [];
let cloudAnthropicApiKey = "";
let cloudGoogleAiApiKey = "";
let cloudOpenRouterApiKey = "";
let cloudOpenAiApiKey = "";
let cloudOpenAiRoute: "direct" | "openrouter" = "direct";
let cloudScaleDownApiKey = "";
let cloudStraitlyApiKey = "";
let cloudAiTaskModels: Record<string, string> = {};
let cloudModelPool: unknown = null;
let cloudAiModels: AiModelDef[] = [];
let cloudPdfExtractionConfig: { ai_vision_model_id: string } | null = null;


// Auto-scan state
let autoScanEnabled = false;
let autoScanIntervalHours = 6;
let lastScanCompletedAt: number = Date.now(); // init to now so auto-scan waits one full interval after startup

// Windows render mode: "fallback_only" (default) or "primary"
let windowsRenderMode: "fallback_only" | "primary" = "fallback_only";

// Windows render policy (new — overrides windowsRenderMode when present)
import type { WindowsRenderPolicy } from "./api-client.js";
let windowsRenderPolicy: WindowsRenderPolicy | null = null;

// Windows agent health context (updated each heartbeat)
let windowsAgentHealthy = false;
let pendingRenderJobs = 0;

function getEffectiveScanRoots(): string[] {
  return (cloudScanRoots && cloudScanRoots.length > 0) ? cloudScanRoots : config.scanRoots;
}

function getEffectiveBatchSize(): number {
  // Cloud config (admin panel) wins → .env fallback → hard default
  if (cloudBatchSize && cloudBatchSize > 0) return cloudBatchSize;
  if (config.ingestBatchSize > 0) return config.ingestBatchSize;
  return 100;
}

function getEffectiveConcurrency(): number {
  // Cloud config (admin panel) wins → .env fallback → hard default
  if (cloudConcurrency && cloudConcurrency > 0) return cloudConcurrency;
  if (config.thumbConcurrency > 0) return config.thumbConcurrency;
  return 2;
}

// ── Heartbeat (runs on its own timer, never blocked by scanning) ──

async function sendHeartbeat() {
  const effectiveRoots = getEffectiveScanRoots();
  const effectiveMountRoot = cloudMountRoot || config.nasContainerMountRoot;
  const diagnostics: Record<string, unknown> = {
    mount_root_path: effectiveMountRoot,
    scan_roots: effectiveRoots,
  };

  // Every fs probe is time-boxed: on a hung NAS mount an unbounded stat()
  // never settles, the loop's .finally() never reschedules, and heartbeats
  // stop forever (#167). A timed-out probe is reported as "timed out", not as
  // "unreadable" — under heavy scan I/O a slow stat does not mean a bad root.
  const timedOutRoots: string[] = [];
  try {
    await probeStat(effectiveMountRoot);
    diagnostics.mount_root_exists = true;
  } catch (e) {
    if (/timed out/.test((e as Error).message)) {
      timedOutRoots.push(effectiveMountRoot);
      diagnostics.mount_root_exists = null; // unknown: probe hung, not proven missing
    } else diagnostics.mount_root_exists = false;
  }

  const unreadableRoots: string[] = [];
  const readableRoots: string[] = [];
  for (const root of effectiveRoots) {
    try {
      await probeStat(root);
      readableRoots.push(root);
    } catch (e) {
      if (/timed out/.test((e as Error).message)) timedOutRoots.push(root);
      else unreadableRoots.push(root);
    }
  }
  diagnostics.readable_roots = readableRoots;
  diagnostics.unreadable_roots = unreadableRoots;
  // null = unknown (some probe hung). A hung NAS probe does not fail the beat:
  // the process is alive and reporting, which is what the watchdog measures;
  // the hang itself is surfaced via stat_timed_out_roots.
  diagnostics.scan_roots_readable = unreadableRoots.length > 0 ? false : timedOutRoots.length > 0 ? null : true;
  if (timedOutRoots.length > 0) diagnostics.stat_timed_out_roots = timedOutRoots;
  diagnostics.marker_statuses = { ...markerStatuses };
  diagnostics.activity = getActivity();

  const response = await api.heartbeat(agentId, { ...counters }, lastError, {
    image_tag: imageTag,
    version: packageVersion,
    build_sha: buildSha,
  }, diagnostics, getLogTail(50));
  lastError = undefined;
  livenessWatchdog.noteSuccess();
  logger.debug("Heartbeat sent");

  if (response.config) {
    applyCloudConfig(response.config);
  }

  if (response.commands) {
    await dispatchCommands(response.commands, heartbeatCommandHandlers);
  }

  processSiblingScanRequests(() => cloudMountRoot || config.nasContainerMountRoot).catch((e) =>
    logger.error("Sibling scan processing failed", { error: (e as Error).message })
  );

  // Confirm any Seafile check-ins parked in 'verifying' have actually landed
  // intact on the Synology before their locks are released. Self-guards against
  // overlapping passes, so firing on every heartbeat is safe.
  verifyPendingCheckins(cloudMountRoot || config.nasContainerMountRoot).catch((e) =>
    logger.error("Check-in verification failed", { error: (e as Error).message })
  );

  if (autoScanEnabled && !isScanning) {
    const elapsedMs = Date.now() - lastScanCompletedAt;
    const intervalMs = autoScanIntervalHours * 60 * 60 * 1000;
    if (elapsedMs >= intervalMs) {
      logger.info("Auto-scan triggered", { intervalHours: autoScanIntervalHours, elapsedMs });
      runScan().catch((e) => logger.error("Auto-scan error", { error: (e as Error).message }));
    }
  }
}

// ── Heartbeat command dispatch table (#234) ─────────────────────
// Handlers live in commands/heartbeat-commands.ts; agent state stays here and
// is exposed through accessors so the table reads/writes the same variables.
const heartbeatCommandHandlers = createBridgeCommandHandlers({
  flags: {
    get isScanning() { return isScanning; },
    set isScanning(v) { isScanning = v; },
    get abortRequested() { return abortRequested; },
    set abortRequested(v) { abortRequested = v; },
    get isSamplingPdfText() { return isSamplingPdfText; },
    set isSamplingPdfText(v) { isSamplingPdfText = v; },
    get isAiSentinelScanning() { return isAiSentinelScanning; },
    set isAiSentinelScanning(v) { isAiSentinelScanning = v; },
    get isBlankThumbCleanupRunning() { return isBlankThumbCleanupRunning; },
    set isBlankThumbCleanupRunning(v) { isBlankThumbCleanupRunning = v; },
    get isPdfBackfilling() { return isPdfBackfilling; },
    set isPdfBackfilling(v) { isPdfBackfilling = v; },
    get isAuditingCompatThumbnails() { return isAuditingCompatThumbnails; },
    set isAuditingCompatThumbnails(v) { isAuditingCompatThumbnails = v; },
    get isPreviewingCompatThumbnails() { return isPreviewingCompatThumbnails; },
    set isPreviewingCompatThumbnails(v) { isPreviewingCompatThumbnails = v; },
    get isCrawlingStyleGuides() { return isCrawlingStyleGuides; },
    set isCrawlingStyleGuides(v) { isCrawlingStyleGuides = v; },
  },
  logger,
  runScan: (sessionId) => runScan(sessionId),
  handlePathTest,
  handleDirBrowse,
  handleSnapshotVersions,
  handleSnapshotRestore,
  handleCheckUpdate: () => handleCheckUpdate(),
  handleApplyUpdate: () => handleApplyUpdate(),
  runPdfTextSample: (assets) => runPdfTextSample(assets, config.nasContainerMountRoot, {
    models: cloudAiModels,
    pdf_extraction: cloudPdfExtractionConfig,
    googleApiKey: cloudGoogleAiApiKey,
    anthropicApiKey: cloudAnthropicApiKey,
    openRouterApiKey: cloudOpenRouterApiKey,
    openAiApiKey: cloudOpenAiApiKey,
    openAiRoute: cloudOpenAiRoute,
    scaleDownApiKey: cloudScaleDownApiKey, straitlyApiKey: cloudStraitlyApiKey,
    aiTaskModels: cloudAiTaskModels, modelPool: cloudModelPool,
  }),
  runAiSentinelScan: (assets) => runAiSentinelScan(assets, config.nasContainerMountRoot),
  runBlankThumbCleanup: (assets) => runBlankThumbCleanup(assets),
  // The backfill can outlive a heartbeat, so read keys and the Model Pool when vision uses them.
  runPdfBackfill: () => runPdfBackfill(config.nasContainerMountRoot, {
    models: cloudAiModels,
    pdf_extraction: cloudPdfExtractionConfig,
    get googleApiKey() { return cloudGoogleAiApiKey; },
    get anthropicApiKey() { return cloudAnthropicApiKey; },
    get openRouterApiKey() { return cloudOpenRouterApiKey; },
    get openAiApiKey() { return cloudOpenAiApiKey; },
    openAiRoute: cloudOpenAiRoute,
    get scaleDownApiKey() { return cloudScaleDownApiKey; },
      get straitlyApiKey() { return cloudStraitlyApiKey; },
    aiTaskModels: cloudAiTaskModels, get modelPool() { return cloudModelPool; },
  }),
  runCompatAudit,
  runCompatAuditPreview,
  getStyleGuideRoots: () => cloudStyleGuideRoots,
  crawlStyleGuides: (roots) => crawlStyleGuides(roots),
});

const HEARTBEAT_STAT_TIMEOUT_MS = 10_000;

// A stat() on a hung mount cannot be cancelled. Keep at most one probe per
// path in flight: while an earlier probe is still stuck, report "timed out"
// immediately instead of piling up another stuck libuv request every beat.
const pendingStatProbes = new Map<string, Promise<unknown>>();
async function probeStat(path: string): Promise<void> {
  if (pendingStatProbes.has(path)) {
    throw new Error(`stat ${path} timed out (previous probe still pending)`);
  }
  const probe = stat(path).finally(() => pendingStatProbes.delete(path));
  probe.catch(() => {}); // may settle long after the race below gave up
  pendingStatProbes.set(path, probe);
  await withTimeout(probe, HEARTBEAT_STAT_TIMEOUT_MS, `stat ${path}`);
}

// One heartbeat can legitimately take ~5.5 min (5 attempts x 60s fetch timeout
// + backoff + stat probes), so the watchdog never fires sooner than 10 min —
// HEARTBEAT_WATCHDOG_MINUTES can only raise it.
const WATCHDOG_MIN_MINUTES = 10;
const WATCHDOG_TIMEOUT_MS = (() => {
  const minutes = Number(process.env.HEARTBEAT_WATCHDOG_MINUTES);
  return (Number.isFinite(minutes) ? Math.max(minutes, WATCHDOG_MIN_MINUTES) : WATCHDOG_MIN_MINUTES) * 60_000;
})();

const livenessWatchdog = createLivenessWatchdog({
  timeoutMs: WATCHDOG_TIMEOUT_MS,
  getDiagnostics: () => ({
    agent_id: agentId,
    version: packageVersion,
    heartbeat_in_flight: heartbeatInFlight,
    busy_jobs: {
      scan: isScanning,
      pdf_text_sample: isSamplingPdfText,
      ai_sentinel_scan: isAiSentinelScanning,
      pdf_backfill: isPdfBackfilling,
      compat_audit: isAuditingCompatThumbnails,
      compat_preview: isPreviewingCompatThumbnails,
      style_guide_crawl: isCrawlingStyleGuides,
      blank_thumb_cleanup: isBlankThumbCleanupRunning,
      tiff_job: isTiffJobRunning,
    },
    counters: { ...counters },
    last_error: lastError,
  }),
  logFatal: (msg, meta) => logger.error(msg, meta),
  logWarn: (msg, meta) => logger.warn(msg, meta),
  exit: (code) => process.exit(code),
});

// One beat at a time: the scheduled loop and the Realtime wake share this
// guard, so a slow beat is never overlapped by a second one.
let heartbeatInFlight = false;
async function runHeartbeatOnce(): Promise<void> {
  if (heartbeatInFlight) return;
  heartbeatInFlight = true;
  try {
    await sendHeartbeat();
  } finally {
    heartbeatInFlight = false;
  }
}

function startHeartbeat() {
  const loop = () => {
    runHeartbeatOnce()
      .catch((e) => {
        livenessWatchdog.noteFailure((e as Error).message);
        logger.error("Heartbeat failed", { error: (e as Error).message });
      })
      .finally(() => {
        // Slow down after repeated auth failures instead of retrying every 30s.
        const delayMs = api.suggestedHeartbeatDelayMs();
        setTimeout(loop, delayMs);
      });
  };
  // Fire immediately on startup so the UI reflects the new version/state right away
  loop();
  logger.info("Heartbeat started (30s interval, backs off on auth failures)");
}

// ── Realtime wake callback ───────────────────────────────────────
// Called by startRealtimeWatcher when a SCAN_REQUEST lands in admin_config.
// Fires an immediate heartbeat so the agent picks up the force_scan command
// in milliseconds instead of waiting up to 30s for the next scheduled beat.
// Debounced to 2s so a rapid double-write doesn't send two concurrent heartbeats.

let _lastRealtimeWakeMs = 0;
function onRealtimeScanRequest() {
  const now = Date.now();
  if (now - _lastRealtimeWakeMs < 2_000) return; // debounce
  _lastRealtimeWakeMs = now;
  // If a beat is already in flight this wake is skipped on purpose: that beat
  // (or the next scheduled one) delivers the same force_scan command.
  runHeartbeatOnce().catch((e) => {
    livenessWatchdog.noteFailure((e as Error).message);
    logger.error("Realtime-triggered heartbeat failed", { error: (e as Error).message });
  });
}

interface CloudConfig {
  do_spaces?: { key?: string; secret?: string; bucket: string; region: string; endpoint: string };
  scanning?: { container_mount_root?: string; nas_host_path?: string; roots: string[]; batch_size: number; scan_min_date?: string | null; ingestion_rules?: unknown; adaptive_polling: { idle_seconds: number; active_seconds: number } };
  resource_guard?: { cpu_percentage_limit: number; memory_limit_mb: number; concurrency: number };
  auto_scan?: { enabled: boolean; interval_hours: number };
  windows_render_mode?: "fallback_only" | "primary";
  nas_file_activity?: { url?: string; token?: string } | null;
  windows_render_policy?: WindowsRenderPolicy | null;
  windows_healthy?: boolean;
  pending_render_jobs?: number;
  style_guide_scanning?: { roots: string[] };
  ai?: {
    anthropic_api_key?: string;
    google_ai_api_key?: string;
    openrouter_api_key?: string;
    openai_api_key?: string;
    openai_route?: "direct" | "openrouter";
    scaledown_api_key?: string;
    ai_task_models?: Record<string, string>;
    models?: Array<{ id: string; provider: string; apiModel: string; capabilities: string[] }>;
    pdf_extraction?: { ai_vision_model_id?: string } | null;
  };
}

// Per-root marker write status — included in heartbeat diagnostics
const markerStatuses: Record<string, { ok: boolean; method?: string; error?: string; at: string }> = {};

async function writeMarkerViaDocker(
  containerPath: string,
  containerMountRoot: string,
  nasHostPath: string,
  marker: object,
): Promise<void> {
  const cleanContainerRoot = containerMountRoot.replace(/\/+$/, "");
  const cleanHostRoot = nasHostPath.replace(/\/+$/, "");
  if (!containerPath.startsWith(cleanContainerRoot)) {
    throw new Error(`Container path ${containerPath} is not under mount root ${cleanContainerRoot}`);
  }
  const relative = containerPath.slice(cleanContainerRoot.length);
  const hostPath = cleanHostRoot + relative;

  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const execFileAsync = promisify(execFile);

  // Pass JSON content via env var to avoid any shell escaping issues.
  // printf "%s" avoids echo adding a trailing newline or interpreting escapes.
  const markerJson = JSON.stringify(marker, null, 2);
  await execFileAsync("docker", [
    "run", "--rm",
    "-e", `MARKER_CONTENT=${markerJson}`,
    "-v", `${hostPath}:/w`,
    "alpine",
    "sh", "-c", 'printf "%s" "$MARKER_CONTENT" > /w/pop-root.json',
  ], { timeout: 30_000 } as never);
}

// A read-only root fails every heartbeat; do not start a container each time.
const MARKER_DOCKER_RETRY_MS = 60 * 60 * 1000;
const markerDockerRetryAfter = new Map<string, number>();

async function ensureRootMarkers(
  rootMappings: Array<{ root_id: string; display_name: string; server_path: string }>,
): Promise<void> {
  const mountRoot = (cloudMountRoot || config.nasContainerMountRoot).replace(/\/+$/, "");
  const nasHostPath = (cloudNasHostPath || "").replace(/\/+$/, "");

  // Synology internal stores that must never be traversed or written to.
  // These directories contain millions of opaque file objects; writing or searching
  // there causes catastrophic disk I/O (confirmed: grep -R here ran for 4+ days).
  const FORBIDDEN_PATH_SEGMENTS = ["@synologydrive", "@synologydrivesharesync", "@appdata", "@docker"];

  for (const rm of rootMappings) {
    if (!rm.root_id || !rm.server_path) continue;
    // server_path may be absolute (e.g. /mnt/nas/mac/Decor) or relative (e.g. Decor)
    const rootPath = rm.server_path.startsWith("/")
      ? rm.server_path.replace(/\/+$/, "")
      : `${mountRoot}/${rm.server_path.replace(/^\/+/, "")}`;
    const markerPath = `${rootPath}/pop-root.json`;

    // Safety guard: refuse to write into Synology internal data stores.
    const lowerPath = rootPath.toLowerCase();
    if (FORBIDDEN_PATH_SEGMENTS.some((seg) => lowerPath.includes("/" + seg))) {
      logger.error("Root marker: refusing to write to Synology internal directory — this path must never be traversed", {
        rootId: rm.root_id, path: rootPath,
      });
      markerStatuses[rm.root_id] = { ok: false, error: "forbidden_path", at: new Date().toISOString() };
      continue;
    }

    try {
      const s = await stat(rootPath);
      if (!s.isDirectory()) {
        logger.warn("Root marker: path is not a directory", { rootId: rm.root_id, path: rootPath });
        markerStatuses[rm.root_id] = { ok: false, error: "not_a_directory", at: new Date().toISOString() };
        continue;
      }
    } catch {
      logger.warn("Root marker: path not accessible", { rootId: rm.root_id, path: rootPath });
      markerStatuses[rm.root_id] = { ok: false, error: "path_not_accessible", at: new Date().toISOString() };
      continue;
    }

    // Skip if marker already correct
    try {
      const existing = JSON.parse(await readFile(markerPath, "utf-8"));
      if (existing.root_id === rm.root_id && existing.type === "pop-dam-root") {
        markerStatuses[rm.root_id] = { ok: true, method: "exists", at: new Date().toISOString() };
        continue;
      }
    } catch { /* not found or invalid — write it */ }

    const marker = {
      type: "pop-dam-root",
      root_id: rm.root_id,
      company: "POP Creations",
      created_by: "POP DAM Bridge Agent",
      canonical_server_path: rm.server_path,
      do_not_move: true,
      schema_version: 1,
    };

    // Try direct write first
    try {
      await writeFile(markerPath, JSON.stringify(marker, null, 2), "utf-8");
      logger.info("Root marker written (direct)", { rootId: rm.root_id, path: markerPath });
      markerStatuses[rm.root_id] = { ok: true, method: "direct", at: new Date().toISOString() };
      continue;
    } catch (directErr) {
      const code = (directErr as NodeJS.ErrnoException).code;
      logger.warn("Root marker: direct write failed — trying Docker fallback", {
        rootId: rm.root_id, path: markerPath, code,
      });

      // Docker fallback: spin up a one-shot container that mounts the directory
      // as root and writes the marker, bypassing any POSIX permission issue.
      if (!nasHostPath) {
        logger.error("Root marker: Docker fallback unavailable (NAS_HOST_PATH not configured)", { rootId: rm.root_id });
        markerStatuses[rm.root_id] = { ok: false, error: `direct_write_failed:${code}_no_host_path`, at: new Date().toISOString() };
        continue;
      }
      const retryAfter = markerDockerRetryAfter.get(rm.root_id) ?? 0;
      if (Date.now() < retryAfter) {
        markerStatuses[rm.root_id] = { ok: false, error: "docker_write_backoff", at: new Date().toISOString() };
        continue;
      }
      try {
        await writeMarkerViaDocker(rootPath, mountRoot, nasHostPath, marker);
        markerDockerRetryAfter.delete(rm.root_id);
        logger.info("Root marker written (Docker fallback)", { rootId: rm.root_id, path: markerPath });
        markerStatuses[rm.root_id] = { ok: true, method: "docker", at: new Date().toISOString() };
      } catch (dockerErr) {
        markerDockerRetryAfter.set(rm.root_id, Date.now() + MARKER_DOCKER_RETRY_MS);
        logger.error("Root marker: Docker fallback also failed", {
          rootId: rm.root_id, error: (dockerErr as Error).message,
        });
        markerStatuses[rm.root_id] = { ok: false, error: `docker_write_failed:${(dockerErr as Error).message}`, at: new Date().toISOString() };
      }
    }
  }
}

function applyCloudConfig(cfg: CloudConfig) {
  setNasFileActivity(cfg.nas_file_activity ?? null);
  // Hot-reload S3 client if DO Spaces config changed (bucket, region, endpoint, key, secret)
  if (cfg.do_spaces) {
    reinitializeS3Client({
      bucket: cfg.do_spaces.bucket,
      region: cfg.do_spaces.region,
      endpoint: cfg.do_spaces.endpoint,
      ...(cfg.do_spaces.key && cfg.do_spaces.secret ? { key: cfg.do_spaces.key, secret: cfg.do_spaces.secret } : {}),
    });
  }

  // Update scan roots and mount root from cloud
  if (cfg.scanning) {
    if (cfg.scanning.container_mount_root) {
      cloudMountRoot = cfg.scanning.container_mount_root;
    }
    if (cfg.scanning.nas_host_path) {
      cloudNasHostPath = cfg.scanning.nas_host_path;
    }
    if (cfg.scanning.roots && cfg.scanning.roots.length > 0) {
      cloudScanRoots = cfg.scanning.roots;
    }
    if (cfg.scanning.batch_size) {
      cloudBatchSize = cfg.scanning.batch_size;
    }
    if (cfg.scanning.scan_min_date !== undefined) {
      // Explicitly assign even when null — null means "clear the date filter"
      cloudScanMinDate = cfg.scanning.scan_min_date ?? null;
    }
    if (cfg.scanning.ingestion_rules !== undefined) {
      setIngestionRules(cfg.scanning.ingestion_rules);
    }
  }

  // Update resource guard
  if (cfg.resource_guard) {
    if (cfg.resource_guard.concurrency) {
      cloudConcurrency = cfg.resource_guard.concurrency;
    }
  }

  // Update auto-scan config
  if (cfg.auto_scan) {
    autoScanEnabled = cfg.auto_scan.enabled === true;
    if (cfg.auto_scan.interval_hours && cfg.auto_scan.interval_hours > 0) {
      autoScanIntervalHours = cfg.auto_scan.interval_hours;
    }
  }

  // Update windows render mode (legacy)
  if (cfg.windows_render_mode === "primary" || cfg.windows_render_mode === "fallback_only") {
    windowsRenderMode = cfg.windows_render_mode;
  }

  // Update windows render policy (new — takes precedence)
  if (cfg.windows_render_policy) {
    const newMode = cfg.windows_render_policy.mode;
    if (newMode !== windowsRenderPolicy?.mode) {
      logger.info("Windows render policy updated", { mode: newMode });
    }
    windowsRenderPolicy = cfg.windows_render_policy;
  }

  // Update windows agent health context
  if (cfg.windows_healthy !== undefined) {
    windowsAgentHealthy = cfg.windows_healthy === true;
  }
  if (cfg.pending_render_jobs !== undefined) {
    pendingRenderJobs = typeof cfg.pending_render_jobs === "number" ? cfg.pending_render_jobs : 0;
  }

  // Update style guide scanning roots
  if (cfg.style_guide_scanning?.roots) {
    cloudStyleGuideRoots = cfg.style_guide_scanning.roots;
  }

  // Write pop-root.json markers to each NAS root so Helper users can auto-validate
  // Derived from scan roots — same source of truth, no separate config needed
  if (cfg.scanning?.roots && cfg.scanning.roots.length > 0) {
    const rootMappings = cfg.scanning.roots.map((r) => {
      const name = r.replace(/\/+$/, "").split("/").pop() || r;
      return { root_id: name, display_name: name, server_path: r };
    });
    ensureRootMarkers(rootMappings).catch((e) =>
      logger.warn("Root marker write failed (non-fatal)", { error: (e as Error).message })
    );
  }

  // Update AI config
  if (cfg.ai) {
    // Central-only keys: with key_status present, "" clears a stale key (logged by name).
    const keys = applyCentralAiKeys(
      {
        anthropic: cloudAnthropicApiKey, google: cloudGoogleAiApiKey, openai: cloudOpenAiApiKey,
        openrouter: cloudOpenRouterApiKey, scaledown: cloudScaleDownApiKey, straitly: cloudStraitlyApiKey,
      },
      cfg.ai as HeartbeatAiKeys,
      logger,
    );
    cloudAnthropicApiKey = keys.anthropic;
    cloudGoogleAiApiKey = keys.google;
    cloudOpenRouterApiKey = keys.openrouter;
    cloudOpenAiApiKey = keys.openai;
    cloudScaleDownApiKey = keys.scaledown;
    cloudStraitlyApiKey = keys.straitly ?? "";
    cloudOpenAiRoute = cfg.ai.openai_route === "openrouter" ? "openrouter" : "direct";
    if (cfg.ai.ai_task_models) cloudAiTaskModels = cfg.ai.ai_task_models;
    if ("model_pool" in cfg.ai) cloudModelPool = (cfg.ai as { model_pool?: unknown }).model_pool ?? null;
    if (Array.isArray(cfg.ai.models) && cfg.ai.models.length > 0) cloudAiModels = cfg.ai.models as AiModelDef[];
    if (cfg.ai.pdf_extraction !== undefined) {
      cloudPdfExtractionConfig = (cfg.ai.pdf_extraction as { ai_vision_model_id: string } | null) ?? null;
    }
  }
}
// ── Render Decision Logic ─────────────────────────────────────────

/**
 * Determines whether a file should be deferred to the Windows Render Agent
 * instead of being processed locally.
 * 
 * @param file - The file candidate to evaluate
 * @param quickHash - Pre-computed quick hash for deterministic decisions
 * @param effectiveMode - The effective render mode (from policy or legacy setting)
 * @param policy - The Windows render policy (if set)
 * @param windowsHealthy - Whether the Windows agent is healthy
 * @param pendingJobs - Current pending render job count
 * @returns Object with defer decision and reason
 */
function shouldDeferToWindows(
  file: FileCandidate,
  quickHash: string,
  effectiveMode: "fallback_only" | "primary" | "shared" | undefined,
  policy: WindowsRenderPolicy | null,
  windowsHealthy: boolean,
  pendingJobs: number,
): { defer: boolean; reason: string | null } {
  // "primary" mode: always defer
  if (effectiveMode === "primary") {
    return { defer: true, reason: "primary_mode" };
  }

  // "fallback_only" mode: never defer proactively
  if (effectiveMode === "fallback_only") {
    return { defer: false, reason: null };
  }

  // "shared" mode: apply policy rules
  if (effectiveMode === "shared" && policy) {
    // File type must be eligible
    if (!(policy.shared_types as string[]).includes(file.fileType)) {
      return { defer: false, reason: "type_not_eligible" };
    }

    // Health guard: if require_windows_healthy, check the flag
    if (policy.require_windows_healthy && !windowsHealthy) {
      return { defer: false, reason: "windows_unhealthy" };
    }

    // Queue depth guard
    if (pendingJobs >= policy.max_pending_jobs) {
      return { defer: false, reason: "queue_full" };
    }

    // Offload decision: file_size >= shared_min_mb OR hash-deterministic percent
    const meetsMinSize = policy.shared_min_mb > 0 && file.fileSize >= policy.shared_min_mb * 1024 * 1024;
    
    // Deterministic: use quick_hash so re-scans produce same decision
    const hashNum = parseInt(quickHash.slice(0, 8), 16);
    const meetsPercent = (hashNum % 100) < policy.shared_percent;

    if (meetsMinSize || meetsPercent) {
      return { defer: true, reason: "shared_offload" };
    }
  }

  return { defer: false, reason: null };
}

// ── Thumbnail pipeline (bounded concurrency) ────────────────────

async function processThumbnail(
  file: FileCandidate,
  tempAssetId: string,
): Promise<{ thumbnailUrl?: string; hiresUrl?: string; thumbnailError?: string; width?: number; height?: number; pdfPage2Url?: string }> {
  try {
    const result = await generateThumbnail(file.absolutePath, file.fileType);
    const url = await uploadThumbnail(tempAssetId, result.buffer);

    let pdfPage2Url: string | undefined;
    // A source with no larger rendition is finished. Failed uploads remain retryable.
    let hiresUrl = result.hiresBuffer ? undefined : url;
    if (result.hiresBuffer) {
      try {
        hiresUrl = await uploadHires(tempAssetId, result.hiresBuffer);
      } catch (e) {
        logger.warn("Hi-res upload failed", { file: file.relativePath, error: (e as Error).message });
      }
    }

    // For PDFs, upload hi-res page images
    if ("hiresPage1Buffer" in result) {
      const pdfResult = result as PdfThumbnailResult;
      // Upload hi-res page 1
      // The hi-res page 1 doubles as the AI tagging rendition.
      hiresUrl = await uploadPdfPage(tempAssetId, 1, pdfResult.hiresPage1Buffer);
      // Upload hi-res page 2 if available
      if (pdfResult.hiresPage2Buffer) {
        pdfPage2Url = await uploadPdfPage(tempAssetId, 2, pdfResult.hiresPage2Buffer);
      }
    }

    return { thumbnailUrl: url, hiresUrl, width: result.width, height: result.height, pdfPage2Url };
  } catch (e) {
    const errorMsg = (e as Error).message;
    logger.warn("Thumbnail generation failed", { file: file.relativePath, error: errorMsg });

    // Queue for Windows Render Agent if AI-specific failure
    if (errorMsg === "no_pdf_compat") {
      return { thumbnailError: "no_pdf_compat" };
    }
    return { thumbnailError: errorMsg };
  }
}

// ── Scan + Ingest pipeline ──────────────────────────────────────

/**
 * Safe wrapper for scan progress reporting.
 * Progress reports are telemetry — a network hiccup or DB timeout must never
 * hard-stop an otherwise healthy scan. Logs failures at warn level and continues.
 */
async function safeScanProgress(
  sessionId: string,
  status: "running" | "completed" | "completed_with_warnings" | "completed_with_errors" | "failed",
  currentCounters: api.Counters,
  message?: string,
  dirs?: string[],
  errorDetail?: string,
) {
  try {
    // A late "running" update must not land after the final status.
    if (status !== "running") await runningProgress.idle();
    await api.scanProgress(sessionId, status, currentCounters, message, dirs, errorDetail);
  } catch (e) {
    logger.warn("Failed to report scan progress (non-fatal)", {
      status,
      error: (e as Error).message,
    });
  }
}

function summarizeScanFailure(currentCounters: api.Counters, details?: { roots?: string[]; error?: unknown }): string {
  const explicit = details?.error instanceof Error ? details.error.message : String(details?.error ?? "").trim();
  if (explicit) return explicit;

  if (currentCounters.roots_invalid > 0 || currentCounters.roots_unreadable > 0) {
    const roots = details?.roots?.length ? ` Configured roots: ${details.roots.join(", ")}` : "";
    return [
      `Scan root validation failed (${currentCounters.roots_invalid} invalid, ${currentCounters.roots_unreadable} unreadable).`,
      roots.trim(),
    ].filter(Boolean).join(" ");
  }

  if (currentCounters.files_checked === 0) {
    return "Scan checked 0 files. Verify SCAN_ROOTS, SCAN_ALLOWED_SUBFOLDERS, and SCAN_MIN_DATE; the configured roots may be empty or filtered out.";
  }

  if (currentCounters.errors > 0) {
    return `Scan failed after ${currentCounters.files_checked} files checked with ${currentCounters.errors} error(s). Check bridge-agent logs around this scan session for the first stack trace.`;
  }

  return "Scan failed before the agent recorded a detailed cause. Check bridge-agent logs for this session; this fallback should only appear for older agents or process termination.";
}

async function runScan(providedSessionId?: string) {
  if (isScanning) {
    logger.warn("Scan already in progress, skipping");
    return;
  }

  isScanning = true;
  setActivity("scan:walk");
  abortRequested = false;
  fileErrors.reset();
  resetCounters();
  const sessionId = providedSessionId || randomUUID();
  const effectiveRoots = getEffectiveScanRoots();
  // A scan never resumes from a checkpoint (#1117). Discovered files are held
  // in memory until the walk ends, so a restarted bridge has lost everything
  // found before the checkpoint; resuming skipped those folders and still
  // reported success. Any leftover checkpoint is cleared and the walk starts
  // from the beginning.
  const resumeFromDir: string | undefined = undefined;
  await api.clearCheckpoint().catch((e) =>
    logger.warn("Failed to clear leftover scan checkpoint", { error: (e as Error).message })
  );

  logger.info("Scan starting", { sessionId, roots: effectiveRoots, resumeFromDir: resumeFromDir || "none" });
  scanContentIdentitySeen = new Set();
  logScanMemory("scan_start", { sessionId });

  try {
    // Load permanent .ai ignore list before scanning so processFile can do O(1) lookups.
    aiIgnoreSet = await api.loadAiIgnoreList();
    logger.info("AI ignore list loaded", { count: aiIgnoreSet.size });

    // §4.1: Validate roots first
    const rootsValid = await validateScanRoots(counters, effectiveRoots, cloudMountRoot || undefined);
    if (!rootsValid) {
      const failure = summarizeScanFailure(counters, { roots: effectiveRoots });
      lastError = failure;
      logger.error("Scan aborted: invalid scan roots", { counters, failure });
      await safeScanProgress(sessionId, "failed", counters, failure, skippedDirs);
      await api.clearCheckpoint().catch(() => {});
      return;
    }

    await safeScanProgress(sessionId, "running", counters, undefined, skippedDirs);

    // Collect files first so duplicate-copy detection can see the whole scan
    // before any hash-based move detection runs.
    const scanCandidates: FileCandidate[] = [];

    // Reset skipped directories for this scan (module-level so ingest progress can access)
    skippedDirs = [];

    // Throttled progress reporter for directory walking
    let lastProgressAt = 0;
    const PROGRESS_INTERVAL_MS = 2000;

    const callbacks: ScanCallbacks = {
      shouldAbort: () => abortRequested,
      onDir: (dirPath) => {
        const now = Date.now();
        if (now - lastProgressAt >= PROGRESS_INTERVAL_MS) {
          lastProgressAt = now;
          runningProgress.report({ sessionId, currentPath: dirPath });
        }
      },
      onSkippedDir: (dirPath, _reason) => {
        if (skippedDirs.length < MAX_SKIPPED_DIRS) {
          // Store path relative to mount root for readability
          const effectiveMountRoot = cloudMountRoot || config.nasContainerMountRoot;
          const displayPath = dirPath.startsWith(effectiveMountRoot)
            ? dirPath.slice(effectiveMountRoot.length).replace(/^\//, "")
            : dirPath;
          skippedDirs.push(displayPath);
        }
      },
    };

    for await (const file of scanFiles(counters, effectiveRoots, callbacks, resumeFromDir, cloudMountRoot || config.nasContainerMountRoot)) {
      if (abortRequested) {
        logger.info("Scan aborted by cloud request");
        await safeScanProgress(sessionId, "failed", counters, "Aborted by user", skippedDirs);
        return;
      }

      scanCandidates.push(file);
    }

    logScanMemory("discovery_complete", {
      sessionId,
      candidates: scanCandidates.length,
      files_checked: counters.files_checked,
    });

    // Check abort after scan loop completes
    if (abortRequested) {
      logger.info("Scan aborted by cloud request (post-loop)");
      await safeScanProgress(sessionId, "failed", counters, "Aborted by user", skippedDirs);
      return;
    }

    // §4.3: "0 files checked" is an error (only if not resuming — resumed scans may legitimately have fewer files)
    if (counters.files_checked === 0 && !resumeFromDir) {
      counters.errors++;
      fileErrors.add("(scan)", "0 files checked");
      const failure = summarizeScanFailure(counters);
      lastError = failure;
      logger.error("Scan completed with 0 files checked — treating as error", { failure });
      await safeScanProgress(sessionId, "failed", counters, failure, skippedDirs);
      return;
    }

    setActivity(`scan:ingest (${scanCandidates.length} candidates)`);
    await processScanCandidates(scanCandidates, sessionId);
    logScanMemory("ingest_complete", {
      sessionId,
      candidates: scanCandidates.length,
      files_checked: counters.files_checked,
      errors: counters.errors,
    });

    if (abortRequested) {
      logger.info("Scan aborted by cloud request (post-ingest)");
      await safeScanProgress(sessionId, "failed", counters, "Aborted by user", skippedDirs);
      return;
    }

    await reconcileCatalogWithDisk(scanCandidates, effectiveRoots);

    // Missing licensing is a visible data-quality problem, not a successful
    // silent fallback — but it is a warning, kept apart from real failures so
    // "completed with errors" means something went wrong (#1117).
    const hasUnresolvedLicensing = counters.unresolved_licensor > 0 || counters.unresolved_property > 0;
    const finalStatus = counters.errors > 0
      ? "completed_with_errors"
      : hasUnresolvedLicensing ? "completed_with_warnings" : "completed";
    logger.info("Scan completed", { counters, resumed: !!resumeFromDir, skippedDirs: skippedDirs.length, finalStatus });
    await safeScanProgress(sessionId, finalStatus, counters, undefined, skippedDirs, fileErrors.summary() || undefined);
    await clearScanCheckpointWithRetry("after successful scan");
  } catch (e) {
    lastError = summarizeScanFailure(counters, { error: e });
    logger.error("Scan failed with exception", { error: lastError });
    await safeScanProgress(sessionId, "failed", counters, lastError, skippedDirs);
    // If failure happens during the directory walk, keep the checkpoint so a
    // restart can resume. The ingest phase clears it before processing starts.
  } finally {
    isScanning = false;
    setActivity("idle");
    lastScanCompletedAt = Date.now();
  }

}

let existingThumbnailByPath = new Map<string, { quick_hash: string; thumbnail_url: string }>();

async function clearScanCheckpointWithRetry(context: string): Promise<boolean> {
  try {
    await api.clearCheckpoint();
    return true;
  } catch (e) {
    logger.warn(`Failed to clear checkpoint ${context} (retrying once)`, { error: (e as Error).message });
    return api.clearCheckpoint().then(() => true).catch((e2) => {
      logger.error(`Failed to clear checkpoint ${context} after retry`, {
        error: (e2 as Error).message,
      });
      return false;
    });
  }
}

/**
 * Reconciles records whose file is gone from the NAS (#1117). Runs only after
 * a complete scan; any doubt leaves the catalog untouched. A record is hidden
 * only when the cloud proves the same file lives at another path; confirmed
 * absences with no surviving copy keep their record (#1198). The first complete
 * scan each New York day also rechecks records already marked missing; that
 * day is saved in the agent config's sibling `.missing-recheck.json` file.
 */
async function reconcileCatalogWithDisk(candidates: FileCandidate[], scanRoots: string[]) {
  setActivity("scan:reconcile");
  try {
    const result = await runWithDailyRecheck(recheckStatePath(config.agentConfigPath), (recheckMarked) => reconcileMissingFiles({
      mountRoot: (cloudMountRoot || config.nasContainerMountRoot).replace(/\/+$/, ""),
      scanRoots,
      seenPaths: new Set(candidates.map((f) => f.relativePath)),
      skippedDirs,
      skippedDirsTruncated: skippedDirs.length >= MAX_SKIPPED_DIRS,
      recheckMarked,
    }, {
      listLivePaths: api.listLiveAssetPaths,
      retire: api.retireMissingAssets,
      stat,
      readdir,
      shouldAbort: () => abortRequested,
    }), { warn: (m, d) => logger.warn(m, d) });
    counters.retired_missing = result.retired;
    counters.flagged_missing = result.flagged;
    if (result.refused) {
      logger.warn("Missing-file reconciliation stopped early", { ...result });
      if (result.refused === "too_many_missing" || result.refused === "retire_failed") {
        counters.errors++;
        fileErrors.add("(missing-file pass)", `refused: ${result.refused}`);
      }
    } else {
      logger.info("Missing-file reconciliation complete", { ...result });
    }
  } catch (e) {
    counters.errors++;
    fileErrors.add("(missing-file pass)", (e as Error).message);
    logger.error("Missing-file reconciliation failed; catalog left as is", { error: (e as Error).message });
  }
}

/** Fire-and-forget "running" progress, one request at a time (#1186). */
const runningProgress = createCoalescedReporter<{ sessionId: string; currentPath?: string }>(
  ({ sessionId, currentPath }) => api.scanProgress(sessionId, "running", { ...counters }, currentPath, skippedDirs),
);

async function processScanCandidates(candidates: FileCandidate[], sessionId: string) {
  styleGroupQueue = new SkuSerialQueue();
  // ── Change detection: ask cloud which files actually need processing ──
  const checkPayload = candidates.map((f) => ({
    relative_path: f.relativePath,
    modified_at: f.modifiedAt.toISOString(),
    file_size: f.fileSize,
    ...((cloudScanMinDate && f.modifiedAt < new Date(cloudScanMinDate)) ||
      (f.fileType === "ai" && aiIgnoreSet.has(f.relativePath))
      ? { hires_backfill_eligible: false } : {}),
  }));
  logScanMemory("preflight_payload_ready", {
    sessionId,
    candidates: candidates.length,
    check_payload: checkPayload.length,
  });

  // A failed change check never widens to "everything changed" (#1117): the
  // chunk is retried, and if it still fails the scan fails here.
  const preflight = await runCheckChangedPreflight(checkPayload, {
    checkChanged: api.checkChanged,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    warn: (message, details) => logger.warn(message, details),
    shouldAbort: () => abortRequested,
  });
  for (const identity of preflight.existing_content_identities) {
    scanContentIdentitySeen.add(`${identity.quick_hash}\0${identity.filename}`);
  }
  existingThumbnailByPath = new Map(preflight.existing_thumbnails.map((t) => [t.relative_path, t]));
  oldSheetsThisScan = pickOldSheets(preflight.old_sheets, aiIgnoreSet);
  if (preflight.old_sheets.length > 0) {
    logger.info("Old sheets of existing style groups", { waiting: preflight.old_sheets.length, this_scan: oldSheetsThisScan.size });
  }
  const changedSet = new Set(preflight.changed);
  const needsThumbnailSet = new Set(preflight.needs_thumbnail);
  logScanMemory("preflight_complete", {
    sessionId,
    candidates: candidates.length,
    changed: changedSet.size,
    needs_thumbnail: needsThumbnailSet.size,
    seen_content_identities: scanContentIdentitySeen.size,
  });

  const unchanged = candidates.length - changedSet.size - needsThumbnailSet.size;
  if (unchanged > 0) {
    // Note: files_checked was already incremented in the scanner when each file was yielded.
    // Do NOT add unchanged here — that would double-count those files in the counter.
    logger.debug(`Skipping ${unchanged}/${candidates.length} unchanged files in scan`);
  }

  // Files needing thumbnail retry: generate thumbnail + ingest (but they're otherwise unchanged)
  const thumbRetryFiles = candidates.filter((f) => needsThumbnailSet.has(f.relativePath));
  if (thumbRetryFiles.length > 0) {
    logger.info(`Retrying thumbnails for ${thumbRetryFiles.length} previously failed files`);
  }

  const filesToProcess = candidates.filter((f) => changedSet.has(f.relativePath));
  const allToProcess = [...filesToProcess, ...thumbRetryFiles];
  if (allToProcess.length === 0) {
    // Report progress even if nothing to process — fire-and-forget, never kill the scan
    runningProgress.report({ sessionId, currentPath: candidates[candidates.length - 1]?.relativePath });
    return;
  }

  // Process changed files with bounded thumbnail concurrency
  const concurrency = getEffectiveConcurrency();
  let i = 0;

  while (i < allToProcess.length) {
    const chunk = allToProcess.slice(i, i + concurrency);
    await Promise.all(chunk.map((file) => processFile(file)));
    i += concurrency;

    // Report progress — fire-and-forget, never kill the scan
    runningProgress.report({ sessionId, currentPath: allToProcess[Math.min(i, allToProcess.length) - 1]?.relativePath });
  }
}

async function processFile(file: FileCandidate) {
  // Skip files older than the configured scan min date, except admitted old sheets
  if (isSkippedByScanCutoff(file, cloudScanMinDate, oldSheetsThisScan)) {
    counters.skipped_before_min_date++;
    return;
  }

  // ── .ai pre-flight checks ───────────────────────────────────────────────────
  if (file.fileType === "ai") {
    // 1. Permanent ignore list (O(1) — loaded at scan start from scanner_ai_ignores table)
    if (aiIgnoreSet.has(file.relativePath)) {
      logger.debug("Skipping .ai: in permanent ignore list", { path: file.relativePath });
      counters.rejected_junk_file++;
      return;
    }

    // 2. PDF sibling check: if Foo.pdf exists in the same directory, skip Foo.ai.
    //    The PDF is the canonical distributable; the .ai is redundant source.
    const dir = dirname(file.absolutePath);
    const base = basename(file.filename, ".ai");
    const pdfSiblingPath = join(dir, `${base}.pdf`);
    try {
      await stat(pdfSiblingPath);
      // PDF sibling exists — record and skip forever
      logger.info("Skipping .ai: PDF sibling exists — recording in ignore list", { ai: file.relativePath, pdf: pdfSiblingPath });
      counters.rejected_junk_file++;
      aiIgnoreSet.add(file.relativePath);
      api.markAiIgnored(file.relativePath, "pdf_sibling").catch(() => {});
      return;
    } catch {
      // No sibling — continue
    }

    // 3. Skip Adobe's PDF placeholder page. Native PostScript passes through
    //    to ingest so it can be rendered on Windows.
    const isSentinel = await isAiWithoutPdfCompat(file.absolutePath);
    if (isSentinel) {
      logger.info("Skipping .ai: no PDF compat (sentinel) — recording in ignore list", { path: file.relativePath });
      counters.rejected_junk_file++;
      aiIgnoreSet.add(file.relativePath);
      api.markAiIgnored(file.relativePath, "no_pdf_compat").catch(() => {});
      return;
    }
  }
  // ── end .ai pre-flight ──────────────────────────────────────────────────────

  try {
    // 1. Quick hash
    const { quick_hash, quick_hash_version } = await computeQuickHash(file.absolutePath);
    const contentIdentityKey = `${quick_hash}\0${file.filename}`;
    const skipMoveDetection = scanContentIdentitySeen.has(contentIdentityKey);
    scanContentIdentitySeen.add(contentIdentityKey);
    if (skipMoveDetection) {
      logger.info("Duplicate content identity seen in this scan; disabling hash move detection for this path", {
        file: file.relativePath,
        filename: file.filename,
      });
    }

    // 2. Thumbnail strategy — uses new policy if set, else legacy mode
    let thumb: { thumbnailUrl?: string; hiresUrl?: string; thumbnailError?: string; width?: number; height?: number; pdfPage2Url?: string } = {};
    const effectiveMode = windowsRenderPolicy?.mode ?? windowsRenderMode;
    const policy = windowsRenderPolicy;

    // ── Step 2a: Determine if we should defer to Windows BEFORE local thumbnailing ──
    const deferDecision = shouldDeferToWindows(
      file,
      quick_hash,
      effectiveMode,
      policy,
      windowsAgentHealthy,
      pendingRenderJobs,
    );

    // Full-content hash for the cross-volume move fallback (#1198 item 3). Reads the whole file.
    const contentHash = await contentHashForIngest(file.absolutePath, quick_hash, existingThumbnailByPath.get(file.relativePath), deferDecision.defer);

    // ── Step 2b: Either defer or attempt local thumbnail ──
    if (deferDecision.defer) {
      thumb = { thumbnailError: "deferred_to_windows_agent" };
    } else {
      // Same content as on record: keep the stored thumbnail name (#1117).
      const tempId = reusableThumbnailId(existingThumbnailByPath.get(file.relativePath), quick_hash) ?? randomUUID();
      thumb = await processThumbnail(file, tempId);
    }

    // If the render produced a blank/white image (e.g. die-line templates), permanently ignore.
    // No point queuing for Windows — it would produce the same blank result.
    if (thumb.thumbnailError === "blank_render" && file.fileType === "ai") {
      logger.info("AI blank render — adding to permanent ignore list", { path: file.relativePath });
      aiIgnoreSet.add(file.relativePath);
      api.markAiIgnored(file.relativePath, "blank_render").catch(() => {});
    }

    // 3. Ingest to cloud
    // Rendering and uploads above remain concurrent. Only the final ingest is
    // serialized for the same SKU, preventing competing group-row maintenance.
    const result = await styleGroupQueue.run(skuFromRelativePath(file.relativePath), () => api.ingest({
      relative_path: file.relativePath,
      filename: file.filename,
      file_type: file.fileType,
      file_size: file.fileSize,
      modified_at: file.modifiedAt.toISOString(),
      file_created_at: file.fileCreatedAt?.toISOString() || null,
      quick_hash,
      quick_hash_version,
      nas_volume: file.nasVolume ?? null,
      nas_ino: file.nasIno ?? null,
      ...contentHash,
      thumbnail_url: thumb.thumbnailUrl,
      hires_url: thumb.hiresUrl,
      thumbnail_error: thumb.thumbnailError,
      width: thumb.width,
      height: thumb.height,
      pdf_page2_url: thumb.pdfPage2Url,
      skip_move_detection: skipMoveDetection,
    }));

    if (result.stale_candidates?.length) {
      const mountRoot = (cloudMountRoot || config.nasContainerMountRoot).replace(/\/+$/, "");
      await retireConfirmedStaleRecords(result.stale_candidates, result.asset_id, file.absolutePath, mountRoot, {
        stat,
        retire: api.retireStaleAsset,
        warn: (message, details) => logger.warn(message, details),
      });
    }

    // Update counters based on API response
    switch (result.action) {
      case "created":
        counters.ingested_new++;
        break;
      case "moved":
        counters.moved_detected++;
        break;
      case "updated":
        counters.updated_existing++;
        break;
      case "noop":
        counters.noop_unchanged++;
        break;
      case "rejected_subfolder":
        counters.rejected_subfolder++;
        break;
      case "skipped":
        break; // junk files
    }

    if (result.licensing?.unresolved_licensor) counters.unresolved_licensor++;
    if (result.licensing?.unresolved_property) counters.unresolved_property++;

    // ── Step 4: Queue for Windows render agent ──
    const isNewOrChanged = result.action === "created" || result.action === "updated" || result.action === "moved";
    const queueReason = renderQueueReason({
      defer: !!deferDecision.defer,
      deferReason: deferDecision.reason ?? null,
      isNewOrChanged,
      thumbnailUrl: thumb.thumbnailUrl,
      thumbnailError: thumb.thumbnailError,
      fileType: file.fileType,
      finalFallbackOnLocalFailure: !!policy?.final_fallback_on_local_failure,
    });

    if (queueReason) {
      const queued = await requestRender(result.asset_id, file.relativePath, queueReason, {
        queueRender: api.queueRender,
        recordError: (message) => {
          counters.errors++;
          lastError = message;
          fileErrors.add(file.relativePath, message);
          logger.error("Failed to queue render job", { assetId: result.asset_id, file: file.relativePath, reason: queueReason, error: message });
        },
      });
      if (queued && deferDecision.defer) pendingRenderJobs++; // local estimate for queue depth guard
    }

    logger.debug("File processed", {
      file: file.relativePath,
      action: result.action,
      assetId: result.asset_id,
    });
  } catch (e) {
    counters.errors++;
    lastError = (e as Error).message;
    fileErrors.add(file.relativePath, lastError);
    logger.error("File processing failed", {
      file: file.relativePath,
      error: lastError,
    });
  }
}

// ── Sibling Scan Handler ─────────────────────────────────────────

async function runBlankThumbCleanup(
  assets: Array<{ id: string; thumbnail_url: string; file_type: string; relative_path: string }>
): Promise<void> {
  if (isBlankThumbCleanupRunning) return;
  isBlankThumbCleanupRunning = true;
  try {
    const results: api.BlankThumbCleanupResult[] = [];
    for (const asset of assets) {
      try {
        const resp = await fetch(asset.thumbnail_url, { signal: AbortSignal.timeout(10_000) });
        if (!resp.ok) { results.push({ asset_id: asset.id, thumbnail_url: asset.thumbnail_url, file_type: asset.file_type, relative_path: asset.relative_path, is_blank: false }); continue; }
        const buffer = Buffer.from(await resp.arrayBuffer());
        const isBlank = await isBlankThumbnail(buffer);
        if (isBlank) logger.info("Blank thumbnail detected", { path: asset.relative_path });
        results.push({ asset_id: asset.id, thumbnail_url: asset.thumbnail_url, file_type: asset.file_type, relative_path: asset.relative_path, is_blank: isBlank });
      } catch (e) {
        logger.warn("Blank thumb check failed for asset", { id: asset.id, error: (e as Error).message });
        results.push({ asset_id: asset.id, thumbnail_url: asset.thumbnail_url, file_type: asset.file_type, relative_path: asset.relative_path, is_blank: false });
      }
    }
    await api.completeBlankThumbCleanup(results);
  } finally {
    isBlankThumbCleanupRunning = false;
  }
}

// ── Self-Update Handlers ────────────────────────────────────────
// Where the Compose file has the updater container, that does the work (#2039). An older
// Compose file gives this container the Docker socket instead; those keep the old way below
// for one release.

async function readImageDigests(pullImage: string): Promise<{ currentDigest: string; latestDigest: string }> {
  if (config.updaterDir) {
    const status = await askUpdater(config.updaterDir, "check");
    return { currentDigest: status.current_digest ?? "", latestDigest: status.latest_digest ?? "" };
  }
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const execFileAsync = promisify(execFile);

  await execFileAsync("docker", ["pull", pullImage, "--quiet"]);

  // Detect current container ID from hostname (Docker sets hostname = container ID
  // by default). This avoids hardcoding a container name that may differ between
  // Synology Container Manager stacks (e.g. "popdam-popdam-bridge-1" vs "popdam-bridge").
  const { stdout: hostnameOut } = await execFileAsync("hostname");
  const containerId = hostnameOut.trim();

  const { stdout: currentDigest } = await execFileAsync(
    "docker", ["inspect", containerId, "--format={{.Image}}"]
  );
  const { stdout: latestDigest } = await execFileAsync(
    "docker", ["inspect", pullImage, "--format={{.Id}}"]
  );
  return { currentDigest: currentDigest.trim(), latestDigest: latestDigest.trim() };
}

async function handleCheckUpdate() {
  logger.info("Checking for Docker image update...");

  // Always check :stable — never use the running container's version tag,
  // which would always compare against itself and never detect a newer image.
  const checkTag = "stable";
  const pullImage = `ghcr.io/u2giants/popdam-bridge:${checkTag}`;

  try {
    const { currentDigest, latestDigest } = await readImageDigests(pullImage);
    const updateAvailable = currentDigest !== latestDigest;

    await api.reportUpdateStatus({
      current_digest: currentDigest,
      latest_digest: latestDigest,
      update_available: updateAvailable,
      checked_tag: checkTag,
      checked_at: new Date().toISOString(),
    });

    logger.info("Update check complete", { updateAvailable, tag: checkTag, currentDigest, latestDigest });
  } catch (e) {
    logger.error("Update check failed", { error: (e as Error).message });
    await api.reportUpdateStatus({
      error: (e as Error).message,
      update_available: false,
      checked_at: new Date().toISOString(),
    }).catch(() => {});
  }
}

async function applyUpdateThroughUpdater(updaterDir: string) {
  logger.info("Update requested — asking the updater container");
  const startedAt = new Date().toISOString();
  await api.reportUpdateStatus({ status: "updating", started_at: startedAt, container_id: hostname() })
    .catch((e) => logger.warn("Could not report the started update", { error: (e as Error).message }));
  try {
    await askUpdater(updaterDir, "apply");
  } catch (e) {
    const msg = (e as Error).message;
    logger.error("Update stopped", { error: msg });
    await api.reportUpdateStatus({ status: "failed", error: msg, started_at: startedAt, failed_at: new Date().toISOString() })
      .catch((err) => logger.error("Could not report the failed update", { error: (err as Error).message }));
  }
}

async function handleApplyUpdate() {
  if (config.updaterDir) return applyUpdateThroughUpdater(config.updaterDir);
  logger.info("Self-update requested — pulling latest image and restarting container");
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const execFileAsync = promisify(execFile);

  const startedAt = new Date().toISOString();
  const NEW_IMAGE = "ghcr.io/u2giants/popdam-bridge:stable";

  // ── Pre-flight: verify Docker socket is accessible ────────────────
  try {
    await execFileAsync("docker", ["version", "--format", "{{.Server.Version}}"]);
  } catch (e) {
    const msg = `Docker socket not accessible — ensure /var/run/docker.sock is mounted in docker-compose.yml. Error: ${(e as Error).message}`;
    logger.error("Self-update pre-flight failed", { error: msg });
    await api.reportUpdateStatus({ status: "failed", error: msg, started_at: startedAt, failed_at: new Date().toISOString() }).catch(() => {});
    return;
  }

  // Get container ID from hostname (Docker sets hostname = short container ID).
  const containerId = (await execFileAsync("hostname")).stdout.trim();
  logger.info("Self-update starting", { containerId });

  await api.reportUpdateStatus({ status: "updating", started_at: startedAt, container_id: containerId }).catch(() => {});

  // ── Step 1: Pull the latest :stable image ─────────────────────────
  try {
    logger.info(`Pulling ${NEW_IMAGE} ...`);
    await execFileAsync("docker", ["pull", NEW_IMAGE], { timeout: 240_000 } as never);
    logger.info("Pull complete");
  } catch (e) {
    const msg = `docker pull failed: ${(e as Error).message}`;
    logger.error("Self-update pull failed", { error: msg });
    await api.reportUpdateStatus({ status: "failed", error: msg, started_at: startedAt, failed_at: new Date().toISOString() }).catch(() => {});
    return;
  }

  // ── Step 2: Inspect container to find compose project dir ─────────
  // Docker Compose sets com.docker.compose.project.working_dir on all
  // containers it creates — use that to find the compose file without
  // requiring POPDAM_COMPOSE_PATH to be set.
  let composePath: string | null = null;
  try {
    const { stdout: workingDirOut } = await execFileAsync("docker", [
      "inspect", containerId,
      "--format", '{{index .Config.Labels "com.docker.compose.project.working_dir"}}',
    ]);
    const workingDir = workingDirOut.trim();
    if (workingDir) {
      for (const name of ["docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml"]) {
        const candidate = `${workingDir}/${name}`;
        try { await stat(candidate); composePath = candidate; break; } catch { /* try next */ }
      }
    }
  } catch { /* inspect failed — fall through */ }

  // Fallback 2: try the host-side directories of every bind mount.
  // On Synology, the compose project dir is often mounted into the container
  // (e.g. /volume1/docker/popdam:/app/compose), so checking the host side of
  // each bind is more reliable than the label path when CM rewrites labels.
  if (!composePath) {
    try {
      const { stdout: bindsOut } = await execFileAsync("docker", [
        "inspect", containerId, "--format", "{{json .HostConfig.Binds}}",
      ]);
      const binds: string[] = JSON.parse(bindsOut.trim()) ?? [];
      for (const bind of binds) {
        const hostDir = bind.split(":")[0];
        if (!hostDir || hostDir === "/var/run/docker.sock") continue;
        for (const name of ["docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml"]) {
          const candidate = `${hostDir}/${name}`;
          try { await stat(candidate); composePath = candidate; break; } catch { /* try next */ }
        }
        if (composePath) break;
      }
    } catch { /* fall through */ }
  }

  // Fallback 3: explicit env var or known Synology Container Manager project paths
  if (!composePath) {
    const envPath = process.env.POPDAM_COMPOSE_PATH;
    if (envPath) {
      composePath = envPath;
    } else {
      for (const candidate of [
        "/volume1/docker/popdam/docker-compose.yml",
        "/volume1/docker/popdam3/docker-compose.yml",
        "/volume1/docker/popdam-bridge/docker-compose.yml",
      ]) {
        try { await stat(candidate); composePath = candidate; break; } catch { /* try next */ }
      }
    }
  }

  // ── Step 3a: Recreate via docker compose from a detached helper ───
  // Compose must NOT run inside this container: (1) the in-container path
  // (/app/compose) makes Compose derive the wrong project name ("compose"),
  // so it tries to create a second "popdam-bridge" and hits a name conflict;
  // (2) recreating this container would kill the Compose CLI mid-recreate.
  // A one-shot helper from the freshly pulled image runs Compose against the
  // HOST project directory under the real project name. If this container
  // is not Compose-owned yet, the helper parks it, lets Compose create the
  // service, and restores it untouched if Compose fails.
  if (composePath) {
    try {
      const { stdout: inspectOut } = await execFileAsync("docker", [
        "inspect", containerId, "--format", "{{json .}}",
      ]);
      const info = JSON.parse(inspectOut.trim());
      const labels: Record<string, string> = info?.Config?.Labels ?? {};
      const mounts: Array<{ Source: string; Destination: string }> = info?.Mounts ?? [];
      const composeDir = composePath.slice(0, composePath.lastIndexOf("/")) || "/";
      const composeFile = composePath.slice(composePath.lastIndexOf("/") + 1);
      const hostDir =
        mounts.find((m) => m.Destination === composeDir)?.Source
        ?? labels["com.docker.compose.project.working_dir"]
        ?? composeDir;
      const project = labels["com.docker.compose.project"]
        || hostDir.split("/").filter(Boolean).pop()
        || "popdam";
      const canonicalName = process.env.POPDAM_CONTAINER_NAME || "popdam-bridge";
      const parked = `${canonicalName}-preupdate`;
      const q = (v: string) => `'${v.replace(/'/g, "'\\''")}'`;
      const dc = `docker compose -p ${q(project)} -f ${q(composeFile)}`;
      const script = [
        "set -u",
        `cd ${q(hostDir)} || exit 1`,
        `${dc} config --quiet || exit 1`,
        `owner="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' ${q(containerId)} 2>/dev/null || true)"`,
        `if [ "$owner" = ${q(project)} ]; then exec ${dc} up -d --force-recreate; fi`,
        `docker rm -f ${q(parked)} >/dev/null 2>&1 || true`,
        `docker rename ${q(containerId)} ${q(parked)} || exit 1`,
        `docker stop -t 30 ${q(containerId)} || true`,
        `if ${dc} up -d --force-recreate; then docker rm ${q(containerId)}; exit 0; fi`,
        `echo "compose up failed; restoring previous container" >&2`,
        `docker rm -f ${q(canonicalName)} >/dev/null 2>&1 || true`,
        `docker rename ${q(containerId)} ${q(canonicalName)}`,
        `docker start ${q(containerId)}`,
        "exit 1",
      ].join("\n");
      logger.info("Recreating container via compose helper", { composePath, hostDir, project });
      await execFileAsync("docker", [
        "run", "-d", "--rm",
        "--name", `${canonicalName}-updater-${Date.now()}`,
        "-v", "/var/run/docker.sock:/var/run/docker.sock",
        "-v", `${hostDir}:${hostDir}:ro`,
        "--entrypoint", "sh",
        NEW_IMAGE, "-c", script,
      ]);
    } catch (e) {
      const msg = `docker compose recreation failed; current container was left recoverable: ${(e as Error).message}`;
      logger.error("Self-update stopped safely", { error: msg });
      await api.reportUpdateStatus({ status: "failed", error: msg, started_at: startedAt, failed_at: new Date().toISOString() }).catch(() => {});
    }
    return;
  }

  // Never synthesize a replacement with docker run. That loses Compose
  // ownership and can strand or overwrite host-specific configuration.
  const msg = "No Compose file found; self-update stopped without replacing the running container";
  logger.error("Self-update stopped safely", { error: msg });
  await api.reportUpdateStatus({ status: "failed", error: msg, started_at: startedAt, failed_at: new Date().toISOString() }).catch(() => {});
}

/**
 * On startup, write a small test file into the NAS mount root.
 * A read-only result is reported but never mutates container topology.
 */
async function checkNasMountWritable(): Promise<void> {
  const testPath = join(config.nasContainerMountRoot, ".pop-rw-test");
  try {
    writeFileSync(testPath, "rw-check");
    unlinkSync(testPath);
  } catch (e: unknown) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "EROFS" || code === "EACCES") {
      const message = "NAS volume is read-only; fix the Compose bind mount before running write-dependent bridge operations";
      logger.error(message, {
        mountRoot: config.nasContainerMountRoot,
        code,
      });
      lastError = message;
    }
    // ENOENT = mount root doesn't exist yet (scanRoot not configured); skip silently.
  }
}

// Legacy polling loop removed.
// All scan commands (force_scan, abort_scan, test_paths) are now
// delivered exclusively via heartbeat config sync (see startHeartbeat).

// ── Pairing ─────────────────────────────────────────────────────

async function doPairing(): Promise<void> {
  logger.info("No agent key found — pairing with cloud using pairing code");

  const result = await api.pair(config.pairingCode, config.agentName);

  // Persist agent config to data volume
  const configData = {
    agent_id: result.agent_id,
    agent_key: result.agent_key,
    paired_at: new Date().toISOString(),
  };

  try {
    await mkdir(dirname(config.agentConfigPath), { recursive: true });
    await writeFile(config.agentConfigPath, JSON.stringify(configData, null, 2), "utf-8");
  } catch (e) {
    logger.error("Failed to persist agent config — key will be lost on restart", {
      path: config.agentConfigPath,
      error: (e as Error).message,
    });
  }

  // Apply to runtime
  (config as { agentKey: string }).agentKey = result.agent_key;
  agentId = result.agent_id;
  logger.info("Pairing complete — agent key saved", {
    agentId,
    configPath: config.agentConfigPath,
  });
}

// ── Bootstrap ───────────────────────────────────────────────────

async function main() {
  logger.info("PopDAM Bridge Agent starting", {
    version: packageVersion,
    imageTag,
    buildSha,
    scanRoots: config.scanRoots,
    mountRoot: config.nasContainerMountRoot,
    thumbConcurrency: config.thumbConcurrency,
    batchSize: config.ingestBatchSize,
    paired: config.isPaired,
  });

  // Validate the mount without mutating Docker/container topology. A bad host
  // configuration must remain visible and recoverable for an operator to fix.
  await checkNasMountWritable();

  // Warn about missing DO Spaces credentials (expected — will arrive via heartbeat)
  if (!config.doSpacesKey || !config.doSpacesSecret) {
    logger.warn("DO_SPACES_KEY/SECRET not set — waiting for cloud config via heartbeat.");
  }

  // 0. Pairing flow: if no agent key, pair with cloud using pairing code
  if (!config.agentKey) {
    if (!config.pairingCode) {
      logger.error(
        "No agent key and no pairing code. Cannot start.\n" +
        "Set POPDAM_SERVER_URL and POPDAM_PAIRING_CODE in your .env or docker-compose.yml.\n" +
        "Generate a pairing code from PopDAM Settings → Agents."
      );
      process.exit(1);
    }
    try {
      await doPairing();
    } catch (e) {
      const msg = (e as Error).message;
      if (msg.includes("Invalid or expired")) {
        logger.error(
          "Pairing code is invalid or expired.\n" +
          "Generate a new pairing code from PopDAM Settings → Agents and update POPDAM_PAIRING_CODE."
        );
      } else {
        logger.error("Pairing failed — exiting", { error: msg });
      }
      process.exit(1);
    }
  }

  // 1. Register with cloud — refreshes key hash in DB to prevent persistent 401s.
  // If a saved agent ID exists (already paired), use it immediately and re-register
  // in the background so the heartbeat starts without waiting for up to 5×30s retries.
  if (!agentId) {
    if (config.savedAgentId) {
      // Fast path: use persisted agent ID so heartbeat starts immediately.
      // Background re-registration updates the key hash in DB.
      agentId = config.savedAgentId;
      logger.info("Using saved agent ID, re-registering in background", { agentId });
      api.register(config.agentName)
        .then((id) => {
          agentId = id;
          logger.info("Background re-registration complete", { agentId });
        })
        .catch((e) =>
          logger.warn("Background re-registration failed (non-fatal)", { error: (e as Error).message })
        );
    } else {
      // First-time startup: must register synchronously (no saved ID to fall back on).
      try {
        agentId = await api.register(config.agentName);
        logger.info("Registered with cloud API", { agentId });
      } catch (e) {
        logger.error("Failed to register with cloud API — exiting", { error: (e as Error).message });
        process.exit(1);
      }
    }
  }

  // 2. Start heartbeat (independent timer — fallback command channel)
  startHeartbeat();
  // 2b. Liveness watchdog (#167): exit non-zero if heartbeats stop succeeding,
  // and SIGKILL from a worker thread if the event loop freezes outright.
  livenessWatchdog.start();
  startEventLoopBackstop(WATCHDOG_TIMEOUT_MS, {
    onError: (e) => logger.error("Event-loop backstop worker failed", { error: e.message }),
  });
  logger.info("Heartbeat watchdog armed", { timeout_ms: WATCHDOG_TIMEOUT_MS });

  // 3. Start Realtime watcher (instant scan-request delivery when SUPABASE_ANON_KEY is set)
  const cleanupRealtime = startRealtimeWatcher(config.supabaseUrl, config.supabaseAnonKey, agentId, onRealtimeScanRequest);

  // 3b. TIFF compression queue: this agent writes on the main file server (#2543)
  startTiffJobs(createTiffWorker(
    { claim: async (recover) => isStopping ? null : await api.claimTiffJob(recover), complete: api.completeTiffJob },
    () => cloudMountRoot || config.nasContainerMountRoot,
    (busy) => { isTiffJobRunning = busy; },
    config.networkLogin.password ? (name) => openOverNetwork(config.networkLogin, name) : null,
  ));

  // 4. Graceful shutdown — close Realtime WebSocket so the server-side subscription is
  // released immediately rather than waiting for the TCP timeout (up to ~90s on Synology).
  // Without this, each container restart leaves an orphaned subscription on the Supabase
  // Realtime server until it detects the dead connection, which can accumulate over time.
  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal} — closing Realtime connection and exiting`);
    isStopping = true;
    await cleanupRealtime();
    // Let a TIFF finish if it can within Docker's ten seconds. One that is cut off is put back at the next start.
    for (let i = 0; isTiffJobRunning && i < 70; i++) await new Promise((r) => setTimeout(r, 100));
    process.exit(0);
  };
  process.on("SIGTERM", () => { shutdown("SIGTERM").catch(() => process.exit(0)); });
  process.on("SIGINT",  () => { shutdown("SIGINT").catch(() => process.exit(0)); });

  // 5. Ready
  logger.info("Agent ready");
}

// ── Global error handlers ────────────────────────────────────────

// A rejected promise is one failed background job: it must not take down scanning and
// the heartbeat. Exiting on these crash-looped this agent in June 2026.
process.on("unhandledRejection", (reason) => {
  logger.error("Unhandled promise rejection (kept alive)", {
    error: reason instanceof Error ? reason.message : String(reason),
    stack: reason instanceof Error ? reason.stack : undefined,
  });
});
// After an uncaught exception the program may be in any state. Docker starts it again.
// On Linux the log line is written before the exit.
process.on("uncaughtException", (err) => {
  logger.error("Uncaught exception; restarting", { error: err?.message ?? String(err), stack: err?.stack });
  process.exit(1);
});

// ── Entry ────────────────────────────────────────────────────────

async function entry() {
  // Refuse the removed several-databases mode instead of starting as something else (#2111).
  if (process.env.TENANTS?.trim()) {
    logger.error("This agent no longer supports TENANTS");
    process.exit(1);
  }
  await main();
}

entry().catch((e) => {
  logger.error("Fatal error", { error: (e as Error).message });
  process.exit(1);
});
