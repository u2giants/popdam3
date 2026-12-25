import { createHash } from "node:crypto";
import { authenticateUser as sharedAuthenticateUser, requireAdmin } from "../_shared/admin-auth.ts";
import {
  countAssetsMatchingExclusion,
  getIngestionRules,
  INGESTION_RULES_KEY,
  IngestionRulesError,
  saveIngestionRules,
} from "../_shared/admin-handlers/ingestion-rules-handlers.ts";
import { corsServe, err, json } from "../_shared/http.ts";
import { changeAgentRecord, changeAllAgentRecords } from "../_shared/agent-metadata.ts";
import { findRunningConflict } from "../_shared/operation-constants.ts";
import { serviceClient } from "../_shared/service-client.ts";
import { countOrThrow, okOrThrow, rowOrThrow } from "../_shared/db-result.ts";
import { isAllowedThumbnailUrl, optionalString, requireString } from "../_shared/validators.ts";
import { fetchThumbnail, ThumbnailFetchError } from "../_shared/thumbnail-fetch.ts";
import { formatPostgrestError, withRetry } from "../_shared/admin-utils.ts";
import { directGeminiBatchAllowedForServerConsumer, isDirectGeminiBatchModelId, upsertConfigRowsAtomically } from "../_shared/direct-batch-model.ts";
import { CENTRAL_MODEL_CONFIG_KEYS, centralModelConfig } from "../_shared/central-model-config.ts";
import { isAdminConfigSecretKey, redactAdminConfigSecret } from "../_shared/admin-config-secret.ts";
import { CENTRAL_KEY_CONFIG_NAMES, CENTRAL_PROVIDER_KEY_NAMES, centralKeyError, loadCentralPopdamKeys } from "../_shared/shared-ai-config.ts";
import { requiredAuth } from "../_shared/admin-action-access.ts";
import { damAccessRefusal } from "../_shared/dam-gate.ts";
import { findAccountIdsByEmail, revokeInvitation } from "../_shared/invite-revocation.ts";

// ── Extracted handler modules ───────────────────────────────────────
import {
  handleCheckRenderJob,
  handleClearCompletedJobs,
  handleClearFailedRenders,
  handleClearFailedSGRenders,
  handleClearJunkRenderJobs,
  handleCreatePairingCode,
  handleDoctor,
  handleGenerateAgentKey,
  handleGenerateBootstrapToken,
  handleGenerateRepairCode,
  handleGetCompatAuditPreviewResult,
  handleGetFilterOptions,
  handleGetUpdateStatus,
  handleListAgents,
  handleListPairingCodes,
  handleListRenderJobs,
  handleRemoveAgentRegistration,
  handleRenderQueueStats,
  handleRequestPathTest,
  handleRequeueAllNoPreview,
  handleRequeueBrokenThumbnails,
  handleRequeueRenderJob,
  handleResetScanState,
  handleResumeScanning,
  handleRetryFailedJobs,
  handleRetryFailedRenders,
  handleRevokeAgent,
  handleSendTestRender,
  handleSetAgentCommand,
  handleStopScan,
  handleTriggerAgentUpdate,
  handleTriggerCompatAudit,
  handleTriggerCompatAuditPreview,
  handleTriggerScan,
} from "../_shared/admin-handlers/agent-handlers.ts";

import { handleCountUntaggedAssets } from "../_shared/admin-handlers/ai-tagging-handlers.ts";
import { rebuildCharacterStats } from "../_shared/character-stats.ts";

import {
  handleBulkPropagateGroupTags,
  handleCountGroupsForPropagation,
  handleRefreshGroupMetadata,
} from "../_shared/admin-handlers/tag-propagation-handlers.ts";
import { handleBackfillPdfFilesUsed, handleResolveSkuFilesUsed } from "../_shared/admin-handlers/pdf-files-handlers.ts";

import { handleApplyErpEnrichment } from "../_shared/admin-handlers/erp-handlers.ts";

import { handleBackfillSkuNames, handleReprocessAssetMetadata } from "../_shared/admin-handlers/metadata-handlers.ts";

import { handlePurgeExcludedSubfolderAssets, handlePurgeOldAssets } from "../_shared/admin-handlers/purge-handlers.ts";
import { handlePurgeOldAssetsPreview, handleRenderQueueTabCounts, handleStyleGroupHealthCounts } from "../_shared/admin-handlers/diagnostic-count-handlers.ts";
import { handleRestoreMissingAssets } from "../_shared/admin-handlers/restore-missing-handlers.ts";
import { handleRunQuery } from "../_shared/admin-handlers/run-query-handler.ts";

import {
  handleErpEnrichmentStats,
  handleErpItemsBrowse,
  handleErpItemsDismiss,
  handleErpReviewAction,
  handleErpReviewQueue,
} from "../_shared/admin-handlers/erp-browse-handlers.ts";

import { handleGenerateInstallBundle } from "../_shared/admin-handlers/install-bundle-handler.ts";
import { handleGetDirBrowseResult, handleRequestDirBrowse } from "../_shared/admin-handlers/dir-browse-handlers.ts";
import {
  handleGetSavedBy,
  handleGetSnapshotRestoreResult,
  handleGetSnapshotVersionsResult,
  handleRequestSnapshotRestore,
  handleRequestSnapshotVersions,
} from "../_shared/admin-handlers/snapshot-handlers.ts";

import {
  handleClearTiffScan,
  handleDeleteTiffOriginals,
  handleListTiffFiles,
  handleQueueTiffJobs,
  handleRefreshTiffDates,
  handleTriggerTiffScan,
} from "../_shared/admin-handlers/tiff-handlers.ts";

import {
  handleGetSiblingScanByFolder,
  handleGetSiblingScanResult,
  handleIngestSiblingImages,
  handleListSiblingImages,
} from "../_shared/admin-handlers/sibling-scan-handlers.ts";

import { handleDebugColdlionLookup, handleRepairInvalidPropertyNames } from "../_shared/admin-handlers/coldlion-handlers.ts";

import { handleDeleteAiPdfDuplicates, handleFindAiPdfDuplicates } from "../_shared/admin-handlers/ai-duplicate-handlers.ts";
import {
  handleGetAiSentinelStatus,
  handleGetBlankThumbCleanupStatus,
  handleRunAiSentinelCleanup,
  handleTriggerAiSentinelScan,
  handleTriggerBlankThumbCleanup,
} from "../_shared/admin-handlers/ai-sentinel-handlers.ts";

import {
  handleListHygieneFindings,
  handleStopHygieneScan,
  handleTriggerHygieneScan,
  handleUpdateHygieneFindings,
} from "../_shared/admin-handlers/hygiene-handlers.ts";
import { refuseStaleConfigSave } from "../_shared/admin-handlers/config-save-guard.ts";
import { handleGetSgNasConfig, handleSetSgNasConfig } from "../_shared/admin-handlers/sg-nas-handlers.ts";
import { handlePlanGridBulkEdit } from "../_shared/admin-handlers/grid-ai-handler.ts";
import { handleRankMasterDataMatchCandidates } from "../_shared/admin-handlers/master-data-jev-handler.ts";
import { handleAddScopedTag, handleRemoveScopedTag, handleReviewScopedTag } from "../_shared/admin-handlers/scoped-tag-review-handlers.ts";

// ── Auth: JWT validation + PopDAM access ────────────────────────────

// Thin adapters over the shared module in _shared/admin-auth.ts — that is the
// single place the admin rule lives. These keep this function's historical
// return type ({userId} | Response) and its exact error strings/statuses.

const ADMIN_AUTH_OPTS = {
  parseMode: "strict",
  allowServiceRole: true,
  allowVerifiedLegacyServiceRole: true,
  allowClaimsFallback: true, // admin-api only — see _shared/admin-auth.ts
  roleQueryAttempts: 3, // replaces the old withRetry() around the role query
} as const;

function authFailureResponse(
  reason: "missing_header" | "invalid_token" | "not_admin",
): Response {
  if (reason === "missing_header") {
    return err("Missing or invalid Authorization header", 401);
  }
  if (reason === "invalid_token") return err("Invalid or expired token", 401);
  return err("Forbidden: admin role required", 403);
}

async function authenticateDamUser(
  req: Request,
): Promise<{ userId: string } | Response> {
  const result = await sharedAuthenticateUser(req, ADMIN_AUTH_OPTS);
  if (!result.ok) return authFailureResponse(result.reason);
  // Trusted server-to-server callers have no user whose access could be checked.
  if (result.via !== "service_role") {
    const refusal = await damAccessRefusal(req);
    if (refusal) return refusal;
  }
  return { userId: result.userId };
}

// ── Auth: JWT validation + admin role check ─────────────────────────

async function authenticateAdmin(
  req: Request,
): Promise<{ userId: string } | Response> {
  const result = await requireAdmin(req, ADMIN_AUTH_OPTS);
  if (!result.ok) return authFailureResponse(result.reason);
  return { userId: result.userId };
}

async function handleFetchThumbnailByUrl(body: Record<string, unknown>): Promise<Response> {
  const url = optionalString(body, "url");
  if (!url) return err("Missing thumbnail URL", 400);
  if (!isAllowedThumbnailUrl(url)) return err("Thumbnail URL is not allowed", 400);

  let thumbnail: Awaited<ReturnType<typeof fetchThumbnail>>;
  try {
    thumbnail = await fetchThumbnail(url);
  } catch (e) {
    if (e instanceof ThumbnailFetchError) return err(e.message, e.status);
    throw e;
  }

  return new Response(thumbnail.bytes, {
    headers: {
      "Content-Type": thumbnail.contentType,
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// ── Route: get-config ───────────────────────────────────────────────

async function handleGetConfig(body: Record<string, unknown>) {
  const keys = body.keys;
  const db = serviceClient();

  const { data, error } = await withRetry(async () => {
    let query = db.from("admin_config").select("key, value, updated_at");
    if (Array.isArray(keys) && keys.length > 0) {
      query = query.in("key", keys as string[]);
    }
    const result = await query;
    if (result.error) throw new Error(result.error.message);
    return result;
  });

  if (error) return err((error as Error).message, 500);

  const config: Record<string, unknown> = {};
  for (const row of data || []) {
    // Answered from the central store below, or retired.
    if (CENTRAL_KEY_CONFIG_NAMES.includes(row.key) || CENTRAL_MODEL_CONFIG_KEYS.includes(row.key)) continue;
    const value = isAdminConfigSecretKey(row.key) ? redactAdminConfigSecret(row.value) : { value: row.value };
    config[row.key] = { ...value, updated_at: row.updated_at };
  }
  // The six AI provider keys live ONLY in the POP Admin Portal sealed store; answer
  // "configured?" from there so PopDAM's settings screens stay truthful.
  const wanted = Array.isArray(keys) && keys.length > 0
    ? CENTRAL_KEY_CONFIG_NAMES.filter((name) => (keys as string[]).includes(name))
    : [...CENTRAL_KEY_CONFIG_NAMES];
  const wantedModels = Array.isArray(keys) && keys.length > 0
    ? CENTRAL_MODEL_CONFIG_KEYS.filter((name) => (keys as string[]).includes(name))
    : [...CENTRAL_MODEL_CONFIG_KEYS];
  if (wanted.length > 0 || wantedModels.length > 0) {
    const central = await loadCentralPopdamKeys(db);
    const models: Record<string, unknown> = centralModelConfig(central.runtime);
    for (const name of wantedModels) config[name] = { value: models[name], source: "central" };
    for (const [provider, name] of Object.entries(CENTRAL_PROVIDER_KEY_NAMES)) {
      if (!wanted.includes(name)) continue;
      const status = central.status[provider as keyof typeof central.status];
      config[name] = {
        value: "",
        configured: status === "ok",
        source: "central",
        status,
        ...(status === "ok" ? {} : { error: centralKeyError(provider, status) }),
        updated_at: central.updatedAt[provider] ?? null,
      };
    }
  }
  return json({ ok: true, config });
}

// ── Route: set-config ───────────────────────────────────────────────

async function handleSetConfig(
  body: Record<string, unknown>,
  userId: string,
) {
  const rawEntries = body.entries;
  const legacyKey = typeof body.key === "string" ? body.key.trim() : "";

  const entries = rawEntries && typeof rawEntries === "object" && !Array.isArray(rawEntries)
    ? rawEntries as Record<string, unknown>
    : legacyKey
    ? { [legacyKey]: body.value }
    : null;

  if (!entries) {
    return err("entries must be an object of { key: value } pairs", 400);
  }
  if (Object.prototype.hasOwnProperty.call(entries, "BULK_OPERATIONS")) {
    return err("BULK_OPERATIONS must be changed through update-bulk-op", 400);
  }
  if (Object.prototype.hasOwnProperty.call(entries, INGESTION_RULES_KEY)) {
    return err("INGESTION_RULES must be changed through save-ingestion-rules", 400);
  }
  const centralNames = Object.keys(entries).filter((k) => CENTRAL_KEY_CONFIG_NAMES.includes(k));
  if (centralNames.length > 0) {
    return err(
      `${centralNames.join(", ")} ${centralNames.length === 1 ? "is" : "are"} managed only in the POP Admin Portal ` +
        "(AI Settings → PopDAM → API keys); PopDAM no longer stores provider keys.",
      400,
    );
  }
  const centralModels = Object.keys(entries).filter((k) => CENTRAL_MODEL_CONFIG_KEYS.includes(k));
  if (centralModels.length > 0) {
    return err(`${centralModels.join(", ")}: AI models are chosen only in the POP Admin Portal (AI Settings \u2192 PopDAM).`, 400);
  }

  const db = serviceClient();
  const refusal = await refuseStaleConfigSave(db, entries, body.expected_updated_at);
  if (refusal) return err(refusal.message, refusal.status);

  const now = new Date().toISOString();
  const upserts = Object.entries(entries).map(
    ([key, value]) => ({
      key,
      value,
      updated_at: now,
      updated_by: userId,
    }),
  );

  // One multi-row upsert is a single statement, so dependent keys (for
  // example a Direct Gemini selection and its Google key) land together or
  // not at all.
  const saved = await upsertConfigRowsAtomically(db, upserts);
  if (saved.error) return err(`Failed to set config: ${saved.error.message}`, 500);

  return json({ ok: true });
}

// ── Route: invite-user ──────────────────────────────────────────────

async function handleInviteUser(
  body: Record<string, unknown>,
  userId: string,
) {
  const email = requireString(body, "email").toLowerCase();
  const roleStr = optionalString(body, "role") ?? "user";

  if (!["admin", "user"].includes(roleStr)) {
    return err("role must be 'admin' or 'user'");
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return err("Invalid email format");
  }

  // Apps the invitee should be granted access to
  const appsRaw = body.apps;
  const validApps = ["popdam", "styleguides"] as const;
  let apps: string[] = ["popdam"];
  if (Array.isArray(appsRaw) && appsRaw.length > 0) {
    apps = appsRaw.map(String).filter((a) => validApps.includes(a as typeof validApps[number]));
    if (apps.length === 0) {
      return err("At least one valid app must be selected (popdam, styleguides)");
    }
  }

  const db = serviceClient();

  // An invitation only takes effect when an account is created, so one for a
  // person who already has an account would stay pending forever (#2033).
  let accountIds: string[];
  try {
    accountIds = await findAccountIdsByEmail(db, email);
  } catch (e) {
    return err(`Could not check for an existing account: ${(e as Error).message}`, 500);
  }
  if (accountIds.length > 0) {
    return err("This person already has an account. Change their access in the user list.", 409);
  }

  const existing = rowOrThrow(
    await db.from("invitations").select("id, accepted_at").eq("email", email).maybeSingle(),
    "the earlier invitations",
  );

  if (existing) {
    if (existing.accepted_at) {
      return err("This email has already accepted an invitation");
    }
    return err("An invitation for this email is already pending");
  }

  // Service-role callers carry the "system" sentinel, not a uuid (#565);
  // invited_by is nullable, so store NULL rather than failing the insert.
  const { data, error } = await db
    .from("invitations")
    .insert({ email, role: roleStr, invited_by: userId === "system" ? null : userId, apps })
    .select("id, email, role, apps, created_at")
    .single();

  if (error) return err(error.message, 500);

  // Send invite email via Brevo API
  const { sendBrevoEmail, buildInviteHtml } = await import("../_shared/brevo.ts");
  const appUrl = "https://dam.designflow.app";
  const signUpUrl = `${appUrl}/login?signup=true`;
  const htmlContent = buildInviteHtml(signUpUrl, roleStr);

  const emailResult = await sendBrevoEmail({
    to: email,
    subject: "You've been invited to PopDAM",
    htmlContent,
  });

  if (!emailResult.ok) {
    // Roll back the invitation row so the admin can retry
    const { error: undoError } = await db.from("invitations").delete().eq("id", data.id);
    const kept = undoError ? " The invitation is still listed as pending: revoke it before trying again." : "";
    return err(`Failed to send invitation email: ${emailResult.error}${kept}`, 500);
  }

  return json({ ok: true, invitation: data });
}

// ── Route: list-invites ─────────────────────────────────────────────

async function handleListInvites() {
  const db = serviceClient();
  const { data, error } = await db
    .from("invitations")
    .select("id, email, role, apps, created_at, accepted_at, invited_by")
    .order("created_at", { ascending: false });

  if (error) return err(error.message, 500);
  return json({ ok: true, invitations: data });
}

// ── Route: revoke-invite ────────────────────────────────────────────

async function handleRevokeInvite(body: Record<string, unknown>) {
  return await revokeInvitation(serviceClient(), requireString(body, "invitation_id"));
}

// ── Route: list-users ───────────────────────────────────────────────

async function handleListUsers() {
  const db = serviceClient();
  const { data, error } = await db
    .from("profiles")
    .select("user_id, email, full_name, created_at, user_roles(role), app_access(app)")
    .order("created_at", { ascending: false });

  if (error) return err(error.message, 500);

  return json({
    ok: true,
    users: (data ?? []).map((u) => ({
      id: u.user_id,
      email: u.email,
      full_name: u.full_name,
      created_at: u.created_at,
      isAdmin: Array.isArray(u.user_roles) &&
        (u.user_roles as { role: string }[]).some((r) => r.role === "admin"),
      apps: Array.isArray(u.app_access) ? (u.app_access as { app: string }[]).map((a) => a.app) : [],
    })),
  });
}

// ── Route: set-user-apps ────────────────────────────────────────────

async function handleSetUserApps(body: Record<string, unknown>, _userId: string) {
  const targetUserId = requireString(body, "user_id");
  const appsRaw = body.apps;
  if (!Array.isArray(appsRaw)) {
    return err("apps must be an array");
  }
  const validApps = ["popdam", "styleguides"] as const;
  const apps = appsRaw
    .map(String)
    .filter((a) => validApps.includes(a as typeof validApps[number]));

  const db = serviceClient();

  // Replace the user's app_access rows with exactly the requested set
  // Grant first, then revoke, so a failed write can never leave the user with no access.
  const { data: current, error: readErr } = await db
    .from("app_access")
    .select("app")
    .eq("user_id", targetUserId);
  if (readErr) return err(readErr.message, 500);
  const held = new Set((current ?? []).map((row: { app: string }) => row.app));

  const missing = apps.filter((app) => !held.has(app));
  if (missing.length > 0) {
    const rows = missing.map((app) => ({ user_id: targetUserId, app, granted_by: _userId === "system" ? null : _userId }));
    const { error: insErr } = await db.from("app_access").insert(rows);
    if (insErr) return err(insErr.message, 500);
  }

  const extra = [...held].filter((app) => !apps.includes(app as typeof validApps[number]));
  if (extra.length > 0) {
    const { error: delErr } = await db
      .from("app_access")
      .delete()
      .eq("user_id", targetUserId)
      .in("app", extra);
    if (delErr) return err(delErr.message, 500);
  }

  return json({ ok: true, apps });
}

// ── Stored settings (admin_config) ──────────────────────────────────

async function readConfig(db: ReturnType<typeof serviceClient>, key: string): Promise<Record<string, unknown> | null> {
  const row = rowOrThrow(await db.from("admin_config").select("value").eq("key", key).maybeSingle(), key);
  return (row?.value as Record<string, unknown> | null | undefined) ?? null;
}

async function saveConfig(db: ReturnType<typeof serviceClient>, key: string, value: Record<string, unknown>): Promise<void> {
  okOrThrow(await db.from("admin_config").upsert({ key, value, updated_at: new Date().toISOString() }), key);
}

// ── Route: update-bulk-op (atomic single-op update via RPC) ─────────

async function handleUpdateBulkOp(body: Record<string, unknown>) {
  const opKey = body.op_key;
  const opState = body.op_state;
  if (typeof opKey !== "string" || !opKey) return err("op_key is required");
  if (!opState || typeof opState !== "object") return err("op_state is required");

  const onlyIfStatus = typeof body.only_if_status === "string" ? body.only_if_status : null;
  const expectedRevision = typeof body.expected_revision === "number" ? body.expected_revision : null;
  const db = serviceClient();

  // Guard: a job may not start beside one it conflicts with. It may be queued: the worker
  // starts a queued job only after the conflicting one has ended.
  const newStatus = (opState as Record<string, unknown>).status;
  if (newStatus === "running" || newStatus === "queued") {
    const allOps = (await readConfig(db, "BULK_OPERATIONS") as Record<string, { status: string }> | null) ?? {};
    const conflictingOp = findRunningConflict(opKey, allOps);
    if (conflictingOp && newStatus === "running") {
      return err(
        `Cannot start '${opKey}': '${conflictingOp}' is currently running and writes to the same tables. Stop it first or wait for it to complete.`,
        409,
      );
    }
  }

  const { data, error } = await db.rpc("update_bulk_operation", {
    p_op_key: opKey,
    p_op_state: opState,
    p_only_if_status: onlyIfStatus,
    p_expected_revision: expectedRevision,
  });

  if (error) return err(`update_bulk_operation failed: ${error.message}`, 500);
  if (
    data && typeof data === "object" && !Array.isArray(data) &&
    "ok" in data && (data as Record<string, unknown>).ok === false
  ) {
    const reason = String((data as Record<string, unknown>).reason ?? "protected operation changed");
    return err(`Operation update refused: ${reason}`, 409);
  }
  return json({ ok: true, operations: data });
}

// ── Route: rebuild-character-stats ──────────────────────────────────

async function handleRebuildCharacterStats(body: Record<string, unknown>) {
  const threshold = typeof body.threshold === "number" ? body.threshold : 3;
  let stats: { total: number; priorityCount: number };
  try {
    stats = await rebuildCharacterStats(serviceClient(), threshold);
  } catch (error) {
    return err(error instanceof Error ? error.message : String(error), 500);
  }
  const { total, priorityCount } = stats;

  return json({
    ok: true,
    total_characters_with_assets: total,
    priority_characters: priorityCount,
    threshold,
    message: `${priorityCount} priority characters (appearing in ${threshold}+ assets) out of ${total} characters with any asset links`,
  });
}

// ── Route: get-latest-agent-build ───────────────────────────────────

async function handleGetLatestAgentBuild(body: Record<string, unknown>) {
  const agentType = optionalString(body, "agent_type") ?? "windows-render";
  const db = serviceClient();

  const configKey = agentType === "bridge" ? "BRIDGE_LATEST_BUILD" : "WINDOWS_LATEST_BUILD";

  const val = await readConfig(db, configKey);

  if (!val) {
    const repoBase = "https://github.com/u2giants/popdam3/releases";
    return json({
      ok: true,
      latest_version: "0.0.0",
      sha: null,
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
    // The git sha of the published build — the immutable identity the UI compares
    // the agent's running build_sha against to detect drift (version strings lie).
    sha: val.sha || null,
    download_url: val.download_url || "",
    checksum_sha256: val.checksum_sha256 || "",
    release_notes: val.release_notes || "",
    published_at: val.published_at || null,
  });
}

// ── Route: trigger-windows-update ───────────────────────────────────

async function handleTriggerWindowsUpdate(
  body: Record<string, unknown>,
  userId: string,
) {
  const agentId = optionalString(body, "agent_id");
  const db = serviceClient();
  const change = { set: { trigger_update: true, update_requested_by: userId, update_requested_at: new Date().toISOString() } };

  const failed = agentId
    ? await changeAgentRecord(db, "trigger-windows-update", agentId, change)
    : await changeAllAgentRecords(db, "trigger-windows-update", change, "windows-render");
  if (failed instanceof Response) return failed;

  return json({ ok: true });
}

// ── Route: trigger-style-guide-crawl ────────────────────────────────

async function handleTriggerStyleGuideCrawl(userId: string) {
  const db = serviceClient();
  const requestId = crypto.randomUUID();
  okOrThrow(
    await db.from("admin_config").upsert({
      key: "STYLE_GUIDE_CRAWL_REQUEST",
      value: { request_id: requestId, status: "pending", requested_at: new Date().toISOString(), requested_by: userId },
      updated_at: new Date().toISOString(),
      updated_by: userId,
    }),
    "STYLE_GUIDE_CRAWL_REQUEST",
  );
  return json({ ok: true, request_id: requestId });
}

// ── Route: get-style-guide-crawl-status ─────────────────────────────

async function handleGetStyleGuideCrawlStatus() {
  const db = serviceClient();

  const request = await readConfig(db, "STYLE_GUIDE_CRAWL_REQUEST");

  const recentRuns = rowOrThrow(
    await db.from("style_guide_crawl_runs").select("*").order("created_at", { ascending: false }).limit(5),
    "the crawls",
  ) ?? [];

  const totalActive = countOrThrow(
    await db.from("style_guide_files").select("*", { count: "exact", head: true }).eq("is_active", true),
    "the number of style guide files",
  );

  return json({ ok: true, request, last_run: recentRuns[0] ?? null, recent_runs: recentRuns, total_active_files: totalActive });
}

// ── Route: browse-style-guide-files ─────────────────────────────────

async function handleBrowseStyleGuideFiles(body: Record<string, unknown>) {
  const db = serviceClient();
  const page = Math.max(1, Number(body.page) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(body.page_size) || 50));
  const search = (body.search as string || "").trim();
  const styleGuideFolder = (body.style_guide_folder as string || "").trim();
  const extension = (body.extension as string || "").trim();

  let query = db.from("style_guide_files")
    .select(
      "id,root_label,relative_path,directory_path,filename,basename_no_ext,file_extension,property_folder,style_guide_folder,size_bytes,modified_at,is_active",
      { count: "exact" },
    )
    .eq("is_active", true)
    .order("style_guide_folder", { ascending: true })
    .order("filename", { ascending: true })
    .range((page - 1) * pageSize, page * pageSize - 1);

  if (search) {
    query = query.ilike("filename", `%${search}%`);
  }
  if (styleGuideFolder) {
    query = query.eq("style_guide_folder", styleGuideFolder);
  }
  if (extension) {
    query = query.eq("file_extension", extension.toLowerCase());
  }

  const { data: files, count, error: qErr } = await query;
  if (qErr) throw qErr;

  // Get distinct style guide folders for filter dropdown
  const folders = rowOrThrow(
    await db.from("style_guide_files")
      .select("style_guide_folder")
      .eq("is_active", true)
      .order("style_guide_folder")
      .limit(500),
    "the style guide folders",
  );

  const uniqueFolders = [...new Set((folders || []).map((f: { style_guide_folder: string | null }) => f.style_guide_folder).filter(Boolean))];

  // Get distinct extensions
  const exts = rowOrThrow(
    await db.from("style_guide_files")
      .select("file_extension")
      .eq("is_active", true)
      .not("file_extension", "is", null)
      .order("file_extension")
      .limit(100),
    "the file types",
  );

  const uniqueExts = [...new Set((exts || []).map((e: { file_extension: string }) => e.file_extension))];

  return json({
    ok: true,
    files: files || [],
    total: count ?? 0,
    page,
    page_size: pageSize,
    folders: uniqueFolders,
    extensions: uniqueExts,
  });
}

// ── Route: get-openrouter-vision-models (reads central POP Admin catalog cache) ─

async function handleGetOpenrouterVisionModels() {
  const db = serviceClient();
  const { data: rows, error } = await db
    .schema("core")
    .from("ai_provider_catalog_cache")
    .select("provider_id, models_json, warning, last_error");
  if (error) {
    return json({
      ok: true,
      models: [],
      catalog_warning: `AI catalog cache unavailable: ${error.message}`,
      provider_errors: {},
    });
  }
  const models: Array<Record<string, unknown>> = [];
  const providerErrors: Record<string, string> = {};
  let catalogWarning: string | null = null;
  for (const row of (rows ?? []) as Array<{ provider_id: string; models_json?: unknown[]; warning?: string | null; last_error?: string | null }>) {
    if (Array.isArray(row.models_json)) {
      for (const item of row.models_json) {
        if (item && typeof item === "object") models.push(item as Record<string, unknown>);
      }
    }
    const issue = row.last_error || row.warning;
    if (issue) {
      providerErrors[row.provider_id] = issue;
      if (row.provider_id === "openrouter" && !catalogWarning) catalogWarning = issue;
    }
  }
  return json({
    ok: true,
    models,
    catalog_warning: catalogWarning,
    provider_errors: providerErrors,
  });
}

// ── Routes: AI tag bake-off ────────────────────────────────────────

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim().length > 0) : [];
}

type BakeoffSampleAsset = {
  id: string;
  filename: string | null;
  relative_path: string | null;
  quick_hash?: string | null;
  sku?: string | null;
};

function bakeoffSampleKeys(asset: BakeoffSampleAsset) {
  const keys: string[] = [];
  const filename = (asset.filename ?? "").trim().toLowerCase();
  if (asset.quick_hash) keys.push(`hash:${asset.quick_hash}`);
  if (filename) {
    if (asset.sku) keys.push(`sku-file:${asset.sku.trim().toLowerCase()}:${filename}`);
    keys.push(`filename:${filename}`);
  }
  return keys;
}

function isTechpackPath(asset: BakeoffSampleAsset) {
  return /(^|\/)techpack(\/|$)/i.test(asset.relative_path ?? "");
}

function dedupeBakeoffAssets(assets: BakeoffSampleAsset[], limit: number) {
  const selected: BakeoffSampleAsset[] = [];
  const usedKeys = new Map<string, number>();

  for (const asset of assets) {
    const keys = bakeoffSampleKeys(asset);
    const existingIndex = keys.map((key) => usedKeys.get(key)).find((idx): idx is number => idx !== undefined);
    if (existingIndex === undefined) {
      selected.push(asset);
      const idx = selected.length - 1;
      for (const key of keys) usedKeys.set(key, idx);
    } else if (isTechpackPath(selected[existingIndex]) && !isTechpackPath(asset)) {
      selected[existingIndex] = asset;
    }
    if (selected.length >= limit) break;
  }

  return selected.slice(0, limit);
}

async function fetchBakeoffAssetsByIds(db: ReturnType<typeof serviceClient>, assetIds: string[]) {
  if (assetIds.length === 0) return [];
  const { data, error } = await db
    .from("assets")
    .select("id, filename, relative_path, quick_hash, sku")
    .in("id", assetIds);
  if (error) throw new Error(`Failed to load explicit assets: ${error.message}`);
  const byId = new Map(((data ?? []) as BakeoffSampleAsset[]).map((asset) => [asset.id, asset]));
  return assetIds.map((id) => byId.get(id)).filter((asset): asset is BakeoffSampleAsset => !!asset);
}

function randomInt(maxExclusive: number) {
  return Math.floor(Math.random() * Math.max(1, maxExclusive));
}

async function selectRandomBakeoffAssets(db: ReturnType<typeof serviceClient>, sampleSize: number) {
  const baseQuery = () =>
    db
      .from("assets")
      .select("id, filename, relative_path, quick_hash, sku")
      .eq("is_deleted", false)
      .not("thumbnail_url", "is", null)
      .not("primary_sort_tier", "in", "(5,9)");

  const pageSize = Math.min(1000, Math.max(100, sampleSize * 25));
  const seenIds = new Set<string>();
  const pool: BakeoffSampleAsset[] = [];
  const maxAttempts = 20;

  for (let attempt = 0; attempt < maxAttempts && dedupeBakeoffAssets(pool, sampleSize).length < sampleSize; attempt++) {
    const pivot = crypto.randomUUID();
    const { data, error } = await baseQuery()
      .order("id", { ascending: true })
      .gte("id", pivot)
      .limit(pageSize);
    if (error) throw new Error(`Failed to select random sample assets: ${error.message}`);
    for (const asset of (data ?? []) as BakeoffSampleAsset[]) {
      if (!seenIds.has(asset.id)) {
        seenIds.add(asset.id);
        pool.push(asset);
      }
    }
  }

  if (dedupeBakeoffAssets(pool, sampleSize).length < sampleSize) {
    const { data, error } = await baseQuery()
      .order("id", { ascending: true })
      .limit(pageSize);
    if (error) throw new Error(`Failed to fill random sample assets: ${error.message}`);
    for (const asset of (data ?? []) as BakeoffSampleAsset[]) {
      if (!seenIds.has(asset.id)) {
        seenIds.add(asset.id);
        pool.push(asset);
      }
    }
  }

  for (let i = pool.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  return dedupeBakeoffAssets(pool, sampleSize);
}

async function handleCreateAiTagBakeoffRun(body: Record<string, unknown>, userId: string) {
  const db = serviceClient();
  const modelIds = stringArray(body.model_ids).slice(0, 5);
  if (modelIds.length !== 5) return err("model_ids must contain exactly 5 models", 400);
  if (modelIds.some((modelId) => !directGeminiBatchAllowedForServerConsumer(modelId, "bakeoff"))) {
    return err("Batch-only models are only supported for production Image Tagging, not bake-offs", 400);
  }

  const requestedSampleSize = typeof body.sample_size === "number" ? Math.floor(body.sample_size) : 30;
  const sampleSize = Math.min(500, Math.max(1, requestedSampleSize));
  const explicitAssetIds = stringArray(body.asset_ids).slice(0, sampleSize);
  let sampleAssets: BakeoffSampleAsset[] = [];

  try {
    sampleAssets = explicitAssetIds.length > 0
      ? dedupeBakeoffAssets(await fetchBakeoffAssetsByIds(db, explicitAssetIds), sampleSize)
      : await selectRandomBakeoffAssets(db, sampleSize);
  } catch (e) {
    return err(e instanceof Error ? e.message : String(e), 500);
  }

  const assetIds = sampleAssets.map((asset) => asset.id);
  if (assetIds.length === 0) return err("No eligible assets with thumbnails found", 400);

  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 120) : `Vision bake-off ${new Date().toISOString().slice(0, 10)}`;

  const { data: run, error: runErr } = await db
    .from("ai_tag_bakeoff_runs")
    .insert({
      name,
      status: "draft",
      model_a: modelIds[0],
      model_b: modelIds[1],
      model_c: modelIds[2],
      model_d: modelIds[3],
      model_e: modelIds[4],
      sample_size: assetIds.length,
      asset_ids: assetIds,
      created_by: userId === "system" ? null : userId,
    })
    .select("*")
    .single();

  if (runErr) return err(`Failed to create bake-off run: ${runErr.message}`, 500);
  return json({ ok: true, run });
}

async function handleListAiTagBakeoffRuns() {
  const db = serviceClient();
  const { data, error: qErr } = await db
    .from("ai_tag_bakeoff_runs")
    .select("id, name, status, model_a, model_b, model_c, model_d, model_e, sample_size, created_at, updated_at, completed_at")
    .order("created_at", { ascending: false })
    .limit(30);
  if (qErr) return err(`Failed to list bake-off runs: ${qErr.message}`, 500);
  return json({ ok: true, runs: data ?? [] });
}

async function handleGetAiTagBakeoffRun(body: Record<string, unknown>) {
  const runId = typeof body.run_id === "string" ? body.run_id : null;
  if (!runId) return err("run_id is required", 400);
  const db = serviceClient();

  const run = rowOrThrow(
    await db.from("ai_tag_bakeoff_runs").select("*").eq("id", runId).maybeSingle(),
    "the bake-off run",
  );
  if (!run) return err("Bake-off run not found", 404);

  const staleCutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { error: staleErr } = await db
    .from("ai_tag_bakeoff_results")
    .update({
      status: "failed",
      error_message: "Stale running result: no final result was written within 10 minutes",
      updated_at: new Date().toISOString(),
    })
    .eq("run_id", runId)
    .eq("status", "running")
    .lt("updated_at", staleCutoff);
  // The run can still be shown; the next view tries again.
  if (staleErr) console.error("stale bake-off results not closed:", staleErr.code);

  const assetIds = ((run as { asset_ids?: string[] }).asset_ids ?? []) as string[];
  const [{ data: assets, error: assetsErr }, { data: results, error: resultsErr }, { data: reviews, error: reviewsErr }] = await Promise.all([
    assetIds.length > 0
      ? db.from("assets").select("id, filename, relative_path, thumbnail_url, ai_model, ai_tagged_at").in("id", assetIds)
      : Promise.resolve({ data: [], error: null }),
    db.from("ai_tag_bakeoff_results").select("*").eq("run_id", runId),
    db.from("ai_tag_bakeoff_reviews").select("*").eq("run_id", runId),
  ]);
  if (assetsErr) return err(`Failed to load bake-off assets: ${assetsErr.message}`, 500);
  if (resultsErr) return err(`Failed to load bake-off results: ${resultsErr.message}`, 500);
  if (reviewsErr) return err(`Failed to load bake-off reviews: ${reviewsErr.message}`, 500);

  const assetMap = new Map((assets ?? []).map((a: Record<string, unknown>) => [a.id as string, a]));
  const orderedAssets = assetIds.map((id) => assetMap.get(id)).filter(Boolean);

  return json({ ok: true, run, assets: orderedAssets, results: results ?? [], reviews: reviews ?? [] });
}

async function handleScoreAiTagBakeoffField(body: Record<string, unknown>, userId: string) {
  const runId = typeof body.run_id === "string" ? body.run_id : null;
  const assetId = typeof body.asset_id === "string" ? body.asset_id : null;
  const field = typeof body.field === "string" ? body.field : null;
  const winnerSlot = typeof body.winner_slot === "string" && body.winner_slot ? body.winner_slot : null;
  const notes = typeof body.notes === "string" ? body.notes : null;
  const scores = body.scores && typeof body.scores === "object" ? body.scores : {};
  const winnerSlots = Array.isArray(body.winner_slots)
    ? [...new Set(body.winner_slots.filter((slot): slot is string => typeof slot === "string" && ["a", "b", "c", "d", "e"].includes(slot)))]
    : winnerSlot
    ? [winnerSlot]
    : [];
  if (!runId || !assetId || !field) return err("run_id, asset_id, and field are required", 400);
  if (!["tags", "description", "characters", "property", "overall"].includes(field)) return err("Invalid field", 400);
  if (winnerSlot && !["a", "b", "c", "d", "e"].includes(winnerSlot)) return err("Invalid winner_slot", 400);

  const db = serviceClient();
  const { data, error: upsertErr } = await db
    .from("ai_tag_bakeoff_reviews")
    .upsert({
      run_id: runId,
      asset_id: assetId,
      field,
      winner_slot: winnerSlots[0] ?? null,
      scores: { ...(scores as Record<string, unknown>), winner_slots: winnerSlots },
      notes,
      reviewed_by: userId === "system" ? null : userId,
      reviewed_at: new Date().toISOString(),
    }, { onConflict: "run_id,asset_id,field" })
    .select("*")
    .single();
  if (upsertErr) return err(`Failed to save review: ${upsertErr.message}`, 500);
  return json({ ok: true, review: data });
}

// ── Routes: pdf-backfill ─────────────────────────────────────────────────────

async function handleTriggerPdfBackfill() {
  const db = serviceClient();

  // Accurate remaining count over licensing-sheet / tech-pack PDFs (matches claim_pdf_backfill_batch).
  // count_pdf_backfill_remaining() is the same NOT-EXISTS predicate the agent claims against,
  // so the progress bar total stays consistent with the work actually done.
  // An unreadable count must not read as zero, which would record the run as completed.
  const left = rowOrThrow(await db.rpc("count_pdf_backfill_remaining"), "the number of PDFs left");
  if (left == null) return err("The number of PDFs left could not be counted.", 500);
  const remaining = left as number;
  const nowIso = new Date().toISOString();
  const initialStatus = remaining > 0 ? "running" : "completed";

  await saveConfig(db, "PDF_BACKFILL", {
    status: initialStatus,
    started_at: nowIso,
    completed_at: remaining > 0 ? null : nowIso,
    total: remaining,
    processed: 0,
    remaining,
    last_batch_at: null,
    claimed_by_agent_id: null,
    claimed_by_agent_name: null,
    // Outcome tallies accumulated by complete-pdf-backfill-batch (reset on each run).
    stats: {},
    files_used_added: 0,
  });

  return json({ ok: true, total: remaining });
}

async function handlePausePdfBackfill() {
  const db = serviceClient();
  const backfill = await readConfig(db, "PDF_BACKFILL");
  await saveConfig(db, "PDF_BACKFILL", { ...backfill, status: "paused" });
  return json({ ok: true });
}

async function handleResumePdfBackfill() {
  const db = serviceClient();
  const backfill = await readConfig(db, "PDF_BACKFILL");
  await saveConfig(db, "PDF_BACKFILL", { ...backfill, status: "running", resumed_at: new Date().toISOString() });
  return json({ ok: true });
}

async function handleGetPdfBackfillStatus() {
  const db = serviceClient();
  const mode = (await readConfig(db, "PDF_BACKFILL"))?.mode;
  const countRpc = mode === "indra_rescan" ? "count_pdf_rescan_remaining" : "count_pdf_backfill_remaining";
  const [rowResult, agentsResult, remainingResult] = await Promise.all([
    db.from("admin_config")
      .select("value, updated_at").eq("key", "PDF_BACKFILL").maybeSingle(),
    // Health of the agent that runs the backfill (windows-render after the offload).
    db.from("agent_registrations")
      .select("agent_name, agent_type, last_heartbeat")
      .eq("agent_type", "windows-render")
      .order("last_heartbeat", { ascending: false }),
    db.rpc(countRpc),
  ]);
  const row = rowOrThrow(rowResult, "PDF_BACKFILL");
  const agents = rowOrThrow(agentsResult, "the Windows agents");
  // The screen leaves out a number that is not known.
  if (remainingResult.error) console.error(`${countRpc} failed:`, remainingResult.error.code);

  const OFFLINE_THRESHOLD_MS = 5 * 60 * 1000; // 5 min
  const now = Date.now();
  const top = (agents ?? [])[0];
  const lastHb = top?.last_heartbeat ? new Date(top.last_heartbeat).getTime() : 0;
  const agent = top
    ? {
      agent_name: top.agent_name,
      agent_type: top.agent_type,
      last_heartbeat: top.last_heartbeat,
      seconds_ago: lastHb > 0 ? Math.round((now - lastHb) / 1000) : null,
      online: lastHb > 0 && (now - lastHb) < OFFLINE_THRESHOLD_MS,
    }
    : null;

  let backfill = (row?.value as Record<string, unknown> | null) ?? null;
  const remaining = remainingResult.error ? null : (remainingResult.data as number) ?? null;

  // If an agent drained the queue but exited before the final status write (or the original
  // total was stale), normalize it here so the UI shows a terminal result instead of a
  // forever-running/no-details state.
  if (backfill?.status === "running" && remaining === 0) {
    const nowIso = new Date().toISOString();
    backfill = {
      ...backfill,
      status: "completed",
      completed_at: backfill.completed_at ?? nowIso,
      remaining: 0,
      live_current_file: null,
      live_current_step: "completed",
    };
    await saveConfig(db, "PDF_BACKFILL", backfill);
  } else if (backfill && remaining != null && backfill.remaining !== remaining) {
    backfill = { ...backfill, remaining };
  }

  return json({ backfill, agent, remaining_count: remaining, updated_at: row?.updated_at ?? null });
}

async function getPopSgPdfCoverage(db: ReturnType<typeof serviceClient>) {
  const statuses = { pending: 0, claimed: 0, extracted: 0, failed: 0, skipped: 0 };
  let active_pdfs = 0;
  let skipped_too_large = 0;
  const pageSize = 1000;
  while (true) {
    const result = await db.from("style_guide_files")
      .select("relative_path, size_bytes::text, modified_at::text, style_guide_pdf_text(content_identity, status, terminal_reason)")
      .eq("is_active", true).in("file_extension", ["pdf", ".pdf"])
      .order("id").range(active_pdfs, active_pdfs + pageSize - 1);
    const files = rowOrThrow(result, "style guide PDFs") ?? [];
    active_pdfs += files.length;
    for (const file of files) {
      const relation = file.style_guide_pdf_text;
      const text = Array.isArray(relation) ? relation[0] : relation;
      if (!text) continue;
      // Match claim_style_guide_pdf_text, including PostgreSQL's timestamp spelling.
      const identity = createHash("md5")
        .update([file.relative_path, file.size_bytes, file.modified_at].join("|")).digest("hex");
      if (text.content_identity !== identity) continue; // Replacement is waiting.
      statuses[text.status as keyof typeof statuses]++;
      if (text.status === "skipped" && text.terminal_reason?.startsWith("File exceeds")) skipped_too_large++;
    }
    if (files.length < pageSize) break;
  }
  return { active_pdfs, skipped_too_large, statuses };
}

async function handleTriggerPopSgPdfBackfill() {
  const db = serviceClient();
  const dam = await readConfig(db, "PDF_BACKFILL");
  if (dam?.status === "running") return err("Finish or pause the PopDAM PDF backfill first", 409);

  const coverage = await getPopSgPdfCoverage(db);
  const now = new Date().toISOString();
  await saveConfig(db, "POPSG_PDF_BACKFILL", {
    status: "running",
    started_at: now,
    completed_at: null,
    processed: 0,
    refused: 0,
    total: coverage.active_pdfs,
    initial_statuses: coverage.statuses,
  });
  return json({ ok: true, coverage });
}

async function handlePausePopSgPdfBackfill() {
  const db = serviceClient();
  const backfill = await readConfig(db, "POPSG_PDF_BACKFILL");
  await saveConfig(db, "POPSG_PDF_BACKFILL", { ...backfill, status: "paused" });
  return json({ ok: true });
}

async function handleGetPopSgPdfBackfillStatus() {
  const db = serviceClient();
  const [result, coverage] = await Promise.all([
    db.from("admin_config").select("value,updated_at").eq("key", "POPSG_PDF_BACKFILL").maybeSingle(),
    getPopSgPdfCoverage(db),
  ]);
  const row = rowOrThrow(result, "POPSG_PDF_BACKFILL");
  return json({ ok: true, backfill: row?.value ?? null, coverage, updated_at: row?.updated_at ?? null });
}

// ── Route: trigger-pdf-text-sample ──────────────────────────────────

async function handleTriggerPdfTextSample(body: Record<string, unknown>) {
  const db = serviceClient();

  // If explicit asset_ids are provided, use those directly (bypasses file_type filter —
  // used for targeted analysis of .ai files or other non-PDF assets).
  const explicitIds = Array.isArray(body.asset_ids) ? (body.asset_ids as string[]) : null;
  if (explicitIds && explicitIds.length > 0) {
    const { data: assets, error } = await db
      .from("assets")
      .select("id, relative_path, filename")
      .in("id", explicitIds)
      .eq("is_deleted", false);

    if (error) return err(error.message, 500);
    if (!assets || assets.length === 0) return err("None of the specified asset IDs were found", 404);

    await saveConfig(db, "PDF_TEXT_SAMPLE_REQUEST", {
      status: "pending",
      mode: "targeted",
      assets: assets.map((a) => ({ id: a.id, relative_path: a.relative_path, filename: a.filename })),
      requested_at: new Date().toISOString(),
    });

    return json({ ok: true, queued: assets.length, mode: "targeted" });
  }

  const mode = body.mode === "full" ? "full" : "sample";

  const query = db
    .from("assets")
    .select("id, relative_path, filename")
    .eq("file_type", "pdf")
    .eq("is_deleted", false);

  if (mode === "sample") query.limit(250); // fetch 250 to shuffle down to 25
  // full mode: no limit (Supabase default 1000; large libraries may need pagination but 1000 is sufficient)

  const { data: assets, error } = await query;

  if (error) return err(error.message, 500);
  if (!assets || assets.length === 0) return err("No active PDF assets found", 404);

  let selected = assets;
  if (mode === "sample") {
    // Fisher-Yates shuffle for uniform random selection
    const shuffled = [...assets];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    selected = shuffled.slice(0, 25);
  }

  await saveConfig(db, "PDF_TEXT_SAMPLE_REQUEST", {
    status: "pending",
    mode,
    assets: selected.map((a) => ({ id: a.id, relative_path: a.relative_path, filename: a.filename })),
    requested_at: new Date().toISOString(),
  });

  return json({ ok: true, queued: selected.length, mode });
}

// ── Route: get-pdf-text-samples ──────────────────────────────────────

async function handleGetPdfTextSamples() {
  const db = serviceClient();

  // Parallel: get request status, samples, and agent heartbeats. All are needed: without
  // the agents a waiting request would be closed below as if none were registered.
  const [configResult, samplesResult, agentsResult, policyResult] = await Promise.all([
    db.from("admin_config")
      .select("value, updated_at")
      .eq("key", "PDF_TEXT_SAMPLE_REQUEST")
      .maybeSingle(),
    db.from("pdf_text_samples")
      .select("id,asset_id,filename,relative_path,extraction_method,extracted_text,page_count,char_count,extraction_error,sampled_at")
      .order("sampled_at", { ascending: false })
      .limit(5000),
    db.from("agent_registrations")
      .select("id, agent_name, agent_type, last_heartbeat, metadata"),
    db.from("admin_config")
      .select("value")
      .eq("key", "WINDOWS_RENDER_POLICY")
      .maybeSingle(),
  ]);

  const requestRow = rowOrThrow(configResult, "PDF_TEXT_SAMPLE_REQUEST");
  let samples = (rowOrThrow(samplesResult, "the PDF samples") ?? []) as Array<Record<string, unknown>>;
  const agents = rowOrThrow(agentsResult, "the agents") ?? [];
  const policyRow = rowOrThrow(policyResult, "WINDOWS_RENDER_POLICY");
  const now = Date.now();
  const OFFLINE_THRESHOLD_MS = 5 * 60 * 1000; // 5 min

  // Build agent status summary
  const agentStatus = agents.map((a) => {
    const lastHb = a.last_heartbeat ? new Date(a.last_heartbeat).getTime() : 0;
    const secAgo = lastHb > 0 ? Math.round((now - lastHb) / 1000) : null;
    const online = lastHb > 0 && (now - lastHb) < OFFLINE_THRESHOLD_MS;
    const meta = (a.metadata as Record<string, unknown>) || {};
    const health = meta.health as Record<string, unknown> | undefined;
    const versionInfo = meta.version_info as Record<string, unknown> | undefined;
    return {
      id: a.id,
      name: a.agent_name,
      type: a.agent_type,
      online,
      last_heartbeat_seconds_ago: secAgo,
      last_heartbeat: a.last_heartbeat,
      healthy: health?.healthy ?? null,
      version: versionInfo?.version ?? null,
    };
  });

  // Determine which agent type should handle PDF samples
  const policy = (policyRow?.value as Record<string, unknown> | null) || null;
  const policyMode = (policy?.mode as string) || "primary";
  const bridgeOnline = agentStatus.some((a) => a.type === "bridge" && a.online);
  const windowsOnline = agentStatus.some((a) => a.type === "windows-render" && a.online);

  let targetAgentType: string;
  if (policyMode === "fallback_only") {
    targetAgentType = "bridge";
  } else if (policy?.require_windows_healthy === true && !windowsOnline) {
    targetAgentType = "bridge";
  } else {
    targetAgentType = "windows-render";
  }

  const targetOnline = targetAgentType === "bridge" ? bridgeOnline : windowsOnline;

  // ── Auto-timeout stuck requests ──
  let request = requestRow?.value as Record<string, unknown> | null;

  if (request) {
    const status = request.status as string;
    const PENDING_TIMEOUT_MS = 3 * 60 * 1000; // 3 min
    const PROCESSING_TIMEOUT_MS = 5 * 60 * 1000; // 5 min

    if (status === "pending") {
      const requestedAt = request.requested_at as string | undefined;
      const elapsed = requestedAt ? now - new Date(requestedAt).getTime() : Infinity;

      if (elapsed > PENDING_TIMEOUT_MS) {
        // Build a specific reason
        const reasons: string[] = [];
        if (agents.length === 0) {
          reasons.push("No agents registered at all.");
        } else {
          const targetAgents = agentStatus.filter((a) => a.type === targetAgentType);
          if (targetAgents.length === 0) {
            reasons.push(`No ${targetAgentType} agents registered. Policy mode: "${policyMode}".`);
          } else {
            for (const a of targetAgents) {
              if (!a.online) {
                const ago = a.last_heartbeat_seconds_ago !== null
                  ? `last heartbeat ${Math.round(a.last_heartbeat_seconds_ago / 60)}m ago`
                  : "never heartbeated";
                reasons.push(`${a.name} (${a.type}) is OFFLINE — ${ago}.`);
              }
            }
            if (reasons.length === 0) {
              reasons.push(`${targetAgentType} agent is online but did not claim the request within 3 minutes. Check agent logs.`);
            }
          }
        }

        const errorMsg = `Auto-timeout: No agent claimed this request after 3 minutes. ${reasons.join(" ")}`;
        const timedOut = {
          ...request,
          status: "error",
          error: errorMsg,
          timed_out_at: new Date().toISOString(),
        };
        await saveConfig(db, "PDF_TEXT_SAMPLE_REQUEST", timedOut);
        request = timedOut;
      }
    } else if (status === "processing") {
      const progress = request.progress as Record<string, unknown> | undefined;
      const lastProgressUpdate = progress?.updated_at as string | undefined;
      const claimedAt = request.claimed_at as string | undefined;
      const lastActivity = lastProgressUpdate || claimedAt;
      const elapsed = lastActivity ? now - new Date(lastActivity).getTime() : Infinity;

      if (elapsed > PROCESSING_TIMEOUT_MS) {
        const claimedBy = request.claimed_by_agent_name as string || "unknown agent";
        const processed = (progress?.processed as number) ?? 0;
        const total = (progress?.total as number) ?? 0;
        const currentFile = progress?.current_file as string || null;
        const currentStep = progress?.current_step as string || null;

        let detail = `Agent "${claimedBy}" stopped reporting progress after ${Math.round(elapsed / 60000)}m.`;
        detail += ` Processed ${processed}/${total} PDFs.`;
        if (currentFile) detail += ` Last file: "${currentFile}".`;
        if (currentStep) detail += ` Last step: "${currentStep}".`;

        // Check if claiming agent is still online
        const claimingAgentId = request.claimed_by_agent_id as string | undefined;
        const claimingAgent = agentStatus.find((a) => a.id === claimingAgentId);
        if (claimingAgent && !claimingAgent.online) {
          detail += ` Agent "${claimingAgent.name}" is now OFFLINE (last heartbeat ${
            claimingAgent.last_heartbeat_seconds_ago !== null ? Math.round(claimingAgent.last_heartbeat_seconds_ago / 60) + "m ago" : "never"
          }).`;
        } else if (!claimingAgent) {
          detail += ` Claiming agent (ID: ${claimingAgentId?.slice(0, 8)}…) not found in registrations.`;
        }

        const errorMsg = `Auto-timeout: ${detail}`;
        const timedOut = {
          ...request,
          status: "error",
          error: errorMsg,
          timed_out_at: new Date().toISOString(),
        };
        await saveConfig(db, "PDF_TEXT_SAMPLE_REQUEST", timedOut);
        request = timedOut;
      }
    }
  }

  // Enrich samples with thumbnail_url from assets, plus sibling replacement thumbnail
  // for sentinel .ai files (their own thumbnail renders the Adobe boilerplate warning,
  // not the artwork — show a sibling PDF/PNG/JPG thumbnail instead).
  const assetIds = samples.map((s) => s.asset_id as string).filter(Boolean);
  if (assetIds.length > 0) {
    try {
      // In groups: the ids travel in the request address, which may not pass 8 KB.
      const groups = Array.from({ length: Math.ceil(assetIds.length / 100) }, (_, i) => assetIds.slice(i * 100, (i + 1) * 100));
      const assetRows = (await Promise.all(groups.map(async (ids) =>
        rowOrThrow(
          await db.from("assets").select("id, thumbnail_url, relative_path, file_type").in("id", ids),
          "the sampled files",
        ) ?? []
      ))).flat();

      const assetMap = new Map(assetRows.map((a) => [
        a.id as string,
        { thumbnail_url: a.thumbnail_url as string | null, relative_path: a.relative_path as string, file_type: a.file_type as string },
      ]));

      // For sentinel .ai files, find sibling PDF/PNG/JPG thumbnails
      const sentinelSamples = (samples as Array<Record<string, unknown>>).filter(
        (s) => (s.extracted_text as string | null)?.includes("saved without PDF Content") && assetMap.get(s.asset_id as string)?.file_type === "ai",
      );
      const sentinelDirs = [
        ...new Set(
          sentinelSamples.map((s) => {
            const rp = assetMap.get(s.asset_id as string)?.relative_path ?? "";
            return rp.replace(/\/[^/]*$/, "");
          }).filter(Boolean),
        ),
      ];

      const siblingMap = new Map<string, { thumbnail_url: string; filename: string }>();
      if (sentinelDirs.length > 0) {
        // Query each directory individually — .or() with multi-word paths breaks
        // the PostgREST parser because spaces in values are not quoted.
        await Promise.all(sentinelDirs.map(async (dir) => {
          const { data: rows, error } = await db
            .from("assets")
            .select("filename, thumbnail_url")
            .in("file_type", ["pdf", "png", "jpg"])
            .eq("is_deleted", false)
            .not("thumbnail_url", "is", null)
            .like("relative_path", `${dir}/%`)
            .limit(20);
          // One unread folder only costs its own replacement picture.
          if (error) console.warn("replacement picture lookup failed:", error.code);
          const siblings = (rows ?? []) as Array<{ filename: string; thumbnail_url: string }>;
          const techPack = siblings.find((r) => /tech.?pack/i.test(r.filename));
          const best = techPack ?? siblings[0] ?? null;
          if (best) siblingMap.set(dir, { thumbnail_url: best.thumbnail_url, filename: best.filename });
        }));
      }

      samples = (samples as Array<Record<string, unknown>>).map((s) => {
        const asset = assetMap.get(s.asset_id as string);
        const isSentinel = (s.extracted_text as string | null)?.includes("saved without PDF Content") && asset?.file_type === "ai";
        const dir = asset?.relative_path.replace(/\/[^/]*$/, "") ?? "";
        const sibling = isSentinel ? (siblingMap.get(dir) ?? null) : null;
        return {
          ...s,
          thumbnail_url: asset?.thumbnail_url ?? null,
          replacement_thumbnail_url: sibling?.thumbnail_url ?? null,
          replacement_filename: sibling?.filename ?? null,
        };
      });
    } catch (e) {
      console.warn("get-pdf-text-samples thumbnail enrichment failed:", e);
    }
  }

  return json({
    ok: true,
    request,
    samples,
    agent_status: agentStatus,
    target_agent_type: targetAgentType,
    target_agent_online: targetOnline,
  });
}

// ── Main router ─────────────────────────────────────────────────────

corsServe(async (req: Request) => {
  console.log(`admin-api: ${req.method} ${new URL(req.url).pathname}`);

  if (req.method !== "POST") {
    return err("Method not allowed", 405);
  }

  // Validate env vars early
  if (!Deno.env.get("SUPABASE_URL") || !Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || !Deno.env.get("SUPABASE_ANON_KEY")) {
    console.error("Missing required env vars:", {
      hasUrl: !!Deno.env.get("SUPABASE_URL"),
      hasServiceKey: !!Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
      hasAnonKey: !!Deno.env.get("SUPABASE_ANON_KEY"),
    });
    return err("Server configuration error", 500);
  }

  try {
    // Parse body first so we can determine the action before selecting auth level
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      body = {};
    }

    const url = new URL(req.url);
    const pathSegments = url.pathname.split("/").filter(Boolean);
    const route = pathSegments[pathSegments.length - 1] || "";
    const action = (body.action as string) || route;
    console.log(`admin-api action: ${action}`);

    // Choose auth level: some actions are open to every PopDAM user.
    const authResult = requiredAuth(action) === "dam" ? await authenticateDamUser(req) : await authenticateAdmin(req);
    if (authResult instanceof Response) return authResult;
    const { userId } = authResult;

    switch (action) {
      case "plan-grid-bulk-edit":
        return await handlePlanGridBulkEdit(body);
      case "rank-master-data-match-candidates":
        return await handleRankMasterDataMatchCandidates(body);
      case "fetch-thumbnail-by-url":
        return await handleFetchThumbnailByUrl(body);

      // ── Config ──
      case "get-config":
        return await handleGetConfig(body);
      case "set-config":
        return await handleSetConfig(body, userId);
      case "get-ingestion-rules":
        return json({ ok: true, ...(await getIngestionRules(serviceClient())) });
      case "save-ingestion-rules":
        try {
          return json({
            ok: true,
            ...(await saveIngestionRules(serviceClient(), {
              rules: body.rules,
              expectedRevision: body.expected_revision,
              summary: body.summary,
            }, userId)),
          });
        } catch (e) {
          if (e instanceof IngestionRulesError) return err(e.message, e.status);
          throw e;
        }
      case "preview-ingestion-exclusion":
        return json({ ok: true, count: await countAssetsMatchingExclusion(serviceClient(), body.kind, body.value) });
      case "get-sg-nas-config":
        return json({ ok: true, ...(await handleGetSgNasConfig(serviceClient())) });
      case "set-sg-nas-config":
        try {
          return json({ ok: true, ...(await handleSetSgNasConfig(serviceClient(), body)) });
        } catch (e) {
          return err((e as Error).message, 400);
        }

      // ── Invitations ──
      case "invite-user":
        return await handleInviteUser(body, userId);
      case "list-invites":
        return await handleListInvites();
      case "revoke-invite":
        return await handleRevokeInvite(body);
      case "list-users":
        return await handleListUsers();
      case "set-user-apps":
        return await handleSetUserApps(body, userId);

      // ── Agents (from agent-handlers.ts) ──
      case "generate-agent-key":
        return await handleGenerateAgentKey(body, userId);
      case "list-agents":
        return await handleListAgents();
      case "revoke-agent":
        return await handleRevokeAgent(body);
      case "doctor":
        return await handleDoctor();
      case "trigger-scan":
        return await handleTriggerScan(body, userId);
      case "stop-scan":
        return await handleStopScan(body, userId);
      case "resume-scanning":
        return await handleResumeScanning();
      case "reset-scan-state":
        return await handleResetScanState();
      case "get-filter-options":
        return await handleGetFilterOptions(body);
      case "render-queue-stats":
        return await handleRenderQueueStats();
      case "render-queue-tab-counts":
        return await handleRenderQueueTabCounts();
      case "style-group-health-counts":
        return await handleStyleGroupHealthCounts();
      case "list-render-jobs":
        return await handleListRenderJobs(body);
      case "remove-agent-registration":
        return await handleRemoveAgentRegistration(body);
      case "requeue-render-job":
        return await handleRequeueRenderJob(body);
      case "clear-junk-render-jobs":
        return await handleClearJunkRenderJobs();
      case "clear-failed-renders":
        return await handleClearFailedRenders();
      case "clear-failed-sg-renders":
        return await handleClearFailedSGRenders();
      case "send-test-render":
        return await handleSendTestRender();
      case "check-render-job":
        return await handleCheckRenderJob(body);
      case "retry-failed-jobs":
        return await handleRetryFailedJobs();
      case "clear-completed-jobs":
        return await handleClearCompletedJobs();
      case "generate-bootstrap-token":
        return await handleGenerateBootstrapToken(userId);
      case "create-pairing-code":
        return await handleCreatePairingCode(body, userId);
      case "list-pairing-codes":
        return await handleListPairingCodes();
      case "trigger-agent-update":
        return await handleTriggerAgentUpdate(body, userId);
      case "get-update-status":
        return await handleGetUpdateStatus();
      case "retry-failed-renders":
        return await handleRetryFailedRenders();
      case "requeue-all-no-preview":
        return await handleRequeueAllNoPreview();
      case "requeue-broken-thumbnails":
        return await handleRequeueBrokenThumbnails();
      case "trigger-compat-audit":
        return await handleTriggerCompatAudit();
      case "trigger-compat-audit-preview":
        return await handleTriggerCompatAuditPreview();
      case "get-compat-audit-preview-result":
        return await handleGetCompatAuditPreviewResult();
      case "request-path-test":
        return await handleRequestPathTest(userId);
      case "request-dir-browse":
        return await handleRequestDirBrowse(body, userId);
      case "get-dir-browse-result":
        return await handleGetDirBrowseResult();
      // Restore from snapshot (popdam3#963) — admin only (not in DAM_USER_ACTIONS)
      case "request-snapshot-versions":
        return await handleRequestSnapshotVersions(body, userId);
      case "get-snapshot-versions-result":
        return await handleGetSnapshotVersionsResult(body);
      case "request-snapshot-restore":
        return await handleRequestSnapshotRestore(body, userId);
      case "get-snapshot-restore-result":
        return await handleGetSnapshotRestoreResult(body);
      case "get-saved-by":
        return await handleGetSavedBy(body);

      // ── Metadata (from metadata-handlers.ts) ──
      case "reprocess-asset-metadata":
        return await handleReprocessAssetMetadata(body);
      case "backfill-sku-names":
        return await handleBackfillSkuNames();

      // ── AI tagging (from ai-tagging-handlers.ts) ──
      case "count-untagged-assets":
        return await handleCountUntaggedAssets();
      case "create-ai-tag-bakeoff-run":
        return await handleCreateAiTagBakeoffRun(body, userId);
      case "list-ai-tag-bakeoff-runs":
        return await handleListAiTagBakeoffRuns();
      case "get-ai-tag-bakeoff-run":
        return await handleGetAiTagBakeoffRun(body);
      case "score-ai-tag-bakeoff-field":
        return await handleScoreAiTagBakeoffField(body, userId);
      case "bulk-propagate-group-tags":
        return await handleBulkPropagateGroupTags(body);
      case "count-groups-for-propagation":
        return await handleCountGroupsForPropagation();

      // ── Style Group metadata refresh ──
      // "sync-group-tags" is the retired copy-to-siblings action, kept as a
      // compatibility alias so existing clients keep working. It now runs the
      // safe refresh and touches no asset row.
      case "sync-group-tags":
      case "refresh-group-metadata":
        return await handleRefreshGroupMetadata(body);

      // ── Scoped tag review (Style Group vs This file) ──
      case "add-scoped-tag":
        return await handleAddScopedTag(body, userId);
      case "remove-scoped-tag":
        return await handleRemoveScopedTag(body, userId);
      case "review-scoped-tag":
        return await handleReviewScopedTag(body, userId);

      // ── Purge (from purge-handlers.ts) ──
      case "purge-old-assets":
        return await handlePurgeOldAssets(body);
      case "purge-old-assets-preview":
        return await handlePurgeOldAssetsPreview(body);
      case "purge-excluded-subfolder-assets":
        return await handlePurgeExcludedSubfolderAssets();

      // ── Restore wrongly hidden missing-file records (#1198) ──
      case "restore-missing-assets":
        return await handleRestoreMissingAssets(body);

      // ── ERP (from erp-handlers.ts + erp-browse-handlers.ts) ──
      case "erp-enrichment-stats":
        return await handleErpEnrichmentStats();
      case "erp-review-queue":
        return await handleErpReviewQueue(body);
      case "erp-review-action":
        return await handleErpReviewAction(body, userId);
      case "apply-erp-enrichment":
        return await handleApplyErpEnrichment(body);
      case "erp-items-browse":
        return await handleErpItemsBrowse(body);
      case "erp-items-dismiss":
        return await handleErpItemsDismiss(body);

      // ── Install bundle (from install-bundle-handler.ts) ──
      case "generate-install-bundle":
        return await handleGenerateInstallBundle(body, userId);

      // ── Sibling scans (from sibling-scan-handlers.ts) ──
      case "list-sibling-images":
        return await handleListSiblingImages(body, userId);
      case "get-sibling-scan-result":
        return await handleGetSiblingScanResult(body);
      case "get-sibling-scan-by-folder":
        return await handleGetSiblingScanByFolder(body);
      case "ingest-sibling-images":
        return await handleIngestSiblingImages(body, userId);

      // ── TIFF hygiene (from tiff-handlers.ts) ──
      case "trigger-tiff-scan":
        return await handleTriggerTiffScan(userId);
      case "list-tiff-files":
        return await handleListTiffFiles(body);
      case "queue-tiff-jobs":
        return await handleQueueTiffJobs(body);
      case "delete-tiff-originals":
        return await handleDeleteTiffOriginals(body);
      case "clear-tiff-scan":
        return await handleClearTiffScan();
      case "refresh-tiff-dates":
        return await handleRefreshTiffDates(body, userId);

      // ── ColdLion (from coldlion-handlers.ts) ──
      case "debug-coldlion-lookup":
        return await handleDebugColdlionLookup(body);
      case "repair-invalid-property-names":
        return await handleRepairInvalidPropertyNames();

      // ── File hygiene (from hygiene-handlers.ts) ──
      case "list-hygiene-findings":
        return await handleListHygieneFindings(body);
      case "update-hygiene-findings":
        return await handleUpdateHygieneFindings(body, userId);
      case "trigger-hygiene-scan":
        return await handleTriggerHygieneScan(body, userId);
      case "stop-hygiene-scan":
        return await handleStopHygieneScan(userId);

      // ── Misc inline ──
      case "run-query":
        return await handleRunQuery(body);
      case "update-bulk-op":
        return await handleUpdateBulkOp(body);
      case "rebuild-character-stats":
        return await handleRebuildCharacterStats(body);
      case "get-latest-agent-build":
        return await handleGetLatestAgentBuild(body);
      case "trigger-windows-update":
        return await handleTriggerWindowsUpdate(body, userId);
      case "set-agent-command":
        return await handleSetAgentCommand(body, userId);
      case "generate-repair-code":
        return await handleGenerateRepairCode(body, userId);
      case "trigger-style-guide-crawl":
        return await handleTriggerStyleGuideCrawl(userId);
      case "get-style-guide-crawl-status":
        return await handleGetStyleGuideCrawlStatus();
      case "browse-style-guide-files":
        return await handleBrowseStyleGuideFiles(body);
      case "get-openrouter-vision-models":
        return await handleGetOpenrouterVisionModels();
      case "trigger-pdf-backfill":
        return await handleTriggerPdfBackfill();
      case "pause-pdf-backfill":
        return await handlePausePdfBackfill();
      case "resume-pdf-backfill":
        return await handleResumePdfBackfill();
      case "get-pdf-backfill-status":
        return await handleGetPdfBackfillStatus();
      case "trigger-popsg-pdf-backfill":
        return await handleTriggerPopSgPdfBackfill();
      case "pause-popsg-pdf-backfill":
        return await handlePausePopSgPdfBackfill();
      case "get-popsg-pdf-backfill-status":
        return await handleGetPopSgPdfBackfillStatus();
      case "trigger-pdf-text-sample":
        return await handleTriggerPdfTextSample(body);
      case "find-ai-pdf-duplicates":
        return await handleFindAiPdfDuplicates();
      case "delete-ai-pdf-duplicates":
        return await handleDeleteAiPdfDuplicates();
      case "get-ai-sentinel-status":
        return await handleGetAiSentinelStatus();
      case "run-ai-sentinel-cleanup":
        return await handleRunAiSentinelCleanup(body);
      case "dismiss-ai-sentinel": {
        const assetIds = body.asset_ids as string[] | undefined;
        if (!Array.isArray(assetIds) || assetIds.length === 0) return err("asset_ids required", 400);
        const db = serviceClient();
        const { error } = await db.from("pdf_text_samples").delete().in("asset_id", assetIds);
        if (error) return err(error.message, 500);
        return json({ ok: true, dismissed: assetIds.length });
      }
      case "snooze-ai-sentinel": {
        const assetIds = body.asset_ids as string[] | undefined;
        if (!Array.isArray(assetIds) || assetIds.length === 0) return err("asset_ids required", 400);
        const db = serviceClient();
        const snoozeUntil = new Date(Date.now() + 21 * 24 * 60 * 60 * 1000).toISOString();
        // Fetch the relative paths for these assets
        const { data: assets, error: assetsErr } = await db
          .from("assets")
          .select("relative_path")
          .in("id", assetIds);
        if (assetsErr) return err(assetsErr.message, 500);
        // Snooze first: once the samples are gone, the list no longer offers these files.
        if (assets && assets.length > 0) {
          okOrThrow(
            await db.from("scanner_ai_ignores").upsert(
              (assets as Array<{ relative_path: string }>).map((a) => ({
                relative_path: a.relative_path,
                reason: "snooze",
                snoozed_until: snoozeUntil,
              })),
              { onConflict: "relative_path" },
            ),
            "the snooze",
          );
        }
        okOrThrow(await db.from("pdf_text_samples").delete().in("asset_id", assetIds), "the sentinel list");
        return json({ ok: true, snoozed: assetIds.length, until: snoozeUntil });
      }
      case "trigger-ai-sentinel-scan":
        return await handleTriggerAiSentinelScan(body);
      case "trigger-blank-thumb-cleanup":
        return await handleTriggerBlankThumbCleanup();
      case "get-blank-thumb-cleanup-status":
        return await handleGetBlankThumbCleanupStatus();
      case "backfill-pdf-files-used":
        return await handleBackfillPdfFilesUsed();
      case "resolve-sku-files-used":
        return await handleResolveSkuFilesUsed();
      case "get-pdf-text-samples":
        return await handleGetPdfTextSamples();
      case "reset-pdf-text-sample": {
        const db = serviceClient();
        okOrThrow(await db.from("admin_config").delete().eq("key", "PDF_TEXT_SAMPLE_REQUEST"), "PDF_TEXT_SAMPLE_REQUEST");
        return json({ ok: true });
      }

      default:
        return err(`Unknown action: ${action}`, 404);
    }
  } catch (e) {
    const message = formatPostgrestError(e) || "Internal server error";
    console.error("admin-api unhandled error:", message, e);
    return err(message, 500);
  }
});
