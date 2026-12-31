/**
 * The heartbeat: saves what an agent reports and answers with its settings and commands.
 */
import type { HeartbeatCommands, HeartbeatConfig, HeartbeatReply } from "../agent-contract.ts";
import { agentRecordFailure, changeAgentRecord } from "../agent-metadata.ts";
import { takeCommands } from "../agent-request-commands.ts";
import { recoverBatches, takeNightlyCrawl } from "../agent-requests.ts";
import { poolFromCentral } from "../central-pool.ts";
import { okOrThrow, rowOrThrow } from "../db-result.ts";
import { err, json } from "../http.ts";
import { modelPoolRefusal, unpooledAssignments } from "../model-pool-core.ts";
import { isPdfBackfillAutoRecheckDue, isPdfRescanMode, isPopSgPdfRestartDue, pdfBackfillAfterRecheck, pdfBackfillAgentType } from "../pdf-backfill-state.ts";
import { pdfVisionModels } from "../pdf-vision-models.ts";
import { serviceClient } from "../service-client.ts";
import { centralKeyError, loadCentralPopdamKeys } from "../shared-ai-config.ts";
import type { Json } from "../typed-client.ts";
import { optionalObject, optionalString, stringList } from "../validators.ts";
import { pickWindowsNasPassword } from "../windows-nas-password.ts";
import { acceptedCommandDeferral, getConfigKeysForAgent } from "./heartbeat-commands.ts";
import { savedWithin, SCAN_SILENT_MS } from "./scan-control.ts";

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

/** Commands an agent carries out once. The heartbeat that delivers one clears it. */
const ONE_SHOT_COMMANDS = ["trigger_update", "force_restart", "force_apply_update", "force_stop_jobs"] as const;

type Db = ReturnType<typeof serviceClient>;
/** The settings of this agent type by key. A step that changes one keeps it current here. */
type Settings = Record<string, unknown>;
type AgentRecord = Record<string, unknown>;

/** Saves what the agent reports. Returns its record as just saved, or the answer to a failure. */
async function saveReport(db: Db, body: Record<string, unknown>, agentId: string): Promise<AgentRecord | Response> {
  const counters = optionalObject(body, "counters");
  const lastError = optionalString(body, "last_error");
  const health = optionalObject(body, "health");
  const versionInfo = optionalObject(body, "version_info");
  const diagnostics = optionalObject(body, "diagnostics");
  const logTail = body.log_tail ? stringList(body, "log_tail", Infinity).slice(-LOG_TAIL_LINES) : undefined;
  // Indra OCR engine status from the Windows agent (startup check / self-provision).
  const ocrIndra = optionalObject(body, "ocr_indra");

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
  return await changeAgentRecord(db, "heartbeat", agentId, {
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
      ocr_indra: ocrIndra,
    },
  });
}

/** Removes an expired or used bootstrap token. A failure is only logged. */
async function removeSpentBootstrapToken(db: Db): Promise<void> {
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
}

async function pruneRenderQueue(db: Db): Promise<void> {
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
}

async function loadWindowsPasswords(db: Db, configMap: Settings): Promise<void> {
  const { data: sgPass, error: sgPassErr } = await db.rpc("get_sg_nas_password");
  if (sgPassErr) console.error("get_sg_nas_password failed:", sgPassErr.message);
  else configMap.WINDOWS_AGENT_SG_NAS_PASS = typeof sgPass === "string" ? sgPass : "";
  // Z: (mac share) password: Vault-backed once shared-db migration
  // 20261014043757 is live. Falls back to the admin_config row when the RPC
  // errors or returns empty, so the render agent keeps working until cutover removes the row.
  const { data: zPass, error: zPassErr } = await db.rpc("get_render_z_nas_password");
  if (zPassErr) console.error("get_render_z_nas_password failed:", zPassErr.message);
  else configMap.WINDOWS_AGENT_NAS_PASS = pickWindowsNasPassword(zPass, configMap.WINDOWS_AGENT_NAS_PASS);
}

// Each finished PopSG crawl can add or change PDFs. Restart a finished extraction once
// per crawl; the claim call finds the new or changed ones and completes at once if none.
async function restartPopSgPdfText(db: Db, configMap: Settings): Promise<void> {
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

/** Loads the settings of this agent type and what else the reply depends on. */
async function loadSettings(db: Db, agentType: string) {
  const [configResult, _tokenCleanup, _queuePrune, windowsAgentsResult, renderQueueResult] = await Promise.all([
    // 1. Fetch cloud config — only keys relevant to this agent type
    db.from("admin_config")
      .select("key, value")
      .in("key", getConfigKeysForAgent(agentType)),

    // 2. Cleanup expired/used bootstrap tokens (fire-and-forget style, errors non-fatal)
    removeSpentBootstrapToken(db),

    // 2b. Prune hourly per warm instance and retry failures after five minutes.
    pruneRenderQueue(db),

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
    await loadWindowsPasswords(db, configMap);
    await restartPopSgPdfText(db, configMap);
  }
  return { configMap, windowsAgents, pendingRenderJobs: renderQueueResult.count ?? 0 };
}

/** The limits the schedule of the Resource Guard sets for this hour. */
function resourceLimits(guard: Record<string, unknown>, now: Date): HeartbeatConfig["resource_guard"] {
  const schedules = guard.schedules as Array<Record<string, unknown>> | undefined;

  let resourceDirectives: HeartbeatConfig["resource_guard"] = {
    cpu_percentage_limit: (guard.default_cpu_shares as number | undefined) ?? 50,
    memory_limit_mb: (guard.default_memory_limit_mb as number | undefined) ?? 512,
    concurrency: (guard.default_thumb_concurrency as number | undefined) ?? 2,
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
          cpu_percentage_limit: (sched.cpu_shares as number | undefined) ?? resourceDirectives.cpu_percentage_limit,
          memory_limit_mb: (sched.memory_limit_mb as number | undefined) ?? resourceDirectives.memory_limit_mb,
          concurrency: (sched.thumb_concurrency as number | undefined) ?? resourceDirectives.concurrency,
        };
        break;
      }
    }
  }
  return resourceDirectives;
}

function versionGte(v: string | undefined, target: [number, number, number]): boolean {
  if (!v) return false;
  const p = v.split(".").map((n) => parseInt(n, 10));
  for (let i = 0; i < 3; i++) {
    const a = p[i] ?? 0;
    if (a > target[i]) return true;
    if (a < target[i]) return false;
  }
  return true;
}

/** What the Windows agents that checked in lately can do. */
function windowsAbilities(windowsAgents: Record<string, unknown>[], now: Date) {
  let windowsHealthy = false;
  // Backfill-capable: a healthy Windows agent running >= 0.16.0 (the version that added the
  // full-library backfill loop). Gating the backfill routing on this makes the cutover from
  // the bridge agent automatic and gap-free — the bridge keeps doing it until the Windows
  // agent has actually self-updated to a capable build.
  let windowsBackfillCapable = false;
  let windowsRescanCapable = false;
  if (windowsAgents.length > 0) {
    for (const wa of windowsAgents) {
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
  return { windowsHealthy, windowsBackfillCapable, windowsRescanCapable };
}
type WindowsAbilities = ReturnType<typeof windowsAbilities>;

// New tech packs / licensing sheets keep arriving after a backfill finishes; nothing
// else restarts it. Hourly, re-count and restart a finished run when new ones exist.
// Runs on whichever agent would do the reading, so a Windows outage does not stop it.
async function recheckFinishedPdfBackfill(db: Db, configMap: Settings, agentType: string, windowsBackfillCapable: boolean): Promise<void> {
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
}

/**
 * Takes the requests that wait for this agent (agent-requests.ts) as commands. How each
 * kind becomes a command is one function per kind in agent-request-commands.ts.
 */
async function claimWork(
  db: Db,
  agent: { id: string; type: string; stopped: boolean },
  configMap: Settings,
  windowsHealthy: boolean,
): Promise<HeartbeatCommands> {
  const policy = (configMap.WINDOWS_RENDER_POLICY as Record<string, unknown> | null) || null;
  const useBridge = policy?.mode === "fallback_only" || (policy?.require_windows_healthy === true && !windowsHealthy);
  const mayTakeAny = agent.type === (useBridge ? "bridge" : "windows-render");
  // A stopped agent starts no scan, and one that scans already would ignore the command.
  const scan = configMap.SCAN_PROGRESS as Record<string, unknown> | undefined;
  const scans = scan?.status === "running" && savedWithin(scan.updated_at, SCAN_SILENT_MS);
  const nightly = configMap.STYLE_GUIDE_CRAWL_REQUEST as Record<string, unknown> | undefined;
  if (agent.type === "bridge") {
    try {
      await recoverBatches(db);
    } catch (e) {
      console.error("[heartbeat] could not restore the next batch:", (e as Error).message);
    }
  }
  try {
    if (nightly?.status === "pending") await takeNightlyCrawl(db);
    return await takeCommands(db, {
      agentId: agent.id,
      notNow: agent.stopped || scans ? ["SCAN"] : [],
      onlyIfNamed: mayTakeAny ? [] : ["PDF_TEXT_SAMPLE"],
      mountRoot: (configMap.NAS_CONTAINER_MOUNT_ROOT as string) || "",
      scanRoots: (configMap.SCAN_ROOTS as string[]) || [],
    });
  } catch (e) {
    // Never throw here: one-shot commands are cleared. The requests stay for the next check-in.
    console.error("[heartbeat] requests not taken:", (e as Error).message);
  }
  return {};
}

/**
 * The repair code works once, so it is cleared before it is delivered. When that fails, the
 * next check-in delivers it. Never throw here: one-shot commands are cleared.
 */
async function clearRepairCode(db: Db, configMap: Settings): Promise<void> {
  const { error } = await db.from("admin_config").delete().eq("key", "WINDOWS_REPAIR_CODE");
  if (error) {
    console.error("[heartbeat] WINDOWS_REPAIR_CODE not cleared, so not delivered now:", error.code);
    delete configMap.WINDOWS_REPAIR_CODE;
  }
}

/** The AI keys and models the POP Admin Portal gives to agents. */
async function aiSettings(configMap: Settings): Promise<HeartbeatConfig["ai"]> {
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
}

/** The "config" part of the reply. */
async function buildConfig(configMap: Settings, agentType: string, now: Date, windowsHealthy: boolean, pendingRenderJobs: number): Promise<HeartbeatConfig> {
  // Spaces
  const spacesConfig = (configMap.SPACES_CONFIG as Record<string, string>) || {};

  // Scanning
  const scanRoots = (configMap.SCAN_ROOTS as string[]) || [];
  const pollingConfig = (configMap.POLLING_CONFIG as Record<string, number>) || {};

  // Resource Guard
  const guard = (configMap.RESOURCE_GUARD as Record<string, unknown>) || {};
  const resourceDirectives = resourceLimits(guard, now);

  // ── Auto-scan config ──
  const autoScanConfig = (configMap.AUTO_SCAN_CONFIG as {
    enabled: boolean;
    interval_hours: number;
  }) || { enabled: false, interval_hours: 6 };

  return {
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
    nas_file_activity: agentType === "bridge" ? (configMap.NAS_FILE_ACTIVITY as HeartbeatConfig["nas_file_activity"]) ?? null : null,
    windows_render_policy: (configMap.WINDOWS_RENDER_POLICY as HeartbeatConfig["windows_render_policy"]) || null,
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
    ai: await aiSettings(configMap),
  };
}

/** The "commands" part of the reply. */
function buildCommands(
  record: AgentRecord,
  configMap: Settings,
  agentType: string,
  stopped: boolean,
  { windowsBackfillCapable, windowsRescanCapable }: WindowsAbilities,
  listCommands: HeartbeatCommands,
): HeartbeatCommands {
  return {
    force_scan: false,
    scan_session_id: null,
    abort_scan: stopped,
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
  };
}

export async function handleHeartbeat(
  body: Record<string, unknown>,
  agentId: string,
  agentType: string,
  agentName: string,
) {
  const commandDeferral = acceptedCommandDeferral(body, agentType, Date.now());
  const db = serviceClient();

  const record = await saveReport(db, body, agentId);
  if (record instanceof Response) return record;

  const now = new Date();
  const { configMap, windowsAgents, pendingRenderJobs } = await loadSettings(db, agentType);

  // ── Commands (abort/stop from the agent record as just saved) ──
  const stopped = record.scan_abort === true || record.force_stop === true;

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

  const windows = windowsAbilities(windowsAgents, now);
  await recheckFinishedPdfBackfill(db, configMap, agentType, windows.windowsBackfillCapable);

  let listCommands: HeartbeatCommands = {};
  if (!commandDeferral) {
    listCommands = await claimWork(db, { id: agentId, type: agentType, stopped }, configMap, windows.windowsHealthy);
    if (configMap.WINDOWS_REPAIR_CODE) await clearRepairCode(db, configMap);
  }

  return json<HeartbeatReply>({
    ok: true,
    config: await buildConfig(configMap, agentType, now, windows.windowsHealthy, pendingRenderJobs),
    ...(commandDeferral ? { command_deferral: commandDeferral } : {}),
    commands: commandDeferral ? {} : buildCommands(record, configMap, agentType, stopped, windows, listCommands),
  });
}
