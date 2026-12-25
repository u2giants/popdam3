let nextRenderPruneAt = 0;
const RENDER_PRUNE_INTERVAL_MS = 3_600_000;
const RENDER_PRUNE_RETRY_MS = 300_000;
// ── Shared constants ─────────────────────────────────────────────────
const DEFAULT_BATCH_SIZE = 100;
const MAX_CLAIM_BATCH = 5;
const LEASE_DURATION_MINUTES = 5;
const MAX_RENDER_ATTEMPTS = 5;
const FAILED_RENDER_JOBS_BEFORE_GIVING_UP = 3;
const REQUEST_AGE_MS = 5 * 60 * 1000; // 5 minutes
const SIBLING_SCAN_LEASE_MS = 10 * 60 * 1000; // 10 minutes
const WINDOWS_OFFLINE_MS = 5 * 60 * 1000; // 5 minutes
const COUNTER_HISTORY_LIMIT = 60;
const ADAPTIVE_IDLE_SECONDS = 30;
const ADAPTIVE_ACTIVE_SECONDS = 5;
const CHECK_CHANGED_MAX_BATCH = 500;
const HYGIENE_CHUNK_SIZE = 100;
const LOG_TAIL_LINES = 50;
const PDF_TEXT_SAMPLE_PROGRESS_LIMIT = 25;
const MAX_FUTURE_FILE_DATE_MS = 24 * 60 * 60 * 1000;
const INDEXED_WRITE_MEASUREMENT = Deno.env.get("POP_INDEXED_WRITE_MEASUREMENT") === "1";

function logIndexedWriteResult(table: string, path: string, attempted: number | null, succeeded: number | null): void {
  emitIndexedWriteReceipt(INDEXED_WRITE_MEASUREMENT, table, path, attempted, succeeded);
}
/**
 * Extensions PopSG will store. Allow-list on purpose: unrenderable files
 * (fonts, web/code, archives, video, 3D, office docs, temp files) never enter
 * the library. Keep in sync with INGESTABLE_EXTENSIONS in the bridge agent's
 * style-guide-crawler and the SQL render allow-list in queue_sg_render_jobs*.
 */
const SG_INGESTABLE_EXTENSIONS = new Set([
  "ai",
  "psd",
  "eps",
  "pdf",
  "tif",
  "tiff",
  "jpg",
  "jpeg",
  "png",
]);

import { modelPoolRefusal, unpooledAssignments } from "../_shared/model-pool-core.ts";
import { groupAssetLookupPaths } from "../_shared/asset-lookup-groups.ts";
import {
  handleClaimTiffJob,
  handleClaimTiffReinspect,
  handleClaimTiffScan,
  handleCompleteTiffJob,
  handleCompleteTiffReinspect,
  handleReportTiffScan,
} from "../_shared/agent-handlers/tiff.ts";
import { changedFields } from "../_shared/changed-fields.js";
import { type ParsedSku, parseSku } from "../_shared/sku-parser.ts";
import { extractSkuFolder } from "../_shared/style-grouping.ts";
import { isExcludedRelativePath, isJunkFile, isJunkPrefix } from "../_shared/path-filters.ts";
import { talentLikenessFromFilename } from "../_shared/talent-likeness.ts";
import { corsServe, err, json } from "../_shared/http.ts";
import { serviceClient } from "../_shared/service-client.ts";
import { centralKeyError, loadCentralPopdamKeys } from "../_shared/shared-ai-config.ts";
import {
  contentChanged,
  createHiresBackfillSelector,
  knownDimensions,
  needsHiresRender,
  PICTURE_OUT_OF_DATE,
  versionedPictureUrl,
} from "../_shared/hires-backfill.ts";
import { persistDamRenderCompletion } from "../_shared/dam-render-completion.ts";
import { okOrThrow, rowOrThrow } from "../_shared/db-result.ts";
import { writeWithRetry } from "../_shared/sg-render-completion.ts";
import { optionalNumber, optionalString, requireCanonicalRelativePath, requireExactString, requireNumber, requireString } from "../_shared/validators.ts";
import { findPagedMoveCandidate } from "../_shared/move-candidates.ts";
import { type FileIdentity, moveMatchTier } from "../_shared/file-identity.ts";
import { type DerivedMetadata, deriveMetadataFromPath, getCachedConfig } from "../_shared/metadata-derivation.ts";
import { type LicensingResolution, resolveAuthoritativeLicensing } from "../_shared/licensing-resolution.ts";
import { markAiIgnored } from "../_shared/mark-ai-ignored.ts";
import { agentRecordFailure, changeAgentRecord, changeAllAgentRecords } from "../_shared/agent-metadata.ts";
import { sha256Hex, toHex } from "../_shared/crypto.ts";
import {
  isActivePdfWork,
  isPdfBackfillAutoRecheckDue,
  isPdfBackfillComplete,
  isPdfRescanMode,
  isPdfRescanQuietHour,
  isPopSgPdfRestartDue,
  pdfBackfillAfterRecheck,
  pdfBackfillAgentType,
} from "../_shared/pdf-backfill-state.ts";
import { poolFromCentral } from "../_shared/central-pool.ts";
import { pdfVisionModels, pdfVisionModelToRun } from "../_shared/pdf-vision-models.ts";
import { parsePdfSheetFields } from "../_shared/pdf-sheet-fields.ts";
import { assertPopSgPdfVisionLease, transcribePopSgPdfPage, validatePopSgPdfPage } from "../_shared/popsg-pdf-vision.ts";
import {
  buildSgCrawlCompletionUpdate,
  buildSgIngestCompletionUpdate,
  hasMoreSgSearchDocuments,
  runScheduledSgRefresh,
  SG_REFRESH_TIMEOUT_RETRY_MS,
  SG_SCHEDULED_REFRESH_RETRY_MS,
  shouldRetrySgRefreshTimeout,
} from "../_shared/sg-crawl-state.ts";
import { parseCrawlSeenCount, parseCrawlUpsertIds } from "../_shared/sg-crawl-replies.ts";
import { failExhaustedSgRenderJobs, persistSgRenderCompletion, SG_RENDER_MAX_ATTEMPTS } from "../_shared/sg-render-completion.ts";
import { admitOldSheets, isBeforeScanCutoff } from "../_shared/old-sheets.ts";
import { assignStyleGroup, isStrayFile, STYLE_GROUP_ASSIGNMENT_COLUMNS, unassignStyleGroup } from "../_shared/style-group-assignment.ts";
import {
  AI_INHERITANCE_COLUMNS,
  inheritedAiFields,
  RETIRED_STALE_MARKER,
  type RetirementIdentity,
  revivalSeenAt,
  staleRetirementRefusal,
} from "../_shared/stale-asset-retirement.ts";
import { findArtworkCopies, IDENTITY_COLUMNS } from "../_shared/surviving-copy.ts";
import { storeDirBrowseReport } from "../_shared/dir-browse-report.ts";
import { handleRetireMissingAssets } from "../_shared/retire-missing-handler.ts";
import { mergeCompatAuditFlagged } from "../_shared/compat-audit-preview-merge.ts";
import { appendScanHistory, buildScanHistoryEntry, isExpiredSiblingScanRow, SCAN_HISTORY_KEY, TERMINAL_SCAN_STATUSES } from "../_shared/scan-history.ts";
import { emitIndexedWriteReceipt } from "../_shared/indexed-write-receipt.ts";
import { pickWindowsNasPassword } from "../_shared/windows-nas-password.ts";
import { handleClaimFactoryApprovalForms, handleCompleteFactoryApprovalForm } from "./factory-approval.ts";
import {
  reportResult,
  RESTORE_REQUEST_KEY,
  RESTORE_RESULT_KEY,
  snapshotCommands,
  VERSIONS_REQUEST_KEY,
  VERSIONS_RESULT_KEY,
} from "../_shared/snapshot-requests.ts";

// ── Agent auth via x-agent-key ──────────────────────────────────────

/** Log a 401 without ever recording keys, pairing codes, or deploy keys. */
function logAuth401(
  reason: string,
  action: string,
  body: Record<string, unknown> | null,
  extra: Record<string, unknown> = {},
): void {
  const b = body ?? {};
  console.warn("[agent-api 401]", {
    reason,
    action,
    agent_id: typeof b.agent_id === "string" ? b.agent_id : undefined,
    agent_name: typeof b.agent_name === "string" ? b.agent_name : undefined,
    ...extra,
  });
}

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

// ── Stored requests (admin_config) ──────────────────────────────────

async function readRequest(db: ReturnType<typeof serviceClient>, key: string): Promise<Record<string, unknown> | null> {
  const row = rowOrThrow(await db.from("admin_config").select("value").eq("key", key).maybeSingle(), key);
  return (row?.value as Record<string, unknown> | null | undefined) ?? null;
}

async function saveRequest(db: ReturnType<typeof serviceClient>, key: string, value: Record<string, unknown>): Promise<void> {
  okOrThrow(await db.from("admin_config").upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: "key" }), key);
}

// ── Route: register ─────────────────────────────────────────────────

// Security (#210): register is no longer an anonymous upsert. A new agent
// must obtain its key through the admin-issued pairing-code flow (`pair`).
// `register` only lets an already-registered agent (proven by its current
// x-agent-key) refresh its own row; it can never create a row, change its
// key, or take over another agent's name.
async function handleRegister(req: Request, body: Record<string, unknown>) {
  const agentName = requireString(body, "agent_name");
  const agentType = requireString(body, "agent_type");

  if (!["bridge", "windows-render"].includes(agentType)) {
    return err("agent_type must be 'bridge' or 'windows-render'");
  }

  const auth = await authenticateAgent(req, body, "register");
  if (auth instanceof Response) return auth;

  if (auth.agentType !== agentType) {
    return err("agent_type does not match the registered agent", 403);
  }

  const db = serviceClient();
  const update: Record<string, unknown> = { last_heartbeat: new Date().toISOString() };
  if (agentName !== auth.agentName) {
    const { data: clash, error: clashErr } = await db
      .from("agent_registrations")
      .select("id")
      .eq("agent_name", agentName)
      .maybeSingle();
    if (clashErr) return err(clashErr.message, 500);
    if (clash) return err("agent_name is already registered to another agent", 409);
    update.agent_name = agentName;
  }

  const { error } = await db
    .from("agent_registrations")
    .update(update)
    .eq("id", auth.agentId);

  if (error) return err(error.message, 500);
  return json({ ok: true, agent_id: auth.agentId });
}

// ── Route: heartbeat ────────────────────────────────────────────────

// A short, nonce-bound maintenance heartbeat must not consume work the caller
// cannot execute. Unknown/legacy callers retain normal command delivery.
function acceptedCommandDeferral(body: Record<string, unknown>, agentType: string, nowMs: number) {
  if (agentType !== "windows-render") return null;
  const request = body.command_deferral;
  if (!request || typeof request !== "object" || Array.isArray(request)) return null;
  const { nonce, expires_at } = request as Record<string, unknown>;
  if (
    typeof nonce !== "string" || !/^[a-f0-9]{32}$/.test(nonce) ||
    typeof expires_at !== "number" || !Number.isFinite(expires_at) ||
    expires_at <= nowMs || expires_at > nowMs + 5 * 60 * 1000
  ) return null;
  return { nonce, expires_at };
}

// Config keys needed by ALL agent types
const HEARTBEAT_CONFIG_KEYS_COMMON = [
  "SPACES_CONFIG",
  "RESOURCE_GUARD",
  "POLLING_CONFIG",
  "AUTO_SCAN_CONFIG",
  "WINDOWS_RENDER_MODE",
  "WINDOWS_RENDER_POLICY",
  "DO_SPACES_KEY",
  "DO_SPACES_SECRET",
];

// Config keys needed only by bridge agents (Linux/Docker)
const HEARTBEAT_CONFIG_KEYS_BRIDGE = [
  "NAS_FILE_ACTIVITY", // {url, token}: read-only "saved by" lookup on the office NAS (popdam3#1342)
  ...HEARTBEAT_CONFIG_KEYS_COMMON,
  "AGENT_UPDATE_REQUEST", // bridge-only: Windows agents use trigger_update in their own metadata
  "SCAN_ROOTS",
  "NAS_CONTAINER_MOUNT_ROOT",
  "NAS_HOST_PATH",
  "PATH_TEST_REQUEST",
  "DIR_BROWSE_REQUEST",
  "SNAPSHOT_VERSIONS_REQUEST",
  "SNAPSHOT_RESTORE_REQUEST",
  "SCAN_REQUEST",
  "SCAN_ALLOWED_SUBFOLDERS",
  "SCAN_MIN_DATE",
  "INGESTION_RULES",
  "STYLE_GUIDE_SCAN_ROOTS",
  "STYLE_GUIDE_CRAWL_REQUEST",
  // The six AI provider keys are NOT admin_config keys: they come only from the
  // central sealed store (core.ai_app_provider_key) — see loadCentralPopdamKeys.
  "OPENAI_ROUTE",
  "PDF_TEXT_SAMPLE_REQUEST",
  "PDF_BACKFILL",
  "AI_SENTINEL_SCAN_REQUEST",
  "BLANK_THUMB_CLEANUP_REQUEST",
];

// Config keys needed only by Windows render agents
const HEARTBEAT_CONFIG_KEYS_WINDOWS = [
  ...HEARTBEAT_CONFIG_KEYS_COMMON,
  "WINDOWS_AGENT_NAS_HOST",
  "WINDOWS_AGENT_NAS_SHARE",
  "WINDOWS_AGENT_NAS_USER",
  "WINDOWS_AGENT_NAS_PASS",
  "WINDOWS_AGENT_NAS_MOUNT_PATH",
  "WINDOWS_AGENT_SG_NAS_HOST",
  "WINDOWS_AGENT_SG_NAS_SHARE",
  "WINDOWS_AGENT_SG_NAS_MOUNT_PATH",
  "WINDOWS_AGENT_SG_NAS_USER",
  // WINDOWS_AGENT_SG_NAS_PASS is not in admin_config any more: it lives in Vault
  // and is read server-side through get_sg_nas_password() (shared-db#4168).
  "WINDOWS_AGENT_RENDER_CONCURRENCY",
  "WINDOWS_REPAIR_CODE",
  "PDF_TEXT_SAMPLE_REQUEST",
  "PDF_BACKFILL", // windows is now the primary full-library backfill processor
  "POPSG_PDF_BACKFILL", // trigger_popsg_pdf_backfill reads this key; absent = command always false
  "STYLE_GUIDE_CRAWL_REQUEST", // a crawl finished after the last PopSG PDF run restarts it (#107)
  // The six AI provider keys are NOT admin_config keys: they come only from the
  // central sealed store (core.ai_app_provider_key) — see loadCentralPopdamKeys.
  "OPENAI_ROUTE",
  "COMPAT_AUDIT_REQUEST", // windows-only: OCR runs on Windows agent to avoid NAS CPU load
  "COMPAT_AUDIT_PREVIEW_REQUEST",
];

function getConfigKeysForAgent(agentType: string): string[] {
  if (agentType === "windows-render") return HEARTBEAT_CONFIG_KEYS_WINDOWS;
  return HEARTBEAT_CONFIG_KEYS_BRIDGE; // bridge and unknown types
}

/** Commands an agent carries out once. The heartbeat that delivers one clears it. */
const ONE_SHOT_COMMANDS = ["trigger_update", "force_restart", "force_apply_update", "force_stop_jobs"] as const;

async function handleHeartbeat(
  body: Record<string, unknown>,
  agentId: string,
  agentType: string,
  agentName: string,
) {
  const commandDeferral = acceptedCommandDeferral(body, agentType, Date.now());
  const counters = body.counters as Record<string, unknown> | undefined;
  const lastError = optionalString(body, "last_error");
  const health = body.health as Record<string, unknown> | undefined;
  const versionInfo = body.version_info as Record<string, unknown> | undefined;
  const diagnostics = body.diagnostics as Record<string, unknown> | undefined;
  const logTail = Array.isArray(body.log_tail) ? (body.log_tail as string[]).slice(-LOG_TAIL_LINES) : undefined;
  // Indra OCR engine status from the Windows agent (startup check / self-provision).
  const ocrIndra = body.ocr_indra as Record<string, unknown> | undefined;
  const db = serviceClient();

  // ── Fetch agent metadata (needed for update) ──
  // Stop on a failed read: writing back a record built from nothing would erase
  // the agent's settings, history and pending commands (#2053).
  const { data: agent, error: agentErr } = await db
    .from("agent_registrations")
    .select("metadata")
    .eq("id", agentId)
    .maybeSingle();

  if (agentErr) return agentRecordFailure("heartbeat", agentId, agentErr);
  if (!agent) return err("Agent not found", 404);

  const metadata = (agent.metadata as Record<string, unknown>) || {};

  // Append to counter history (keep last 60)
  const history = Array.isArray(metadata.counter_history) ? (metadata.counter_history as unknown[]) : [];
  history.push({ ts: new Date().toISOString(), ...counters });
  if (history.length > COUNTER_HISTORY_LIMIT) history.splice(0, history.length - COUNTER_HISTORY_LIMIT);

  // Send only the keys the heartbeat owns. An undefined value is left out, so a section the
  // agent did not report keeps its stored value. Agents send no last_error when all is well.
  const nowIso = new Date().toISOString();
  const previousVersion = metadata.version_info as Record<string, unknown> | undefined;
  const record = await changeAgentRecord(db, "heartbeat", agentId, {
    heartbeatAt: nowIso,
    set: {
      last_counters: counters,
      last_error: lastError,
      last_error_at: lastError ? nowIso : null,
      counter_history: history,
      // Version info — works for both bridge and windows agents
      version_info: versionInfo
        ? {
          image_tag: versionInfo.image_tag ?? null,
          version: versionInfo.version ?? null,
          build_sha: versionInfo.build_sha ?? null,
          update_available: versionInfo.update_available ?? null,
          latest_version: versionInfo.latest_version ?? null,
          last_update_check: versionInfo.last_update_check ?? null,
          updating: versionInfo.updating ?? false,
          update_error: versionInfo.update_error ?? null,
          // What the Windows agent runs on; a self-update never changes it (#2184).
          runtime_id: versionInfo.runtime_id ?? null,
          node_version: versionInfo.node_version ?? null,
          installer_needed: versionInfo.installer_needed ?? null,
          last_reported_at: nowIso,
          // Only update deployed_at when the version actually changes
          deployed_at: versionInfo.version !== previousVersion?.version ? nowIso : (previousVersion?.deployed_at ?? nowIso),
        }
        : undefined,
      // Structured health payload from Windows agent preflight
      health: health
        ? {
          healthy: health.healthy ?? false,
          nas_healthy: health.nasHealthy ?? false,
          last_preflight_error: health.lastPreflightError ?? null,
          last_preflight_at: health.lastPreflightAt ?? null,
        }
        : undefined,
      // Diagnostics from bridge agent (mount root, scan roots, etc.)
      diagnostics: diagnostics ? { ...diagnostics, last_reported_at: nowIso } : undefined,
      // Recent log lines from Windows agent — stored for remote viewing
      log_tail: logTail,
      // Indra OCR status from the Windows agent
      ocr_indra: ocrIndra && typeof ocrIndra === "object" ? ocrIndra : undefined,
    },
  });
  if (record instanceof Response) return record;

  // ── PARALLELIZED: Fetch config, cleanup tokens, get windows agents, and render queue count ──
  const now = new Date();

  const [configResult, _tokenCleanup, _queuePrune, windowsAgentsResult, renderQueueResult] = await Promise.all([
    // 1. Fetch cloud config — only keys relevant to this agent type
    db.from("admin_config")
      .select("key, value")
      .in("key", getConfigKeysForAgent(agentType)),

    // 2. Cleanup expired/used bootstrap tokens (fire-and-forget style, errors non-fatal)
    (async () => {
      try {
        const tokenRow = rowOrThrow(
          await db
            .from("admin_config")
            .select("value")
            .eq("key", "WINDOWS_BOOTSTRAP_TOKEN")
            .maybeSingle(),
          "the bootstrap token",
        );

        if (tokenRow) {
          const tokenVal = tokenRow.value as Record<string, unknown>;
          if (tokenVal) {
            const isExpired = tokenVal.expires_at && new Date(tokenVal.expires_at as string).getTime() < Date.now();
            const isUsed = tokenVal.used === true;
            if (isExpired || isUsed) {
              okOrThrow(await db.from("admin_config").delete().eq("key", "WINDOWS_BOOTSTRAP_TOKEN"), "the bootstrap token");
            }
          }
        }
      } catch (cleanupErr) {
        console.error("Bootstrap token cleanup failed:", cleanupErr);
      }
    })(),

    // 2b. Prune hourly per warm instance and retry failures after five minutes.
    (async () => {
      const now = Date.now();
      if (now < nextRenderPruneAt) return;
      nextRenderPruneAt = now + RENDER_PRUNE_INTERVAL_MS;
      try {
        const { error } = await db.from("render_queue")
          .delete()
          .in("status", ["completed", "failed"])
          .lt("created_at", new Date(now - 3 * 24 * 60 * 60 * 1000).toISOString());
        if (error) throw error;
      } catch (pruneErr) {
        nextRenderPruneAt = Date.now() + RENDER_PRUNE_RETRY_MS;
        console.error("render_queue prune failed:", pruneErr);
      }
    })(),

    // 3. Windows agent health check
    db.from("agent_registrations")
      .select("agent_type, last_heartbeat, metadata")
      .eq("agent_type", "windows-render"),

    // 4. Pending render jobs count
    db.from("render_queue")
      .select("*", { count: "exact", head: true })
      .in("status", ["pending", "claimed", "processing"]),
  ]);

  // Without its settings an agent would be told to use blank ones, and without the
  // Windows agents their work would move to the bridge. Nothing is consumed yet, so
  // the agent keeps what it has and checks in again.
  const configRows = rowOrThrow(configResult, "the agent settings");
  const windowsAgents = rowOrThrow(windowsAgentsResult, "the Windows agents") || [];
  if (renderQueueResult.error) console.error("render_queue count failed:", renderQueueResult.error.code);

  // Process config rows
  const configMap: Record<string, unknown> = {};
  for (const row of configRows || []) {
    configMap[row.key] = row.value;
  }
  if (agentType === "windows-render") {
    const { data: sgPass, error: sgPassErr } = await db.rpc("get_sg_nas_password");
    if (sgPassErr) console.error("get_sg_nas_password failed:", sgPassErr.message);
    else configMap.WINDOWS_AGENT_SG_NAS_PASS = typeof sgPass === "string" ? sgPass : "";
    // Z: (mac share) password: Vault-backed once shared-db migration
    // 20261014043757 is live. Falls back to the admin_config row when the RPC
    // errors or returns empty, so the render agent keeps working until cutover removes the row.
    const { data: zPass, error: zPassErr } = await db.rpc("get_render_z_nas_password");
    if (zPassErr) console.error("get_render_z_nas_password failed:", zPassErr.message);
    else configMap.WINDOWS_AGENT_NAS_PASS = pickWindowsNasPassword(zPass, configMap.WINDOWS_AGENT_NAS_PASS);

    // Each finished PopSG crawl can add or change PDFs. Restart a finished extraction once
    // per crawl; the claim call finds the new or changed ones and completes at once if none.
    if (isPopSgPdfRestartDue(configMap.POPSG_PDF_BACKFILL, configMap.STYLE_GUIDE_CRAWL_REQUEST)) {
      const nowIso = new Date().toISOString();
      const next = {
        ...(configMap.POPSG_PDF_BACKFILL as Record<string, unknown>),
        status: "running",
        started_at: nowIso,
        completed_at: null,
        processed: 0,
        refused: 0,
        auto_started: true,
      };
      const { data: moved, error: moveErr } = await db.from("admin_config")
        .update({ value: next, updated_at: nowIso })
        .eq("key", "POPSG_PDF_BACKFILL")
        .eq("value->>status", "completed")
        .select("key");
      if (moveErr) console.error("PopSG PDF auto-restart failed:", moveErr.message);
      else if (moved?.length) configMap.POPSG_PDF_BACKFILL = next;
    }
  }

  // Spaces
  const spacesConfig = (configMap.SPACES_CONFIG as Record<string, string>) || {};

  // Scanning
  const scanRoots = (configMap.SCAN_ROOTS as string[]) || [];
  const pollingConfig = (configMap.POLLING_CONFIG as Record<string, number>) || {};

  // Resource Guard
  const guard = (configMap.RESOURCE_GUARD as Record<string, unknown>) || {};
  const schedules = guard.schedules as Array<Record<string, unknown>> | undefined;

  let resourceDirectives: Record<string, unknown> = {
    cpu_percentage_limit: guard.default_cpu_shares ?? 50,
    memory_limit_mb: guard.default_memory_limit_mb ?? 512,
    concurrency: guard.default_thumb_concurrency ?? 2,
  };

  if (schedules && schedules.length > 0) {
    const dayOfWeek = now.getUTCDay();
    const hour = now.getUTCHours();

    for (const sched of schedules) {
      const days = sched.days as number[] | undefined;
      const startHour = sched.start_hour as number | undefined;
      const endHour = sched.end_hour as number | undefined;

      if (
        days &&
        days.includes(dayOfWeek) &&
        startHour !== undefined &&
        endHour !== undefined &&
        hour >= startHour &&
        hour < endHour
      ) {
        resourceDirectives = {
          cpu_percentage_limit: sched.cpu_shares ?? resourceDirectives.cpu_percentage_limit,
          memory_limit_mb: sched.memory_limit_mb ?? resourceDirectives.memory_limit_mb,
          concurrency: sched.thumb_concurrency ?? resourceDirectives.concurrency,
        };
        break;
      }
    }
  }

  // ── Commands (abort/stop from the agent record as just saved) ──
  const scanAbort = record.scan_abort === true;
  const forceStop = record.force_stop === true;

  // ── Durable scan request from admin_config ──
  const scanRequest = configMap.SCAN_REQUEST as Record<string, unknown> | undefined;
  let forceScan = false;
  let scanSessionId: string | null = null;

  const isPending = scanRequest?.status === "pending";
  // Also re-trigger if the request was claimed by THIS agent but the scan never started
  // (e.g. agent restarted after claiming — common after a container rebuild).
  const isOrphanedClaim = scanRequest?.status === "claimed" && scanRequest?.claimed_by === agentId;

  const startsScan = !!scanRequest &&
    (isPending || isOrphanedClaim) &&
    (!scanRequest.target_agent_id ||
      scanRequest.target_agent_id === agentId) &&
    !forceStop &&
    agentType === "bridge";

  // ── Clear the commands this response delivers, so they fire once ──
  // Before anything else is claimed: if this fails, nothing was consumed and the next
  // check-in delivers it all. Clear only flags seen above. One set since then stays for
  // the next check-in, including a Stop that arrives while a scan is being started.
  const delivered = commandDeferral ? [] : ONE_SHOT_COMMANDS.filter((command) => record[command] === true);
  const cleared: string[] = startsScan && scanAbort ? [...delivered, "scan_abort"] : delivered;
  if (cleared.length > 0) {
    const result = await changeAgentRecord(db, "heartbeat", agentId, {
      set: Object.fromEntries(cleared.map((flag) => [flag, false])),
      unset: cleared.includes("trigger_update") ? ["update_requested_by", "update_requested_at"] : [],
    });
    if (result instanceof Response) return result;
  }

  // A command goes out only when its claim was saved. Otherwise the request stays as it
  // is and the next check-in delivers it. Never throw here: one-shot commands are cleared.
  const saved = (key: string, result: { error: { code?: string } | null }): boolean => {
    if (result.error) console.error(`[heartbeat] ${key} not saved, so not delivered now:`, result.error.code);
    return !result.error;
  };
  const claim = async (key: string, value: Record<string, unknown>): Promise<boolean> =>
    saved(key, await db.from("admin_config").upsert({ key, value, updated_at: new Date().toISOString() }));

  if (startsScan) {
    let claimed = true;
    if (isPending) {
      // Claim the pending request
      const claimedValue = {
        ...scanRequest,
        status: "claimed",
        claimed_by: agentId,
        claimed_at: new Date().toISOString(),
      };
      claimed = saved(
        "SCAN_REQUEST",
        await db
          .from("admin_config")
          .update({
            value: claimedValue,
            updated_at: new Date().toISOString(),
          })
          .eq("key", "SCAN_REQUEST"),
      );
    }
    // For orphaned claims: leave status as "claimed" — just re-deliver force_scan command

    if (claimed) {
      forceScan = true;
      scanSessionId = scanRequest.request_id as string;
    }
  }

  // ── Path test request ──
  const pathTestRequest = configMap.PATH_TEST_REQUEST as Record<string, unknown> | undefined;

  let testPaths: {
    request_id: string;
    container_mount_root: string;
    scan_roots: string[];
  } | null = null;

  if (pathTestRequest && pathTestRequest.status === "pending") {
    testPaths = {
      request_id: pathTestRequest.request_id as string,
      container_mount_root: (configMap.NAS_CONTAINER_MOUNT_ROOT as string) || "",
      scan_roots: scanRoots,
    };
  }

  // ── Dir browse request ──
  const dirBrowseRequest = configMap.DIR_BROWSE_REQUEST as Record<string, unknown> | undefined;
  let browseDir: { request_id: string; path: string } | null = null;
  if (dirBrowseRequest && dirBrowseRequest.status === "pending") {
    browseDir = {
      request_id: dirBrowseRequest.request_id as string,
      path: (dirBrowseRequest.path as string) || "",
    };
  }

  // ── Auto-scan config ──
  const autoScanConfig = (configMap.AUTO_SCAN_CONFIG as {
    enabled: boolean;
    interval_hours: number;
  }) || { enabled: false, interval_hours: 6 };

  // ── Update command from admin ──
  const updateRequest = configMap.AGENT_UPDATE_REQUEST as Record<string, unknown> | undefined;
  let checkUpdate = false;
  let applyUpdate = false;

  if (agentType === "bridge" && updateRequest && updateRequest.requested_at) {
    const requestAge = Date.now() - new Date(updateRequest.requested_at as string).getTime();
    // Delivered once: cleared first, and not delivered when it could not be cleared.
    if (requestAge < REQUEST_AGE_MS && saved("AGENT_UPDATE_REQUEST", await db.from("admin_config").delete().eq("key", "AGENT_UPDATE_REQUEST"))) {
      checkUpdate = updateRequest.action === "check";
      applyUpdate = updateRequest.action === "apply";
    }
  }

  // ── Windows agent health + pending render jobs ──
  let windowsHealthy = false;
  // Backfill-capable: a healthy Windows agent running >= 0.16.0 (the version that added the
  // full-library backfill loop). Gating the backfill routing on this makes the cutover from
  // the bridge agent automatic and gap-free — the bridge keeps doing it until the Windows
  // agent has actually self-updated to a capable build.
  let windowsBackfillCapable = false;
  let windowsRescanCapable = false;
  const versionGte = (v: string | undefined, target: [number, number, number]): boolean => {
    if (!v) return false;
    const p = v.split(".").map((n) => parseInt(n, 10));
    for (let i = 0; i < 3; i++) {
      const a = p[i] ?? 0;
      if (a > target[i]) return true;
      if (a < target[i]) return false;
    }
    return true;
  };
  if (windowsAgents.length > 0) {
    for (const wa of windowsAgents as Record<string, unknown>[]) {
      const lastHb = wa.last_heartbeat ? new Date(wa.last_heartbeat as string).getTime() : 0;
      if (lastHb === 0 || now.getTime() - lastHb > WINDOWS_OFFLINE_MS) continue;
      const wMeta = (wa.metadata as Record<string, unknown>) || {};
      const wHealth = wMeta.health as Record<string, unknown> | undefined;
      if (wHealth?.healthy !== true) continue;
      windowsHealthy = true;
      const vInfo = wMeta.version_info as Record<string, unknown> | undefined;
      if (versionGte(vInfo?.version as string | undefined, [0, 16, 0])) windowsBackfillCapable = true;
      if (versionGte(vInfo?.version as string | undefined, [0, 17, 0]) && (wMeta.ocr_indra as Record<string, unknown> | undefined)?.state === "ready") {
        windowsRescanCapable = true;
      }
    }
  }

  // New tech packs / licensing sheets keep arriving after a backfill finishes; nothing
  // else restarts it. Hourly, re-count and restart a finished run when new ones exist.
  // Runs on whichever agent would do the reading, so a Windows outage does not stop it.
  const finishedBackfill = configMap.PDF_BACKFILL as Record<string, unknown> | undefined;
  if (
    finishedBackfill && agentType === pdfBackfillAgentType(windowsBackfillCapable) &&
    isPdfBackfillAutoRecheckDue(finishedBackfill, new Date())
  ) {
    const { data: remainingCount, error: remainingErr } = await db.rpc("count_pdf_backfill_remaining");
    if (remainingErr) console.error("PDF backfill auto re-check count failed:", remainingErr.message);
    const checkedAt = new Date();
    const remaining = remainingErr ? null : Number(remainingCount ?? 0);
    const next = pdfBackfillAfterRecheck(finishedBackfill, remaining, checkedAt);
    // Only move the finished run we read: a newer manual Start has another completed_at.
    let move = db.from("admin_config")
      .update({ value: next, updated_at: checkedAt.toISOString() })
      .eq("key", "PDF_BACKFILL")
      .eq("value->>status", "completed");
    move = typeof finishedBackfill.completed_at === "string"
      ? move.eq("value->>completed_at", finishedBackfill.completed_at)
      : move.is("value->>completed_at", null);
    const { data: moved, error: moveErr } = await move.select("key");
    if (moveErr) console.error("PDF backfill auto re-check update failed:", moveErr.message);
    else if (moved?.length) {
      configMap.PDF_BACKFILL = next;
      if (remaining) console.log(`[heartbeat] PDF backfill auto-started for ${remaining} new PDFs`);
    }
  }

  const pendingRenderJobs = renderQueueResult.count ?? 0;

  // ── PDF text sample claim/dispatch ──
  let pdfTextSampleCommand: Record<string, unknown> = {};
  const sampleReq = configMap.PDF_TEXT_SAMPLE_REQUEST as Record<string, unknown> | undefined;
  if (!commandDeferral && sampleReq && sampleReq.status === "pending") {
    const policy = (configMap.WINDOWS_RENDER_POLICY as Record<string, unknown> | null) || null;
    const policyMode = (policy?.mode as string) || "primary";
    const requireWindowsHealthy = policy?.require_windows_healthy === true;

    let targetAgentType: string;
    if (policyMode === "fallback_only") {
      targetAgentType = "bridge";
    } else if (requireWindowsHealthy && !windowsHealthy) {
      targetAgentType = "bridge";
    } else {
      targetAgentType = "windows-render";
    }

    const forceTargetType = sampleReq.force_bridge === true ? "bridge" : targetAgentType;
    if (agentType === forceTargetType) {
      const nowIso = new Date().toISOString();
      const assets = Array.isArray(sampleReq.assets) ? (sampleReq.assets as unknown[]) : [];
      const claimedSampleReq: Record<string, unknown> = {
        ...sampleReq,
        status: "processing",
        claimed_by_agent_id: agentId,
        claimed_by_agent_name: agentName,
        claimed_at: nowIso,
        progress: {
          processed: 0,
          total: assets.length,
          current_file: null,
          current_step: "starting",
          file_results: [],
          updated_at: nowIso,
        },
      };

      if (await claim("PDF_TEXT_SAMPLE_REQUEST", claimedSampleReq)) {
        pdfTextSampleCommand = {
          trigger_pdf_text_sample: true,
          pdf_text_sample_assets: assets,
        };
      }
    }
  }

  // ── Compat audit claim/dispatch ──
  // Only dispatched to Windows render agents — OCR via Tesseract would spike CPU on Synology NAS.
  let compatAuditCommand: Record<string, unknown> = {};
  if (agentType === "windows-render" && !commandDeferral) {
    const auditReq = configMap.COMPAT_AUDIT_REQUEST as Record<string, unknown> | undefined;
    if (auditReq && auditReq.status === "pending") {
      const nowIso = new Date().toISOString();
      const claimedReq: Record<string, unknown> = {
        ...auditReq,
        status: "processing",
        claimed_by_agent_id: agentId,
        claimed_at: nowIso,
      };
      if (await claim("COMPAT_AUDIT_REQUEST", claimedReq)) compatAuditCommand = { audit_compat_thumbnails: true };
    } else {
      // Preview scan (all batches, no clearing — reports which would be flagged so user can confirm)
      const previewReq = configMap.COMPAT_AUDIT_PREVIEW_REQUEST as Record<string, unknown> | undefined;
      const previewStale = previewReq?.status === "processing" && previewReq?.claimed_at &&
        (Date.now() - new Date(previewReq.claimed_at as string).getTime()) > 5 * 60 * 1000;
      if (previewReq && (previewReq.status === "pending" || previewStale)) {
        const nowIso = new Date().toISOString();
        const claimedPreview = { ...previewReq, status: "processing", claimed_by_agent_id: agentId, claimed_at: nowIso };
        if (await claim("COMPAT_AUDIT_PREVIEW_REQUEST", claimedPreview)) compatAuditCommand = { audit_compat_preview: true };
      }
    }
  }

  // ── AI Sentinel Scan claim/dispatch ──
  let aiSentinelScanCommand: Record<string, unknown> = {};
  if (agentType === "bridge") {
    const scanReq = configMap.AI_SENTINEL_SCAN_REQUEST as Record<string, unknown> | undefined;
    if (scanReq?.status === "scanning") {
      const nowIso = new Date().toISOString();
      const assets = (scanReq.batch as unknown[]) ?? [];
      if (await claim("AI_SENTINEL_SCAN_REQUEST", { ...scanReq, status: "claimed", claimed_by_agent_id: agentId, claimed_at: nowIso })) {
        aiSentinelScanCommand = { trigger_ai_sentinel_scan: true, ai_sentinel_scan_assets: assets };
      }
    } else if (scanReq?.status === "claimed") {
      // Reset stale claims (agent died mid-batch)
      const claimedAt = scanReq.claimed_at as string | undefined;
      if (claimedAt && Date.now() - new Date(claimedAt).getTime() > 10 * 60 * 1000) {
        await claim("AI_SENTINEL_SCAN_REQUEST", { ...scanReq, status: "scanning", claimed_by_agent_id: null, claimed_at: null });
      }
    }
  }

  // ── Blank thumbnail cleanup claim/dispatch ──
  let blankThumbCleanupCommand: Record<string, unknown> = {};
  if (agentType === "bridge") {
    const cleanupReq = configMap.BLANK_THUMB_CLEANUP_REQUEST as Record<string, unknown> | undefined;
    if (cleanupReq?.status === "scanning") {
      const nowIso = new Date().toISOString();
      const assets = (cleanupReq.batch as unknown[]) ?? [];
      if (await claim("BLANK_THUMB_CLEANUP_REQUEST", { ...cleanupReq, status: "claimed", claimed_by_agent_id: agentId, claimed_at: nowIso })) {
        blankThumbCleanupCommand = { trigger_blank_thumb_cleanup: true, blank_thumb_cleanup_assets: assets };
      }
    } else if (cleanupReq?.status === "claimed") {
      const claimedAt = cleanupReq.claimed_at as string | undefined;
      if (claimedAt && Date.now() - new Date(claimedAt).getTime() > 10 * 60 * 1000) {
        await claim("BLANK_THUMB_CLEANUP_REQUEST", { ...cleanupReq, status: "scanning", claimed_by_agent_id: null, claimed_at: null });
      }
    }
  }

  // The repair code works once, so it is cleared before it is delivered.
  if (
    !commandDeferral && configMap.WINDOWS_REPAIR_CODE &&
    !saved("WINDOWS_REPAIR_CODE", await db.from("admin_config").delete().eq("key", "WINDOWS_REPAIR_CODE"))
  ) delete configMap.WINDOWS_REPAIR_CODE;

  // ── Build response ──
  const responsePayload = {
    ok: true,
    config: {
      do_spaces: {
        key: (configMap.DO_SPACES_KEY as string) || "",
        secret: (configMap.DO_SPACES_SECRET as string) || "",
        bucket: spacesConfig.bucket_name || spacesConfig.bucket || "popdam",
        region: spacesConfig.region || "nyc3",
        endpoint: spacesConfig.endpoint || "https://nyc3.digitaloceanspaces.com",
        public_base_url: spacesConfig.public_base_url ||
          "https://popdam.nyc3.digitaloceanspaces.com",
      },
      scanning: {
        container_mount_root: (configMap.NAS_CONTAINER_MOUNT_ROOT as string) || "",
        nas_host_path: (configMap.NAS_HOST_PATH as string) || "",
        roots: scanRoots,
        batch_size: (guard.batch_size as number) || pollingConfig.batch_size || DEFAULT_BATCH_SIZE,
        scan_min_date: (configMap.SCAN_MIN_DATE as string) || null,
        allowed_subfolders: (configMap.SCAN_ALLOWED_SUBFOLDERS as string[]) || [],
        ingestion_rules: (configMap.INGESTION_RULES as { rules?: unknown } | undefined)?.rules ?? [],
        adaptive_polling: {
          idle_seconds: pollingConfig.idle_seconds ?? ADAPTIVE_IDLE_SECONDS,
          active_seconds: pollingConfig.active_seconds ?? ADAPTIVE_ACTIVE_SECONDS,
        },
      },
      resource_guard: resourceDirectives,
      auto_scan: autoScanConfig,
      windows_render_mode: (configMap.WINDOWS_RENDER_MODE as string) || "fallback_only",
      // Scoped, read-only key (synology-monitor nas-api /file-activity only), popdam3#1342.
      nas_file_activity: agentType === "bridge" ? (configMap.NAS_FILE_ACTIVITY as Record<string, unknown>) ?? null : null,
      windows_render_policy: (configMap.WINDOWS_RENDER_POLICY as Record<string, unknown>) || null,
      windows_healthy: windowsHealthy,
      pending_render_jobs: pendingRenderJobs ?? 0,
      windows_agent: {
        nas_host: (configMap.WINDOWS_AGENT_NAS_HOST as string) || "",
        nas_share: (configMap.WINDOWS_AGENT_NAS_SHARE as string) || "",
        nas_username: (configMap.WINDOWS_AGENT_NAS_USER as string) || "",
        nas_password: (configMap.WINDOWS_AGENT_NAS_PASS as string) || "",
        nas_mount_path: (configMap.WINDOWS_AGENT_NAS_MOUNT_PATH as string) || "",
        sg_nas_host: (configMap.WINDOWS_AGENT_SG_NAS_HOST as string) || "",
        sg_nas_share: (configMap.WINDOWS_AGENT_SG_NAS_SHARE as string) || "",
        sg_nas_mount_path: (configMap.WINDOWS_AGENT_SG_NAS_MOUNT_PATH as string) || "",
        sg_nas_username: (configMap.WINDOWS_AGENT_SG_NAS_USER as string) || "",
        sg_nas_password: (configMap.WINDOWS_AGENT_SG_NAS_PASS as string) || "",
        render_concurrency: parseInt((configMap.WINDOWS_AGENT_RENDER_CONCURRENCY as string) || "0") || 0,
      },
      style_guide_scanning: {
        roots: (configMap.STYLE_GUIDE_SCAN_ROOTS as string[]) || [],
      },
      helper_root_mappings: ((configMap.SCAN_ROOTS as string[]) || []).map((r: string) => {
        const name = r.replace(/\/+$/, "").split("/").pop() || r;
        return { root_id: name, display_name: name, server_path: r };
      }),
      ai: await (async () => {
        // Central-only: provider keys come ONLY from core.ai_app_provider_key. A missing or
        // undecryptable key is delivered as "" plus a named status, so agents fail loudly
        // instead of silently keeping a stale key.
        const central = await loadCentralPopdamKeys(serviceClient());
        const sharedRuntime = central.runtime;
        const sharedKeys = central.keys;
        const sharedTaskModels: Record<string, string> = {};
        for (const a of sharedRuntime?.assignments ?? []) {
          if (a.feature_key && a.primary_model) sharedTaskModels[a.feature_key] = a.primary_model;
          if (a.feature_key === "vision_tagging") {
            // Portal owns vision_tagging: a cleared fallback/pin must override legacy values.
            sharedTaskModels.vision_tagging_fallback = a.fallback_model || "";
            sharedTaskModels.vision_tagging_provider = a.provider_pin || "";
          }
        }
        const pdfModels = pdfVisionModels(sharedRuntime?.assignments);
        // Model Pool enforcement: an unticked model is never handed to an agent.
        // It is blanked (the agent then fails loudly with "no model") and named in
        // model_pool_refusals; newer agents also check model_pool themselves.
        const deliveredTaskModels: Record<string, string> = {
          ...sharedTaskModels,
          pdf_extraction_fallback: pdfModels.fallback,
        };
        const deliveredPdf = pdfModels.sample ? { ai_vision_model_id: pdfModels.sample } : null;
        const modelPool = poolFromCentral(sharedRuntime?.pool, [...Object.values(deliveredTaskModels), pdfModels.sample]);
        const modelPoolRefusals: string[] = [];
        for (const [task, model] of unpooledAssignments(deliveredTaskModels, modelPool)) {
          // The PDF primary keeps its id: agents refuse it themselves from model_pool, and a
          // blank would read as "nothing chosen" and hide the refusal.
          if (task !== "pdf_extraction") deliveredTaskModels[task] = "";
          modelPoolRefusals.push(modelPoolRefusal(model, modelPool) ?? model);
        }
        const pdfRefusal = pdfModels.sample ? modelPoolRefusal(pdfModels.sample, modelPool) : null;
        if (pdfRefusal) modelPoolRefusals.push(pdfRefusal);
        return {
          anthropic_api_key: sharedKeys.get("anthropic") || "",
          google_ai_api_key: sharedKeys.get("google") || "",
          openai_api_key: sharedKeys.get("openai") || "",
          openrouter_api_key: sharedKeys.get("openrouter") || "",
          // "openrouter" sends openai/* models via OpenRouter; anything else = OpenAI direct.
          openai_route: (configMap.OPENAI_ROUTE as string) === "openrouter" ? "openrouter" : "direct",
          // The Meta key is never sent: agents use transcribe-pdf-page / transcribe-style-guide-pdf-page.
          scaledown_api_key: sharedKeys.get("scaledown") || "",
          // Every Luna/Haiku call goes through Straitly (owner decision 2026-12-11).
          straitly_api_key: sharedKeys.get("straitly") || "",
          // Per-provider central key status: ok | missing | unseal_failed | no_secret | rpc_failed.
          key_status: central.status,
          key_errors: Object.fromEntries(
            Object.entries(central.status).filter(([, st]) => st !== "ok").map(([p, st]) => [p, centralKeyError(p, st)]),
          ),
          // Retired catalog; kept empty because released agents read the field.
          models: [],
          ai_task_models: deliveredTaskModels,
          pdf_extraction: pdfRefusal ? { ...(deliveredPdf ?? {}), ai_vision_model_id: "" } : deliveredPdf,
          model_pool: modelPool,
          model_pool_refusals: modelPoolRefusals,
        };
      })(),
    },
    ...(commandDeferral ? { command_deferral: commandDeferral } : {}),
    commands: commandDeferral ? {} : {
      force_scan: forceScan,
      scan_session_id: scanSessionId,
      abort_scan: scanAbort || forceStop,
      test_paths: testPaths,
      browse_dir: browseDir,
      ...(agentType === "bridge" ? snapshotCommands(configMap) : {}),
      check_update: checkUpdate,
      apply_update: applyUpdate,
      trigger_update: record.trigger_update === true,
      force_restart: record.force_restart === true,
      force_apply_update: record.force_apply_update === true,
      force_stop_jobs: record.force_stop_jobs === true,
      repair_pairing_code: (configMap.WINDOWS_REPAIR_CODE as string) || null,
      trigger_style_guide_crawl: (() => {
        // Deliver crawl command if a pending request exists and agent is a bridge
        if (agentType !== "bridge") return false;
        const crawlReq = configMap.STYLE_GUIDE_CRAWL_REQUEST as Record<string, unknown> | undefined;
        if (!crawlReq) return false;
        return crawlReq.status === "pending" || (crawlReq.status === "claimed" && crawlReq.claimed_by === agentId);
      })(),
      ...pdfTextSampleCommand,
      ...compatAuditCommand,
      ...aiSentinelScanCommand,
      ...blankThumbCleanupCommand,
      // PDF backfill: prefer the Windows render agent (keeps all text-extraction CPU off
      // the Synology); fall back to the bridge agent only when no healthy Windows agent is
      // available, so the backfill still proceeds if the Windows VM is down.
      trigger_pdf_backfill: (() => {
        const bf = configMap.PDF_BACKFILL as Record<string, unknown> | undefined;
        if (bf?.status !== "running") return false;
        // The rescan needs the Windows build that OCRs with Indra only; it never moves to the bridge.
        if (isPdfRescanMode(bf)) return agentType === "windows-render" && windowsRescanCapable;
        // Prefer the Windows agent once it's actually capable; otherwise the bridge keeps it.
        return agentType === pdfBackfillAgentType(windowsBackfillCapable);
      })(),
      trigger_popsg_pdf_backfill: (() => {
        const sg = configMap.POPSG_PDF_BACKFILL as Record<string, unknown> | undefined;
        const dam = configMap.PDF_BACKFILL as Record<string, unknown> | undefined;
        return agentType === "windows-render" && sg?.status === "running" && dam?.status !== "running";
      })(),
    },
  };

  return json(responsePayload);
}

// ── Style group assignment helper ────────────────────────────────────

function buildSkuFields(
  parsed: ParsedSku | null,
  licensing: LicensingResolution,
): Record<string, unknown> {
  const skuFields: Record<string, unknown> = parsed
    ? {
      sku: parsed.sku,
      mg01_code: parsed.mg01_code,
      mg01_name: parsed.mg01_name,
      mg02_code: parsed.mg02_code,
      mg02_name: parsed.mg02_name,
      mg03_code: parsed.mg03_code,
      mg03_name: parsed.mg03_name,
      size_code: parsed.size_code,
      size_name: parsed.size_name,
      sku_sequence: parsed.sku_sequence,
      division_code: parsed.division_code,
      division_name: parsed.division_name,
      // NOTE: is_licensed is intentionally EXCLUDED here.
      // ERP decides is_licensed when it knows the item; the folder flag is the fallback (#596).
    }
    : {};
  // Licensing fields come from the authoritative ColdLion item mirror, never
  // from filename character positions or folders. Explicit nulls clear stale
  // guesses when the source has no answer.
  skuFields.licensor_id = licensing.licensor_id;
  skuFields.property_id = licensing.property_id;
  skuFields.licensor_code = licensing.licensor_code;
  skuFields.licensor_name = licensing.licensor_name;
  skuFields.property_code = licensing.property_code;
  skuFields.property_name = licensing.property_name;
  return skuFields;
}

async function assignToStyleGroup(
  relativePath: string,
  assetId: string,
  skuFields: Record<string, unknown>,
  derived: Pick<DerivedMetadata, "is_licensed">,
  licensing: LicensingResolution,
  db: ReturnType<typeof serviceClient>,
  existing?: { styleGroupId: string | null; group?: Record<string, unknown> | null },
  membershipOnly = false,
): Promise<void> {
  try {
    const sku = extractSkuFolder(relativePath);
    if (!sku) {
      // A path that yields no SKU must not keep a style group: the stale group
      // resolves the wrong licensor for the asset in the DAM libraries
      // (reconciler direction 1b) until the nightly rebuild would clear it.
      if (existing?.styleGroupId) await unassignStyleGroup(db, assetId);
      return;
    }

    // Derive folder_path as the path up to and including the SKU folder
    const parts = relativePath.split("/");
    const skuIdx = parts.lastIndexOf(sku);
    const folderPath = skuIdx >= 0 ? parts.slice(0, skuIdx + 1).join("/") : parts.slice(0, -1).join("/");

    // Keep style_groups licensing aligned with ERP-first licensing rule (#596)
    // An old sheet joins its group without rewriting the group's current details.
    const groupFields: Record<string, unknown> = membershipOnly ? { sku } : {
      sku,
      folder_path: folderPath,
      // Licensing is written only when ERP answered for this file; a file whose
      // name has no style number (e.g. a tech-pack PDF) must not blank its group.
      ...(licensing.is_licensed != null
        ? {
          is_licensed: licensing.is_licensed,
          licensor_id: licensing.licensor_id,
          licensor_code: skuFields.licensor_code ?? null,
          licensor_name: skuFields.licensor_name ?? null,
          property_id: licensing.property_id,
          property_code: skuFields.property_code ?? null,
          property_name: skuFields.property_name ?? null,
        }
        : {}),
      division_code: skuFields.division_code ?? null,
      division_name: skuFields.division_name ?? null,
      mg01_code: skuFields.mg01_code ?? null,
      mg01_name: skuFields.mg01_name ?? null,
      mg02_code: skuFields.mg02_code ?? null,
      mg02_name: skuFields.mg02_name ?? null,
      mg03_code: skuFields.mg03_code ?? null,
      mg03_name: skuFields.mg03_name ?? null,
      size_code: skuFields.size_code ?? null,
      size_name: skuFields.size_name ?? null,
    };

    await assignStyleGroup(db, {
      assetId,
      sku,
      groupFields,
      existingGroup: existing?.group,
      currentStyleGroupId: existing?.styleGroupId,
      strayFile: isStrayFile(skuFields.sku, sku),
      onAssetUpdate: INDEXED_WRITE_MEASUREMENT
        ? (attempted, succeeded) => logIndexedWriteResult("public.assets", "style-group-assignment", attempted, succeeded)
        : undefined,
    });
  } catch (e) {
    // This is deliberately propagated. The bridge retries failed ingest calls,
    // making a post-write assignment failure visible and recoverable.
    throw new Error(`style group assignment failed for asset ${assetId}: ${(e as Error).message}`);
  }
}

// ── Route: ingest ───────────────────────────────────────────────────

/**
 * The columns handleIngest reads by name from an asset already at that path. Its
 * select joins the group columns at run time, so the client cannot work them out.
 */
type ExistingAssetRow = {
  id: string;
  is_deleted: boolean | null;
  last_seen_at: string;
  thumbnail_url: string | null;
  quick_hash: string | null;
  quick_hash_version: number | null;
  content_sha256: string | null;
  nas_ino: number | null;
  style_group_id: string | null;
  style_groups: Record<string, unknown> | Record<string, unknown>[] | null;
};

async function handleIngest(
  body: Record<string, unknown>,
  agentId?: string,
) {
  // Guard: reject ingestion if force_stop is set
  if (agentId) {
    const db = serviceClient();
    const agentReg = rowOrThrow(
      await db
        .from("agent_registrations")
        .select("metadata")
        .eq("id", agentId)
        .maybeSingle(),
      "the agent's status record",
    );

    const meta = (agentReg?.metadata as Record<string, unknown>) || {};
    if (meta.force_stop === true || meta.scan_abort === true) {
      return json(
        {
          ok: false,
          error: "Ingestion blocked: scan is stopped. " +
            "Clear force_stop in admin to resume.",
        },
        403,
      );
    }
  }

  const relativePath = requireCanonicalRelativePath(body, "relative_path");

  // Reject paths that match the centralized exclusion filter
  if (isExcludedRelativePath(relativePath)) {
    return json({ ok: true, skipped: true, reason: "excluded_path", id: null });
  }
  const filename = requireExactString(body, "filename");

  // ── Junk-file guard: skip system/temp files before any DB work ──
  if (isJunkFile(filename.trim(), relativePath)) {
    return json({ ok: true, action: "skipped", reason: "junk file" });
  }

  // ── Configurable subfolder filter ──
  // If SCAN_ALLOWED_SUBFOLDERS is set and non-empty, only allow files under those subfolders of "Decor/"
  // If not set or empty, allow all files through (no filter)
  const ingestParts = relativePath.split("/");
  const db0 = serviceClient();
  const subfolderValue = await getCachedConfig<string[]>(db0, "SCAN_ALLOWED_SUBFOLDERS");
  const allowedSubfolders = Array.isArray(subfolderValue) ? subfolderValue : [];
  if (allowedSubfolders.length > 0) {
    const ingestDecorIndex = ingestParts.findIndex(
      (p) => p.toLowerCase() === "decor",
    );
    if (ingestDecorIndex !== -1) {
      const ingestSubFolder = (ingestParts[ingestDecorIndex + 1] || "").toLowerCase();
      if (!allowedSubfolders.includes(ingestSubFolder)) {
        return json({ ok: true, action: "rejected_subfolder", reason: "ignored folder" });
      }
    }
  }

  // Defense in depth: reject files inside ___OLD folders
  const hasOldFolder = ingestParts.some((p) => p.toLowerCase() === "___old");
  if (hasOldFolder) {
    return json({ ok: true, action: "noop", reason: "excluded ___old folder" });
  }

  const fileType = requireString(body, "file_type");
  const fileSize = optionalNumber(body, "file_size") ?? 0;
  const modifiedAt = requireString(body, "modified_at");
  const fileCreatedAt = optionalString(body, "file_created_at");
  const quickHash = requireString(body, "quick_hash");
  const quickHashVersion = optionalNumber(body, "quick_hash_version") ?? 1;
  const skipMoveDetection = body.skip_move_detection === true;
  // Foolproof move identity (#1198 item 3): stable volume key + inode at the
  // scanning bridge, full-content hash as the cross-volume fallback. The inode
  // travels as a string (bigint column; JSON numbers lose precision past 2^53).
  const nasVolume = optionalString(body, "nas_volume");
  const nasInoRaw = body.nas_ino;
  const nasIno = (typeof nasInoRaw === "string" || typeof nasInoRaw === "number") && /^\d{1,20}$/.test(String(nasInoRaw)) ? String(nasInoRaw) : null;
  // The API returns the stored number as a number; as text, equal numbers match and nothing is rewritten (#2207).
  const newNasIno = (stored: unknown) => (nasIno && String(stored ?? "") !== nasIno ? { nas_ino: nasIno } : {});
  const contentSha256 = optionalString(body, "content_sha256") || null;
  const thumbnailUrl = optionalString(body, "thumbnail_url");
  // Hi-res AI tagging rendition (popdam3#1272). Replaced with every new
  // thumbnail so a stale hi-res copy never outlives the thumbnail it matched.
  const hiresUrl = optionalString(body, "hires_url") || null;
  const thumbnailError = optionalString(body, "thumbnail_error");
  const width = optionalNumber(body, "width") ?? 0;
  const height = optionalNumber(body, "height") ?? 0;

  const pdfPage2Url = optionalString(body, "pdf_page2_url");

  if (!["psd", "ai", "pdf", "png", "jpg"].includes(fileType)) {
    return err("file_type must be 'psd', 'ai', 'pdf', 'png', or 'jpg'");
  }

  const db = serviceClient();

  // A file from before the scan cutoff enters only as a sheet of a style group
  // that already exists (owner ruling 2026-12-24, #2022).
  const beforeCutoff = isBeforeScanCutoff(modifiedAt, await getCachedConfig<string>(db, "SCAN_MIN_DATE"));
  if (beforeCutoff && (await admitOldSheets(db, [relativePath])).length === 0) {
    return json({ ok: true, action: "skipped", reason: "before_scan_min_date" });
  }

  const derived = await deriveMetadataFromPath(relativePath, db);

  // SKU parsing from filename
  const parsed = await parseSku(filename, { fileDate: fileCreatedAt || modifiedAt });

  const licensing = await resolveAuthoritativeLicensing(db, derived.is_licensed, parsed);
  // ERP outranks the folder on whether the product is licensed.
  if (licensing.is_licensed != null) derived.is_licensed = licensing.is_licensed;
  const skuFields = buildSkuFields(parsed, licensing);

  // assets<->style_groups has two FKs (assets.style_group_id and
  // style_groups.primary_asset_id), so the embed must name one or PostgREST
  // rejects it (PGRST201). Never treat a failed lookup as "no row": that
  // turned every re-scan into a duplicate-key insert and a 500.
  const { data: existingByPath, error: existingByPathErr } = await db
    .from("assets")
    .select<string, ExistingAssetRow>(
      `*, style_groups!assets_style_group_id_fkey(${STYLE_GROUP_ASSIGNMENT_COLUMNS.join(", ")})`,
    )
    .eq("relative_path", relativePath)
    .maybeSingle();
  if (existingByPathErr) {
    console.error("ingest: existing-by-path lookup failed:", existingByPathErr.code, existingByPathErr.message);
    return err(`Existing asset lookup failed: ${existingByPathErr.message}`, 502);
  }

  // ── 1) Move detection: same file relocated ──
  //
  // Tier order (#1198 item 3, owner ruling 2026-11-19 — a move must be proven,
  // never guessed): the NAS file identity first. (nas_volume, nas_ino) is the
  // same file instance through any rename or folder move on one volume, with a
  // name-or-size sanity guard against inode reuse; content_sha256 covers
  // cross-volume moves (a copy gets a new inode) and keeps the exact disk
  // basename (#1233) so a renamed copy can never steal a record. The
  // (quick_hash, basename) match stays as the last resort for records ingested
  // before the identity columns — it is a SAMPLED hint that collides for
  // template-derived files (docs/archive/quirks-fixed-history.md #51), with its existing guard rails:
  //   - skip move detection for 0-byte files (constant hash);
  //   - require the EXACT disk basename of relative_path (a same-hash file
  //     whose disk name differs by as little as a leading space is a different
  //     file (#1233));
  //   - only act when the candidate is UNIQUE (≥2 rows is ambiguous → don't
  //     ping-pong between them).
  // Bridge agents that see the same (quick_hash, filename) more than once in a
  // scan pass set skip_move_detection for later copies. That is the only place
  // with live filesystem context, and it lets genuine duplicate copies settle
  // into one asset row per path instead of flip-flapping one row forever.
  let existingByHash: ({ id: string; relative_path: string } & Record<string, unknown>) | null = null;
  if (fileSize > 0 && !skipMoveDetection && !existingByPath) {
    const subject: FileIdentity = {
      id: "",
      relative_path: relativePath,
      filename,
      file_size: fileSize,
      quick_hash: quickHash,
      nas_volume: nasVolume,
      nas_ino: nasIno,
      content_sha256: contentSha256,
    };
    const tierCandidates = async (filters: Array<[string, unknown]>): Promise<Array<{ id: string; relative_path: string } & Record<string, unknown>>> => {
      let query = db.from("assets").select("*").eq("is_deleted", false).neq("relative_path", relativePath);
      for (const [column, value] of filters) query = query.eq(column, value);
      const { data, error } = await query.limit(2);
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<{ id: string; relative_path: string } & Record<string, unknown>>;
    };
    // Tier 1 — inode (same file instance; catches renames).
    if (nasVolume && nasIno) {
      const rows = await tierCandidates([["nas_volume", nasVolume], ["nas_ino", nasIno]]);
      if (rows.length === 1 && moveMatchTier(subject, rows[0] as unknown as FileIdentity) === "inode") {
        existingByHash = rows[0];
      }
    }
    // Tier 2 — full content hash (cross-volume move; the disk name kept).
    if (!existingByHash && contentSha256) {
      const rows = await tierCandidates([["content_sha256", contentSha256]]);
      if (rows.length === 1 && moveMatchTier(subject, rows[0] as unknown as FileIdentity) === "content_hash") {
        existingByHash = rows[0];
      }
    }
    // Tier 3 — scan same-hash rows in stable pages until uniqueness is known.
    if (!existingByHash) {
      existingByHash = await findPagedMoveCandidate(relativePath, async (afterId) => {
        let query = db.from("assets").select("*")
          .eq("quick_hash", quickHash)
          .eq("is_deleted", false)
          .neq("relative_path", relativePath)
          .order("id");
        if (afterId) query = query.gt("id", afterId);
        const { data, error } = await query.limit(100);
        if (error) throw new Error(error.message);
        return (data ?? []) as Array<{ id: string; relative_path: string } & Record<string, unknown>>;
      });
    }
  }

  if (existingByHash) {
    const oldPath = existingByHash.relative_path;
    const reDerived = await deriveMetadataFromPath(relativePath, db);
    if (licensing.is_licensed != null) reDerived.is_licensed = licensing.is_licensed;

    // Thumbnail logic: protect existing working thumbnails from being overwritten by errors
    const thumbMove: Record<string, unknown> = {};
    if (thumbnailUrl) {
      thumbMove.thumbnail_url = thumbnailUrl;
      thumbMove.hires_url = hiresUrl;
      thumbMove.thumbnail_error = null;
    } else if (thumbnailError) {
      const current = rowOrThrow(
        await db.from("assets").select("thumbnail_url").eq("id", existingByHash.id).maybeSingle(),
        "the file's thumbnail",
      );
      if (!current?.thumbnail_url) {
        thumbMove.thumbnail_error = thumbnailError;
      }
    }

    const moveUpdates: Record<string, unknown> = {
      relative_path: relativePath,
      filename,
      modified_at: modifiedAt,
      file_created_at: fileCreatedAt || modifiedAt,
      last_seen_at: new Date().toISOString(),
      // The file is on the NAS again at its new path (badge cleared if set).
      file_missing_at: null,
      // Identity only when provided, so a pre-identity bridge never clears it.
      ...(nasVolume ? { nas_volume: nasVolume } : {}),
      ...newNasIno(existingByHash.nas_ino),
      ...("content_sha256" in body ? { content_sha256: contentSha256 } : {}),
      workflow_status: reDerived.workflow_status,
      is_licensed: reDerived.is_licensed,
      ...thumbMove,
      ...skuFields,
    };
    const { last_seen_at: _moveSeen, ...moveCandidate } = moveUpdates;
    const moveDiff = { ...changedFields(existingByHash, moveCandidate), last_seen_at: moveUpdates.last_seen_at };
    // Before the move: once the new path is saved, a repeat no longer sees a move.
    okOrThrow(
      await db.from("asset_path_history").insert({
        asset_id: existingByHash.id,
        old_relative_path: oldPath,
        new_relative_path: relativePath,
      }),
      "the file's earlier path",
    );
    const moveQuery = db.from("assets").update(moveDiff).eq("id", existingByHash.id);
    const { data: movedRows, error: moveError } = INDEXED_WRITE_MEASUREMENT ? await moveQuery.select("id") : await moveQuery;
    logIndexedWriteResult("public.assets", "ingest-move", 1, moveError ? 0 : INDEXED_WRITE_MEASUREMENT ? movedRows?.length ?? null : null);

    if (moveError) return err(moveError.message, 500);

    await assignToStyleGroup(relativePath, existingByHash.id, skuFields, reDerived, licensing, db, {
      styleGroupId: (existingByHash.style_group_id as string | null) ?? null,
    }, beforeCutoff);

    return json({
      ok: true,
      action: "moved",
      asset_id: existingByHash.id,
      licensing,
    });
  }

  // ── 2) Update existing by path ──

  if (existingByPath) {
    // Thumbnail update logic:
    // - If incoming has a thumbnailUrl, ALWAYS overwrite (successful generation)
    // - If incoming has only a thumbnailError, only set it if there's no existing working thumbnail
    const thumbnailFields: Record<string, unknown> = {};
    if (thumbnailUrl) {
      // Always overwrite with a working thumbnail
      thumbnailFields.thumbnail_url = thumbnailUrl;
      thumbnailFields.hires_url = hiresUrl;
      thumbnailFields.thumbnail_error = null;
    } else if (thumbnailError) {
      // Only set error if asset doesn't already have a working thumbnail
      // Fetch current thumbnail_url to check
      const currentAsset = rowOrThrow(
        await db.from("assets").select("thumbnail_url").eq("id", existingByPath.id).maybeSingle(),
        "the file's thumbnail",
      );
      if (!currentAsset?.thumbnail_url) {
        thumbnailFields.thumbnail_error = thumbnailError;
      }
    }
    // Edited content without a new picture: let the render queue accept the file again.
    const pictureOutOfDate = !thumbnailUrl && contentChanged(existingByPath, {
      quick_hash: quickHash,
      quick_hash_version: quickHashVersion,
      content_sha256: contentSha256,
    });
    if (pictureOutOfDate && existingByPath.thumbnail_url) thumbnailFields.thumbnail_error = null;

    // A file back at the path of a record retired as stale, or retired because
    // the file had vanished from the NAS, is live again. Other soft deletes
    // (purges, duplicates) stay deleted.
    let revivedAt: string | null = null;
    if (existingByPath.is_deleted) {
      const { data: lastHistory, error: historyError } = await db
        .from("asset_path_history")
        .select("new_relative_path, detected_at")
        .eq("asset_id", existingByPath.id)
        .order("detected_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (historyError) return err(historyError.message, 500);
      revivedAt = revivalSeenAt(lastHistory, existingByPath.last_seen_at, Date.now());
    }

    const updateFields: Record<string, unknown> = {
      ...(revivedAt ? { is_deleted: false } : {}),
      filename,
      file_type: fileType,
      file_size: fileSize,
      ...(pictureOutOfDate ? PICTURE_OUT_OF_DATE : knownDimensions(width, height)),
      modified_at: modifiedAt,
      file_created_at: fileCreatedAt || modifiedAt,
      quick_hash: quickHash,
      quick_hash_version: quickHashVersion,
      last_seen_at: revivedAt ?? new Date().toISOString(),
      // The file is on the NAS (seen by the walk; changed enough to ingest),
      // so any "no longer on the NAS" mark is cleared.
      file_missing_at: null,
      // Identity only when provided, so a pre-identity bridge never clears it.
      ...(nasVolume ? { nas_volume: nasVolume } : {}),
      ...newNasIno(existingByPath.nas_ino),
      ...("content_sha256" in body ? { content_sha256: contentSha256 } : {}),
      workflow_status: derived.workflow_status,
      is_licensed: derived.is_licensed,
      ...(pdfPage2Url ? { pdf_page2_url: pdfPage2Url } : {}),
      ...thumbnailFields,
      ...skuFields,
    };
    // Send only real differences; an unchanged re-scan writes nothing, because
    // rewriting identical values (plus last_seen_at alone) bloats public.assets
    // (popcre/shared-db#5747). last_seen_at therefore advances only when the
    // file changed.
    const { last_seen_at: _seen, ...updateCandidate } = updateFields;
    const updateDiff = changedFields(existingByPath as Record<string, unknown>, updateCandidate);
    if (Object.keys(updateDiff).length > 0) {
      let updateQuery = db.from("assets").update({ ...updateDiff, ...(pictureOutOfDate ? PICTURE_OUT_OF_DATE : {}), last_seen_at: updateFields.last_seen_at })
        .eq("id", existingByPath.id);
      if (revivedAt) {
        // A concurrent revival can consume the marker before a subsequent purge.
        updateQuery = updateQuery.eq("is_deleted", true).eq("relative_path", relativePath).eq("last_seen_at", existingByPath.last_seen_at);
      }
      const { data: updatedRows, error: updateError } = INDEXED_WRITE_MEASUREMENT ? await updateQuery.select("id") : await updateQuery;
      logIndexedWriteResult("public.assets", "ingest-update", 1, updateError ? 0 : INDEXED_WRITE_MEASUREMENT ? updatedRows?.length ?? null : null);

      if (updateError) return err(updateError.message, 500);
      // New file content earns fresh render tries: complete-render counts this
      // asset's failed jobs to decide when to give up.
      if ("file_size" in updateDiff || "modified_at" in updateDiff || "quick_hash" in updateDiff) {
        const { error: resetErr } = await db.from("render_queue").delete()
          .eq("asset_id", existingByPath.id).eq("status", "failed");
        if (resetErr) console.error(`ingest: render failure reset for ${existingByPath.id}: ${resetErr.message}`);
      }
    }

    // processing_queue inserts removed — AI tagging is now handled by the Railway worker

    const relatedGroup = Array.isArray(existingByPath.style_groups) ? existingByPath.style_groups[0] ?? null : existingByPath.style_groups ?? null;
    await assignToStyleGroup(relativePath, existingByPath.id, skuFields, derived, licensing, db, {
      styleGroupId: existingByPath.style_group_id,
      group: relatedGroup as Record<string, unknown> | null,
    }, beforeCutoff);

    return json({
      ok: true,
      action: "updated",
      asset_id: existingByPath.id,
      licensing,
    });
  }

  // ── 3) New asset ──

  const newAssetRow: Record<string, unknown> = {
    relative_path: relativePath,
    filename,
    file_type: fileType,
    file_size: fileSize,
    width,
    height,
    modified_at: modifiedAt,
    file_created_at: fileCreatedAt || modifiedAt,
    quick_hash: quickHash,
    quick_hash_version: quickHashVersion,
    last_seen_at: new Date().toISOString(),
    thumbnail_url: thumbnailUrl,
    ...(hiresUrl ? { hires_url: hiresUrl } : {}),
    thumbnail_error: thumbnailError,
    ...(nasVolume ? { nas_volume: nasVolume } : {}),
    ...(nasIno ? { nas_ino: nasIno } : {}),
    ...("content_sha256" in body ? { content_sha256: contentSha256 } : {}),
    workflow_status: derived.workflow_status,
    is_licensed: derived.is_licensed,
    ...(pdfPage2Url ? { pdf_page2_url: pdfPage2Url } : {}),
    ...skuFields,
  };
  const { data: newAsset, error: insertError } = await db
    .from("assets")
    .insert(newAssetRow)
    .select("id")
    .single();
  logIndexedWriteResult("public.assets", "ingest-insert", 1, insertError ? 0 : newAsset ? 1 : null);

  if (insertError) return err(insertError.message, 500);

  // processing_queue inserts removed — thumbnails are handled by render_queue trigger,
  // AI tagging by the Railway worker

  await assignToStyleGroup(relativePath, newAsset.id, skuFields, derived, licensing, db, undefined, beforeCutoff);

  // The bridge checks these paths on disk and retires the ones that are gone (#81).
  let staleCandidates: Array<{ id: string; relative_path: string }> = [];
  if (fileSize > 0) {
    try {
      const copies = await findArtworkCopies(db, {
        id: newAsset.id,
        relative_path: relativePath,
        filename,
        quick_hash: quickHash,
        file_size: fileSize,
        is_deleted: false,
        nas_volume: nasVolume,
        nas_ino: nasIno,
        content_sha256: contentSha256,
      }, 20);
      staleCandidates = copies.map(({ id, relative_path }) => ({ id, relative_path }));
    } catch (error) {
      // The insert succeeded. Missing-file reconciliation can retry the lookup.
      console.warn("ingest: stale candidate lookup failed", error);
    }
  }

  return json({ ok: true, action: "created", stale_candidates: staleCandidates, asset_id: newAsset.id, needs_group_rebuild: true, licensing });
}

// ── Route: retire-stale-asset ───────────────────────────────────────
//
// The agent calls this only after confirming on disk that the stale path is
// gone and the survivor's file exists (#81). This never moves a record, so the
// #51 move guard is unaffected. Copies come first: a failure leaves it live.

/** The identity columns by name; the copied AI fields are read by key. */
type RetiringAssetRow = Pick<RetirementIdentity, keyof RetirementIdentity>;

async function handleRetireStaleAsset(body: Record<string, unknown>) {
  const staleId = requireString(body, "asset_id");
  const survivorId = requireString(body, "surviving_asset_id");
  const absentPath = requireString(body, "confirmed_absent_path");
  const db = serviceClient();

  const columns = [IDENTITY_COLUMNS, ...AI_INHERITANCE_COLUMNS].join(", ");
  const { data: rows, error: readError } = await db.from("assets").select<string, RetiringAssetRow>(columns).in("id", [staleId, survivorId]);
  if (readError) return err(readError.message, 500);
  const stale = rows?.find((r) => r.id === staleId);
  const survivor = rows?.find((r) => r.id === survivorId);
  if (!stale || !survivor) return json({ ok: true, retired: false, reason: "not_found" });

  const refusal = staleRetirementRefusal(stale, survivor, absentPath);
  if (refusal) return json({ ok: true, retired: false, reason: refusal });

  const { count: openCheckouts, error: checkoutError } = await db
    .from("asset_checkouts")
    .select("id", { count: "exact", head: true })
    .eq("asset_id", staleId)
    .is("checked_in_at", null);
  if (checkoutError) return err(checkoutError.message, 500);
  if (openCheckouts) return json({ ok: true, retired: false, reason: "open_checkout" });

  const inherited = inheritedAiFields(stale, survivor);
  if (Object.keys(inherited).length > 0) {
    const { error } = await db.from("assets").update(inherited).eq("id", survivorId);
    if (error) return err(error.message, 500);
  }

  const { count: survivorTags, error: tagCountError } = await db
    .from("asset_tags")
    .select("id", { count: "exact", head: true })
    .eq("asset_id", survivorId);
  if (tagCountError) return err(tagCountError.message, 500);
  if (!survivorTags) {
    const { data: tags, error } = await db
      .from("asset_tags")
      .select("tag, source, category, status, confidence, model, evidence")
      .eq("asset_id", staleId)
      .eq("status", "active");
    if (error) return err(error.message, 500);
    if (tags?.length) {
      const { error: insertError } = await db.from("asset_tags").insert(
        tags.map((t: Record<string, unknown>) => ({ ...t, asset_id: survivorId })),
      );
      if (insertError) return err(insertError.message, 500);
    }
  }

  const { count: survivorCharCount, error: survivorCharError } = await db
    .from("asset_characters")
    .select("asset_id", { count: "exact", head: true })
    .eq("asset_id", survivorId);
  if (survivorCharError) return err(survivorCharError.message, 500);
  if (!survivorCharCount) {
    const { data: links, error: linkError } = await db.from("asset_characters").select("*").eq("asset_id", staleId);
    if (linkError) return err(linkError.message, 500);
    if (links?.length) {
      const { error: insertError } = await db.from("asset_characters").insert(
        links.map((l: Record<string, unknown>) => ({ ...l, asset_id: survivorId })),
      );
      if (insertError) return err(insertError.message, 500);
    }
  }

  const { error: historyError } = await db.from("asset_path_history").insert({
    asset_id: staleId,
    old_relative_path: stale.relative_path,
    new_relative_path: `${RETIRED_STALE_MARKER}${survivorId}`,
  });
  if (historyError) return err(historyError.message, 500);

  const { error: retireError } = await db.from("assets").update({ is_deleted: true }).eq("id", staleId).eq("is_deleted", false);
  if (retireError) return err(retireError.message, 500);
  return json({ ok: true, retired: true });
}

// ── Route: list-live-asset-paths ────────────────────────────────────
//
// End-of-scan reconciliation (#1117): the bridge pages through every live
// record and checks the ones its disk walk did not see.

const LIVE_PATH_PAGE_SIZE = 1000;

async function handleListLiveAssetPaths(body: Record<string, unknown>) {
  const afterId = optionalString(body, "after_id");
  const db = serviceClient();
  let query = db
    .from("assets")
    .select("id, relative_path, file_missing_at")
    .eq("is_deleted", false)
    .order("id", { ascending: true })
    .limit(LIVE_PATH_PAGE_SIZE);
  if (afterId) query = query.gt("id", afterId);
  const { data, error } = await query;
  if (error) return err(error.message, 500);
  const rows = data ?? [];
  return json({
    ok: true,
    assets: rows,
    next_after_id: rows.length === LIVE_PATH_PAGE_SIZE ? rows[rows.length - 1].id : null,
  });
}

// ── Route: update-asset ─────────────────────────────────────────────

const ALLOWED_UPDATE_FIELDS = [
  "thumbnail_url",
  "thumbnail_error",
  "status",
  "tags",
  "width",
  "height",
  "artboards",
  "file_size",
  "ai_description",
  "scene_description",
  "workflow_status",
  "is_licensed",
  "licensor_id",
  "property_id",
  "asset_type",
  "art_source",
  "big_theme",
  "little_theme",
  "design_ref",
  "design_style",
  "pdf_page2_url",
];

async function handleUpdateAsset(body: Record<string, unknown>) {
  const assetId = requireString(body, "asset_id");
  const updates: Record<string, unknown> = {};

  for (const field of ALLOWED_UPDATE_FIELDS) {
    if (body[field] !== undefined) {
      updates[field] = body[field];
    }
  }

  if (Object.keys(updates).length === 0) {
    return err("No valid fields to update");
  }

  const db = serviceClient();
  const saved = await writeWithRetry(() =>
    db
      .from("assets")
      .update(updates)
      .eq("id", assetId)
  );

  if (!saved.ok) return err(saved.error.message, 500);
  return json({ ok: true, asset_id: assetId });
}

// ── Route: move-asset ───────────────────────────────────────────────

async function handleMoveAsset(body: Record<string, unknown>) {
  const assetId = requireString(body, "asset_id");
  const newRelativePath = requireCanonicalRelativePath(
    body,
    "new_relative_path",
  );
  const newFilename = optionalString(body, "filename");

  const db = serviceClient();

  const { data: asset, error: fetchError } = await db
    .from("assets")
    .select("relative_path, filename, style_group_id")
    .eq("id", assetId)
    .single();

  if (fetchError || !asset) return err("Asset not found", 404);

  const derived = await deriveMetadataFromPath(newRelativePath, db);
  const resolvedFilename = newFilename || asset.filename;
  const parsed = await parseSku(resolvedFilename);
  const licensing = await resolveAuthoritativeLicensing(db, derived.is_licensed, parsed);
  if (licensing.is_licensed != null) derived.is_licensed = licensing.is_licensed;

  const moveUpdates: Record<string, unknown> = {
    relative_path: newRelativePath,
    filename: resolvedFilename,
    workflow_status: derived.workflow_status,
    is_licensed: derived.is_licensed,
    licensor_id: licensing.licensor_id,
    property_id: licensing.property_id,
    licensor_code: licensing.licensor_code,
    licensor_name: licensing.licensor_name,
    property_code: licensing.property_code,
    property_name: licensing.property_name,
    last_seen_at: new Date().toISOString(),
  };
  // Before the move: once the new path is saved, a repeat no longer sees a move.
  okOrThrow(
    await db.from("asset_path_history").insert({
      asset_id: assetId,
      old_relative_path: asset.relative_path,
      new_relative_path: newRelativePath,
    }),
    "the file's earlier path",
  );
  const { error: updateError } = await db
    .from("assets")
    .update(moveUpdates)
    .eq("id", assetId);

  if (updateError) return err(updateError.message, 500);

  // A move changes the path-to-SKU derivation: reconcile the style group to
  // the new path (assign, or clear when the path yields no SKU), the same way
  // move detection does during ingestion.
  await assignToStyleGroup(newRelativePath, assetId, buildSkuFields(parsed, licensing), derived, licensing, db, {
    styleGroupId: (asset.style_group_id as string | null) ?? null,
  });

  return json({ ok: true, asset_id: assetId, licensing });
}

// ── Route: scan-progress ────────────────────────────────────────────

/** As often as the fastest screen that polls the scan (Scan Diagnostics); screens call it stale after 3 minutes. */
const SCAN_PROGRESS_SAVE_MS = 10_000;

/** False for a missing, unreadable or future time, so the report is saved. */
function savedWithin(savedAt: unknown, ms: number): boolean {
  const age = Date.now() - Date.parse(String(savedAt));
  return age >= 0 && age < ms;
}

async function handleScanProgress(body: Record<string, unknown>, agentId: string) {
  const sessionId = requireString(body, "session_id");
  const status = requireString(body, "status");
  const counters = body.counters as Record<string, unknown> | undefined;
  const currentPath = optionalString(body, "current_path");
  const reportedError = optionalString(body, "error");
  const skippedDirs = Array.isArray(body.skipped_dirs) ? body.skipped_dirs as string[] : undefined;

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
    return json({ ok: true, skipped: "terminal_status_already_set" });
  }

  // The bridge reports every 2 to 3 seconds. A scan already shown as running is saved
  // again only when the saved report is due (shared-db#8159). A change of scan or of
  // status, and any error, is saved at once.
  if (status === "running" && prev.status === "running" && !reportedError && savedWithin(prev.updated_at, SCAN_PROGRESS_SAVE_MS)) {
    return json({ ok: true, skipped: "saved_recently" });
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
  if (skippedDirs && skippedDirs.length > 0) progressValue.skipped_dirs = skippedDirs;
  else if (Array.isArray(prev.skipped_dirs)) progressValue.skipped_dirs = prev.skipped_dirs;

  const { error } = await db.from("admin_config").upsert({
    key: "SCAN_PROGRESS",
    value: progressValue,
    updated_at: new Date().toISOString(),
  });

  if (error) return err(error.message, 500);

  // When scan completes or fails, also update SCAN_REQUEST if session matches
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
          value: appendScanHistory(historyRow?.value, entry),
          updated_at: new Date().toISOString(),
        }, { onConflict: "key" }),
        "the scan history",
      );
    } catch (e) {
      console.warn("[scan-progress] failed to record scan history", (e as Error).message);
    }

    const reqVal = await readRequest(db, "SCAN_REQUEST");
    if (reqVal?.request_id === sessionId) {
      okOrThrow(
        await db
          .from("admin_config")
          .update({
            value: {
              ...reqVal,
              status,
              completed_at: new Date().toISOString(),
              ...(scanError ? { error: scanError } : {}),
            },
            updated_at: new Date().toISOString(),
          })
          .eq("key", "SCAN_REQUEST"),
        "SCAN_REQUEST",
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

  return json({ ok: true });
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

// ── Route: ingestion-progress ───────────────────────────────────────

async function handleIngestionProgress(body: Record<string, unknown>) {
  const processed = requireNumber(body, "processed");
  const total = requireNumber(body, "total");

  const db = serviceClient();
  const { error } = await db.from("admin_config").upsert({
    key: "INGESTION_PROGRESS",
    value: {
      processed,
      total,
      updated_at: new Date().toISOString(),
    },
    updated_at: new Date().toISOString(),
  });

  if (error) return err(error.message, 500);
  return json({ ok: true });
}

// ── Route: queue-render ─────────────────────────────────────────────

async function handleQueueRender(body: Record<string, unknown>) {
  const assetId = requireString(body, "asset_id");
  const _reason = optionalString(body, "reason") ?? "no_pdf_compat";

  const db = serviceClient();

  // Guard: reject files whose path matches the centralized exclusion filter
  const asset = rowOrThrow(
    await db
      .from("assets")
      .select("filename, relative_path, thumbnail_url, hires_url, width, height, quick_hash, thumbnail_error")
      .eq("id", assetId)
      .maybeSingle(),
    "the file to render",
  );

  if (asset) {
    // Check full relative_path against centralized filter
    if (isExcludedRelativePath(asset.relative_path)) {
      return json({ ok: true, job_id: null, skipped: true, reason: "excluded path" });
    }
    // Also catch junk filenames (resource forks, temp files)
    if (isJunkPrefix(asset.filename)) {
      return json({ ok: true, job_id: null, skipped: true, reason: "junk file" });
    }
    // Skip re-queuing if the asset already has a working thumbnail and needs no other render.
    // The Synology NAS periodically touches file mtimes (indexer/media service),
    // which causes check-changed to flag unchanged files as "changed", the bridge
    // re-defers them, and queueRender is called even though the prior completed
    // job already produced a valid thumbnail. This guard stops that loop. It must use
    // the change check's own rule, or files picked there are refused here forever (#2197).
    if (asset.thumbnail_url && !needsHiresRender(asset)) {
      return json({ ok: true, job_id: null, skipped: true, reason: "already_has_thumbnail" });
    }
  }

  // Idempotent: check for existing pending/claimed/processing job for this asset
  const existing = rowOrThrow(
    await db
      .from("render_queue")
      .select("id, status")
      .eq("asset_id", assetId)
      .in("status", ["pending", "claimed", "processing"])
      .limit(1)
      .maybeSingle(),
    "the file's open render job",
  );

  if (existing) {
    return json({ ok: true, job_id: existing.id, already_queued: true });
  }

  const { data, error } = await db
    .from("render_queue")
    .insert({ asset_id: assetId, status: "pending" })
    .select("id")
    .single();

  if (error) return err(error.message, 500);
  return json({ ok: true, job_id: data.id });
}

// ── Route: claim-render ─────────────────────────────────────────────

// Jobs whose last attempt died with the agent, at the attempt cap, are never
// reclaimed by claim_render_jobs (it only claims attempts < max). Without this
// sweep they stay 'claimed' forever. Fail them so they surface as failed renders.
// A sweep problem must not stop claiming, so every error is logged and swallowed.
async function failExhaustedRenderJobs(db: ReturnType<typeof serviceClient>, now: string) {
  try {
    const { data, error } = await db
      .from("render_queue")
      .select("id, asset_id, attempts")
      .eq("status", "claimed")
      .lt("lease_expires_at", now)
      .gte("attempts", MAX_RENDER_ATTEMPTS)
      .order("created_at")
      .limit(200);
    if (error) {
      console.error(`[claim-render] exhausted-job listing failed: ${error.message}`);
      return;
    }
    for (const job of data ?? []) {
      const message = `lease expired after ${job.attempts} attempts (agent stopped mid-render)`;
      const { count, error: writeErr } = await db
        .from("render_queue")
        .update({ status: "failed", completed_at: now, error_message: message, lease_expires_at: null }, { count: "exact" })
        .eq("id", job.id)
        .eq("status", "claimed")
        .lt("lease_expires_at", now);
      if (writeErr) {
        console.error(`[claim-render] exhausted job ${job.id}: ${writeErr.message}`);
        continue;
      }
      if (!count) continue; // completed or reclaimed meanwhile
      // A file with a small picture but no large one would otherwise be picked again every scan.
      for (const missing of ["thumbnail_url", "hires_url"]) {
        const { error: assetErr } = await db
          .from("assets")
          .update({ thumbnail_error: "no_preview_or_render_failed" })
          .eq("id", job.asset_id)
          .is(missing, null);
        if (assetErr) console.error(`[claim-render] asset ${job.asset_id}: ${assetErr.message}`);
      }
    }
  } catch (e) {
    console.error(`[claim-render] exhausted-job sweep threw: ${(e as Error).message}`);
  }
}

async function handleClaimRender(body: Record<string, unknown>, agentId: string) {
  const batchSize = Math.min((body.batch_size as number) || 1, MAX_CLAIM_BATCH);
  const db = serviceClient();

  await failExhaustedRenderJobs(db, new Date().toISOString());

  // Use raw SQL via rpc for FOR UPDATE SKIP LOCKED — not available in PostgREST
  // Select pending jobs OR expired-lease claimed jobs, atomically claim them
  const { data: claimedJobs } = okOrThrow(
    await db.rpc("claim_render_jobs", {
      p_agent_id: agentId,
      p_batch_size: batchSize,
      p_lease_minutes: LEASE_DURATION_MINUTES,
      p_max_attempts: MAX_RENDER_ATTEMPTS,
    }),
    "the render claim",
  );

  if (!claimedJobs || claimedJobs.length === 0) {
    return json({ ok: true, job: null, jobs: [] });
  }

  // Fetch asset details for all claimed jobs. A failure leaves them claimed until the
  // lease expires; answering without a path makes the agent report the render as failed.
  const assetIds = claimedJobs.map((j: Record<string, unknown>) => j.asset_id);
  const assets = rowOrThrow(
    await db
      .from("assets")
      .select("id, relative_path, file_type, filename, file_size, modified_at")
      .in("id", assetIds),
    "the claimed files",
  );

  const assetMap = new Map((assets || []).map((a: Record<string, unknown>) => [a.id, a]));

  const jobResults = claimedJobs.map((j: Record<string, unknown>) => {
    const asset = assetMap.get(j.asset_id) as Record<string, unknown> | undefined;
    return {
      job_id: j.id,
      asset_id: j.asset_id,
      relative_path: asset?.relative_path || null,
      file_type: asset?.file_type || null,
      filename: asset?.filename || null,
      file_size: asset?.file_size ?? null,
      modified_at: asset?.modified_at ?? null,
      attempts: j.attempts,
      lease_expires_at: j.lease_expires_at,
    };
  });

  // Backward compat: single job in `job` field
  return json({
    ok: true,
    job: jobResults[0] || null,
    jobs: jobResults,
  });
}

// ── Style group cover after a render ────────────────────────────────

async function refreshGroupCover(db: ReturnType<typeof serviceClient>, assetId: string): Promise<void> {
  const asset = rowOrThrow(
    await db.from("assets").select("style_group_id").eq("id", assetId).maybeSingle(),
    "the file's group",
  );
  if (!asset?.style_group_id) return;

  // The database picks: a cover a person chose, otherwise the automatic order (#2293).
  okOrThrow(await db.rpc("refresh_style_group_primaries", { p_group_ids: [asset.style_group_id] }), "the group's cover");
}

// ── Route: complete-render ──────────────────────────────────────────

// When its success report gets a 5xx, the Windows agent next reports the same job as
// failed and quotes that answer. The render itself worked, so leave the job claimed:
// its lease expires and it is claimed again, up to the attempt limit.
function quotesFailedCompletion(success: boolean, errorMsg: string | null | undefined): boolean {
  return !success && /^agent-api complete-(sg-)?render returned 5\d\d\b/.test(errorMsg ?? "");
}

async function handleCompleteRender(body: Record<string, unknown>) {
  const jobId = requireString(body, "job_id");
  const success = body.success === true;
  const thumbnailUrl = optionalString(body, "thumbnail_url");
  const errorMsg = optionalString(body, "error");

  if (quotesFailedCompletion(success, errorMsg)) return json({ ok: true, noop: true, reason: "will be claimed again" });

  const db = serviceClient();

  // The agents treat 404 as final, so only a job that does not exist may answer it.
  const job = rowOrThrow(
    await db
      .from("render_queue")
      .select("asset_id, attempts, claimed_at")
      .eq("id", jobId)
      .maybeSingle(),
    "the render job",
  );

  if (!job) return err("Job not found", 404);

  const hiresUrl = optionalString(body, "hires_url");
  let superseded = false;
  const completion = await persistDamRenderCompletion({
    completeInFlight: (fields) =>
      db.from("render_queue")
        .update(fields, { count: "exact" }).eq("id", jobId)
        .in("status", ["claimed", "processing"]),
    readJob: async () => {
      const { data, error } = await db.from("render_queue")
        .select("status, error_message").eq("id", jobId).single();
      if (error) throw new Error(error.message);
      return data;
    },
    saveThumbnail: async () => {
      // An ingest may land between the read and the write; then decide again on the new row.
      for (let attempt = 0; attempt < 3; attempt++) {
        const { data: asset, error } = await db.from("assets")
          .select("thumbnail_url, hires_url, width, created_at, modified_at, last_seen_at")
          .eq("id", job.asset_id).maybeSingle();
        if (error || !asset) return { error, count: 0 };
        // The file was edited after this render was claimed, so this may be the old content.
        superseded = !asset.hires_url && !asset.width && Date.parse(asset.last_seen_at) > Date.parse(job.claimed_at ?? "");
        const saved = await db.from("assets")
          .update({
            thumbnail_error: null,
            ...(superseded ? { thumbnail_url: asset.thumbnail_url ?? thumbnailUrl } : {
              thumbnail_url: versionedPictureUrl(thumbnailUrl!, asset),
              hires_url: hiresUrl ? versionedPictureUrl(hiresUrl, asset) : null,
              ...knownDimensions(optionalNumber(body, "width") ?? 0, optionalNumber(body, "height") ?? 0),
            }),
          }, { count: "exact" })
          .eq("id", job.asset_id).eq("last_seen_at", asset.last_seen_at);
        if (saved.error || saved.count) return saved;
      }
      return { error: null, count: 0 };
    },
    failOwnCompletion: (reason, completedAt) =>
      db.from("render_queue")
        .update({ status: "failed", error_message: reason }, { count: "exact" })
        .eq("id", jobId).eq("status", "completed").eq("completed_at", completedAt),
  }, { success, thumbnailUrl, errorMsg, now: new Date().toISOString() });
  if (!completion.ok) return err(completion.error, 500);
  if (completion.noop) return json({ ok: true, noop: true, reason: "job not in flight" });

  if (superseded) {
    const { error } = await db.from("render_queue").insert({ asset_id: job.asset_id, status: "pending" });
    // 23505: a render is already waiting. Anything else heals on the next scan, which still sees no large picture.
    if (error && error.code !== "23505") console.error(`[complete-render] requeue for ${job.asset_id}: ${error.message}`);
  }

  if (success && thumbnailUrl) {
    // Re-evaluate style group primary now that this asset has a working thumbnail
    // The render itself is saved, so a failure here must not report it as failed.
    try {
      await refreshGroupCover(db, job.asset_id);
    } catch (e) {
      console.error(`[complete-render] group cover for ${job.asset_id}:`, (e as Error).message);
    }
  } else if (!success) {
    // Each scan re-queues an unchanged file whose thumbnail failed as a NEW job
    // (attempts restart at 1), so also count the asset's failed jobs. Failed
    // rows are pruned after 3 days, so the limit must fit scans up to a day
    // apart. Ingest of new content and the admin retry clear the history.
    let exhausted = job.attempts >= MAX_RENDER_ATTEMPTS;
    if (!exhausted) {
      const { count, error: countErr } = await db.from("render_queue")
        .select("id", { count: "exact", head: true })
        .eq("asset_id", job.asset_id).eq("status", "failed");
      if (countErr) console.error(`[complete-render] failure count for ${job.asset_id}: ${countErr.message}`);
      exhausted = (count ?? 0) >= FAILED_RENDER_JOBS_BEFORE_GIVING_UP;
    }
    if (exhausted) {
      // Exhausted all attempts — mark asset with permanent thumbnail failure only when a picture is still missing.
      for (const missing of ["thumbnail_url", "hires_url"]) {
        const { error: giveUpErr } = await db
          .from("assets")
          .update({ thumbnail_error: "no_preview_or_render_failed" })
          .eq("id", job.asset_id)
          .is(missing, null);
        if (giveUpErr) console.error(`[complete-render] giving up on ${job.asset_id} was not saved:`, giveUpErr.code);
      }
    }
  }

  return json({ ok: true });
}

// ── Route: trigger-scan ─────────────────────────────────────────────

async function handleTriggerScan(_body: Record<string, unknown>) {
  const db = serviceClient();
  const requestId = crypto.randomUUID();

  // Clear abort flags on all agents
  const cleared = await changeAllAgentRecords(db, "trigger-scan", { set: { scan_abort: false, force_stop: false } });
  if (cleared) return cleared;

  const { error } = await db.from("admin_config").upsert({
    key: "SCAN_REQUEST",
    value: {
      request_id: requestId,
      status: "pending",
      requested_at: new Date().toISOString(),
      requested_by: "agent-api",
      target_agent_id: null,
    },
    updated_at: new Date().toISOString(),
    updated_by: "agent-api",
  });

  if (error) return err(error.message, 500);
  return json({ ok: true, request_id: requestId });
}

// ── Route: claim ────────────────────────────────────────────────────

async function handleClaim(body: Record<string, unknown>, agentId: string) {
  const batchSize = optionalNumber(body, "batch_size") ?? 5;

  const db = serviceClient();
  const { data, error } = await db.rpc("claim_jobs", {
    p_agent_id: agentId,
    p_batch_size: batchSize,
  });

  if (error) return err(error.message, 500);
  return json({ ok: true, jobs: data });
}

// ── Route: complete ─────────────────────────────────────────────────

async function handleComplete(body: Record<string, unknown>) {
  const jobId = requireString(body, "job_id");
  const success = body.success === true;
  const errorMessage = optionalString(body, "error_message");

  const db = serviceClient();
  const { error } = await db
    .from("processing_queue")
    .update({
      status: success ? "completed" : "failed",
      completed_at: new Date().toISOString(),
      error_message: errorMessage,
    })
    .eq("id", jobId);

  if (error) return err(error.message, 500);
  return json({ ok: true });
}

// ── Route: reset-stale ──────────────────────────────────────────────

async function handleResetStale(body: Record<string, unknown>) {
  const timeoutMinutes = optionalNumber(body, "timeout_minutes") ?? 30;

  const db = serviceClient();
  const { data, error } = await db.rpc("reset_stale_jobs", {
    p_timeout_minutes: timeoutMinutes,
  });

  if (error) return err(error.message, 500);
  return json({ ok: true, reset_count: data });
}

// ── Route: set-scan-roots ───────────────────────────────────────────

async function handleSetScanRoots(
  body: Record<string, unknown>,
  agentId: string,
) {
  const scanRoots = body.scan_roots;
  if (!Array.isArray(scanRoots)) {
    return err("scan_roots must be an array");
  }

  const saved = await changeAgentRecord(serviceClient(), "set-scan-roots", agentId, { set: { scan_roots: scanRoots } });
  if (saved instanceof Response) return saved;

  return json({ ok: true });
}

// ── Route: get-scan-roots ───────────────────────────────────────────

async function handleGetScanRoots(agentId: string) {
  const db = serviceClient();
  const agent = rowOrThrow(
    await db
      .from("agent_registrations")
      .select("metadata")
      .eq("id", agentId)
      .maybeSingle(),
    "the agent's status record",
  );

  if (!agent) return err("Agent not found", 404);

  const metadata = (agent.metadata as Record<string, unknown>) || {};
  return json({ ok: true, scan_roots: metadata.scan_roots || [] });
}

// ── Route: get-config ───────────────────────────────────────────────

async function handleGetConfig(body: Record<string, unknown>, agentType: string) {
  const keys = body.keys;
  const db = serviceClient();

  // Agents may only read the keys their type is entitled to; an empty list
  // must never dump the whole admin_config table (provider secrets included).
  if (!Array.isArray(keys) || keys.length === 0) return err("keys required");
  const allowed = new Set(getConfigKeysForAgent(agentType));
  const requested = (keys as unknown[]).filter((k): k is string => typeof k === "string" && allowed.has(k));
  if (requested.length === 0) return json({ ok: true, config: {} });

  const { data, error } = await db.from("admin_config").select("key, value").in("key", requested);
  if (error) return err(error.message, 500);

  const config: Record<string, unknown> = {};
  for (const row of data || []) {
    config[row.key] = row.value;
  }
  return json({ ok: true, config });
}

// ── Route: report-path-test ─────────────────────────────────────────

async function handleReportPathTest(body: Record<string, unknown>) {
  const requestId = requireString(body, "request_id");
  const results = body.results as Record<string, unknown>;
  if (!results) return err("Missing 'results' object");

  const db = serviceClient();

  await saveRequest(db, "PATH_TEST_RESULT", {
    request_id: requestId,
    tested_at: new Date().toISOString(),
    ...results,
  });

  okOrThrow(
    await db
      .from("admin_config")
      .update({
        value: { request_id: requestId, status: "completed" },
        updated_at: new Date().toISOString(),
      })
      .eq("key", "PATH_TEST_REQUEST"),
    "PATH_TEST_REQUEST",
  );

  return json({ ok: true });
}

// ── Route: report-dir-browse ─────────────────────────────────────────

async function handleReportDirBrowse(body: Record<string, unknown>) {
  const requestId = requireString(body, "request_id");
  const path = optionalString(body, "path") ?? "";
  const browseError = optionalString(body, "error");
  const entries = body.entries;
  if (!Array.isArray(entries)) return err("Missing 'entries' array");

  const { stored, error } = await storeDirBrowseReport(serviceClient(), { requestId, path, entries, error: browseError ?? null });
  if (error) return err(error, 500);
  return json({ ok: true, stored });
}

// ── Main router ─────────────────────────────────────────────────────

// ── Route: check-changed ─────────────────────────────────────────────

async function handleCheckChanged(body: Record<string, unknown>) {
  const files = body.files;
  if (!Array.isArray(files) || files.length === 0) {
    return err("files must be a non-empty array");
  }

  // Cap batch size to prevent abuse
  if (files.length > 500) {
    return err("files array exceeds maximum batch size of 500");
  }

  const db = serviceClient();
  const relativePaths = files.map((f: Record<string, unknown>) => f.relative_path as string);

  // Fetch existing assets by relative_path. The IN list travels in the request
  // URL, so long NAS paths overflow the gateway limit (400/414) when hundreds
  // are sent at once; that error made the bridge treat every file as changed.
  // Paths too large for one request miss existingMap and are reprocessed individually.
  const lookupGroups = groupAssetLookupPaths(relativePaths);

  const existingAssets: Array<Record<string, any>> = [];
  const LOOKUP_CONCURRENCY = 6;
  for (let gi = 0; gi < lookupGroups.length; gi += LOOKUP_CONCURRENCY) {
    const results = await Promise.all(
      lookupGroups.slice(gi, gi + LOOKUP_CONCURRENCY).map((paths) =>
        db
          .from("assets")
          .select(
            "id, is_deleted, last_seen_at, relative_path, filename, created_at, modified_at, file_size, quick_hash, thumbnail_url, thumbnail_error, hires_url, width, height",
          )
          .in("relative_path", paths)
      ),
    );
    for (const { data, error } of results) {
      if (error) return err(error.message || "asset lookup failed", 500);
      existingAssets.push(...(data || []));
    }
  }

  // Build lookup map
  const existingMap = new Map<string, {
    id: string;
    is_deleted: boolean;
    last_seen_at: string;
    created_at: string;
    modified_at: string;
    filename: string | null;
    file_size: number | null;
    quick_hash: string | null;
    thumbnail_url: string | null;
    thumbnail_error: string | null;
    hires_url: string | null;
    width: number | null;
    height: number | null;
  }>();
  for (const asset of existingAssets) {
    existingMap.set(asset.relative_path, {
      id: asset.id,
      is_deleted: asset.is_deleted === true,
      last_seen_at: (asset.last_seen_at as string | null) ?? "",
      created_at: asset.created_at,
      modified_at: asset.modified_at,
      filename: asset.filename,
      file_size: asset.file_size,
      quick_hash: asset.quick_hash,
      thumbnail_url: asset.thumbnail_url,
      thumbnail_error: asset.thumbnail_error,
      hires_url: asset.hires_url,
      width: asset.width,
      height: asset.height,
    });
  }

  // Determine which files are new or changed
  const changed: string[] = [];
  // Files that are unchanged but have retryable thumbnail failures
  const needsThumbnail: string[] = [];
  // Existing unchanged rows seed the bridge agent's per-scan content identity
  // set, so duplicate copies later in traversal can bypass hash move detection.
  const existingContentIdentities: Array<{ relative_path: string; filename: string; quick_hash: string }> = [];
  // Changed-on-disk files that already have a thumbnail: when the content hash
  // turns out equal the bridge reuses the stored name instead of orphaning it.
  const existingThumbnails: Array<{ relative_path: string; quick_hash: string; thumbnail_url: string }> = [];
  const PERMANENT_THUMB_ERRORS = ["no_preview_or_render_failed"];
  // Hi-res backfill (popdam3#1272): re-render a few unchanged assets per batch
  // that predate the hi-res rendition. Only thumbnails that hit the 800px cap
  // (or whose size was never recorded) can have a larger source.
  const selectBackfill = createHiresBackfillSelector();
  const backfillCandidates: Array<{ path: string; eligible: boolean; edited: boolean }> = [];
  // Unchanged hidden records need their latest history entry to tell whether a
  // returning file revives them (#2405). Everything else stays untouched.
  const unchangedHidden: Array<{ path: string; id: string; last_seen_at: string; quick_hash: string | null; thumbnail_url: string | null }> = [];

  for (const file of files) {
    const f = file as Record<string, unknown>;
    const rp = f.relative_path as string;
    const existing = existingMap.get(rp);

    if (!existing) {
      changed.push(rp);
      continue;
    }

    const incomingMod = new Date(f.modified_at as string).getTime();
    const existingMod = new Date(existing.modified_at).getTime();
    const incomingSize = f.file_size as number;

    // A ≤1ms mtime delta is stat-precision noise, not a save. Node's number and
    // bigint stats round fractional milliseconds differently — bridge 1.16.34
    // (2026-11-20) sent the bigint variant and re-ingested the whole catalog
    // against stored values from the number variant. A real save moves mtime
    // by seconds, and no editor preserves size while shifting 1ms.
    const modDrift = Math.abs(incomingMod - existingMod);
    if (Number.isNaN(modDrift) || modDrift > 1 || incomingSize !== (existing.file_size ?? 0)) {
      changed.push(rp);
      if (existing.quick_hash && existing.thumbnail_url) {
        existingThumbnails.push({ relative_path: rp, quick_hash: existing.quick_hash, thumbnail_url: existing.thumbnail_url });
      }
      continue;
    }

    if (existing.is_deleted) {
      unchangedHidden.push({
        path: rp,
        id: existing.id,
        last_seen_at: existing.last_seen_at,
        quick_hash: existing.quick_hash,
        thumbnail_url: existing.thumbnail_url,
      });
      continue;
    }

    if (existing.quick_hash && existing.filename) {
      existingContentIdentities.push({
        relative_path: rp,
        filename: existing.filename,
        quick_hash: existing.quick_hash,
      });
    }

    // Unchanged file with a retryable thumbnail failure (including
    // no_pdf_compat): the bridge reprocesses it, applies its skip rules, and
    // queues the Windows render itself (#1094: the only render scheduling path).
    if (
      !existing.thumbnail_url &&
      existing.thumbnail_error &&
      !PERMANENT_THUMB_ERRORS.includes(existing.thumbnail_error)
    ) {
      needsThumbnail.push(rp);
    } else {
      backfillCandidates.push({ path: rp, eligible: f.hires_backfill_eligible !== false, edited: existing.modified_at > existing.created_at });
    }
  }
  // Files edited since they were added may show an old picture, so they go before the rest.
  for (const { path, eligible } of [...backfillCandidates.filter((c) => c.edited), ...backfillCandidates.filter((c) => !c.edited)]) {
    const thumbnail = selectBackfill(existingMap.get(path)!, path, eligible);
    if (!thumbnail) continue;
    needsThumbnail.push(path);
    existingThumbnails.push(thumbnail);
  }

  if (unchangedHidden.length > 0) {
    const latestHistoryByAsset = new Map<string, { new_relative_path: string; detected_at: string }>();
    const HISTORY_ID_CHUNK = 100;
    const HISTORY_PAGE_SIZE = 1000;
    const hiddenIds = unchangedHidden.map((h) => h.id);
    for (let i = 0; i < hiddenIds.length; i += HISTORY_ID_CHUNK) {
      const idChunk = hiddenIds.slice(i, i + HISTORY_ID_CHUNK);
      for (let offset = 0;; offset += HISTORY_PAGE_SIZE) {
        const rows = rowOrThrow(
          await db
            .from("asset_path_history")
            .select("asset_id, new_relative_path, detected_at")
            .in("asset_id", idChunk)
            .order("detected_at", { ascending: false })
            .order("id", { ascending: false })
            .range(offset, offset + HISTORY_PAGE_SIZE - 1),
          "the file's retirement history",
        ) as Array<{ asset_id: string; new_relative_path: string; detected_at: string }> | null;
        const page = rows ?? [];
        for (const row of page) {
          const prev = latestHistoryByAsset.get(row.asset_id);
          if (!prev || Date.parse(row.detected_at) > Date.parse(prev.detected_at)) {
            latestHistoryByAsset.set(row.asset_id, {
              new_relative_path: row.new_relative_path,
              detected_at: row.detected_at,
            });
          }
        }
        if (page.length < HISTORY_PAGE_SIZE) break;
      }
    }

    const now = Date.now();
    for (const hidden of unchangedHidden) {
      const lastHistory = latestHistoryByAsset.get(hidden.id) ?? null;
      if (revivalSeenAt(lastHistory, hidden.last_seen_at, now)) {
        changed.push(hidden.path);
        if (hidden.quick_hash && hidden.thumbnail_url) {
          existingThumbnails.push({
            relative_path: hidden.path,
            quick_hash: hidden.quick_hash,
            thumbnail_url: hidden.thumbnail_url,
          });
        }
      }
    }
  }

  // Sheets from before the scan cutoff that the bridge may still process (#2022).
  const scanMinDate = await getCachedConfig<string>(db, "SCAN_MIN_DATE");
  const toProcess = new Set([...changed, ...needsThumbnail]);
  const oldSheets = await admitOldSheets(
    db,
    files
      .filter((f: Record<string, unknown>) => toProcess.has(f.relative_path as string) && isBeforeScanCutoff(f.modified_at as string, scanMinDate))
      .map((f: Record<string, unknown>) => f.relative_path as string),
  );

  return json({
    ok: true,
    changed,
    old_sheets: oldSheets,
    needs_thumbnail: needsThumbnail,
    existing_content_identities: existingContentIdentities,
    existing_thumbnails: existingThumbnails,
  });
}

// ── Route: save-checkpoint ───────────────────────────────────────────

async function handleSaveCheckpoint(body: Record<string, unknown>, agentId: string) {
  const sessionId = requireString(body, "session_id");
  const lastCompletedDir = requireString(body, "last_completed_dir");

  const db = serviceClient();
  const { error } = await db
    .from("admin_config")
    .upsert({
      key: "SCAN_CHECKPOINT",
      value: {
        session_id: sessionId,
        last_completed_dir: lastCompletedDir,
        saved_at: new Date().toISOString(),
        agent_id: agentId,
      },
      updated_at: new Date().toISOString(),
    }, { onConflict: "key" });

  if (error) return err(error.message, 500);
  return json({ ok: true });
}

// ── Route: get-checkpoint ───────────────────────────────────────────

async function handleGetCheckpoint(agentId: string) {
  const db = serviceClient();
  const { data, error } = await db
    .from("admin_config")
    .select("value")
    .eq("key", "SCAN_CHECKPOINT")
    .maybeSingle();

  if (error) return err(error.message, 500);
  if (!data) return json({ ok: true, checkpoint: null });

  const checkpoint = data.value as Record<string, unknown>;
  // Only return checkpoint if it belongs to this agent
  if (checkpoint.agent_id !== agentId) {
    return json({ ok: true, checkpoint: null });
  }

  return json({ ok: true, checkpoint });
}

// ── Route: clear-checkpoint ─────────────────────────────────────────

async function handleClearCheckpoint() {
  const db = serviceClient();
  okOrThrow(await db.from("admin_config").delete().eq("key", "SCAN_CHECKPOINT"), "SCAN_CHECKPOINT");
  return json({ ok: true });
}

// ── Route: report-update-status ──────────────────────────────────────

// Whitelisted fields sent by the bridge and windows-agent self-updaters.
// Anything else in the body is dropped; agent_id comes from the authenticated key.
const UPDATE_STATUS_STRING_FIELDS: Record<string, number> = {
  status: 32,
  error: 2000,
  old_version: 64,
  new_version: 64,
  current_digest: 200,
  latest_digest: 200,
  checked_tag: 128,
  container_id: 128,
  checked_at: 40,
  started_at: 40,
  failed_at: 40,
};
const UPDATE_STATUS_VALUES = new Set([
  "updating",
  "restarting",
  "completed",
  "failed",
  "rolled_back",
  "installer_required",
]);

function sanitizeUpdateStatus(
  body: Record<string, unknown>,
): Record<string, unknown> | string {
  const out: Record<string, unknown> = {};
  for (const [field, maxLen] of Object.entries(UPDATE_STATUS_STRING_FIELDS)) {
    const v = body[field];
    if (v === undefined || v === null) continue;
    if (typeof v !== "string") return `${field} must be a string`;
    // error text is truncated rather than rejected so failure reports still land
    if (v.length > maxLen) {
      if (field === "error") {
        out[field] = v.slice(0, maxLen);
        continue;
      }
      return `${field} exceeds ${maxLen} characters`;
    }
    out[field] = v;
  }
  if (out.status !== undefined && !UPDATE_STATUS_VALUES.has(out.status as string)) {
    return "status is not a recognised update status";
  }
  for (const f of ["checked_at", "started_at", "failed_at"]) {
    if (out[f] !== undefined && Number.isNaN(Date.parse(out[f] as string))) {
      return `${f} must be an ISO timestamp`;
    }
  }
  if (body.update_available !== undefined && body.update_available !== null) {
    if (typeof body.update_available !== "boolean") return "update_available must be a boolean";
    out.update_available = body.update_available;
  }
  return out;
}

async function handleReportUpdateStatus(
  body: Record<string, unknown>,
  agentId: string,
  agentType: string,
) {
  const fields = sanitizeUpdateStatus(body);
  if (typeof fields === "string") return err(fields, 400);
  const db = serviceClient();
  const { error } = await db.from("admin_config").upsert({
    key: "AGENT_UPDATE_STATUS",
    value: {
      ...fields,
      agent_id: agentId,
      agent_type: agentType,
      reported_at: new Date().toISOString(),
    },
    updated_at: new Date().toISOString(),
  });

  if (error) return err(error.message, 500);
  return json({ ok: true });
}

// ── Route: get-latest-build (for self-update) ───────────────────────

async function handleGetLatestBuild(
  body: Record<string, unknown>,
  _agentId: string,
) {
  const agentType = optionalString(body, "agent_type") ?? "windows-render";
  const db = serviceClient();

  const configKey = agentType === "bridge" ? "BRIDGE_LATEST_BUILD" : "WINDOWS_LATEST_BUILD";

  const val = await readRequest(db, configKey);

  if (!val) {
    const repoBase = "https://github.com/u2giants/popdam3/releases";
    return json({
      ok: true,
      latest_version: "0.0.0",
      download_url: agentType === "bridge"
        ? `${repoBase}/latest/download/popdam-bridge-agent.tar.gz`
        : `${repoBase}/latest/download/popdam-windows-agent-dist.zip`,
      checksum_sha256: "",
      release_notes: "",
      published_at: null,
    });
  }

  return json({
    ok: true,
    latest_version: val.version || "0.0.0",
    download_url: val.download_url || "",
    checksum_sha256: val.checksum_sha256 || "",
    release_notes: val.release_notes || "",
    published_at: val.published_at || null,
    runtime_id: val.runtime_id || null,
  });
}

// ── Route: pair (unified pairing code flow for bridge + windows) ────

async function handlePair(body: Record<string, unknown>) {
  const pairingCode = requireString(body, "pairing_code");
  const agentName = optionalString(body, "agent_name") || "agent";

  const db = serviceClient();

  // Look up pairing code
  const { data: pairing, error: lookupErr } = await db
    .from("agent_pairings")
    .select("id, agent_type, agent_name, status, expires_at")
    .eq("pairing_code", pairingCode)
    .eq("status", "pending")
    .maybeSingle();

  if (lookupErr) return err("The pairing code could not be checked. Try again.", 500);
  if (!pairing) {
    logAuth401("invalid_pairing_code", "pair", body, {
      pairing_code_prefix: pairingCode.slice(0, 4),
      agent_name: agentName,
    });
    return err("Invalid or expired pairing code", 401);
  }

  // Check expiry
  if (new Date(pairing.expires_at).getTime() < Date.now()) {
    // Mark as expired
    // The code is refused by its date, whether or not this is saved.
    const { error: expireErr } = await db.from("agent_pairings").update({ status: "expired" }).eq("id", pairing.id);
    if (expireErr) console.error("[pair] could not mark the code as expired:", expireErr.code);
    logAuth401("expired_pairing_code", "pair", body, {
      pairing_id: pairing.id,
      agent_name: agentName,
    });
    return err("Invalid or expired pairing code", 401);
  }

  // Generate a permanent agent key
  const keyBytes = new Uint8Array(32);
  crypto.getRandomValues(keyBytes);
  const rawKey = toHex(keyBytes);

  // Hash for DB storage
  const hashHex = await sha256Hex(rawKey);

  // Use the agent name from the pairing code or the request
  const finalName = agentName !== "agent" ? agentName : (pairing.agent_name || pairing.agent_type);

  // Security (#212): claim the code atomically BEFORE touching registrations.
  // Only one concurrent request can flip pending -> consumed.
  const { data: claimed, error: claimErr } = await db
    .from("agent_pairings")
    .update({ status: "consumed", consumed_at: new Date().toISOString() })
    .eq("id", pairing.id)
    .eq("status", "pending")
    .select("id");

  if (claimErr) return err("Failed to claim pairing code — please retry", 500);
  if (!claimed || claimed.length !== 1) {
    logAuth401("pairing_code_already_consumed", "pair", body, {
      pairing_id: pairing.id,
      agent_name: finalName,
    });
    return err("Invalid or expired pairing code", 401);
  }

  // Put the code back if registration fails, so a legit retry still works.
  const releaseClaim = () =>
    db.from("agent_pairings")
      .update({ status: "pending", consumed_at: null })
      .eq("id", pairing.id)
      .eq("status", "consumed")
      .is("agent_registration_id", null);

  // Never let a pairing code overwrite an agent of a different type. Codes are
  // admin-issued and single-use, so re-keying an existing agent of the SAME
  // type (the admin repair / re-pair flow) stays allowed, updated in place.
  const { data: existing, error: existErr } = await db
    .from("agent_registrations")
    .select("id, agent_type")
    .eq("agent_name", finalName)
    .maybeSingle();
  if (existErr) {
    await releaseClaim();
    return err(existErr.message, 500);
  }
  if (existing && existing.agent_type !== pairing.agent_type) {
    await releaseClaim();
    return err("agent_name is already registered to a different agent type", 409);
  }

  let agentData: { id: string };
  if (existing) {
    const { error: updErr } = await db
      .from("agent_registrations")
      .update({ agent_key_hash: hashHex, last_heartbeat: new Date().toISOString() })
      .eq("id", existing.id);
    if (updErr) {
      await releaseClaim();
      return err(updErr.message, 500);
    }
    agentData = { id: existing.id };
  } else {
    const { data: inserted, error: insErr } = await db
      .from("agent_registrations")
      .insert({
        agent_name: finalName,
        agent_type: pairing.agent_type,
        agent_key_hash: hashHex,
        last_heartbeat: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (insErr || !inserted) {
      await releaseClaim();
      return err(insErr?.message || "Failed to register agent", insErr?.code === "23505" ? 409 : 500);
    }
    agentData = inserted;
  }

  // Link the consumed code to the registration (audit; the claim is already done)
  const { error: linkErr } = await db
    .from("agent_pairings")
    .update({ consumed_by_agent_id: agentData.id, agent_registration_id: agentData.id })
    .eq("id", pairing.id);
  if (linkErr) console.error("[pair] could not link the code to its agent:", linkErr.code);

  return json({
    ok: true,
    agent_id: agentData.id,
    agent_key: rawKey,
    agent_type: pairing.agent_type,
  });
}

// ── Route: bootstrap (Windows agents use pairing_code instead) ─────────

async function handleBootstrap(body: Record<string, unknown>) {
  // Legacy Windows agents send bootstrap_token — map to pairing_code
  const token = requireString(body, "bootstrap_token");
  const agentName = optionalString(body, "agent_name") || "windows-render-agent";

  return handlePair({
    action: "pair",
    pairing_code: token,
    agent_name: agentName,
  });
}

// (legacy handleBootstrap stub removed — the real one is above at handlePair delegation)

async function handleNotifyBuild(
  body: Record<string, unknown>,
  req: Request,
): Promise<Response> {
  // Auth: compare x-deploy-key header against DEPLOY_WEBHOOK_KEY secret
  const deployKey = req.headers.get("x-deploy-key");
  const expectedKey = Deno.env.get("DEPLOY_WEBHOOK_KEY");

  if (!expectedKey) {
    return err("DEPLOY_WEBHOOK_KEY secret not configured", 500);
  }
  if (!deployKey || deployKey !== expectedKey) {
    logAuth401("invalid_deploy_key", "notify-build", body, {
      has_deploy_key: Boolean(deployKey),
    });
    return err("Invalid deploy key", 401);
  }

  const agentType = optionalString(body, "agent_type") ?? "windows-render";
  const version = requireString(body, "version");
  const downloadUrl = requireString(body, "download_url");
  const checksum = optionalString(body, "checksum_sha256") || "";
  const installerUrl = optionalString(body, "installer_url") || "";
  const commitSha = optionalString(body, "commit_sha") || "";

  const configKey = agentType === "bridge" ? "BRIDGE_LATEST_BUILD" : "WINDOWS_LATEST_BUILD";

  const db = serviceClient();
  const { error: upsertErr } = await db
    .from("admin_config")
    .upsert({
      key: configKey,
      value: {
        version,
        download_url: downloadUrl,
        installer_url: installerUrl,
        checksum_sha256: checksum,
        commit_sha: commitSha,
        published_at: new Date().toISOString(),
      },
      updated_at: new Date().toISOString(),
    }, { onConflict: "key" });

  if (upsertErr) return err(upsertErr.message, 500);

  console.log(`[notify-build] Updated ${configKey}: v${version} (${commitSha.slice(0, 7)})`);
  return json({ ok: true, config_key: configKey, version });
}

// ── Route: claim-sibling-scan ────────────────────────────────────────
// Bridge Agent claims the oldest pending sibling scan request, or reclaims a
// stale claimed request after its lease expires.

async function handleClaimSiblingScan(_body: Record<string, unknown>, agentId: string) {
  const db = serviceClient();

  // Fetch all sibling_scan_request_* keys that may be claimable.
  const { data: rows, error: fetchErr } = await db
    .from("admin_config")
    .select("key, value, updated_at")
    .like("key", "sibling_scan_request_%")
    // Only open requests. Finished rows are never deleted, so without this
    // filter the oldest finished rows filled the window and no new request
    // was ever claimed (dead since 2026-06-09). Newest first: the newest
    // request is the one a user is watching a spinner for.
    .in("value->>status", ["pending", "claimed"])
    .order("updated_at", { ascending: false })
    .limit(50);

  if (fetchErr) return err(fetchErr.message, 500);

  const pendingRequests: Array<{ key: string; value: Record<string, unknown> }> = [];
  const now = Date.now();
  for (const row of rows || []) {
    const val = row.value as Record<string, unknown>;
    const claimedAt = typeof val?.claimed_at === "string" ? Date.parse(val.claimed_at) : Date.parse(row.updated_at);
    const isStaleClaim = val?.status === "claimed" && (!Number.isFinite(claimedAt) || now - claimedAt > SIBLING_SCAN_LEASE_MS);
    if (val && (val.status === "pending" || isStaleClaim)) {
      pendingRequests.push({ key: row.key, value: val });
    }
  }

  if (pendingRequests.length === 0) {
    return json({ ok: true, request: null });
  }

  // Claim the newest one
  const oldest = pendingRequests[0];
  const requestId = oldest.key.replace("sibling_scan_request_", "");

  const claimedValue = {
    ...oldest.value,
    status: "claimed",
    claimed_by: agentId,
    claimed_at: new Date().toISOString(),
  };

  const { error: claimErr } = await db
    .from("admin_config")
    .update({ value: claimedValue, updated_at: new Date().toISOString() })
    .eq("key", oldest.key);

  if (claimErr) return err(claimErr.message, 500);

  console.log(`[claim-sibling-scan] Agent ${agentId} claimed request ${requestId} for folder ${oldest.value.folder_path}`);

  return json({
    ok: true,
    request: {
      request_id: requestId,
      folder_path: oldest.value.folder_path,
      extensions: oldest.value.extensions ?? [".jpg", ".jpeg", ".png"],
    },
  });
}

// ── Route: complete-sibling-scan ────────────────────────────────────
// Bridge Agent reports completion or failure of a sibling scan.

const SIBLING_SWEEP_DELETE_CHUNK = 50;

async function handleCompleteSiblingScan(body: Record<string, unknown>) {
  const requestId = requireString(body, "request_id");
  const status = requireString(body, "status"); // "completed" | "failed"
  const images = (body.images as Array<Record<string, unknown>>) || [];
  const errorMessage = optionalString(body, "error_message");
  const db = serviceClient();

  const configKey = `sibling_scan_request_${requestId}`;

  const oldVal = await readRequest(db, configKey);
  if (!oldVal) return err("Request not found", 404);

  const newVal = {
    ...oldVal,
    status,
    processed_at: new Date().toISOString(),
    images: status === "completed" ? images : [],
    error_message: status === "failed" ? errorMessage : null,
  };

  const { error: updErr } = await db
    .from("admin_config")
    .update({ value: newVal, updated_at: new Date().toISOString() })
    .eq("key", configKey);

  if (updErr) return err(updErr.message, 500);

  // Finished requests are only a 10-minute result cache; nothing else removed
  // them, so they piled up for months (#1117). Sweep old ones here.
  try {
    const oldRows = rowOrThrow(
      await db
        .from("admin_config")
        .select("key, value, updated_at")
        .like("key", "sibling_scan_request_%")
        .order("updated_at", { ascending: true })
        .limit(500),
      "the old scan requests",
    );
    const nowMs = Date.now();
    const expired = (oldRows ?? [])
      .filter((r: { key: string; value: unknown; updated_at: string }) => r.key !== configKey && isExpiredSiblingScanRow(r.value, r.updated_at, nowMs))
      .map((r: { key: string }) => r.key);
    // The key list travels in the request URL: 500 keys overflow it and the
    // delete fails without throwing, so go in URL-sized groups and check each.
    let removed = 0;
    for (let i = 0; i < expired.length; i += SIBLING_SWEEP_DELETE_CHUNK) {
      const { error: sweepError } = await db
        .from("admin_config")
        .delete()
        .in("key", expired.slice(i, i + SIBLING_SWEEP_DELETE_CHUNK));
      if (sweepError) {
        console.warn("[complete-sibling-scan] cleanup chunk failed", sweepError.message);
        break;
      }
      removed += Math.min(SIBLING_SWEEP_DELETE_CHUNK, expired.length - i);
    }
    if (removed > 0) console.log(`[complete-sibling-scan] Removed ${removed} finished request rows`);
  } catch (e) {
    console.warn("[complete-sibling-scan] cleanup failed", (e as Error).message);
  }

  console.log(`[complete-sibling-scan] Request ${requestId}: ${status}, ${images.length} images`);
  return json({ ok: true });
}

// ── Route: claim-hygiene-scan ───────────────────────────────────────

async function handleClaimHygieneScan(_body: Record<string, unknown>, agentId: string) {
  const db = serviceClient();
  const req = await readRequest(db, "HYGIENE_SCAN_REQUEST");

  // Windows polls again only after its scan exits. If the final report failed,
  // let that same agent rescan without counting the previous pass twice.
  const retry = req?.status === "claimed" && req.claimed_by === agentId;
  if (!req || (req.status !== "pending" && !retry)) {
    return json({ ok: true, request: null });
  }

  const claimed = {
    ...req,
    ...(retry ? { findings_so_far: 0, progress: {} } : {}),
    status: "claimed",
    claimed_by: agentId,
    claimed_at: new Date().toISOString(),
  };

  const { error: claimErr } = await db.from("admin_config").upsert(
    { key: "HYGIENE_SCAN_REQUEST", value: claimed, updated_at: new Date().toISOString() },
    { onConflict: "key" },
  );

  if (claimErr) return err(claimErr.message, 500);
  return json({ ok: true, request: claimed });
}

// ── Route: report-hygiene-findings ──────────────────────────────────

async function handleReportHygieneFindings(body: Record<string, unknown>) {
  const findings = body.findings as Array<Record<string, unknown>>;
  const sessionId = optionalString(body, "session_id");
  const done = body.done === true;
  const scanError = optionalString(body, "error");

  // Accept progress counters from agent
  const progressCounters = body.progress as Record<string, unknown> | undefined;

  if (!Array.isArray(findings)) return err("findings must be an array");

  const db = serviceClient();

  // Upsert findings in batches
  const CHUNK = 100;
  let inserted = 0;
  for (let i = 0; i < findings.length; i += CHUNK) {
    const chunk = findings.slice(i, i + CHUNK);
    const rows = chunk
      .filter((f) => !isExcludedRelativePath(f.relative_path as string))
      .map((f) => ({
        asset_id: (f.asset_id as string) || null,
        relative_path: f.relative_path as string,
        filename: f.filename as string,
        check_type: f.check_type as string,
        severity: (f.severity as string) || "warning",
        status: "open",
        details: f.details || {},
        scan_session_id: sessionId,
        found_by_agent: (f.found_by_agent as string) || null,
      }));

    if (rows.length === 0) continue;

    // The unique index on (relative_path, check_type) is PARTIAL (status !=
    // 'resolved'), and PostgREST upsert cannot name a partial index, so a
    // plain upsert always fails with 42P10. Match open rows ourselves: update
    // the ones that already exist, insert the rest, and surface any error
    // instead of reporting a successful scan with nothing stored.
    const { data: existing, error: existingErr } = await db.from("hygiene_findings")
      .select("id, relative_path, check_type")
      .in("relative_path", rows.map((r) => r.relative_path))
      .neq("status", "resolved");
    if (existingErr) return err(`hygiene lookup failed: ${existingErr.message}`, 500);
    const existingIds = new Map<string, string>();
    for (const row of existing ?? []) existingIds.set(`${row.relative_path}\u0000${row.check_type}`, row.id);

    const toInsert: typeof rows = [];
    for (const row of rows) {
      const id = existingIds.get(`${row.relative_path}\u0000${row.check_type}`);
      if (!id) {
        toInsert.push(row);
        continue;
      }
      const { error } = await db.from("hygiene_findings").update({
        asset_id: row.asset_id,
        filename: row.filename,
        severity: row.severity,
        details: row.details,
        scan_session_id: row.scan_session_id,
        found_by_agent: row.found_by_agent,
      }).eq("id", id);
      if (error) return err(`hygiene update failed: ${error.message}`, 500);
      inserted++;
    }
    if (toInsert.length > 0) {
      const { error } = await db.from("hygiene_findings").insert(toInsert);
      if (error) return err(`hygiene insert failed: ${error.message}`, 500);
      inserted += toInsert.length;
    }
  }

  // Read current state to MERGE (not overwrite) — preserves claimed_at, claimed_by, etc.
  // A failed read must stop here: an empty state would revive a cancelled scan.
  const currentState = await readRequest(db, "HYGIENE_SCAN_REQUEST") ?? {};

  // Check if scan was cancelled (status changed to "cancelled")
  const isCancelled = currentState.status === "cancelled";

  // Update progress on every batch (not just when done)
  if (sessionId && !done && !isCancelled) {
    const merged: Record<string, unknown> = {
      ...currentState,
      updated_at: new Date().toISOString(),
      findings_so_far: inserted + ((currentState.findings_so_far as number) || 0),
    };
    if (progressCounters) {
      merged.progress = progressCounters;
    }
    // The findings above are saved; only the progress figures are at stake.
    const { error: progressErr } = await db.from("admin_config").upsert({
      key: "HYGIENE_SCAN_REQUEST",
      value: merged,
      updated_at: new Date().toISOString(),
    }, { onConflict: "key" });
    if (progressErr) console.warn(`[report-hygiene-findings] progress not saved: ${progressErr.message}`);
  }

  // If done, mark scan request as completed
  if (done && sessionId) {
    const finalValue: Record<string, unknown> = {
      ...currentState,
      status: scanError ? "error" : (isCancelled ? "cancelled" : "completed"),
      completed_at: new Date().toISOString(),
      total_findings: ((currentState.findings_so_far as number) || 0) + inserted,
    };
    if (scanError) finalValue.error = scanError;
    if (progressCounters) finalValue.progress = progressCounters;
    await saveRequest(db, "HYGIENE_SCAN_REQUEST", finalValue);
  }

  return json({ ok: true, inserted, cancelled: isCancelled });
}

// ── Route: claim-style-guide-crawl ──────────────────────────────────

async function handleClaimStyleGuideCrawl(_body: Record<string, unknown>, agentId: string) {
  const db = serviceClient();

  const req = await readRequest(db, "STYLE_GUIDE_CRAWL_REQUEST");
  if (!req) return json({ ok: true, run_id: null });

  const isPending = req.status === "pending";
  const isOrphan = req.status === "claimed" && req.claimed_by === agentId;

  if (!isPending && !isOrphan) return json({ ok: true, run_id: null });

  // Read roots
  const rootsRow = rowOrThrow(
    await db
      .from("admin_config")
      .select("value")
      .eq("key", "STYLE_GUIDE_SCAN_ROOTS")
      .maybeSingle(),
    "the style guide folders",
  );

  const roots = (rootsRow?.value as string[]) || [];

  // A bridge restart must resume the already claimed run instead of creating a
  // competing crawl. Older claims have no run_id and fall through once.
  if (isOrphan && typeof req.run_id === "string" && req.run_id) {
    return json({ ok: true, run_id: req.run_id, roots, resumed: true });
  }

  // Claim the request
  await saveRequest(db, "STYLE_GUIDE_CRAWL_REQUEST", { ...req, status: "claimed", claimed_by: agentId, claimed_at: new Date().toISOString() });

  // Create crawl run
  const { data: run, error: runErr } = await db
    .from("style_guide_crawl_runs")
    .insert({
      status: "running",
      agent_id: agentId,
      roots_scanned: roots,
      started_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (runErr) return err(runErr.message, 500);

  await saveRequest(db, "STYLE_GUIDE_CRAWL_REQUEST", {
    ...req,
    status: "claimed",
    claimed_by: agentId,
    claimed_at: new Date().toISOString(),
    run_id: run.id,
  });

  console.log(`[claim-style-guide-crawl] Agent ${agentId} claimed crawl, run_id=${run.id}`);
  return json({ ok: true, run_id: run.id, roots });
}

// ── Route: complete-style-guide-crawl ───────────────────────────────

async function handleCompleteStyleGuideCrawl(body: Record<string, unknown>) {
  const db = serviceClient();
  const runId = body.run_id as string;
  const files = (body.files as Record<string, unknown>[]) || [];
  const done = body.done === true;
  const totalFiles = body.total_files as number | undefined;
  const crawlError = body.error as string | undefined;
  const inaccessibleRoots = (body.inaccessible_roots as string[]) || [];
  const finalFileCount = totalFiles ?? 0;

  if (!runId) return err("run_id is required");

  // Server-side guard: PopSG only stores files it can render a preview for.
  // Mirrors INGESTABLE_EXTENSIONS in apps/bridge-agent/src/style-guide-crawler.ts
  // so an older agent build cannot reintroduce unrenderable files.
  const ingestable = files.filter((f) => {
    const ext = typeof f.file_extension === "string" ? f.file_extension.toLowerCase() : "";
    return SG_INGESTABLE_EXTENSIONS.has(ext);
  });
  if (ingestable.length !== files.length) {
    console.warn("[complete-style-guide-crawl] Dropped unrenderable files", {
      run_id: runId,
      dropped: files.length - ingestable.length,
      received: files.length,
    });
  }

  // Upsert files in batch
  if (ingestable.length > 0) {
    const rows = ingestable.map((f) => {
      const reportedModifiedAt = typeof f.modified_at === "string" ? f.modified_at : null;
      const parsedModifiedAt = reportedModifiedAt ? Date.parse(reportedModifiedAt) : Number.NaN;
      const modifiedAt = reportedModifiedAt && Number.isFinite(parsedModifiedAt) &&
          parsedModifiedAt <= Date.now() + MAX_FUTURE_FILE_DATE_MS
        ? reportedModifiedAt
        : null;
      if (reportedModifiedAt && !modifiedAt) {
        console.error("[complete-style-guide-crawl] Quarantined invalid future file date", {
          relative_path: f.relative_path,
          reported_modified_at: reportedModifiedAt,
        });
      }

      return {
        root_label: f.root_label as string,
        relative_path: f.relative_path as string,
        directory_path: f.directory_path as string,
        filename: f.filename as string,
        basename_no_ext: f.basename_no_ext as string,
        file_extension: (f.file_extension as string) || null,
        property_folder: (f.property_folder as string) || null,
        style_guide_folder: (f.style_guide_folder as string) || null,
        normalized_name: f.normalized_name as string,
        normalized_style_guide_folder: (f.normalized_style_guide_folder as string) || null,
        size_bytes: (f.size_bytes as number) || null,
        modified_at: modifiedAt,
        // Licensor "With Likeness" / "No Likeness" file naming only; NULL otherwise (#132).
        has_talent_likeness: talentLikenessFromFilename(f.filename as string),
        // thumbnail_url and thumbnail_error are intentionally omitted — the crawl agent
        // has no knowledge of render state. Including them would overwrite rendered
        // thumbnails with null on every crawl.
      };
    });

    // popdam3#804: the RPC writes a file row only when its content changed (or
    // it returns active) and records "seen by this run" in a side table, so an
    // unchanged file costs no row rewrite and no snapshot rebuild. It returns
    // every crawled row's id; reconcile reads the side table.
    const { data: upsertedRows, error: upsertErr } = await db
      .rpc("upsert_style_guide_crawl_files", { p_run_id: runId, p_rows: rows });
    const fileIds = parseCrawlUpsertIds(upsertedRows);
    logIndexedWriteResult("public.style_guide_files", "crawl-upsert", rows.length, upsertErr ? 0 : fileIds?.length ?? null);

    if (upsertErr) {
      console.error("[complete-style-guide-crawl] Upsert error:", upsertErr);
      return err(`File upsert failed: ${upsertErr.message}`, 500);
    }

    if (fileIds === null) return err("File upsert returned an invalid reply", 500);

    // Queue render jobs for this batch progressively (don't wait until crawl done)
    if (fileIds.length > 0) {
      const { error: queueErr } = await db.rpc("queue_sg_render_jobs_by_ids", { p_file_ids: fileIds });
      if (queueErr) {
        console.warn("[complete-style-guide-crawl] SG render queue error (non-fatal):", queueErr.message);
      }
    }
  }

  if (done) {
    const { data: runData, error: runErr } = await db
      .from("style_guide_crawl_runs")
      .select("roots_scanned, ingest_completed_at")
      .eq("id", runId)
      .single();
    if (runErr || !runData) return err(`Could not load crawl state: ${runErr?.message ?? "run not found"}`, 500);
    const rootsScanned = (runData?.roots_scanned as string[] | null) || [];
    // Continuation calls must keep the first ingest timestamp: it anchors the
    // bounded retry window for a timed-out matview refresh step.
    const ingestCompletedAt = (runData?.ingest_completed_at as string | null) ?? new Date().toISOString();
    const inaccessibleRootSet = new Set(inaccessibleRoots);
    const accessibleRoots = rootsScanned.filter((root) => !inaccessibleRootSet.has(root));
    const rootLabels = [...new Set(rootsScanned.map((root) => root.split("/").filter(Boolean).pop() || root))];
    let acceptedFileCount = 0;
    for (const rootLabel of rootLabels) {
      const { data: count, error: acceptedCountErr } = await db
        .rpc("count_style_guide_crawl_seen", { p_root_label: rootLabel, p_run_id: runId });
      if (acceptedCountErr) {
        console.error("[complete-style-guide-crawl] Could not count accepted files:", acceptedCountErr.message);
        return err(`Could not count accepted crawl files: ${acceptedCountErr.message}`, 500);
      }
      const seenCount = parseCrawlSeenCount(count);
      if (seenCount === null || !Number.isSafeInteger(acceptedFileCount + seenCount)) {
        return err("Could not count accepted crawl files: invalid reply", 500);
      }
      acceptedFileCount += seenCount;
    }
    const zeroFileCrawl = finalFileCount === 0;
    const effectiveCrawlError = crawlError ||
      (zeroFileCrawl
        ? inaccessibleRoots.length > 0
          ? `Style guide crawl found 0 files; inaccessible roots: ${inaccessibleRoots.join(", ")}`
          : "Style guide crawl found 0 files; stale cleanup skipped"
        : undefined);

    if (effectiveCrawlError) {
      okOrThrow(
        await db.from("style_guide_crawl_runs").update({
          status: "failed",
          lifecycle_state: "failed",
          error_message: effectiveCrawlError,
          completed_at: new Date().toISOString(),
          files_found: finalFileCount,
          ...(inaccessibleRoots.length ? { inaccessible_roots: inaccessibleRoots } : {}),
        }).eq("id", runId),
        "the crawl",
      );

      await saveRequest(db, "STYLE_GUIDE_CRAWL_REQUEST", {
        status: "failed",
        error: effectiveCrawlError,
        completed_at: new Date().toISOString(),
        files_found: finalFileCount,
        inaccessible_roots: inaccessibleRoots,
      });
    } else {
      // Persist the accepted ingest result before asking the database guard to
      // evaluate this run. The guard deliberately reads files_found from the
      // run row; leaving the default zero here makes a healthy crawl look empty.
      const { error: ingestStateErr } = await db.from("style_guide_crawl_runs").update(
        buildSgIngestCompletionUpdate(
          finalFileCount,
          acceptedFileCount,
          inaccessibleRoots,
          ingestCompletedAt,
        ),
      ).eq("id", runId);
      if (ingestStateErr) {
        console.error("[complete-style-guide-crawl] Could not persist ingest completion:", ingestStateErr.message);
        return err(`Could not persist crawl ingest completion: ${ingestStateErr.message}`, 500);
      }

      // ── Reconcile BEFORE completion ───────────────────────────────
      // shared-db migration 20260905104802 adds CHECK constraint
      // `style_guide_crawl_runs_completion_requires_reconcile`: a run may not be
      // written as status='completed' until BOTH reconcile_completed_at and
      // refresh_completed_at are set. So the order here is mandatory:
      //   1. request the database-side retire job (shared-db#3458) and poll; while work
      //      remains, return an additive continuation state so the bridge calls
      //      again instead of holding one Edge request open indefinitely,
      //   2. refresh the matviews WITH the run id (that is what stamps
      //      refresh_completed_at),
      //   3. only then mark the run completed.
      // Both RPCs are service-role only; `db` is serviceClient(), so the caller
      // key is correct.
      let reconcileOk = accessibleRoots.length > 0;
      let reconcileFailure: string | undefined = accessibleRoots.length > 0 ? undefined : "No accessible roots to reconcile; refusing to report completion";
      let reconcileAttentionRequired = false;

      // shared-db#3458: the retire step runs inside the database (pg_cron job
      // sg-reconcile-requested, 10 min budget) because PostgREST's 8 s ceiling
      // is exceeded right after the nightly ingest. Record the request once,
      // then poll the run row until the job finishes or the guard parks it.
      if (reconcileOk) {
        const reconcileRoots = [...new Set(accessibleRoots.map((root) => root.split("/").filter(Boolean).pop() || root))];
        const { data: rec, error: recErr } = await db
          .from("style_guide_crawl_runs")
          .select(
            "reconcile_requested_at, reconcile_completed_at, reconcile_job_error, lifecycle_state, guard_state, guard_reason, files_deactivated, stale_remaining",
          )
          .eq("id", runId)
          .single();
        if (recErr || !rec) return err(`Could not load reconcile state: ${recErr?.message ?? "run not found"}`, 500);
        if (!rec.reconcile_requested_at) {
          const { error: reqErr } = await db.rpc("request_sg_reconcile", { p_run_id: runId, p_root_labels: reconcileRoots });
          if (reqErr) return err(`Could not request reconcile: ${reqErr.message}`, 500);
          return json({ ok: true, state: "reconciling", retry_after_ms: SG_SCHEDULED_REFRESH_RETRY_MS });
        }
        if (rec.lifecycle_state === "attention_required" || (rec.guard_state && rec.guard_state !== "ok")) {
          reconcileOk = false;
          reconcileAttentionRequired = true;
          reconcileFailure = `Reconcile guard "${rec.guard_state}" fired: ${rec.guard_reason ?? "no reason given"}`;
          logIndexedWriteResult("public.style_guide_files", "crawl-reconcile", null, null);
          console.error("[complete-style-guide-crawl]", reconcileFailure);
        } else if (rec.reconcile_job_error) {
          reconcileOk = false;
          reconcileFailure = `Reconcile failed: ${rec.reconcile_job_error}`;
          logIndexedWriteResult("public.style_guide_files", "crawl-reconcile", null, null);
          console.error("[complete-style-guide-crawl]", reconcileFailure);
        } else if (!rec.reconcile_completed_at) {
          return json({
            ok: true,
            state: "reconciling",
            retry_after_ms: SG_SCHEDULED_REFRESH_RETRY_MS,
            counters: { deactivated: Number(rec.files_deactivated ?? 0), remaining: Number(rec.stale_remaining ?? 0) },
          });
        } else {
          const deactivated = Number(rec.files_deactivated ?? 0);
          logIndexedWriteResult("public.style_guide_files", "crawl-reconcile", deactivated, deactivated);
          console.log(`[complete-style-guide-crawl] Reconcile done in database: deactivated=${deactivated}`);
        }
      }

      // The existing scheduler owns aggregate refresh. Require success after
      // this crawl's reconciliation boundary, then drain bounded search slices.
      if (reconcileOk) {
        const searchBatchSize = 5000;
        const refresh = await runScheduledSgRefresh(
          runId,
          searchBatchSize,
          async (args) => await db.rpc("await_style_guide_matview_refresh", args),
          async (args) => await db.rpc("refresh_style_guide_matviews", args),
        );
        if (refresh.pending) {
          const { error } = await db.from("style_guide_crawl_runs").update({ lifecycle_state: "refreshing" }).eq("id", runId);
          if (error) return err(`Could not persist scheduled-refresh wait: ${error.message}`, 500);
          return json({ ok: true, state: "refreshing", retry_after_ms: SG_SCHEDULED_REFRESH_RETRY_MS });
        }
        if (
          refresh.error && refresh.failedStep === "search" && shouldRetrySgRefreshTimeout(refresh.error, refresh.refreshedAt ?? ingestCompletedAt, Date.now())
        ) {
          console.warn("[complete-style-guide-crawl]", "Bounded search refresh timed out; retrying");
          const { error: retryStateErr } = await db.from("style_guide_crawl_runs").update({
            lifecycle_state: "refreshing",
          }).eq("id", runId);
          if (retryStateErr) return err(`Could not persist refresh retry: ${retryStateErr.message}`, 500);
          return json({
            ok: true,
            state: "refreshing",
            retry_after_ms: SG_REFRESH_TIMEOUT_RETRY_MS,
            counters: { refresh_timeout_retries: 1 },
          });
        }
        if (refresh.error) {
          reconcileOk = false;
          reconcileFailure = `Matview refresh step ${refresh.failedStep} failed: ${refresh.error}`;
          console.error("[complete-style-guide-crawl]", reconcileFailure);
        } else {
          const synced = refresh.synced;
          if (hasMoreSgSearchDocuments(synced, searchBatchSize)) {
            const { error: continuationErr } = await db.from("style_guide_crawl_runs").update({
              lifecycle_state: "refreshing",
              refresh_completed_at: null,
            }).eq("id", runId);
            if (continuationErr) {
              return err(`Could not persist search refresh continuation: ${continuationErr.message}`, 500);
            }
            return json({
              ok: true,
              state: "refreshing",
              retry_after_ms: 1_000,
              counters: { search_documents_synced: synced },
            });
          }
        }
      }

      if (!reconcileOk) {
        // Completion was not earned. Record the run as failed with the reason
        // rather than attempting a write the database would reject anyway.
        okOrThrow(
          await db.from("style_guide_crawl_runs").update({
            status: "failed",
            lifecycle_state: reconcileAttentionRequired ? "attention_required" : "failed",
            error_message: reconcileFailure,
            completed_at: new Date().toISOString(),
            files_found: finalFileCount,
            ...(inaccessibleRoots.length ? { inaccessible_roots: inaccessibleRoots } : {}),
          }).eq("id", runId),
          "the crawl",
        );

        await saveRequest(db, "STYLE_GUIDE_CRAWL_REQUEST", {
          status: "failed",
          error: reconcileFailure,
          completed_at: new Date().toISOString(),
          files_found: finalFileCount,
          inaccessible_roots: inaccessibleRoots,
        });

        console.log(
          `[complete-style-guide-crawl] Run ${runId} done=${done}, files=${finalFileCount}, error=${reconcileFailure}`,
        );
        return json({
          ok: true,
          state: reconcileAttentionRequired ? "attention_required" : "failed",
          error: reconcileFailure,
        });
      }

      const { error: completeErr } = await db.from("style_guide_crawl_runs").update(
        buildSgCrawlCompletionUpdate(
          finalFileCount,
          inaccessibleRoots,
          new Date().toISOString(),
        ),
      ).eq("id", runId);
      if (completeErr) {
        console.error("[complete-style-guide-crawl] Completion update failed:", completeErr.message);
        return err(`Crawl completion failed: ${completeErr.message}`, 500);
      }

      await saveRequest(db, "STYLE_GUIDE_CRAWL_REQUEST", {
        status: "completed",
        completed_at: new Date().toISOString(),
        files_found: finalFileCount,
        inaccessible_roots: inaccessibleRoots,
      });
    }
    console.log(
      `[complete-style-guide-crawl] Run ${runId} done=${done}, files=${finalFileCount}, error=${effectiveCrawlError || "none"}`,
    );
  }

  return json({ ok: true, ...(done ? { state: "completed" } : {}) });
}

// ── Route: claim-sg-render ───────────────────────────────────────

async function handleClaimSgRender(_body: Record<string, unknown>, agentId: string) {
  const db = serviceClient();

  // Jobs whose last attempt died with the agent are never reclaimed; fail them
  // so they surface in PopSG. A sweep problem must not stop claiming.
  const sweepNow = new Date().toISOString();
  const sweep = await failExhaustedSgRenderJobs(
    {
      listExhausted: (maxAttempts, now, limit) =>
        db.from("style_guide_render_queue")
          .select("id, style_guide_file_id, attempts")
          .eq("status", "claimed")
          .lt("lease_expires_at", now)
          .gte("attempts", maxAttempts)
          .order("created_at")
          .limit(limit),
      failIfStillExpired: (id, fields, now) =>
        db.from("style_guide_render_queue").update(fields, { count: "exact" })
          .eq("id", id).eq("status", "claimed").lt("lease_expires_at", now),
      recordFileError: (id, message) =>
        db.from("style_guide_files").update({ thumbnail_error: message }, { count: "exact" }).eq("id", id).is("thumbnail_url", null),
    },
    sweepNow,
  );
  if (sweep.failed.length) console.warn(`[claim-sg-render] failed ${sweep.failed.length} exhausted job(s): ${sweep.failed.join(", ")}`);
  if (sweep.error) console.error(`[claim-sg-render] exhausted-job sweep: ${sweep.error}`);

  const { data, error } = await db.rpc("claim_sg_render_jobs", {
    p_agent_id: agentId,
    p_batch_size: 1,
    p_max_attempts: SG_RENDER_MAX_ATTEMPTS,
  });
  if (error) {
    console.error("[claim-sg-render] RPC error:", error);
    return err(`claim_sg_render_jobs failed: ${error.message}`, 500);
  }

  const jobs = data as Array<{ id: string; style_guide_file_id: string }> | null;
  if (!jobs || jobs.length === 0) return json({ ok: true, job: null });

  const row = jobs[0];

  // Fetch file metadata needed by the agent. A failed read leaves the job claimed; it is
  // claimed again when its lease expires.
  const fileRow = rowOrThrow(
    await db
      .from("style_guide_files")
      .select("relative_path, file_extension, filename")
      .eq("id", row.style_guide_file_id)
      .maybeSingle(),
    "the claimed style guide file",
  );

  if (!fileRow) {
    // Mark job failed so it doesn't stay claimed
    okOrThrow(
      await db.from("style_guide_render_queue").update({
        status: "failed",
        completed_at: new Date().toISOString(),
        error_message: "File record not found",
      }).eq("id", row.id),
      "the style guide render job",
    );
    return json({ ok: true, job: null });
  }

  return json({
    ok: true,
    job: {
      job_id: row.id,
      style_guide_file_id: row.style_guide_file_id,
      relative_path: fileRow.relative_path,
      file_type: (fileRow.file_extension || "").toLowerCase().replace(/^\./, ""),
      filename: fileRow.filename,
    },
  });
}

// ── Route: complete-sg-render ────────────────────────────────────

async function handleCompleteSgRender(body: Record<string, unknown>) {
  const db = serviceClient();
  const jobId = body.job_id as string;
  const success = body.success === true;
  const thumbnailUrl = body.thumbnail_url as string | undefined;
  const errorMsg = body.error as string | undefined;
  const fileId = body.style_guide_file_id as string | undefined;

  if (!jobId) return err("job_id is required");

  const now = new Date().toISOString();

  if (quotesFailedCompletion(success, errorMsg)) return json({ ok: true });

  const jobRow = rowOrThrow(
    await db
      .from("style_guide_render_queue")
      .select("id, style_guide_file_id")
      .eq("id", jobId)
      .maybeSingle(),
    "the style guide render job",
  );

  if (!jobRow) {
    console.warn("[complete-sg-render] Job not found:", jobId);
    return json({ ok: true });
  }

  const resolvedFileId = (fileId || jobRow.style_guide_file_id) as string;

  const outcome = await persistSgRenderCompletion(
    {
      updateFile: (id, fields) => db.from("style_guide_files").update(fields, { count: "exact" }).eq("id", id),
      updateJob: (id, fields) => db.from("style_guide_render_queue").update(fields, { count: "exact" }).eq("id", id),
      recordFileError: (id, message) =>
        db.from("style_guide_files").update({ thumbnail_error: message }, { count: "exact" }).eq("id", id).is("thumbnail_url", null),
    },
    { jobId, fileId: resolvedFileId || null, success, thumbnailUrl, errorMsg, now },
    {
      onRetry: (attempt, error, delayMs) =>
        console.warn(`[complete-sg-render] job=${jobId} write attempt ${attempt} failed, retrying in ${delayMs}ms:`, error.message),
    },
  );

  if (!outcome.ok) {
    console.error(`[complete-sg-render] job=${jobId} fileId=${resolvedFileId} ${outcome.error}`);
    return err(outcome.error, 500);
  }

  console.log(`[complete-sg-render] job=${jobId} status=${outcome.status} fileId=${resolvedFileId}`);
  return json({ ok: true });
}

// ── PDF Backfill helpers ──────────────────────────────────────────────────────

/**
 * Style Guide Sources are parsed ONLY from licensing-sheet / tech-pack PDFs.
 * Mirror of the SQL is_style_guide_source_pdf() predicate. The backfill claim is
 * already scoped to these PDFs, but we re-check the filename here as defense in depth.
 */
function isStyleGuideSourcePdfName(filename: string | null | undefined): boolean {
  if (!filename) return false;
  const f = filename.toLowerCase();
  return (
    f.includes("licensing sheet") || f.includes("licensing_sheet") ||
    f.includes("license sheet") || f.includes("license_sheet") ||
    f.includes("tech pack") || f.includes("tech_pack") ||
    f.includes("techpack")
  );
}

/** Mirror of the PL/pgSQL parse_pdf_files_used — runs in TS to avoid statement timeouts. */
function parseFilesUsedFromText(text: string): string[] {
  const lines = text.split("\n");
  const found: string[] = [];
  let inSection = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const headerMatch = trimmed.match(/^(files?\s+used|source\s+files?|art\s+files?|design\s+files?)\s*:(.*)/i);
    if (headerMatch) {
      inSection = true;
      const inline = headerMatch[2].trim();
      if (inline) {
        for (const e of inline.split(",")) {
          const entry = e.trim();
          if (entry && entry.length >= 2 && !/^\d+$/.test(entry)) found.push(entry);
        }
        inSection = false;
      }
      continue;
    }
    if (inSection) {
      if (!trimmed || /^\S[^:]*:\s*$/.test(trimmed)) {
        inSection = false;
        continue;
      }
      if (/^\d+$/.test(trimmed) || trimmed.length < 2) continue;
      found.push(trimmed);
    }
  }
  return [...new Set(found)];
}

// ── Routes: dedicated PopSG PDF text extraction ──────────────────────────────

async function handleTranscribeStyleGuidePdfPage(body: Record<string, unknown>, agentId: string, agentType: string) {
  if (agentType !== "windows-render") return err("PopSG PDF transcription requires a Windows render agent", 403);
  const fileId = requireString(body, "style_guide_file_id");
  const identity = requireString(body, "content_identity");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fileId) || !/^[0-9a-f]{32}$/i.test(identity)) {
    return err("Invalid PopSG PDF content identity", 400);
  }
  try {
    validatePopSgPdfPage(body.image_base64);
  } catch (error) {
    return err((error as Error).message, 400);
  }
  const db = serviceClient();
  const [
    { data: lease, error: leaseError },
    { data: file, error: fileError },
  ] = await Promise.all([
    db.from("style_guide_pdf_text").select("status,claimed_by,claim_expires_at,content_identity")
      .eq("style_guide_file_id", fileId).maybeSingle(),
    db.from("style_guide_files").select("is_active,file_extension").eq("id", fileId).maybeSingle(),
  ]);
  if (leaseError || fileError) return err("PopSG PDF transcription eligibility could not be verified", 503);
  if (!file?.is_active || !["pdf", ".pdf"].includes(String(file.file_extension).toLowerCase())) {
    return err("PopSG PDF transcription requires an active PDF", 409);
  }
  try {
    assertPopSgPdfVisionLease(lease, agentId, identity);
  } catch (error) {
    return err((error as Error).message, 409);
  }
  const result = await transcribeConfiguredPdfPage(db, body);
  if (result instanceof Response) return result;
  // Completion still belongs to complete-style-guide-pdf-text. Return no
  // transcription against a claim that changed while the provider answered.
  const { data: current, error } = await db.from("style_guide_pdf_text")
    .select("status,claimed_by,claim_expires_at,content_identity").eq("style_guide_file_id", fileId).maybeSingle();
  if (error) return err("PopSG PDF content lease could not be rechecked", 503);
  try {
    assertPopSgPdfVisionLease(current, agentId, identity);
  } catch (error) {
    return err((error as Error).message, 409);
  }
  return json({ ok: true, text: result.text });
}

/** Meta transcription of one page of PopDAM PDF work this agent holds. The key never leaves the server. */
async function handleTranscribePdfPage(body: Record<string, unknown>, agentId: string) {
  const assetId = requireString(body, "asset_id");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(assetId)) return err("Invalid asset_id", 400);
  try {
    validatePopSgPdfPage(body.image_base64);
  } catch (error) {
    return err((error as Error).message, 400);
  }
  const db = serviceClient();
  const [assetRes, sampleRes, configRes] = await Promise.all([
    db.from("assets").select("filename,is_deleted,file_type").eq("id", assetId).maybeSingle(),
    db.from("pdf_text_samples").select("asset_id").eq("asset_id", assetId).limit(1),
    db.from("admin_config").select("key,value").in("key", ["PDF_BACKFILL", "PDF_TEXT_SAMPLE_REQUEST"]),
  ]);
  if (assetRes.error || sampleRes.error || configRes.error) return err("PDF transcription eligibility could not be verified", 503);
  if (!assetRes.data || assetRes.data.is_deleted || assetRes.data.file_type !== "pdf") return err("PDF transcription requires an active PDF", 409);
  const work = Object.fromEntries((configRes.data ?? []).map((r) => [r.key, r.value as Record<string, unknown>]));
  // Same rule as claim_pdf_backfill_batch: a licensing sheet or tech pack with no stored text yet.
  const needsBackfill = (sampleRes.data ?? []).length === 0 && isStyleGuideSourcePdfName(assetRes.data.filename);
  const sample = isActivePdfWork(assetId, agentId, null, false, work.PDF_TEXT_SAMPLE_REQUEST);
  if (!sample && !isActivePdfWork(assetId, agentId, work.PDF_BACKFILL, needsBackfill, null)) {
    return err("PDF transcription requires PDF work this agent is doing now", 409);
  }
  const result = await transcribeConfiguredPdfPage(db, body, sample ? undefined : work.PDF_BACKFILL);
  return result instanceof Response ? result : json({ ok: true, text: result.text });
}

/** Runs one configured, pooled Meta model on a validated page. 502 = provider or key trouble; anything else is a refusal. */
async function transcribeConfiguredPdfPage(
  db: ReturnType<typeof serviceClient>,
  body: Record<string, unknown>,
  backfill?: Record<string, unknown>,
): Promise<Response | { text: string }> {
  const central = await loadCentralPopdamKeys(db);
  if (!Array.isArray(central.runtime?.assignments)) return err("PDF transcription settings could not be read", 503);
  const model = pdfVisionModelToRun(pdfVisionModels(central.runtime.assignments), body.model);
  if (!model) return err("PDF transcription requires a model selected in Settings", 403);
  const poolRefusal = modelPoolRefusal(model, poolFromCentral(central.runtime.pool, [model]));
  if (poolRefusal) return err(`MODEL_NOT_IN_POOL: ${poolRefusal}`, 403);
  const apiKey = central.keys.get("meta") ?? "";
  if (!apiKey) return err(centralKeyError("meta", central.status.meta), 502);
  if (backfill) {
    // Backfill renders page zero only. Reserve each selected model once, including a distinct fallback.
    const files = backfill.claimed_files as Record<string, string[]>;
    const id = requireString(body, "asset_id");
    if (files[id].includes(model)) return err("PDF transcription already requested", 409);
    const next = { ...backfill, claimed_files: { ...files, [id]: [...files[id], model] } };
    const refusal = await savePdfClaim(db, backfill, next);
    if (refusal) return refusal;
  }
  try {
    return { text: await transcribePopSgPdfPage(model, apiKey, body.image_base64 as string) };
  } catch (error) {
    return err((error as Error).message, 502);
  }
}

async function handleClaimStyleGuidePdfText(agentId: string, agentType: string) {
  if (agentType !== "windows-render") return err("PopSG PDF extraction requires a Windows render agent", 403);
  const db = serviceClient();
  const [sg, dam] = (await Promise.all([
    readRequest(db, "POPSG_PDF_BACKFILL"),
    readRequest(db, "PDF_BACKFILL"),
  ])).map((request) => request ?? {});
  if (sg.status !== "running" || dam.status === "running") {
    return json({ ok: true, jobs: [], status: dam.status === "running" ? "waiting_for_popdam" : sg.status ?? "idle" });
  }

  const { data, error } = await db.rpc("claim_style_guide_pdf_text", {
    p_worker_id: agentId,
    p_batch_size: 10,
    p_claim_ttl: "15 minutes",
    p_max_attempts: 3,
  });
  if (error) return err(`claim_style_guide_pdf_text failed: ${error.message}`, 500);
  const jobs = (data ?? []) as unknown[];
  if (jobs.length === 0) {
    // Set-only atomic merge: never write back the stale counters read above.
    okOrThrow(
      await db.rpc("admin_config_apply_counters", {
        p_key: "POPSG_PDF_BACKFILL",
        p_increments: {},
        p_set: { status: "completed", completed_at: new Date().toISOString() },
      }),
      "POPSG_PDF_BACKFILL",
    );
  }
  return json({ ok: true, jobs, status: jobs.length ? "running" : "completed" });
}

async function handleCompleteStyleGuidePdfText(body: Record<string, unknown>) {
  const db = serviceClient();
  const results = Array.isArray(body.results) ? body.results as Record<string, unknown>[] : [];
  if (results.length === 0 || results.length > 10) return err("results must contain 1 to 10 items", 400);

  // Validate every item before committing any, so a bad item N cannot leave
  // items 1..N-1 committed behind a 400 response.
  for (const result of results) {
    const fileId = optionalString(result, "style_guide_file_id");
    const identity = optionalString(result, "content_identity");
    if (!fileId || !identity) return err("style_guide_file_id and content_identity are required", 400);
    const status = optionalString(result, "status");
    if (!status || !["extracted", "failed", "skipped"].includes(status)) {
      return err("status must be extracted, failed, or skipped", 400);
    }
    const terminalReason = optionalString(result, "terminal_reason");
    if (status !== "extracted" && !terminalReason) return err("terminal_reason is required for failed or skipped results", 400);
  }

  let accepted = 0;
  let refused = 0;
  for (const result of results) {
    const fileId = optionalString(result, "style_guide_file_id")!;
    const identity = optionalString(result, "content_identity")!;
    const status = optionalString(result, "status")!;
    const terminalReason = optionalString(result, "terminal_reason");
    const { data, error } = await db.rpc("complete_style_guide_pdf_text_v2", {
      p_style_guide_file_id: fileId,
      p_content_identity: identity,
      p_status: status,
      p_method: optionalString(result, "extraction_method"),
      p_page_count: typeof result.page_count === "number" ? result.page_count : undefined,
      p_text: status === "extracted" ? optionalString(result, "extracted_text") : undefined,
      p_reason: terminalReason,
    });
    if (error) return err(`complete_style_guide_pdf_text_v2 failed: ${error.message}`, 500);
    if (data === true) accepted++;
    else refused++;
  }

  // Atomic increment in the database (shared-db#4064): concurrent agents no longer
  // overwrite each other's counts (u2giants/popdam3#218).
  const { error: sgCfgErr } = await db.rpc("admin_config_apply_counters", {
    p_key: "POPSG_PDF_BACKFILL",
    p_increments: { processed: accepted, refused },
    p_set: { last_batch_at: new Date().toISOString() },
  });
  if (sgCfgErr) return err(`POPSG_PDF_BACKFILL progress update failed: ${sgCfgErr.message}`, 500);
  return json({ ok: true, accepted, refused });
}

// ── Route: claim-pdf-backfill-batch ──────────────────────────────────────────

// Compare the entire snapshot so a pause, concurrent request or progress update cannot be overwritten.
async function savePdfClaim(db: ReturnType<typeof serviceClient>, previous: Record<string, unknown>, next: Record<string, unknown>) {
  const { data, error } = await db.from("admin_config").update({ value: next, updated_at: new Date().toISOString() })
    .eq("key", "PDF_BACKFILL").eq("value", JSON.stringify(previous)).select("key");
  if (error) return err("PDF claim could not be saved", 503);
  return data?.length ? null : err("PDF claim changed", 409);
}

async function handleClaimPdfBackfillBatch(agentId: string, agentType: string) {
  if (agentType !== "windows-render" && agentType !== "bridge") return err("PDF backfill requires a render or bridge agent", 403);
  const db = serviceClient();

  const bf = await readRequest(db, "PDF_BACKFILL") ?? {};

  if (bf.status !== "running") {
    return json({ ok: true, assets: [], remaining: 0, total: bf.total ?? 0, status: (bf.status as string) ?? "idle" });
  }

  if (isPdfRescanMode(bf)) {
    // Throttle: the nightly grouping job runs at 1:00 AM New York time. The agent's
    // loop exits on a non-running status and the next heartbeat tries again.
    if (isPdfRescanQuietHour(new Date())) {
      return json({ ok: true, assets: [], remaining: 0, total: bf.total ?? 0, status: "quiet_hours", mode: "indra_rescan" });
    }
    const processed = Number(bf.processed ?? 0);
    const stopAfter = Number(bf.stop_after ?? 0);
    if (stopAfter > 0 && processed >= stopAfter) {
      return json({ ok: true, assets: [], remaining: 0, total: bf.total ?? 0, status: "stop_after_reached", mode: "indra_rescan" });
    }
    const limit = stopAfter > 0 ? Math.min(10, stopAfter - processed) : 10;
    const { data: claimed, error: rescanErr } = await db.rpc("claim_pdf_rescan_batch", { p_limit: limit });
    if (rescanErr) return err(`claim_pdf_rescan_batch failed: ${rescanErr.message}`, 500);
    const { data: left, error: leftErr } = await db.rpc("count_pdf_rescan_remaining");
    if (leftErr) return err(`count_pdf_rescan_remaining failed: ${leftErr.message}`, 500);
    return json({ ok: true, assets: claimed ?? [], remaining: (left as number) ?? 0, total: bf.total ?? 0, status: "running", mode: "indra_rescan" });
  }

  if (bf.claimed_by_agent_id !== agentId && Number(bf.claim_expires_at_ms) > Date.now()) {
    return err("PDF batch already claimed", 409);
  }

  // Fetch next batch of PDFs not yet in pdf_text_samples.
  // Surface RPC errors as 5xx so the agent retries (and logs a real reason) instead of
  // receiving an ok:true response with empty/garbage data — the latter previously crashed
  // the agent's claim loop with an opaque "error: unknown".
  // Completion now uses bulk_insert_pdf_text_samples(), which suppresses the
  // expensive per-row FILES USED parser. Keep the remaining search-document
  // refreshes well below the former 25-row ceiling while avoiding three-row
  // round-trip overhead across the full backlog.
  const { data: assets, error: claimErr } = await db.rpc("claim_pdf_backfill_batch", { p_limit: 10 });
  if (claimErr) return err(`claim_pdf_backfill_batch failed: ${claimErr.message}`, 500);
  const rows = (assets as Array<{ id: string; filename: string; relative_path: string; needs_thumbnail: boolean }>) || [];

  const { data: countRow, error: countErr } = await db.rpc("count_pdf_backfill_remaining");
  if (countErr) return err(`count_pdf_backfill_remaining failed: ${countErr.message}`, 500);
  if (countRow == null) return err("The number of PDFs left could not be counted.", 500);
  const remaining = countRow as number;

  // The last batch may have committed before its completion count failed.
  if (!rows.length && remaining === 0) {
    const refusal = await savePdfClaim(db, bf, {
      ...bf,
      status: "completed",
      completed_at: new Date().toISOString(),
      remaining,
      live_current_file: null,
      live_current_step: "completed",
    });
    if (refusal) return refusal;
    return json({ ok: true, assets: [], remaining, total: bf.total ?? 0, status: "completed" });
  }

  if (rows.length) {
    // The RPC only selects rows. Preserve attempts for unread files returned again on retry.
    const previous = bf.claimed_files as Record<string, string[]> | undefined;
    const refusal = await savePdfClaim(db, bf, {
      ...bf,
      claimed_by_agent_id: agentId,
      claim_expires_at_ms: Date.now() + 15 * 60_000,
      claimed_files: Object.fromEntries(rows.map(({ id }) => [id, previous?.[id] ?? []])),
    });
    if (refusal) return refusal;
  }

  return json({
    ok: true,
    assets: rows,
    remaining,
    total: (bf.total as number) ?? 0,
    status: "running",
  });
}

// ── Route: complete-pdf-backfill-batch ───────────────────────────────────────

async function handleCompletePdfBackfillBatch(body: Record<string, unknown>) {
  const db = serviceClient();
  const results = (body.results as Record<string, unknown>[]) || [];
  if (results.length === 0) return json({ ok: true, remaining: 0 });

  if (body.mode === "indra_rescan") {
    if (!isPdfRescanMode(await readRequest(db, "PDF_BACKFILL"))) return err("PDF rescan is not the active mode", 409);
    return completePdfRescanBatch(db, results);
  }

  let filesUsedAdded = 0;

  // 1. Insert into pdf_text_samples (skip assets already there)
  const sampleRows = results.map((r) => ({
    asset_id: (r.asset_id as string) || null,
    filename: r.filename as string,
    relative_path: r.relative_path as string,
    extraction_method: r.extraction_method as string,
    extracted_text: (r.extracted_text as string) || null,
    page_count: (r.page_count as number) || null,
    char_count: (r.char_count as number) || 0,
    extraction_error: (r.extraction_error as string) || null,
    thumbnail_url: (r.sample_thumbnail_url as string) || null,
    sampled_at: new Date().toISOString(),
    ocr_engine: (r.ocr_engine as string) || null,
  }));
  // Use the same bounded bulk path as the PDF sampler. A direct REST upsert
  // fires the expensive per-row FILES USED parser and can exceed the normal
  // statement timeout even for the deliberately small three-file claim.
  const { data: insertedCount, error: sampleErr } = await db.rpc("bulk_insert_pdf_text_samples", {
    p_rows: sampleRows,
  });
  if (sampleErr) return err(`pdf_text_samples upsert failed: ${sampleErr.message}`, 500);
  const committedCount = Number(insertedCount ?? 0);
  if (committedCount !== sampleRows.length) {
    return err(`PDF backfill committed ${committedCount} of ${sampleRows.length} claimed samples`, 409);
  }

  // 2. Parse FILES USED sections and insert to sku_files_used.
  //    Only licensing-sheet / tech-pack PDFs are a valid source (see migration
  //    20260610070731). The DB trigger enforces this too; we filter here so the
  //    files_used_added counter and the direct insert stay consistent with it.
  const resultsWithText = results.filter(
    (r) => r.extracted_text && r.asset_id && isStyleGuideSourcePdfName(r.filename as string),
  );
  if (resultsWithText.length > 0) {
    const skuRows = rowOrThrow(
      await db.from("assets")
        .select("id, sku")
        .in("id", resultsWithText.map((r) => r.asset_id as string))
        .not("sku", "is", null)
        .neq("sku", ""),
      "the item numbers",
    );

    const skuMap = new Map((skuRows || []).map((r: { id: string; sku: string }) => [r.id, r.sku]));

    const filesUsedRows: { sku: string; file_name: string; source: string }[] = [];
    for (const r of resultsWithText) {
      const sku = skuMap.get(r.asset_id as string);
      if (!sku) continue;
      const fileNames = parseFilesUsedFromText(r.extracted_text as string);
      for (const fn of fileNames) {
        filesUsedRows.push({ sku, file_name: fn, source: "pdf_text" });
      }
    }

    if (filesUsedRows.length > 0) {
      // ignoreDuplicates → returned rows are only the newly-inserted ones, so .select()
      // gives an accurate count of files-used actually added (for the UI summary).
      const { data: inserted } = okOrThrow(
        await db.from("sku_files_used")
          .upsert(filesUsedRows, { onConflict: "sku,file_name", ignoreDuplicates: true })
          .select("sku"),
        "the files used",
      );
      filesUsedAdded = (inserted as unknown[] | null)?.length ?? 0;
    }
  }

  // 3. Update assets.thumbnail_url where currently NULL
  const thumbnailUpdates = results.filter((r) => r.asset_thumbnail_url && r.asset_id);
  const thumbResults = await Promise.all(thumbnailUpdates.map((r) =>
    db.from("assets")
      .update({ thumbnail_url: r.asset_thumbnail_url as string, thumbnail_error: null })
      .eq("id", r.asset_id as string)
      .is("thumbnail_url", null)
  ));
  const thumbErr = thumbResults.find((res) => res.error)?.error;
  if (thumbErr) return err(`assets thumbnail update failed: ${thumbErr.message}`, 500);

  // 4. Increment processed count in admin_config — atomically in the database
  // (shared-db#4064), so concurrent agents no longer lose counts (u2giants/popdam3#218).
  const nowIso = new Date().toISOString();

  // Count remaining after the inserts above, then use that as the authoritative
  // completion signal. The initial total can become stale if files are sampled
  // outside this job while it is running.
  // An unreadable count must not read as zero, which would end the run as completed.
  const left = rowOrThrow(await db.rpc("count_pdf_backfill_remaining"), "the number of PDFs left");
  if (left == null) return err("The number of PDFs left could not be counted.", 500);
  const remaining = left as number;

  // Per-method outcome tallies (deltas for this batch) for the UI summary.
  const statsDelta: Record<string, number> = {};
  for (const r of results) {
    const method = (r.extraction_method as string) || "unknown";
    statsDelta[method] = (statsDelta[method] ?? 0) + 1;
  }

  const bfSet: Record<string, unknown> = { last_batch_at: nowIso, remaining };
  if (isPdfBackfillComplete(remaining)) {
    bfSet.status = "completed";
    bfSet.completed_at = nowIso;
    bfSet.live_current_file = null;
    bfSet.live_current_step = "completed";
  }

  const { error: bfCfgErr } = await db.rpc("admin_config_apply_counters", {
    p_key: "PDF_BACKFILL",
    p_increments: { processed: committedCount, files_used_added: filesUsedAdded, stats: statsDelta },
    p_set: bfSet,
  });
  if (bfCfgErr) return err(`PDF_BACKFILL progress update failed: ${bfCfgErr.message}`, 500);

  console.log(`[complete-pdf-backfill-batch] committed ${results.length} results, remaining=${remaining}`);
  return json({ ok: true, remaining });
}

// Backup, the keep-good-text guard and the designer/files-used writes are one
// transaction in commit_pdf_rescan_batch.
async function completePdfRescanBatch(db: ReturnType<typeof serviceClient>, results: Record<string, unknown>[]) {
  const rows = results.map((r) => {
    const text = (r.extracted_text as string) || "";
    return {
      asset_id: r.asset_id,
      filename: r.filename,
      relative_path: r.relative_path,
      extracted_text: text || null,
      page_count: r.page_count ?? null,
      thumbnail_url: r.sample_thumbnail_url ?? null,
      error: r.extraction_error ?? null,
      fields: text ? parsePdfSheetFields(text, r.filename as string) : null,
    };
  });
  const { data: committed, error: commitErr } = await db.rpc("commit_pdf_rescan_batch", { p_rows: rows });
  if (commitErr) return err(`commit_pdf_rescan_batch failed: ${commitErr.message}`, 500);
  const stats = (committed ?? {}) as Record<string, number>;

  const thumbs = results.filter((r) => r.asset_thumbnail_url && r.asset_id);
  const thumbResults = await Promise.all(thumbs.map((r) =>
    db.from("assets")
      .update({ thumbnail_url: r.asset_thumbnail_url as string, thumbnail_error: null })
      .eq("id", r.asset_id as string)
      .is("thumbnail_url", null)
  ));
  const thumbErr = thumbResults.find((res) => res.error)?.error;
  if (thumbErr) return err(`assets thumbnail update failed: ${thumbErr.message}`, 500);

  // An unreadable count must not read as zero, which would end the run as completed.
  const { data: left, error: leftErr } = await db.rpc("count_pdf_rescan_remaining");
  if (leftErr || left == null) return err(`count_pdf_rescan_remaining failed: ${leftErr?.message ?? "no result"}`, 500);
  const remaining = left as number;
  const nowIso = new Date().toISOString();
  const bfSet: Record<string, unknown> = { last_batch_at: nowIso, remaining };
  if (isPdfBackfillComplete(remaining)) {
    bfSet.status = "completed";
    bfSet.completed_at = nowIso;
    bfSet.live_current_file = null;
    bfSet.live_current_step = "completed";
  }
  const { error: cfgErr } = await db.rpc("admin_config_apply_counters", {
    p_key: "PDF_BACKFILL",
    p_increments: { processed: rows.length, files_used_added: stats.files_used_added ?? 0, stats },
    p_set: bfSet,
  });
  if (cfgErr) return err(`PDF_BACKFILL progress update failed: ${cfgErr.message}`, 500);
  return json({ ok: true, remaining });
}

// ── Route: pdf-backfill-progress ─────────────────────────────────────────────

async function handlePdfBackfillProgress(body: Record<string, unknown>) {
  const db = serviceClient();
  const processed = (body.processed as number) ?? 0;
  const total = (body.total as number) ?? 0;
  const currentFile = optionalString(body, "current_file") ?? null;
  const currentStep = optionalString(body, "current_step") ?? null;

  // Set-only atomic merge: a whole-object write here would clobber counters that
  // concurrent batch completions just incremented (u2giants/popdam3#218).
  okOrThrow(
    await db.rpc("admin_config_apply_counters", {
      p_key: "PDF_BACKFILL",
      p_increments: {},
      p_set: {
        live_processed: processed,
        live_total: total,
        live_current_file: currentFile,
        live_current_step: currentStep,
        live_remaining: Math.max(0, total - processed),
        live_updated_at: new Date().toISOString(),
      },
    }),
    "PDF_BACKFILL",
  );

  return json({ ok: true });
}

// ── Route: complete-ai-sentinel-scan ────────────────────────────────

const SENTINEL_TEXT = "This is an Adobe® Illustrator® File that was saved without PDF Content.";
const AI_SENTINEL_BATCH_SIZE = 100;

async function handleCompleteAiSentinelScan(body: Record<string, unknown>) {
  const db = serviceClient();
  const results = (body.results as Array<{ asset_id: string; filename: string; relative_path: string; is_sentinel: boolean }>) ?? [];

  const sentinelFiles = results.filter((r) => r.is_sentinel);

  // Upsert sentinel files into pdf_text_samples (unique constraint on asset_id)
  if (sentinelFiles.length > 0) {
    const rows = sentinelFiles.map((r) => ({
      asset_id: r.asset_id,
      filename: r.filename,
      relative_path: r.relative_path,
      extraction_method: "pdf_text",
      extracted_text: SENTINEL_TEXT,
      char_count: SENTINEL_TEXT.length,
      page_count: 1,
      extraction_error: null,
      thumbnail_url: null,
    }));
    okOrThrow(await db.rpc("bulk_insert_pdf_text_samples", { p_rows: rows }), "the files found by the scan");
  }

  // Read current scan state
  const scan = await readRequest(db, "AI_SENTINEL_SCAN_REQUEST");
  if (!scan) return json({ ok: true });

  const totalAiForScan = (scan.total_ai as number) ?? 999_999;
  const target = (scan.target as number) || totalAiForScan;
  const batchSize = (scan.batch_size as number) ?? AI_SENTINEL_BATCH_SIZE;
  const newFound = ((scan.found as number) ?? 0) + sentinelFiles.length;
  const newProcessed = ((scan.processed as number) ?? 0) + results.length;
  const lastId = scan.last_id as string | null;

  const done = newProcessed >= totalAiForScan || results.length < batchSize;

  if (done) {
    await saveRequest(db, "AI_SENTINEL_SCAN_REQUEST", {
      ...scan,
      status: "completed",
      found: newFound,
      processed: newProcessed,
      completed_at: new Date().toISOString(),
    });
  } else {
    // Advance: fetch next batch after last_id (keyset pagination — O(1) on PK index)
    // A failed read stops here, so the scan is not marked completed by mistake.
    const nextBatch = rowOrThrow(
      await db
        .from("assets")
        .select("id, filename, relative_path")
        .eq("file_type", "ai")
        .eq("is_deleted", false)
        .gt("id", lastId ?? "00000000-0000-0000-0000-000000000000")
        .order("id", { ascending: true })
        .limit(batchSize),
      "the next files to scan",
    );

    if (!nextBatch || nextBatch.length === 0) {
      await saveRequest(db, "AI_SENTINEL_SCAN_REQUEST", {
        ...scan,
        status: "completed",
        found: newFound,
        processed: newProcessed,
        completed_at: new Date().toISOString(),
      });
    } else {
      const nextLastId = nextBatch[nextBatch.length - 1].id as string;
      await saveRequest(db, "AI_SENTINEL_SCAN_REQUEST", {
        ...scan,
        status: "scanning",
        found: newFound,
        processed: newProcessed,
        batch: nextBatch,
        last_id: nextLastId,
      });
    }
  }

  return json({ ok: true, found: newFound, processed: newProcessed });
}

// ── Route: complete-blank-thumb-cleanup ─────────────────────────────────────

const BLANK_THUMB_BATCH_SIZE_AGENT = 25;

async function handleCompleteBlankThumbCleanup(body: Record<string, unknown>) {
  const db = serviceClient();
  const results = (body.results as Array<{ asset_id: string; thumbnail_url: string; file_type: string; relative_path: string; is_blank: boolean }>) ?? [];

  const blankResults = results.filter((r) => r.is_blank);

  // Clear thumbnail_url and set thumbnail_error for blank assets
  if (blankResults.length > 0) {
    const blankIds = blankResults.map((r) => r.asset_id);
    okOrThrow(await db.from("assets").update({ thumbnail_url: null, thumbnail_error: "blank_render" }).in("id", blankIds), "the blank thumbnails");

    // Permanently ignore blank .ai files
    const blankAiFiles = blankResults.filter((r) => r.file_type === "ai");
    if (blankAiFiles.length > 0) {
      const ignoreRows = blankAiFiles.map((r) => ({ relative_path: r.relative_path, reason: "blank_render" }));
      okOrThrow(
        await db.from("scanner_ai_ignores").upsert(ignoreRows, { onConflict: "relative_path", ignoreDuplicates: true }),
        "the files to ignore",
      );
    }
  }

  // Read current state and advance
  const req = await readRequest(db, "BLANK_THUMB_CLEANUP_REQUEST");
  if (!req) return json({ ok: true });

  const total = (req.total as number) ?? 0;
  const newProcessed = ((req.processed as number) ?? 0) + results.length;
  const newCleaned = ((req.cleaned as number) ?? 0) + blankResults.length;
  const lastId = req.last_id as string | null;
  const nowIso = new Date().toISOString();

  const done = newProcessed >= total || results.length < BLANK_THUMB_BATCH_SIZE_AGENT;

  if (done) {
    await saveRequest(db, "BLANK_THUMB_CLEANUP_REQUEST", { ...req, status: "completed", processed: newProcessed, cleaned: newCleaned, completed_at: nowIso });
  } else {
    // A failed read stops here, so the cleanup is not marked completed by mistake.
    const nextBatch = rowOrThrow(
      await db
        .from("assets")
        .select("id, thumbnail_url, file_type, relative_path")
        .not("thumbnail_url", "is", null)
        .eq("is_deleted", false)
        .gt("id", lastId ?? "00000000-0000-0000-0000-000000000000")
        .order("id", { ascending: true })
        .limit(BLANK_THUMB_BATCH_SIZE_AGENT),
      "the next thumbnails to check",
    );

    if (!nextBatch || nextBatch.length === 0) {
      await saveRequest(db, "BLANK_THUMB_CLEANUP_REQUEST", { ...req, status: "completed", processed: newProcessed, cleaned: newCleaned, completed_at: nowIso });
    } else {
      const nextLastId = nextBatch[nextBatch.length - 1].id as string;
      await saveRequest(db, "BLANK_THUMB_CLEANUP_REQUEST", {
        ...req,
        status: "scanning",
        processed: newProcessed,
        cleaned: newCleaned,
        batch: nextBatch,
        last_id: nextLastId,
      });
    }
  }

  return json({ ok: true, processed: newProcessed, cleaned: newCleaned });
}

// ── Route: complete-pdf-text-sample ─────────────────────────────────

async function handleCompletePdfTextSample(body: Record<string, unknown>) {
  const db = serviceClient();
  const results = (body.results as Record<string, unknown>[]) || [];

  if (results.length === 0) return json({ ok: true });

  const rows = results.map((r) => ({
    asset_id: (r.asset_id as string) || null,
    filename: r.filename as string,
    relative_path: r.relative_path as string,
    extraction_method: r.extraction_method as string,
    extracted_text: (r.extracted_text as string) || null,
    page_count: (r.page_count as number) || null,
    char_count: (r.char_count as number) || 0,
    extraction_error: (r.extraction_error as string) || null,
    thumbnail_url: (r.thumbnail_url as string) || null,
    ocr_engine: (r.ocr_engine as string) || null,
  }));

  // Use the bulk RPC which bypasses the per-row trigger, then calls
  // parse_pdf_files_used once per asset — avoids statement-timeout on 25 rows.
  const { error } = await db.rpc("bulk_insert_pdf_text_samples", { p_rows: rows });
  if (error) {
    console.error("[complete-pdf-text-sample] Bulk insert error:", error);
    return err(`Insert failed: ${error.message}`, 500);
  }

  // Read existing request to get mode and ai_sentinel state
  const existingValue = await readRequest(db, "PDF_TEXT_SAMPLE_REQUEST") ?? {};
  const mode = (existingValue.mode as string) ?? "sample";
  const nowIso = new Date().toISOString();

  // ── ai_sentinel mode: count found sentinels and auto-advance until target met ──
  if (mode === "ai_sentinel") {
    const prevProcessed = (existingValue.processed as number) ?? 0;
    const lastId = existingValue.last_id as string | null;
    const totalAi = (existingValue.total_ai as number) ?? 999_999;
    const batchSize = (existingValue.batch_size as number) ?? AI_SENTINEL_BATCH_SIZE;
    const newProcessed = prevProcessed + rows.length;

    // Count sentinel files found so far across all batches
    const counted = await db
      .from("pdf_text_samples")
      .select("*", { count: "exact", head: true })
      .like("extracted_text", "%saved without PDF Content%");
    rowOrThrow(counted, "the number of files found");

    const found = counted.count ?? 0;

    // Update AI_SENTINEL_SCAN_REQUEST progress tracker
    const scan = await readRequest(db, "AI_SENTINEL_SCAN_REQUEST") ?? {};

    const done = newProcessed >= totalAi || rows.length < batchSize;

    if (done) {
      await saveRequest(db, "PDF_TEXT_SAMPLE_REQUEST", { status: "completed", completed_at: nowIso, count: rows.length, mode });
      await saveRequest(db, "AI_SENTINEL_SCAN_REQUEST", { ...scan, status: "completed", found, processed: newProcessed, completed_at: nowIso });
    } else {
      // Advance: next batch after last_id (use same batch_size as the original request)
      // A failed read stops here, so the scan is not marked completed by mistake.
      const nextBatch = rowOrThrow(
        await db
          .from("assets")
          .select("id, filename, relative_path")
          .eq("file_type", "ai")
          .eq("is_deleted", false)
          .gt("id", lastId ?? "00000000-0000-0000-0000-000000000000")
          .order("id", { ascending: true })
          .limit(batchSize),
        "the next files to scan",
      );

      if (!nextBatch || nextBatch.length === 0) {
        await saveRequest(db, "PDF_TEXT_SAMPLE_REQUEST", { status: "completed", completed_at: nowIso, count: rows.length, mode });
        await saveRequest(db, "AI_SENTINEL_SCAN_REQUEST", { ...scan, status: "completed", found, processed: newProcessed, completed_at: nowIso });
      } else {
        const nextLastId = nextBatch[nextBatch.length - 1].id as string;
        // Queue next batch — heartbeat dispatch will pick this up and send to bridge agent
        await saveRequest(db, "PDF_TEXT_SAMPLE_REQUEST", {
          ...existingValue,
          status: "pending",
          found,
          processed: newProcessed,
          last_id: nextLastId,
          assets: nextBatch,
          requested_at: nowIso,
        });
        await saveRequest(db, "AI_SENTINEL_SCAN_REQUEST", { ...scan, status: "scanning", found, processed: newProcessed, total_ai: totalAi });
      }
    }

    console.log(`[complete-pdf-text-sample] ai_sentinel batch done: processed=${newProcessed}, sentinel_found=${found}, done=${done}`);
    return json({ ok: true });
  }

  // Standard (non-sentinel) completion
  await saveRequest(db, "PDF_TEXT_SAMPLE_REQUEST", { status: "completed", completed_at: nowIso, count: rows.length, mode });

  console.log(`[complete-pdf-text-sample] Stored ${rows.length} results`);
  return json({ ok: true });
}

async function handlePdfTextSampleProgress(
  body: Record<string, unknown>,
  agentId: string,
  agentName: string,
) {
  const db = serviceClient();

  const processed = Math.max(0, optionalNumber(body, "processed") ?? 0);
  const total = Math.max(0, optionalNumber(body, "total") ?? 0);
  const currentFile = optionalString(body, "current_file") ?? null;
  const currentStep = optionalString(body, "current_step") ?? null;
  const errorMsg = optionalString(body, "error") ?? null;
  const fileResults = Array.isArray(body.file_results) ? (body.file_results as unknown[]).slice(-PDF_TEXT_SAMPLE_PROGRESS_LIMIT) : [];

  const { data: reqRow, error: reqErr } = await db
    .from("admin_config")
    .select("value")
    .eq("key", "PDF_TEXT_SAMPLE_REQUEST")
    .maybeSingle();

  if (reqErr) return err(reqErr.message, 500);
  if (!reqRow?.value) return json({ ok: true, ignored: true, reason: "no_active_request" });

  const existing = (reqRow.value as Record<string, unknown>) || {};
  if (existing.status === "completed") {
    return json({ ok: true, ignored: true, reason: "already_completed" });
  }

  const nowIso = new Date().toISOString();
  const updatedValue: Record<string, unknown> = {
    ...existing,
    status: errorMsg ? "error" : "processing",
    claimed_by_agent_id: (existing.claimed_by_agent_id as string) || agentId,
    claimed_by_agent_name: (existing.claimed_by_agent_name as string) || agentName,
    progress: {
      processed,
      total,
      current_file: currentFile,
      current_step: currentStep,
      file_results: fileResults,
      updated_at: nowIso,
    },
  };

  if (errorMsg) {
    updatedValue.error = errorMsg.slice(0, 500);
  } else {
    delete updatedValue.error;
  }

  await saveRequest(db, "PDF_TEXT_SAMPLE_REQUEST", updatedValue);

  return json({ ok: true });
}

// ── Route: get-compat-audit-batch ────────────────────────────────────
// Returns a paginated batch of AI assets that have a thumbnail_url set.
// The bridge-agent reads source files for each to check /CompatibilityAlert.

const COMPAT_AUDIT_BATCH_SIZE = 200;

async function handleGetCompatAuditBatch(body: Record<string, unknown>) {
  const db = serviceClient();
  // Prefer keyset cursor (after_id) — O(1) with PK index, no timeout at large offsets.
  // Legacy offset still accepted for backward compat with older agent versions.
  const afterId = optionalString(body, "after_id");
  const legacyOffset = optionalNumber(body, "offset") ?? 0;

  let query = db
    .from("assets")
    .select("id, relative_path, thumbnail_url")
    .eq("file_type", "ai")
    .eq("is_deleted", false)
    .not("thumbnail_url", "is", null)
    .order("id");

  if (afterId) {
    query = query.gt("id", afterId).limit(COMPAT_AUDIT_BATCH_SIZE);
  } else if (legacyOffset > 0) {
    query = query.range(legacyOffset, legacyOffset + COMPAT_AUDIT_BATCH_SIZE - 1);
  } else {
    query = query.limit(COMPAT_AUDIT_BATCH_SIZE);
  }

  const { data, error } = await query;

  if (error) return err(error.message, 500);

  return json({ ok: true, assets: data ?? [], batch_size: COMPAT_AUDIT_BATCH_SIZE });
}

// ── Route: clear-compat-thumbnails ─────────────────────────────────
// Force-clears thumbnail_url and sets thumbnail_error = "no_pdf_compat" for
// assets identified as CompatibilityAlert placeholders.
// Bypasses the normal ingest protection that keeps existing thumbnails.

async function handleClearCompatThumbnails(body: Record<string, unknown>) {
  const db = serviceClient();
  const assetIds = body.asset_ids as string[];
  if (!Array.isArray(assetIds) || assetIds.length === 0) {
    return json({ ok: true, cleared: 0 });
  }

  const CHUNK = 200;
  let cleared = 0;
  for (let i = 0; i < assetIds.length; i += CHUNK) {
    const chunk = assetIds.slice(i, i + CHUNK);
    const { error } = await db
      .from("assets")
      .update({ thumbnail_url: null, thumbnail_error: "no_pdf_compat" })
      .in("id", chunk);
    if (error) return err(error.message, 500);
    cleared += chunk.length;
  }

  return json({ ok: true, cleared });
}

// ── Route: update-compat-audit-preview ───────────────────────────────
// Called by bridge-agent and windows-agent after each batch during a preview scan.
// The body's `flagged` holds only the assets flagged since the previous write;
// they are appended to the stored list (merged by asset id, so repeats are harmless).

async function handleUpdateCompatAuditPreview(body: Record<string, unknown>) {
  const db = serviceClient();
  const scanned = optionalNumber(body, "scanned") ?? 0;
  const flagged = (body.flagged as Array<Record<string, unknown>>) ?? [];
  const nowIso = new Date().toISOString();

  const current = await readRequest(db, "COMPAT_AUDIT_PREVIEW_REQUEST");
  if (!current) return json({ ok: true, ignored: true });

  await saveRequest(db, "COMPAT_AUDIT_PREVIEW_REQUEST", {
    ...current,
    status: "scanning",
    scanned,
    flagged: mergeCompatAuditFlagged(current.flagged, flagged),
  });

  return json({ ok: true });
}

// ── Route: complete-compat-audit-preview ─────────────────────────────
// Called by bridge-agent and windows-agent when the full preview scan finishes.
// Appends any flagged assets not yet delivered (merged by id) so the admin UI
// can display the complete list before the user commits to the destructive full audit.

async function handleCompleteCompatAuditPreview(body: Record<string, unknown>) {
  const db = serviceClient();
  const scanned = optionalNumber(body, "scanned") ?? 0;
  const flagged = (body.flagged as Array<Record<string, unknown>>) ?? [];
  const errorMsg = optionalString(body, "error") ?? null;
  const nowIso = new Date().toISOString();

  const current = await readRequest(db, "COMPAT_AUDIT_PREVIEW_REQUEST");
  if (!current) return json({ ok: true, ignored: true });

  const updated: Record<string, unknown> = {
    ...current,
    status: errorMsg ? "error" : "completed",
    completed_at: nowIso,
    scanned,
    flagged: mergeCompatAuditFlagged(current.flagged, flagged),
  };
  if (errorMsg) updated.error = errorMsg.slice(0, 500);

  await saveRequest(db, "COMPAT_AUDIT_PREVIEW_REQUEST", updated);

  return json({ ok: true });
}

// ── Route: complete-compat-audit ─────────────────────────────────────
// Called by bridge-agent when the audit loop finishes.

async function handleCompleteCompatAudit(body: Record<string, unknown>) {
  const db = serviceClient();
  const cleared = optionalNumber(body, "cleared") ?? 0;
  const scanned = optionalNumber(body, "scanned") ?? 0;
  const errorMsg = optionalString(body, "error") ?? null;
  const nowIso = new Date().toISOString();

  const current = await readRequest(db, "COMPAT_AUDIT_REQUEST");
  if (!current) return json({ ok: true, ignored: true });

  const updated: Record<string, unknown> = {
    ...current,
    status: errorMsg ? "error" : "completed",
    completed_at: nowIso,
    result: { scanned, cleared },
  };
  if (errorMsg) updated.error = errorMsg.slice(0, 500);

  await saveRequest(db, "COMPAT_AUDIT_REQUEST", updated);

  return json({ ok: true });
}

// ── Check-in receipt verification (bridge agent confirms files landed) ──────
//
// Seafile-sourced check-ins are parked in 'verifying' by helper-api until the
// bridge agent (running on the NYC Synology) confirms the fully-synced file
// arrived intact. The agent claims pending verifications, quick-hashes the
// on-disk file, and reports the outcome here. Stuck check-ins escalate:
// flag + re-drive (helper re-uploads), then auto-resolve past the deadline.

// If the gap since the last verification attempt exceeds this, the verifier is
// assumed to have been offline and the deadlines are shifted forward by the gap
// (clock freeze) — an agent/Synology outage must not burn a check-in's clock.
const VERIFY_FREEZE_GAP_MS = 90 * 1000; // ~3 heartbeats
// Max times the helper is asked to re-upload before we give up and auto-resolve.
const VERIFY_MAX_REDRIVE = 2;

async function handleClaimCheckinVerifications(body: Record<string, unknown>) {
  const db = serviceClient();
  const limit = Math.min(Math.max(Number(body.limit) || 25, 1), 100);
  const nowMs = Date.now();

  const { data, error } = await db
    .from("asset_checkouts")
    .select(`
      id, expected_quick_hash, checkin_size, source_hash, source_size,
      verify_deadline_at, verify_resolve_at, verify_last_attempt_at, verify_attempts, verify_failed_at,
      assets (relative_path, filename)
    `)
    .eq("status", "verifying")
    .eq("source_provider", "seafile")
    .order("verify_resolve_at", { ascending: true })
    .limit(limit);

  if (error) return err(`claim-checkin-verifications failed: ${error.message}`, 500);

  const items = (data ?? []).map((c) => {
    const asset = (c as Record<string, unknown>).assets as
      | { relative_path?: string; filename?: string }
      | null;
    const lastAttempt = c.verify_last_attempt_at as string | null;
    const resolveAt = c.verify_resolve_at as string | null;
    // Only flag resolve as due when we're genuinely past T2 AND the verifier has
    // been continuously active (no recent big gap). Right after downtime the next
    // report will push the deadline forward, so we don't resolve prematurely.
    const resolveDue = resolveAt != null &&
      nowMs > new Date(resolveAt).getTime() &&
      lastAttempt != null &&
      nowMs - new Date(lastAttempt).getTime() < VERIFY_FREEZE_GAP_MS;
    return {
      checkout_id: c.id as string,
      relative_path: asset?.relative_path ?? null,
      filename: asset?.filename ?? null,
      // Quick-hash (head+tail+size) — the agent re-derives this from the on-disk
      // file with a ~128KB read instead of hashing the whole file.
      expected_hash: c.expected_quick_hash as string | null,
      expected_size: c.checkin_size as number | null,
      // The original master's quick-hash/size at checkout time — lets the agent
      // tell, at resolve time, whether the original is still in place.
      original_hash: c.source_hash as string | null,
      original_size: c.source_size as number | null,
      verify_deadline_at: c.verify_deadline_at as string | null,
      verify_attempts: (c.verify_attempts as number | null) ?? 0,
      already_flagged: c.verify_failed_at != null,
      resolve_due: resolveDue,
    };
  });

  return json({ ok: true, items });
}

async function handleReportCheckinVerification(body: Record<string, unknown>) {
  const db = serviceClient();
  const checkoutId = body.checkout_id as string | undefined;
  const outcome = body.outcome as string | undefined; // verified | not_ready | mismatch | resolved
  if (!checkoutId) return err("checkout_id required", 400);
  if (!outcome || !["verified", "not_ready", "mismatch", "resolved"].includes(outcome)) {
    return err("outcome must be one of: verified, not_ready, mismatch, resolved", 400);
  }

  const checkout = rowOrThrow(
    await db
      .from("asset_checkouts")
      .select(
        "id, asset_id, status, verify_attempts, verify_deadline_at, verify_resolve_at, verify_last_attempt_at, verify_failed_at, redrive_count, redrive_requested",
      )
      .eq("id", checkoutId)
      .maybeSingle(),
    "the checkout",
  );

  if (!checkout) return err("Checkout not found", 404);
  // Only act on checkouts still awaiting verification. If it already moved on
  // (e.g. admin discarded it), this is a harmless no-op for the agent.
  if (checkout.status !== "verifying") {
    return json({ ok: true, checkout_id: checkoutId, status: checkout.status, noop: true });
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const nowMs = now.getTime();

  // ── Clock freeze ──────────────────────────────────────────────────────────
  // If the verifier was offline (large gap since last attempt), shift both
  // deadlines forward by the gap so the outage doesn't consume the check-in's
  // retry/resolve window.
  let deadlineAt = checkout.verify_deadline_at as string | null;
  let resolveAt = checkout.verify_resolve_at as string | null;
  const lastAttempt = checkout.verify_last_attempt_at as string | null;
  const deadlineShift: Record<string, unknown> = { verify_last_attempt_at: nowIso };
  if (lastAttempt) {
    const gap = nowMs - new Date(lastAttempt).getTime();
    if (gap > VERIFY_FREEZE_GAP_MS) {
      if (deadlineAt) {
        deadlineAt = new Date(new Date(deadlineAt).getTime() + gap).toISOString();
        deadlineShift.verify_deadline_at = deadlineAt;
      }
      if (resolveAt) {
        resolveAt = new Date(new Date(resolveAt).getTime() + gap).toISOString();
        deadlineShift.verify_resolve_at = resolveAt;
      }
    }
  }

  if (outcome === "verified") {
    const finalHash = (body.final_hash as string | null) ?? null;
    const finalSize = (body.final_size as number | null) ?? null;

    // Now that the file is confirmed on disk, advance the asset's canonical state. Do it
    // before the checkout is released: once "complete", a repeated report does nothing.
    if (finalHash || finalSize) {
      const assetUpdate: Record<string, unknown> = { updated_at: nowIso };
      if (finalHash) {
        const stored = rowOrThrow(
          await db.from("assets").select("quick_hash").eq("id", checkout.asset_id).maybeSingle(),
          "the checked-in file",
        );
        // The next scan sees this hash as already stored, so the edit must be marked here.
        if (stored?.quick_hash && stored.quick_hash !== finalHash) {
          Object.assign(assetUpdate, PICTURE_OUT_OF_DATE, { thumbnail_error: null, last_seen_at: nowIso });
        }
        assetUpdate.quick_hash = finalHash;
      }
      if (finalSize) assetUpdate.file_size = finalSize;
      okOrThrow(await db.from("assets").update(assetUpdate).eq("id", checkout.asset_id), "the checked-in file");
    }

    okOrThrow(
      await db.from("asset_checkouts").update({
        ...deadlineShift,
        status: "complete",
        checked_in_at: nowIso,
        verified_at: nowIso,
        final_hash: finalHash,
        final_size: finalSize,
        verify_failed_at: null,
        verify_error: null,
        redrive_requested: false,
        resolution: (checkout.redrive_count ?? 0) > 0 ? "verified_late" : "verified",
        verify_attempts: (checkout.verify_attempts ?? 0) + 1,
      }).eq("id", checkoutId),
      "the check-in",
    );

    return json({ ok: true, checkout_id: checkoutId, status: "complete" });
  }

  // ── Terminal auto-resolve (past T2) ────────────────────────────────────────
  // The agent only sends 'resolved' when claim told it resolve_due. It includes
  // disk_state describing what is sitting at the master path. We release the lock
  // into 'error' (outside the one-active-per-asset index) with diagnostics — the
  // asset is freed and the designer's retained snapshot lets them re-check-in.
  if (outcome === "resolved") {
    const diskState = (body.disk_state as string | undefined) ?? "unknown";
    const resolutionByState: Record<string, string> = {
      matches_original: "unverified_released_original",
      foreign: "unverified_released_foreign",
      missing: "unverified_released_missing",
    };
    const messageByState: Record<string, string> = {
      matches_original:
        "Check-in could not be confirmed in time; the original file is still in place on the server. Your work is saved locally — please check in again.",
      foreign:
        "Check-in could not be confirmed in time; an unverified file is on the server. An admin has been notified. Your work is saved locally — please check in again.",
      missing: "Check-in could not be confirmed in time; the file never fully arrived. Your work is saved locally — please check in again.",
    };
    okOrThrow(
      await db.from("asset_checkouts").update({
        ...deadlineShift,
        status: "error",
        verify_failed_at: (checkout.verify_failed_at as string | null) ?? nowIso,
        resolution: resolutionByState[diskState] ?? "unverified_released_unknown",
        redrive_requested: false,
        error_message: messageByState[diskState] ??
          "Check-in could not be confirmed and the lock was released. Your work is saved locally — please check in again.",
        verify_error: `auto-resolved: ${diskState}`,
        verify_attempts: (checkout.verify_attempts ?? 0) + 1,
      }).eq("id", checkoutId),
      "the released check-in",
    );

    return json({ ok: true, checkout_id: checkoutId, status: "error", resolution: diskState });
  }

  // ── Still in progress: not_ready (not arrived / wrong size) or mismatch ─────
  // Lock stays held in 'verifying'. Past T1 we flag it and, while re-drives
  // remain, ask the helper to re-upload from its snapshot to self-heal.
  const pastFlag = deadlineAt != null && nowMs > new Date(deadlineAt).getTime();
  const detail = (body.detail as string | undefined)?.slice(0, 500) ??
    (outcome === "mismatch" ? "On-disk hash did not match the uploaded file" : "File has not fully arrived on the Synology yet");

  const update: Record<string, unknown> = {
    ...deadlineShift,
    verify_attempts: (checkout.verify_attempts ?? 0) + 1,
    verify_error: detail,
  };
  let requestedRedrive = false;
  if (pastFlag) {
    update.verify_failed_at = (checkout.verify_failed_at as string | null) ?? nowIso;
    if (
      !checkout.redrive_requested &&
      (checkout.redrive_count ?? 0) < VERIFY_MAX_REDRIVE
    ) {
      update.redrive_requested = true;
      requestedRedrive = true;
    }
  }

  okOrThrow(await db.from("asset_checkouts").update(update).eq("id", checkoutId), "the check-in status");

  return json({
    ok: true,
    checkout_id: checkoutId,
    status: "verifying",
    flagged: pastFlag,
    redrive_requested: requestedRedrive,
  });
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
      return await handleRegister(req, body);
    }

    // Bootstrap / pair don't require x-agent-key (unauthenticated pairing routes)
    if (action === "bootstrap") {
      return await handleBootstrap(body);
    }
    if (action === "pair") {
      return await handlePair(body);
    }

    // Deploy webhook — authenticated via x-deploy-key header
    if (action === "notify-build") {
      return await handleNotifyBuild(body, req);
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
      case "move-asset":
        return await handleMoveAsset(body);
      case "scan-progress":
        return await handleScanProgress(body, agentId);
      case "ingestion-progress":
        return await handleIngestionProgress(body);
      case "queue-render":
        return await handleQueueRender(body);
      case "claim-render":
        return await handleClaimRender(body, agentId);
      case "complete-render":
        return await handleCompleteRender(body);
      case "trigger-scan":
        return await handleTriggerScan(body);
      case "claim":
        return await handleClaim(body, agentId);
      case "complete":
        return await handleComplete(body);
      case "reset-stale":
        return await handleResetStale(body);
      case "set-scan-roots":
        return await handleSetScanRoots(body, agentId);
      case "get-scan-roots":
        return await handleGetScanRoots(agentId);
      case "get-config":
        return await handleGetConfig(body, agentType);
      case "report-path-test":
        return await handleReportPathTest(body);
      case "report-dir-browse":
        return await handleReportDirBrowse(body);
      case "report-snapshot-versions": {
        const r = await reportResult(serviceClient(), VERSIONS_REQUEST_KEY, VERSIONS_RESULT_KEY, body);
        return json(r.body, r.status);
      }
      case "report-snapshot-restore": {
        const r = await reportResult(serviceClient(), RESTORE_REQUEST_KEY, RESTORE_RESULT_KEY, body);
        return json(r.body, r.status);
      }
      case "list-live-asset-paths":
        return await handleListLiveAssetPaths(body);
      case "retire-missing-assets":
        return await handleRetireMissingAssets(body);
      case "check-changed":
        return await handleCheckChanged(body);
      case "save-checkpoint":
        return await handleSaveCheckpoint(body, agentId);
      case "get-checkpoint":
        return await handleGetCheckpoint(agentId);
      case "clear-checkpoint":
        return await handleClearCheckpoint();
      // get-latest-build handled above (before auth)
      case "claim-tiff-scan":
        return await handleClaimTiffScan(body, agentId);
      case "report-tiff-scan":
        return await handleReportTiffScan(body);
      case "claim-tiff-job":
        return await handleClaimTiffJob(body, agentId);
      case "claim-tiff-reinspect":
        return await handleClaimTiffReinspect(body, agentId);
      case "complete-tiff-job":
        return await handleCompleteTiffJob(body);
      case "complete-tiff-reinspect":
        return await handleCompleteTiffReinspect(body);
      case "claim-sibling-scan":
        return await handleClaimSiblingScan(body, agentId);
      case "complete-sibling-scan":
        return await handleCompleteSiblingScan(body);
      case "claim-hygiene-scan":
        return await handleClaimHygieneScan(body, agentId);
      case "report-hygiene-findings":
        return await handleReportHygieneFindings(body);
      case "claim-style-guide-crawl":
        return await handleClaimStyleGuideCrawl(body, agentId);
      case "complete-style-guide-crawl":
        return await handleCompleteStyleGuideCrawl(body);
      case "claim-sg-render":
        return await handleClaimSgRender(body, agentId);
      case "complete-sg-render":
        return await handleCompleteSgRender(body);
      case "claim-style-guide-pdf-text":
        return await handleClaimStyleGuidePdfText(agentId, agentType);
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
        return await handleCompletePdfTextSample(body);
      case "pdf-text-sample-progress":
        return await handlePdfTextSampleProgress(body, agentId, agentName);
      case "get-compat-audit-batch":
        return await handleGetCompatAuditBatch(body);
      case "clear-compat-thumbnails":
        return await handleClearCompatThumbnails(body);
      case "complete-compat-audit":
        return await handleCompleteCompatAudit(body);
      case "update-compat-audit-preview":
        return await handleUpdateCompatAuditPreview(body);
      case "complete-compat-audit-preview":
        return await handleCompleteCompatAuditPreview(body);
      case "load-ai-ignore-list": {
        const db = serviceClient();
        const { data, error } = await db
          .from("scanner_ai_ignores")
          .select("relative_path, reason, snoozed_until")
          .or("snoozed_until.is.null,snoozed_until.gt." + new Date().toISOString());
        if (error) return err(`load-ai-ignore-list failed: ${error.message}`, 500);
        return json({ ok: true, ignores: data ?? [] });
      }
      case "mark-ai-ignored": {
        const db = serviceClient();
        const relativePath = body.relative_path as string | undefined;
        const reason = body.reason as string | undefined;
        if (!relativePath || !reason) return err("relative_path and reason required", 400);
        try {
          await markAiIgnored(db, relativePath, reason as "no_pdf_compat" | "pdf_sibling");
        } catch (e) {
          return err((e as Error).message, 500);
        }
        return json({ ok: true });
      }
      case "complete-ai-sentinel-scan": {
        return await handleCompleteAiSentinelScan(body);
      }
      case "complete-blank-thumb-cleanup":
        return await handleCompleteBlankThumbCleanup(body);
      case "claim-checkin-verifications":
        return await handleClaimCheckinVerifications(body);
      case "report-checkin-verification":
        return await handleReportCheckinVerification(body);
      default:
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
