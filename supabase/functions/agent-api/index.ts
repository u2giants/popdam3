let nextRenderPruneAt = 0;
const RENDER_PRUNE_INTERVAL_MS = 3_600_000;
const RENDER_PRUNE_RETRY_MS = 300_000;
// ── Shared constants ─────────────────────────────────────────────────
const DEFAULT_BATCH_SIZE = 100;

const WINDOWS_OFFLINE_MS = 5 * 60 * 1000; // 5 minutes
const COUNTER_HISTORY_LIMIT = 60;
const ADAPTIVE_IDLE_SECONDS = 30;
const ADAPTIVE_ACTIVE_SECONDS = 5;

const LOG_TAIL_LINES = 50;

import { modelPoolRefusal, unpooledAssignments } from "../_shared/model-pool-core.ts";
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
import type { Database, Json } from "../_shared/typed-client.ts";
import { centralKeyError, loadCentralPopdamKeys } from "../_shared/shared-ai-config.ts";
import { okOrThrow, rowOrThrow } from "../_shared/db-result.ts";
import { claimScan, recoverBatches, takeNightlyCrawl } from "../_shared/agent-requests.ts";
import { takeCommands } from "../_shared/agent-request-commands.ts";
import { optionalString } from "../_shared/validators.ts";
import { agentRecordFailure, changeAgentRecord } from "../_shared/agent-metadata.ts";
import { sha256Hex } from "../_shared/crypto.ts";
import {
  isPdfBackfillAutoRecheckDue,
  isPdfRescanMode,
  isPopSgPdfRestartDue,
  pdfBackfillAfterRecheck,
  pdfBackfillAgentType,
} from "../_shared/pdf-backfill-state.ts";
import { poolFromCentral } from "../_shared/central-pool.ts";
import { pdfVisionModels } from "../_shared/pdf-vision-models.ts";
import { handleRetireMissingAssets } from "../_shared/retire-missing-handler.ts";
import { pickWindowsNasPassword } from "../_shared/windows-nas-password.ts";
import { handleClaimFactoryApprovalForms, handleCompleteFactoryApprovalForm } from "./factory-approval.ts";
import { reportSnapshot } from "../_shared/snapshot-requests.ts";
import { acceptedCommandDeferral, getConfigKeysForAgent } from "../_shared/agent-handlers/heartbeat-commands.ts";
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
import {
  handleClearCheckpoint,
  handleReportDirBrowse,
  handleReportPathTest,
  handleScanProgress,
  savedWithin,
  SCAN_SILENT_MS,
} from "../_shared/agent-handlers/scan-control.ts";
import { handleClaimSiblingScan, handleCompleteSiblingScan, handleReportHygieneFindings } from "../_shared/agent-handlers/sibling-hygiene.ts";
import { handleIngest } from "../_shared/agent-handlers/ingest.ts";

// A misspelled column in a row built from these is a type error (#2109).
type Tables = Database["public"]["Tables"];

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
    if (isPopSgPdfRestartDue(configMap.POPSG_PDF_BACKFILL, configMap.STYLE_GUIDE_CRAWL_PROGRESS)) {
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

  // ── Clear the commands this response delivers, so they fire once ──
  // Before anything else is claimed: if this fails, nothing was consumed and the next
  // check-in delivers it all. Clear only flags seen above. One set since then stays for
  // the next check-in.
  const delivered = commandDeferral ? [] : ONE_SHOT_COMMANDS.filter((command) => record[command] === true);
  if (delivered.length > 0) {
    const result = await changeAgentRecord(db, "heartbeat", agentId, {
      set: Object.fromEntries(delivered.map((flag) => [flag, false])),
      unset: delivered.includes("trigger_update") ? ["update_requested_by", "update_requested_at"] : [],
    });
    if (result instanceof Response) return result;
  }

  // ── Auto-scan config ──
  const autoScanConfig = (configMap.AUTO_SCAN_CONFIG as {
    enabled: boolean;
    interval_hours: number;
  }) || { enabled: false, interval_hours: 6 };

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
      .update({ value: next as NonNullable<Json>, updated_at: checkedAt.toISOString() })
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

  // ── Requests from the list (agent-requests.ts) ──
  let listCommands: Record<string, unknown> = {};
  if (!commandDeferral) {
    const policy = (configMap.WINDOWS_RENDER_POLICY as Record<string, unknown> | null) || null;
    const useBridge = policy?.mode === "fallback_only" || (policy?.require_windows_healthy === true && !windowsHealthy);
    const mayTakeAny = agentType === (useBridge ? "bridge" : "windows-render");
    // A stopped agent starts no scan, and one that scans already would ignore the command.
    const scan = configMap.SCAN_PROGRESS as Record<string, unknown> | undefined;
    const scans = scan?.status === "running" && savedWithin(scan.updated_at, SCAN_SILENT_MS);
    const nightly = configMap.STYLE_GUIDE_CRAWL_REQUEST as Record<string, unknown> | undefined;
    if (agentType === "bridge") {
      try {
        await recoverBatches(db);
      } catch (e) {
        console.error("[heartbeat] could not restore the next batch:", (e as Error).message);
      }
    }
    try {
      if (nightly?.status === "pending") await takeNightlyCrawl(db);
      listCommands = await takeCommands(db, {
        agentId,
        notNow: scanAbort || forceStop || scans ? ["SCAN"] : [],
        onlyIfNamed: mayTakeAny ? [] : ["PDF_TEXT_SAMPLE"],
        mountRoot: (configMap.NAS_CONTAINER_MOUNT_ROOT as string) || "",
        scanRoots,
      });
    } catch (e) {
      // Never throw here: one-shot commands are cleared. The requests stay for the next check-in.
      console.error("[heartbeat] requests not taken:", (e as Error).message);
    }
  }

  // The repair code works once, so it is cleared before it is delivered. When that fails, the
  // next check-in delivers it. Never throw here: one-shot commands are cleared.
  if (!commandDeferral && configMap.WINDOWS_REPAIR_CODE) {
    const { error } = await db.from("admin_config").delete().eq("key", "WINDOWS_REPAIR_CODE");
    if (error) {
      console.error("[heartbeat] WINDOWS_REPAIR_CODE not cleared, so not delivered now:", error.code);
      delete configMap.WINDOWS_REPAIR_CODE;
    }
  }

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
      force_scan: false,
      scan_session_id: null,
      abort_scan: scanAbort || forceStop,
      test_paths: null,
      browse_dir: null,
      ...(agentType === "bridge" ? { snapshot_versions: null, snapshot_restore: null } : {}),
      check_update: false,
      apply_update: false,
      trigger_update: record.trigger_update === true,
      force_restart: record.force_restart === true,
      force_apply_update: record.force_apply_update === true,
      force_stop_jobs: record.force_stop_jobs === true,
      repair_pairing_code: (configMap.WINDOWS_REPAIR_CODE as string) || null,
      trigger_style_guide_crawl: false,
      ...listCommands,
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
