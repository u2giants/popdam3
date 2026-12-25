/**
 * Agent & scan management handlers extracted from admin-api/index.ts.
 *
 * Covers: generate-agent-key, list-agents, revoke-agent, doctor,
 * trigger-scan, stop-scan, resume-scanning, reset-scan-state,
 * render queue ops, pairing codes, bootstrap tokens, agent updates.
 */

import { err, formatPostgrestError, json, optionalString, requireString, serviceClient } from "../admin-utils.ts";
import { redactAdminConfigValues } from "../admin-config-secret.ts";
import { agentRecordFailure, changeAgentRecord, changeAllAgentRecords } from "../agent-metadata.ts";
import { okOrThrow, rowOrThrow } from "../db-result.ts";
import { generatePairingCode } from "../pairing-code.ts";
import { shouldFlagWindowsRenderers } from "../agent-update-scope.ts";
import { CLEANUP_JUNK_FILENAMES, isAgentExcludedRelativePath, isExcludedRelativePath, isJunkFile } from "../path-filters.ts";

/** Ids travel in the request address, which the server refuses above 8 KB (#998). */
const ID_CHUNK = 100;

// ── generate-agent-key ──────────────────────────────────────────────

export async function handleGenerateAgentKey(
  body: Record<string, unknown>,
  userId: string,
) {
  const agentName = requireString(body, "agent_name");
  const agentType = optionalString(body, "agent_type") ?? "bridge";

  if (!["bridge", "windows-render"].includes(agentType)) {
    return err("agent_type must be 'bridge' or 'windows-render'");
  }

  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const rawKey = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const encoder = new TextEncoder();
  const hashBuffer = await crypto.subtle.digest("SHA-256", encoder.encode(rawKey));
  const hashHex = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const db = serviceClient();

  // Check if agent already exists — explicit select+update avoids PostgREST
  // schema-cache issues with upsert after adding a new UNIQUE constraint.
  const existing = rowOrThrow(
    await db
      .from("agent_registrations")
      .select("id")
      .eq("agent_name", agentName)
      .maybeSingle(),
    "the agent registration",
  );

  let data: { id: string } | null = null;
  let error: { message: string } | null = null;

  if (existing) {
    const res = await db
      .from("agent_registrations")
      .update({ agent_type: agentType, agent_key_hash: hashHex, last_heartbeat: new Date().toISOString() })
      .eq("id", existing.id)
      .select("id")
      .single();
    data = res.data;
    error = res.error;
  } else {
    const res = await db
      .from("agent_registrations")
      .insert({ agent_name: agentName, agent_type: agentType, agent_key_hash: hashHex })
      .select("id")
      .single();
    data = res.data;
    error = res.error;
  }

  if (error || !data) return err(error?.message || "Failed to create agent registration", 500);
  return json({
    ok: true,
    agent_id: data.id,
    agent_key: rawKey,
    warning: "Store this key securely. It cannot be retrieved again.",
  });
}

// ── list-agents ─────────────────────────────────────────────────────

export async function handleListAgents() {
  const db = serviceClient();
  const { data, error } = await db
    .from("agent_registrations")
    .select("id, agent_name, agent_type, last_heartbeat, metadata, created_at, agent_key_hash")
    .order("created_at", { ascending: false });

  if (error) return err(error.message, 500);

  const now = Date.now();
  const OFFLINE_THRESHOLD_MS = 2 * 60 * 1000;

  const agents = (data || []).map((a) => {
    const lastHb = a.last_heartbeat ? new Date(a.last_heartbeat).getTime() : 0;
    const metadata = (a.metadata as Record<string, unknown>) || {};
    return {
      id: a.id,
      name: a.agent_name,
      type: a.agent_type,
      status: lastHb > 0 && now - lastHb < OFFLINE_THRESHOLD_MS ? "online" : "offline",
      last_heartbeat: a.last_heartbeat,
      last_counters: metadata.last_counters || null,
      last_error: metadata.last_error || null,
      last_error_at: metadata.last_error_at || null,
      heartbeat_history: metadata.heartbeat_history || [],
      version_info: metadata.version_info || null,
      metadata,
      key_preview: a.agent_key_hash ? `${a.agent_key_hash.substring(0, 8)}...` : null,
      created_at: a.created_at,
      force_stop: metadata.force_stop === true,
      scan_abort: metadata.scan_abort === true,
    };
  });

  return json({ ok: true, agents });
}

// ── revoke-agent ────────────────────────────────────────────────────

export async function handleRevokeAgent(body: Record<string, unknown>) {
  const agentId = requireString(body, "agent_id");
  const db = serviceClient();

  const agent = rowOrThrow(
    await db
      .from("agent_registrations")
      .select("id")
      .eq("id", agentId)
      .maybeSingle(),
    "the agent registration",
  );

  if (!agent) return err("Agent not found", 404);

  const { error } = await db
    .from("agent_registrations")
    .delete()
    .eq("id", agentId);

  if (error) return err(error.message, 500);
  return json({ ok: true });
}

// ── remove-agent-registration ───────────────────────────────────────

export async function handleRemoveAgentRegistration(body: Record<string, unknown>) {
  const agentId = requireString(body, "agent_id");
  const db = serviceClient();

  const agent = rowOrThrow(
    await db
      .from("agent_registrations")
      .select("id")
      .eq("id", agentId)
      .maybeSingle(),
    "the agent registration",
  );

  if (!agent) return err("Agent registration not found", 404);

  const { error } = await db
    .from("agent_registrations")
    .delete()
    .eq("id", agentId);

  if (error) return err(error.message, 500);
  return json({ ok: true });
}

// ── trigger-scan ────────────────────────────────────────────────────

export async function handleTriggerScan(
  body: Record<string, unknown>,
  userId: string,
) {
  const targetAgentId = optionalString(body, "agent_id");
  const db = serviceClient();
  const requestId = crypto.randomUUID();

  // Auto-clear force_stop / scan_abort on all agents when user explicitly
  // triggers a scan — the user's intent is unambiguous.
  const { data: agents, error: agentsErr } = await db
    .from("agent_registrations")
    .select("id, metadata");
  if (agentsErr) return agentRecordFailure("trigger-scan", "all", agentsErr);

  let anyCleared = false;
  for (const a of agents || []) {
    const metadata = (a.metadata as Record<string, unknown>) || {};
    if (metadata.force_stop === true || metadata.scan_abort === true) {
      const cleared = await changeAgentRecord(db, "trigger-scan", a.id, { set: { scan_abort: false, force_stop: false } });
      if (cleared instanceof Response) {
        if (cleared.status !== 404) return cleared;
      } else {
        anyCleared = true;
      }
    }
  }

  const { error } = await db.from("admin_config").upsert({
    key: "SCAN_REQUEST",
    value: {
      request_id: requestId,
      status: "pending",
      requested_at: new Date().toISOString(),
      requested_by: userId,
      target_agent_id: targetAgentId,
    },
    updated_at: new Date().toISOString(),
    updated_by: userId,
  });

  if (error) return err(error.message, 500);
  return json({ ok: true, request_id: requestId, force_stop_cleared: anyCleared });
}

// ── stop-scan ───────────────────────────────────────────────────────

export async function handleStopScan(_body: Record<string, unknown>, userId: string) {
  const db = serviceClient();
  const now = new Date().toISOString();
  const actorId = userId === "system" ? null : userId;

  const failed = await changeAllAgentRecords(db, "stop-scan", { set: { scan_requested: false, scan_abort: true, force_stop: true } });
  if (failed) return failed;

  // Force progress out of stale "running" state
  const { data: progressRow, error: progressFetchErr } = await db
    .from("admin_config")
    .select("value")
    .eq("key", "SCAN_PROGRESS")
    .maybeSingle();
  if (progressFetchErr) return err(progressFetchErr.message, 500);

  const progressVal = (progressRow?.value as Record<string, unknown>) || {};
  const counters = typeof progressVal.counters === "object" && progressVal.counters !== null ? progressVal.counters : {};

  const { error: progressErr } = await db.from("admin_config").upsert({
    key: "SCAN_PROGRESS",
    value: {
      ...(typeof progressVal.session_id === "string" ? { session_id: progressVal.session_id } : {}),
      status: "failed",
      counters,
      current_path: typeof progressVal.current_path === "string" ? progressVal.current_path : null,
      error: "Scan stopped manually via the Stop Scan action.",
      updated_at: now,
    },
    updated_at: now,
    updated_by: actorId,
  });
  if (progressErr) return err(progressErr.message, 500);

  // Cancel any pending/claimed request
  const { data: reqRow, error: reqFetchErr } = await db
    .from("admin_config")
    .select("value")
    .eq("key", "SCAN_REQUEST")
    .maybeSingle();
  if (reqFetchErr) return err(reqFetchErr.message, 500);

  if (reqRow) {
    const reqVal = (reqRow.value as Record<string, unknown>) || {};
    if (reqVal.status === "pending" || reqVal.status === "claimed") {
      const { error: reqUpdateErr } = await db
        .from("admin_config")
        .update({
          value: { ...reqVal, status: "canceled", canceled_at: now, canceled_by: userId },
          updated_at: now,
          updated_by: actorId,
        })
        .eq("key", "SCAN_REQUEST");
      if (reqUpdateErr) return err(reqUpdateErr.message, 500);
    }
  }

  return json({ ok: true });
}

// ── resume-scanning ─────────────────────────────────────────────────

export async function handleResumeScanning() {
  const db = serviceClient();
  const failed = await changeAllAgentRecords(db, "resume-scanning", { set: { scan_abort: false, force_stop: false } });
  if (failed) return failed;

  return json({ ok: true });
}

// ── reset-scan-state ────────────────────────────────────────────────

export async function handleResetScanState() {
  const db = serviceClient();
  const now = new Date().toISOString();

  const { error: progressErr } = await db.from("admin_config").upsert({
    key: "SCAN_PROGRESS",
    value: { status: "idle", updated_at: now },
    updated_at: now,
  });
  if (progressErr) return err(progressErr.message, 500);

  const { data: reqRow, error: reqFetchErr } = await db
    .from("admin_config")
    .select("value")
    .eq("key", "SCAN_REQUEST")
    .maybeSingle();
  if (reqFetchErr) return err(reqFetchErr.message, 500);

  if (reqRow) {
    const reqVal = (reqRow.value as Record<string, unknown>) || {};
    if (reqVal.status === "pending" || reqVal.status === "claimed") {
      const { error: reqUpdateErr } = await db.from("admin_config").update({
        value: { ...reqVal, status: "canceled", canceled_at: now },
        updated_at: now,
      }).eq("key", "SCAN_REQUEST");
      if (reqUpdateErr) return err(reqUpdateErr.message, 500);
    }
  }

  const { error: checkpointErr } = await db
    .from("admin_config")
    .delete()
    .eq("key", "SCAN_CHECKPOINT");
  if (checkpointErr) return err(checkpointErr.message, 500);

  const failed = await changeAllAgentRecords(db, "reset-scan-state", { set: { scan_abort: false, scan_requested: false, force_stop: false } });
  if (failed) return failed;

  return json({ ok: true });
}

// ── render-queue-stats ──────────────────────────────────────────────

export async function handleRenderQueueStats() {
  const db = serviceClient();
  const { count, error } = await db
    .from("render_queue")
    .select("*", { count: "exact", head: true })
    .eq("status", "pending");

  if (error) return err(error.message, 500);
  return json({ ok: true, pending_count: count ?? 0 });
}

// ── list-render-jobs ────────────────────────────────────────────────

export async function handleListRenderJobs(body: Record<string, unknown>) {
  const db = serviceClient();
  const statusFilter = optionalString(body, "status_filter");

  let query = db
    .from("render_queue")
    .select("id, asset_id, status, created_at, completed_at, error_message, claimed_by")
    .order("created_at", { ascending: false })
    .limit(50);

  if (statusFilter && ["pending", "completed", "failed", "claimed", "processing"].includes(statusFilter)) {
    query = query.eq("status", statusFilter);
  }

  const { data, error } = await query;
  if (error) return err(error.message, 500);

  const assetIds = [...new Set((data || []).map((r) => r.asset_id))];
  const assetMap: Record<string, { filename: string; thumbnail_url: string | null }> = {};
  if (assetIds.length > 0) {
    const assets = rowOrThrow(
      await db
        .from("assets")
        .select("id, filename, thumbnail_url")
        .in("id", assetIds),
      "the queued files",
    );
    for (const a of assets || []) {
      assetMap[a.id] = { filename: a.filename, thumbnail_url: a.thumbnail_url };
    }
  }

  const jobs = (data || []).map((j) => ({
    ...j,
    filename: assetMap[j.asset_id]?.filename || "Unknown",
    thumbnail_url: assetMap[j.asset_id]?.thumbnail_url || null,
  }));

  return json({ ok: true, jobs });
}

// ── clear-failed-renders ────────────────────────────────────────────

export async function handleClearFailedRenders() {
  const db = serviceClient();
  const { data, error } = await db
    .from("render_queue")
    .delete()
    .eq("status", "failed")
    .select("id");

  if (error) return err(error.message, 500);
  return json({ ok: true, deleted_count: data?.length ?? 0 });
}

export async function handleClearFailedSGRenders() {
  const db = serviceClient();
  const { data, error } = await db
    .from("style_guide_render_queue")
    .delete()
    .eq("status", "failed")
    .select("id");

  if (error) return err(error.message, 500);
  return json({ ok: true, deleted_count: data?.length ?? 0 });
}

// ── send-test-render ────────────────────────────────────────────────

const TEST_RENDER_TYPES = ["ai", "psd", "pdf"] as const;
const TEST_RENDER_PAGE_SIZE = 200;
const TEST_RENDER_MAX_PAGES = 10;
const TEST_RENDER_MAX_FALLBACK_BYTES = 25 * 1024 * 1024;

interface TestRenderCandidate {
  id: string;
  relative_path: string | null;
  filename: string | null;
  file_size: number | null;
}

function isEligibleTestRenderAsset(asset: TestRenderCandidate): boolean {
  const relPath = asset.relative_path?.trim() ?? "";
  if (!relPath) return false;
  if (isAgentExcludedRelativePath(relPath) || isExcludedRelativePath(relPath)) return false;
  const segments = relPath.replace(/\\/g, "/").split("/").filter(Boolean);
  const filename = asset.filename?.trim() || segments[segments.length - 1] || "";
  if (!filename) return false;
  return !isJunkFile(filename, relPath, CLEANUP_JUNK_FILENAMES);
}

export async function handleSendTestRender() {
  const db = serviceClient();
  let assetId: string | null = null;

  for (let page = 0; page < TEST_RENDER_MAX_PAGES; page++) {
    const from = page * TEST_RENDER_PAGE_SIZE;
    const to = from + TEST_RENDER_PAGE_SIZE - 1;
    const { data: assets, error: aErr } = await db
      .from("assets")
      .select("id, relative_path, filename, file_size")
      .eq("thumbnail_error", "no_pdf_compat")
      .eq("is_deleted", false)
      .is("file_missing_at", null)
      .is("thumbnail_url", null)
      .in("file_type", [...TEST_RENDER_TYPES])
      .order("created_at", { ascending: false })
      .range(from, to);

    if (aErr) return err(aErr.message, 500);
    const match = (assets as TestRenderCandidate[] | null)?.find(isEligibleTestRenderAsset);
    if (match) {
      assetId = match.id;
      break;
    }
    if (!assets || assets.length < TEST_RENDER_PAGE_SIZE) break;
  }

  if (!assetId) {
    let oversizeBackupId: string | null = null;
    for (let page = 0; page < TEST_RENDER_MAX_PAGES; page++) {
      const from = page * TEST_RENDER_PAGE_SIZE;
      const to = from + TEST_RENDER_PAGE_SIZE - 1;
      const { data: fallbackAssets, error: fbErr } = await db
        .from("assets")
        .select("id, relative_path, filename, file_size")
        .eq("is_deleted", false)
        .is("file_missing_at", null)
        .is("thumbnail_error", null)
        .not("thumbnail_url", "is", null)
        .not("hires_url", "is", null)
        .in("file_type", [...TEST_RENDER_TYPES])
        .order("last_seen_at", { ascending: false })
        .range(from, to);

      if (fbErr) return err(fbErr.message, 500);
      for (const candidate of (fallbackAssets as TestRenderCandidate[] | null) ?? []) {
        if (!isEligibleTestRenderAsset(candidate)) continue;
        if ((candidate.file_size ?? 0) <= TEST_RENDER_MAX_FALLBACK_BYTES) {
          assetId = candidate.id;
          break;
        }
        if (!oversizeBackupId) oversizeBackupId = candidate.id;
      }
      if (assetId) break;
      if (!fallbackAssets || fallbackAssets.length < TEST_RENDER_PAGE_SIZE) break;
    }
    if (!assetId) assetId = oversizeBackupId;
  }

  if (!assetId) {
    return err("No eligible renderable assets found to test with");
  }

  okOrThrow(await db.from("render_queue").delete().eq("asset_id", assetId).in("status", ["pending", "claimed"]), "the render queue");

  const { data: job, error: jErr } = await db
    .from("render_queue")
    .insert({ asset_id: assetId, status: "pending" })
    .select("id")
    .single();

  if (jErr) return err(jErr.message, 500);
  return json({ ok: true, job_id: job.id, asset_id: assetId });
}

// ── check-render-job ────────────────────────────────────────────────

export async function handleCheckRenderJob(body: Record<string, unknown>) {
  const jobId = requireString(body, "job_id");
  const db = serviceClient();

  const { data, error } = await db
    .from("render_queue")
    .select("id, status, error_message, completed_at, asset_id")
    .eq("id", jobId)
    .maybeSingle();

  if (error) return err(error.message, 500);
  if (!data) return err("Job not found", 404);

  let thumbnailUrl: string | null = null;
  if (data.status === "completed") {
    const asset = rowOrThrow(await db.from("assets").select("thumbnail_url").eq("id", data.asset_id).maybeSingle(), "the rendered file");
    thumbnailUrl = asset?.thumbnail_url ?? null;
  }

  return json({
    ok: true,
    status: data.status,
    error_message: data.error_message,
    completed_at: data.completed_at,
    thumbnail_url: thumbnailUrl,
  });
}

// ── retry-failed-jobs ───────────────────────────────────────────────

export async function handleRetryFailedJobs() {
  const db = serviceClient();
  const { data, error } = await db
    .from("processing_queue")
    .update({ status: "pending", error_message: null, agent_id: null, claimed_at: null })
    .eq("status", "failed")
    .select("id");

  if (error) return err(error.message, 500);
  return json({ ok: true, retried_count: data?.length ?? 0 });
}

// ── clear-completed-jobs ────────────────────────────────────────────

export async function handleClearCompletedJobs() {
  const db = serviceClient();
  const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await db
    .from("processing_queue")
    .delete()
    .eq("status", "completed")
    .lt("completed_at", cutoff)
    .select("id");

  if (error) return err(error.message, 500);
  return json({ ok: true, deleted_count: data?.length ?? 0 });
}

// ── clear-junk-render-jobs ──────────────────────────────────────────

export async function handleClearJunkRenderJobs() {
  const db = serviceClient();

  const { data: jobs, error: fetchErr } = await db
    .from("render_queue")
    .select("id, asset_id")
    .eq("status", "pending");

  if (fetchErr) return err(fetchErr.message, 500);
  if (!jobs || jobs.length === 0) return json({ ok: true, cleared: 0 });

  const assetIds = [...new Set(jobs.map((j) => j.asset_id))];
  const assetMap: Record<string, { filename: string; relative_path: string }> = {};
  for (let i = 0; i < assetIds.length; i += ID_CHUNK) {
    const assets = rowOrThrow(
      await db
        .from("assets")
        .select("id, filename, relative_path")
        .in("id", assetIds.slice(i, i + ID_CHUNK)),
      "the queued files",
    );
    for (const a of assets || []) {
      assetMap[a.id] = { filename: a.filename, relative_path: a.relative_path };
    }
  }

  const junkIds = jobs
    .filter((job) => {
      const info = assetMap[job.asset_id];
      if (!info) return false;
      return isJunkFile(info.filename, info.relative_path, CLEANUP_JUNK_FILENAMES);
    })
    .map((job) => job.id);

  if (junkIds.length === 0) return json({ ok: true, cleared: 0 });

  for (let i = 0; i < junkIds.length; i += ID_CHUNK) {
    okOrThrow(
      await db
        .from("render_queue")
        .update({ status: "failed", error_message: "Skipped: macOS/system artifact" })
        .in("id", junkIds.slice(i, i + ID_CHUNK)),
      "the render queue",
    );
  }
  return json({ ok: true, cleared: junkIds.length });
}

// ── requeue-render-job ──────────────────────────────────────────────

export async function handleRequeueRenderJob(body: Record<string, unknown>) {
  const jobId = requireString(body, "job_id");
  const db = serviceClient();

  const { data, error } = await db
    .from("render_queue")
    .update({ status: "pending", error_message: null, claimed_by: null, claimed_at: null, completed_at: null, attempts: 0 })
    .eq("id", jobId)
    .eq("status", "failed")
    .select("id")
    .maybeSingle();

  if (error) return err(error.message, 500);
  if (!data) return err("Job not found or not in failed state", 404);
  return json({ ok: true });
}

// ── create-pairing-code ─────────────────────────────────────────────

export async function handleCreatePairingCode(
  body: Record<string, unknown>,
  userId: string,
) {
  const agentType = requireString(body, "agent_type");
  if (!["bridge", "windows-render"].includes(agentType)) {
    return err("agent_type must be 'bridge' or 'windows-render'");
  }
  const agentName = optionalString(body, "agent_name") || (agentType === "bridge" ? "bridge-agent" : "windows-render-agent");

  const db = serviceClient();

  const existing = rowOrThrow(
    await db
      .from("agent_pairings")
      .select("id, pairing_code, expires_at")
      .eq("agent_type", agentType)
      .eq("status", "pending")
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    "the pairing codes",
  );

  if (existing) {
    return json({ ok: true, pairing_code: existing.pairing_code, expires_at: existing.expires_at, reused: true });
  }

  const pairingCode = generatePairingCode();

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 15 * 60 * 1000);

  const { error } = await db.from("agent_pairings").insert({
    pairing_code: pairingCode,
    agent_type: agentType,
    agent_name: agentName,
    status: "pending",
    created_by: userId,
    expires_at: expiresAt.toISOString(),
  });

  if (error) return err(error.message, 500);
  return json({ ok: true, pairing_code: pairingCode, expires_at: expiresAt.toISOString(), reused: false });
}

// ── list-pairing-codes ──────────────────────────────────────────────

export async function handleListPairingCodes() {
  const db = serviceClient();
  const { data, error } = await db
    .from("agent_pairings")
    .select("id, pairing_code, agent_type, agent_name, status, created_at, expires_at, consumed_at")
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) return err(error.message, 500);
  return json({ ok: true, pairings: data });
}

// ── generate-bootstrap-token (legacy) ───────────────────────────────

export async function handleGenerateBootstrapToken(userId: string) {
  const db = serviceClient();

  const existing = rowOrThrow(
    await db
      .from("agent_pairings")
      .select("pairing_code, expires_at")
      .eq("agent_type", "windows-render")
      .eq("status", "pending")
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    "the pairing codes",
  );

  if (existing) {
    return json({ ok: true, token: existing.pairing_code, expires_at: existing.expires_at });
  }

  const pairingCode = generatePairingCode();

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);

  const { error } = await db.from("agent_pairings").insert({
    pairing_code: pairingCode,
    agent_type: "windows-render",
    agent_name: "windows-render-agent",
    status: "pending",
    created_by: userId,
    expires_at: expiresAt.toISOString(),
  });

  if (error) return err(error.message, 500);
  return json({ ok: true, token: pairingCode, expires_at: expiresAt.toISOString() });
}

// ── trigger-agent-update ────────────────────────────────────────────

export async function handleTriggerAgentUpdate(
  body: Record<string, unknown>,
  userId: string,
) {
  const action = requireString(body, "update_action");
  if (!["check", "apply"].includes(action)) {
    return err("update_action must be 'check' or 'apply'");
  }

  const agentType = body.agent_type;
  if (agentType !== "bridge" && agentType !== "windows-render" && agentType !== "all") {
    return err("agent_type must be 'bridge', 'windows-render' or 'all'");
  }

  const db = serviceClient();
  const requestId = crypto.randomUUID();
  const actorId = userId === "system" ? null : userId;
  const requestedAt = new Date().toISOString();

  if (agentType !== "windows-render") {
    const { error } = await db.from("admin_config").upsert({
      key: "AGENT_UPDATE_REQUEST",
      value: {
        request_id: requestId,
        requested_at: requestedAt,
        requested_by: actorId,
        action,
        agent_type: agentType,
      },
      updated_at: new Date().toISOString(),
      updated_by: actorId,
    });

    if (error) return err(error.message, 500);
  }

  if (!shouldFlagWindowsRenderers(action, agentType)) {
    return json({ ok: true, request_id: requestId, requested_at: requestedAt });
  }

  const failed = await changeAllAgentRecords(db, "trigger-agent-update", {
    set: { trigger_update: true, update_requested_by: actorId, update_requested_at: requestedAt },
  }, "windows-render");
  if (failed) return failed;

  return json({ ok: true, request_id: requestId, requested_at: requestedAt });
}

// ── get-update-status ───────────────────────────────────────────────

export async function handleGetUpdateStatus() {
  const db = serviceClient();
  const { data, error } = await db
    .from("admin_config")
    .select("value")
    .eq("key", "AGENT_UPDATE_STATUS")
    .maybeSingle();

  if (error) return err(error.message, 500);
  return json({ ok: true, status: data?.value ?? null });
}

// ── retry-failed-renders ────────────────────────────────────────────

export async function handleRetryFailedRenders() {
  const db = serviceClient();
  const batchSize = 200;
  const failedJobs: { id: string; asset_id: string }[] = [];
  let lastId: string | undefined;
  while (true) {
    let query = db.from("render_queue").select("id, asset_id")
      .eq("status", "failed").order("id").limit(batchSize);
    if (lastId !== undefined) query = query.gt("id", lastId);
    const { data, error } = await query;
    if (error) return err(error.message, 500);
    if (!data?.length) break;
    failedJobs.push(...data);
    lastId = data[data.length - 1].id;
  }

  if (failedJobs.length === 0) {
    return json({ ok: true, requeued_count: 0 });
  }

  const assetIds = [...new Set(failedJobs.map((job) => job.asset_id))];
  const activeAssetIds = new Set<string>();
  for (let i = 0; i < assetIds.length; i += batchSize) {
    const { data, error } = await db.from("render_queue").select("asset_id")
      .in("asset_id", assetIds.slice(i, i + batchSize))
      .in("status", ["pending", "claimed"]);
    if (error) return err(error.message, 500);
    for (const job of data ?? []) activeAssetIds.add(job.asset_id);
  }

  // Keep one job per inactive asset. For active assets, discard all failed siblings.
  const keepByAsset = new Map<string, string>();
  const extra: string[] = [];
  for (const job of failedJobs) {
    if (activeAssetIds.has(job.asset_id) || keepByAsset.has(job.asset_id)) {
      extra.push(job.id);
    } else {
      keepByAsset.set(job.asset_id, job.id);
    }
  }

  // Restore scan eligibility before changing the queue so a failed write can
  // be retried and a subsequent render completion sees the retryable marker.
  for (let i = 0; i < assetIds.length; i += batchSize) {
    const { error } = await db.from("assets").update({ thumbnail_error: "render_failed" })
      .in("id", assetIds.slice(i, i + batchSize))
      .eq("thumbnail_error", "no_preview_or_render_failed");
    if (error) return err(error.message, 500);
  }

  for (let i = 0; i < extra.length; i += batchSize) {
    const { error } = await db.from("render_queue").delete()
      .in("id", extra.slice(i, i + batchSize)).eq("status", "failed");
    if (error) return err(error.message, 500);
  }

  const safeToRetry = [...keepByAsset.values()];
  if (safeToRetry.length === 0) {
    return json({ ok: true, requeued_count: 0, skipped_duplicates: activeAssetIds.size });
  }

  let requeuedCount = 0;
  for (let i = 0; i < safeToRetry.length; i += batchSize) {
    const { data, error } = await db.from("render_queue")
      .update({ status: "pending", claimed_by: null, claimed_at: null, error_message: null, attempts: 0 })
      .in("id", safeToRetry.slice(i, i + batchSize)).eq("status", "failed")
      .select("id");
    if (error) return err(error.message, 500);
    requeuedCount += data?.length ?? 0;
  }
  return json({ ok: true, requeued_count: requeuedCount });
}

// ── set-agent-command ───────────────────────────────────────────────
// Delivers a one-shot command to a specific Windows agent via metadata.
// Commands are delivered on the next heartbeat and auto-cleared.

type AgentCommand = "force_restart" | "force_apply_update" | "force_stop_jobs";
const VALID_COMMANDS: AgentCommand[] = ["force_restart", "force_apply_update", "force_stop_jobs"];

export async function handleSetAgentCommand(
  body: Record<string, unknown>,
  userId: string,
) {
  const agentId = requireString(body, "agent_id");
  const command = requireString(body, "command") as AgentCommand;

  if (!VALID_COMMANDS.includes(command)) {
    return err(`command must be one of: ${VALID_COMMANDS.join(", ")}`);
  }

  const db = serviceClient();
  const saved = await changeAgentRecord(db, "set-agent-command", agentId, {
    set: { [command]: true, command_requested_by: userId, command_requested_at: new Date().toISOString() },
  });
  if (saved instanceof Response) return saved;

  return json({ ok: true, command, queued_at: new Date().toISOString() });
}

// ── generate-repair-code ────────────────────────────────────────────
// Generates a one-time pairing code and stores it in admin_config as
// WINDOWS_REPAIR_CODE. The Windows agent will pick it up on the next
// heartbeat and use it to re-pair without reinstalling.

export async function handleGenerateRepairCode(
  body: Record<string, unknown>,
  userId: string,
) {
  const agentId = optionalString(body, "agent_id");
  const db = serviceClient();

  // Verify the agent exists if an ID was given
  if (agentId) {
    const agent = rowOrThrow(
      await db
        .from("agent_registrations")
        .select("id")
        .eq("id", agentId)
        .maybeSingle(),
      "the agent registration",
    );
    if (!agent) return err("Agent not found", 404);
  }

  // Generate a new pairing code and register it in agent_pairings
  const pairingCode = generatePairingCode();

  const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15-min TTL

  // Register pairing code
  const { error: pairErr } = await db.from("agent_pairings").insert({
    pairing_code: pairingCode,
    agent_type: "windows-render",
    agent_name: "windows-render-agent",
    status: "pending",
    created_by: userId,
    expires_at: expiresAt.toISOString(),
  });
  if (pairErr) return err(pairErr.message, 500);

  // Store as WINDOWS_REPAIR_CODE in admin_config — delivered via heartbeat
  const { error: cfgErr } = await db.from("admin_config").upsert({
    key: "WINDOWS_REPAIR_CODE",
    value: pairingCode,
    updated_at: new Date().toISOString(),
  }, { onConflict: "key" });
  if (cfgErr) return err(cfgErr.message, 500);

  return json({ ok: true, expires_at: expiresAt.toISOString() });
}

// ── requeue-all-no-preview ──────────────────────────────────────────

export async function handleRequeueAllNoPreview() {
  const db = serviceClient();

  // Paginate to fetch ALL assets with no thumbnail (bypass 1000-row default limit)
  const PAGE = 1000;
  const allAssetIds: string[] = [];
  let from = 0;
  while (true) {
    const { data: page, error: fetchErr } = await db
      .from("assets")
      .select("id")
      .is("thumbnail_url", null)
      .eq("is_deleted", false)
      .not("thumbnail_error", "is", null)
      .order("id")
      .range(from, from + PAGE - 1);

    if (fetchErr) return err(fetchErr.message, 500);
    if (!page || page.length === 0) break;
    for (const a of page) allAssetIds.push(a.id);
    if (page.length < PAGE) break;
    from += PAGE;
  }

  if (allAssetIds.length === 0) {
    return json({ ok: true, queued: 0, skipped: 0 });
  }

  const activeSet = new Set<string>();
  for (let i = 0; i < allAssetIds.length; i += ID_CHUNK) {
    const chunk = allAssetIds.slice(i, i + ID_CHUNK);
    const active = rowOrThrow(
      await db
        .from("render_queue")
        .select("asset_id")
        .in("asset_id", chunk)
        .in("status", ["pending", "claimed"]),
      "the queued render jobs",
    );
    (active ?? []).forEach((j) => activeSet.add(j.asset_id));
  }

  const toQueue = allAssetIds.filter((id) => !activeSet.has(id));
  if (toQueue.length === 0) {
    return json({ ok: true, queued: 0, skipped: allAssetIds.length });
  }

  // Clear old failed jobs for these assets first
  for (let i = 0; i < toQueue.length; i += ID_CHUNK) {
    const chunk = toQueue.slice(i, i + ID_CHUNK);
    okOrThrow(await db.from("render_queue").delete().in("asset_id", chunk).eq("status", "failed"), "the render queue");
  }

  let queued = 0;
  for (let i = 0; i < toQueue.length; i += ID_CHUNK) {
    const chunk = toQueue.slice(i, i + ID_CHUNK);
    const rows = chunk.map((id) => ({ asset_id: id, status: "pending" as const }));
    const { data: inserted } = okOrThrow(
      await db
        .from("render_queue")
        .upsert(rows, { onConflict: "id", ignoreDuplicates: true })
        .select("id"),
      "the render queue",
    );
    queued += inserted?.length ?? 0;
  }

  // Clear thumbnail_error so they show as "renderable" until re-attempted
  for (let i = 0; i < toQueue.length; i += ID_CHUNK) {
    const chunk = toQueue.slice(i, i + ID_CHUNK);
    okOrThrow(await db.from("assets").update({ thumbnail_error: null }).in("id", chunk), "the files");
  }

  return json({ ok: true, queued, skipped: activeSet.size });
}

// ── requeue-broken-thumbnails ───────────────────────────────────────────────
// Targets assets where thumbnail_url exists but is inaccessible (403/404 from
// storage), identified by thumbnail_error = 'Thumbnail not found in storage…'.
// Queues for re-render before clearing the broken thumbnail and its error.

export async function handleRequeueBrokenThumbnails() {
  const db = serviceClient();

  const BROKEN = "Thumbnail not found in storage%";
  const PAGE = 1000;
  const allAssetIds: string[] = [];
  let from = 0;
  while (true) {
    const { data: page, error: fetchErr } = await db
      .from("assets")
      .select("id, relative_path, filename, file_type")
      .like("thumbnail_error", BROKEN)
      .eq("is_deleted", false)
      .order("id")
      .range(from, from + PAGE - 1);

    if (fetchErr) return err(fetchErr.message, 500);
    if (!page || page.length === 0) break;
    for (const a of page) allAssetIds.push(a.id);
    if (page.length < PAGE) break;
    from += PAGE;
  }

  if (allAssetIds.length === 0) {
    return json({ ok: true, queued: 0, skipped: 0 });
  }

  // Skip assets already actively queued
  const activeSet = new Set<string>();
  for (let i = 0; i < allAssetIds.length; i += ID_CHUNK) {
    const chunk = allAssetIds.slice(i, i + ID_CHUNK);
    const active = rowOrThrow(
      await db
        .from("render_queue")
        .select("asset_id")
        .in("asset_id", chunk)
        .in("status", ["pending", "claimed"]),
      "the queued render jobs",
    );
    (active ?? []).forEach((j) => activeSet.add(j.asset_id));
  }

  const toQueue = allAssetIds.filter((id) => !activeSet.has(id));
  // Clear any old failed jobs first
  for (let i = 0; i < toQueue.length; i += ID_CHUNK) {
    const chunk = toQueue.slice(i, i + ID_CHUNK);
    okOrThrow(await db.from("render_queue").delete().in("asset_id", chunk).eq("status", "failed"), "the render queue");
  }

  let queued = 0;
  for (let i = 0; i < toQueue.length; i += ID_CHUNK) {
    const chunk = toQueue.slice(i, i + ID_CHUNK);
    const rows = chunk.map((id) => ({ asset_id: id, status: "pending" as const }));
    const { data: inserted } = okOrThrow(
      await db
        .from("render_queue")
        .upsert(rows, { onConflict: "id", ignoreDuplicates: true })
        .select("id"),
      "the render queue",
    );
    queued += inserted?.length ?? 0;
  }

  // Clearing the URL alone would auto-queue a render while the error remains.
  // Keep both fields intact until queueing succeeds so a retry can find the file.
  for (let i = 0; i < allAssetIds.length; i += ID_CHUNK) {
    const chunk = allAssetIds.slice(i, i + ID_CHUNK);
    okOrThrow(await db.from("assets").update({ thumbnail_url: null, thumbnail_error: null }).in("id", chunk).like("thumbnail_error", BROKEN), "the files");
  }

  return json({ ok: true, queued, skipped: activeSet.size });
}

// ── trigger-compat-audit ─────────────────────────────────────────────────────
// Sets COMPAT_AUDIT_REQUEST so the next bridge-agent heartbeat picks it up.
// The agent reads every AI source file with a thumbnail and clears any that
// contain the Illustrator /CompatibilityAlert form (no PDF compat saves).

export async function handleTriggerCompatAudit() {
  const db = serviceClient();
  const requestId = crypto.randomUUID();
  const now = new Date().toISOString();

  const { error } = await db.from("admin_config").upsert({
    key: "COMPAT_AUDIT_REQUEST",
    value: {
      request_id: requestId,
      status: "pending",
      requested_at: now,
    },
    updated_at: now,
  });

  if (error) return err(error.message, 500);

  return json({ ok: true, request_id: requestId });
}

// ── trigger-compat-audit-preview ──────────────────────────────────────────────
// Sets COMPAT_AUDIT_PREVIEW_REQUEST so the bridge agent scans the first batch
// and reports back which assets are flagged — without clearing anything.

export async function handleTriggerCompatAuditPreview() {
  const db = serviceClient();
  const requestId = crypto.randomUUID();
  const now = new Date().toISOString();

  const { error } = await db.from("admin_config").upsert({
    key: "COMPAT_AUDIT_PREVIEW_REQUEST",
    value: {
      request_id: requestId,
      status: "pending",
      requested_at: now,
    },
    updated_at: now,
  });

  if (error) return err(error.message, 500);
  return json({ ok: true, request_id: requestId });
}

// ── get-compat-audit-preview-result ───────────────────────────────────────────
// Returns the current COMPAT_AUDIT_PREVIEW_REQUEST value (status + flagged list).

export async function handleGetCompatAuditPreviewResult() {
  const db = serviceClient();
  const data = rowOrThrow(
    await db
      .from("admin_config")
      .select("value")
      .eq("key", "COMPAT_AUDIT_PREVIEW_REQUEST")
      .maybeSingle(),
    "the audit preview",
  );

  return json({ ok: true, preview: data?.value ?? null });
}

export async function handleRequestPathTest(userId: string) {
  const db = serviceClient();
  const requestId = crypto.randomUUID();

  const { error } = await db.from("admin_config").upsert({
    key: "PATH_TEST_REQUEST",
    value: {
      request_id: requestId,
      status: "pending",
      requested_at: new Date().toISOString(),
      requested_by: userId,
    },
    updated_at: new Date().toISOString(),
    updated_by: userId,
  });

  if (error) return err(error.message, 500);
  return json({ ok: true, request_id: requestId });
}

// ── doctor ──────────────────────────────────────────────────────────

export async function handleDoctor() {
  const db = serviceClient();
  const issues: Array<{
    severity: "critical" | "warn" | "info";
    code: string;
    title: string;
    details: string;
    recommended_fix: string;
    fix_action?: string;
    fix_payload?: Record<string, unknown>;
  }> = [];

  // The doctor still shows what it can read, and names what it could not.
  const unread: string[] = [];
  const checked = <R extends { error: unknown }>(result: R, what: string): R => {
    if (result.error) unread.push(what);
    return result;
  };

  // ── Gather counts ──
  const [total, pending, failed, jobs, renders] = await Promise.all([
    db.from("assets").select("id", { count: "exact", head: true }).eq("is_deleted", false),
    db.from("assets").select("id", { count: "exact", head: true }).eq("is_deleted", false).eq("status", "pending"),
    db.from("assets").select("id", { count: "exact", head: true }).eq("is_deleted", false).eq("status", "error"),
    db.from("processing_queue").select("id", { count: "exact", head: true }).eq("status", "pending"),
    db.from("render_queue").select("id", { count: "exact", head: true }).in("status", ["pending", "claimed"]),
  ]);

  const counts = {
    total_assets: checked(total, "total assets").count ?? 0,
    pending_assets: checked(pending, "pending assets").count ?? 0,
    error_assets: checked(failed, "error assets").count ?? 0,
    pending_jobs: checked(jobs, "pending AI jobs").count ?? 0,
    pending_renders: checked(renders, "pending renders").count ?? 0,
  };

  // ── Agents ──
  const { data: rawAgents, error: agentErr } = await db
    .from("agent_registrations")
    .select("id, agent_name, agent_type, last_heartbeat, metadata, created_at");

  if (agentErr) {
    issues.push({
      severity: "critical",
      code: "AGENT_QUERY_FAILED",
      title: "Cannot query agents",
      details: agentErr.message,
      recommended_fix: "Check database connectivity",
    });
  } else if (!rawAgents || rawAgents.length === 0) {
    issues.push({
      severity: "critical",
      code: "NO_AGENTS",
      title: "No agents registered",
      details: "No bridge or render agents are registered. Assets cannot be scanned or thumbnailed.",
      recommended_fix: "Register a bridge agent via Settings → Install Bundle",
      fix_action: "create-pairing-code",
      fix_payload: { agent_type: "bridge" },
    });
  } else {
    const now = Date.now();
    for (const agent of rawAgents) {
      if (!agent.last_heartbeat) continue;
      const lastBeat = new Date(agent.last_heartbeat).getTime();
      const minutesAgo = (now - lastBeat) / 60000;
      if (minutesAgo > 10) {
        issues.push({
          severity: minutesAgo > 60 ? "critical" : "warn",
          code: "AGENT_STALE",
          title: `Agent "${agent.agent_name}" is unresponsive`,
          details: `Last heartbeat was ${Math.round(minutesAgo)} minutes ago.`,
          recommended_fix: "Check that the agent container/service is running",
        });
      }
    }
  }

  // Map agents to the shape the UI expects
  const agents = (rawAgents ?? []).map((a: any) => {
    const meta = (a.metadata ?? {}) as Record<string, any>;
    const diag = meta.diagnostics ?? {};
    const now = Date.now();
    const lastBeat = a.last_heartbeat ? new Date(a.last_heartbeat).getTime() : 0;
    const minutesAgo = lastBeat ? (now - lastBeat) / 60000 : Infinity;
    let status = "unknown";
    if (minutesAgo < 5) status = "online";
    else if (minutesAgo < 30) status = "stale";
    else status = "offline";

    return {
      id: a.id,
      name: a.agent_name,
      type: a.agent_type,
      status,
      last_heartbeat: a.last_heartbeat,
      last_counters: meta.last_counters ?? null,
      last_error: meta.last_error ?? null,
      last_error_at: meta.last_error_at ?? null,
      scan_roots: diag.scan_roots ?? [],
      created_at: a.created_at,
    };
  });

  // ── Scan progress ──
  const { data: scanRow } = checked(
    await db
      .from("admin_config")
      .select("value")
      .eq("key", "SCAN_PROGRESS")
      .maybeSingle(),
    "scan progress",
  );
  const scanProgress = scanRow?.value
    ? (typeof scanRow.value === "object" && scanRow.value !== null && "value" in (scanRow.value as any) ? (scanRow.value as any).value : scanRow.value)
    : null;

  // ── Recent errors ──
  const { data: recentErrors } = checked(
    await db
      .from("processing_queue")
      .select("id, asset_id, job_type, error_message, completed_at")
      .eq("status", "failed")
      .order("completed_at", { ascending: false })
      .limit(20),
    "recent errors",
  );

  // ── Config (non-sensitive) ──
  const { data: configRows } = checked(await db.from("admin_config").select("key, value, updated_at"), "configuration");
  const config = redactAdminConfigValues(configRows);

  // ── Additional issue checks ──
  const { count: staleJobs } = checked(
    await db
      .from("render_queue")
      .select("id", { count: "exact", head: true })
      .eq("status", "claimed")
      .lt("claimed_at", new Date(Date.now() - 30 * 60000).toISOString()),
    "stale render jobs",
  );

  if (staleJobs && staleJobs > 0) {
    issues.push({
      severity: "warn",
      code: "STALE_RENDER_JOBS",
      title: `${staleJobs} stale render job${staleJobs > 1 ? "s" : ""}`,
      details: "Render jobs claimed more than 30 minutes ago may be stuck.",
      recommended_fix: "Reset stale jobs so they can be re-claimed",
      fix_action: "retry-failed-jobs",
    });
  }

  const { count: failedRenders } = checked(
    await db
      .from("render_queue")
      .select("id", { count: "exact", head: true })
      .eq("status", "failed"),
    "failed render jobs",
  );

  if (failedRenders && failedRenders > 0) {
    issues.push({
      severity: "warn",
      code: "FAILED_RENDERS",
      title: `${failedRenders} failed render job${failedRenders > 1 ? "s" : ""}`,
      details: "These assets could not be thumbnailed. Review errors or retry.",
      recommended_fix: "Retry failed renders or clear them",
      fix_action: "retry-failed-renders",
    });
  }

  const { count: pendingThumbs } = checked(
    await db
      .from("assets")
      .select("id", { count: "exact", head: true })
      .eq("is_deleted", false)
      .is("thumbnail_url", null)
      .is("thumbnail_error", null),
    "assets awaiting thumbnails",
  );

  if (pendingThumbs && pendingThumbs > 50) {
    issues.push({
      severity: "info",
      code: "PENDING_THUMBNAILS",
      title: `${pendingThumbs} assets awaiting thumbnails`,
      details: "These assets have not been thumbnailed yet.",
      recommended_fix: "Ensure an agent is running and processing render jobs",
    });
  }

  if (unread.length > 0) {
    issues.push({
      severity: "critical",
      code: "DATABASE_READ_FAILED",
      title: "Some checks could not be read",
      details: `The database did not answer for: ${unread.join(", ")}. They show as zero or empty here.`,
      recommended_fix: "Refresh in a minute. If it stays, check the database",
    });
  }

  if (issues.length === 0) {
    issues.push({
      severity: "info",
      code: "ALL_CLEAR",
      title: "All systems healthy",
      details: "No issues detected.",
      recommended_fix: "",
    });
  }

  return json({
    ok: true,
    issues,
    diagnostic: {
      timestamp: new Date().toISOString(),
      counts,
      agents,
      scan_progress: scanProgress,
      recent_errors: recentErrors ?? [],
      config,
    },
  });
}

// ── get-filter-options ──────────────────────────────────────────────

type FilterOptionCounts = {
  licensors: Array<{ id: string; name: string; asset_count: number }>;
  properties: Array<{ id: string; name: string; licensor_id: string; asset_count: number }>;
};

// The library page calls get-filter-options for every signed-in user (PR #820),
// so a short-TTL cache per scope collapses repeated calls to zero queries.
const FILTER_OPTIONS_CACHE_TTL_MS = 30_000;
const filterOptionsCache = new Map<string, { expiresAt: number; value: FilterOptionCounts }>();

/** Test/refresh hook: drop every cached filter-options scope. */
export function clearFilterOptionsCache(): void {
  filterOptionsCache.clear();
}

export async function handleGetFilterOptions(body: Record<string, unknown>) {
  const db = serviceClient();
  const licensorId = typeof body.licensor_id === "string" ? body.licensor_id : null;
  const cacheKey = licensorId ?? "";

  const cached = filterOptionsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return json({ ok: true, licensors: cached.value.licensors, properties: cached.value.properties });
  }

  // Fetch licensors with asset counts
  const { data: licensors, error: licErr } = await db
    .schema("core")
    .from("licensor")
    .select("id, name");

  if (licErr) return err(licErr.message, 500);

  // Fetch properties (optionally filtered by licensor)
  let propQuery = db.schema("core").from("property").select("id, name, licensor_id");
  if (licensorId) {
    propQuery = propQuery.eq("licensor_id", licensorId);
  }
  const { data: properties, error: propErr } = await propQuery;
  if (propErr) return err(propErr.message, 500);

  // One grouped count for every licensor and property (issue #804). The old
  // per-entity exact HEAD counts (~205 queries per uncached call) cost the
  // shared database ~2,600 s/day; public.get_dam_asset_taxonomy_counts returns
  // the same numbers (non-deleted assets per licensor_id / property_id) in one
  // read.
  const { data: counts, error: countErr } = await db.rpc("get_dam_asset_taxonomy_counts");
  if (countErr) return err(countErr.message, 500);
  const taxonomy = (counts ?? {}) as { licensors?: Record<string, number>; properties?: Record<string, number> };
  const licensorCounts = taxonomy.licensors ?? {};
  const propertyCounts = taxonomy.properties ?? {};
  const licensorResults = (licensors ?? []).map((lic) => ({
    id: lic.id,
    name: lic.name,
    asset_count: Number(licensorCounts[lic.id] ?? 0),
  }));
  const propertyResults = (properties ?? []).map((prop) => ({
    id: prop.id,
    name: prop.name,
    licensor_id: prop.licensor_id,
    asset_count: Number(propertyCounts[prop.id] ?? 0),
  }));

  const value: FilterOptionCounts = {
    licensors: licensorResults.filter((l) => l.asset_count > 0),
    properties: propertyResults.filter((p) => p.asset_count > 0),
  };
  const now = Date.now();
  for (const [key, entry] of filterOptionsCache) {
    if (entry.expiresAt <= now) filterOptionsCache.delete(key);
  }
  filterOptionsCache.set(cacheKey, { expiresAt: now + FILTER_OPTIONS_CACHE_TTL_MS, value });

  return json({ ok: true, licensors: value.licensors, properties: value.properties });
}
