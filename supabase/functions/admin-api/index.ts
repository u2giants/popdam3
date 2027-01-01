import { logger } from "../_shared/logger.ts";
import { readJsonObject, RequestError } from "../_shared/request-error.ts";
import { requestContext, setRequestAction } from "../_shared/request-context.ts";
import { authenticateUser as sharedAuthenticateUser, requireAdmin } from "../_shared/admin-auth.ts";
import { extractBearerToken } from "../_shared/auth-policy.ts";
import {
  countAssetsMatchingExclusion,
  getIngestionRules,
  INGESTION_RULES_KEY,
  IngestionRulesError,
  saveIngestionRules,
} from "../_shared/admin-handlers/ingestion-rules-handlers.ts";
import { corsServe, err, json } from "../_shared/http.ts";
import { serviceClient } from "../_shared/service-client.ts";
import { okOrThrow, rowOrThrow } from "../_shared/db-result.ts";
import { optionalString, requireString } from "../_shared/validators.ts";
import { formatPostgrestError, withRetry } from "../_shared/admin-utils.ts";
import { upsertConfigRowsAtomically } from "../_shared/direct-batch-model.ts";
import { CENTRAL_MODEL_CONFIG_KEYS, centralModelConfig } from "../_shared/central-model-config.ts";
import { isAdminConfigSecretKey, redactAdminConfigSecret } from "../_shared/admin-config-secret.ts";
import { CENTRAL_KEY_CONFIG_NAMES, CENTRAL_PROVIDER_KEY_NAMES, centralKeyError, loadCentralPopdamKeys } from "../_shared/shared-ai-config.ts";
import { requiredAuth } from "../_shared/admin-action-access.ts";
import { damAccessRefusal } from "../_shared/dam-gate.ts";
import { findAccountIdsByEmail, revokeInvitation } from "../_shared/invite-revocation.ts";
import { listActiveAppsByAuthUserId, setUserAppsByAuthUserId } from "../_shared/shared-app-access.ts";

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

import {
  handleBulkPropagateGroupTags,
  handleCountGroupsForPropagation,
  handleRefreshGroupMetadata,
} from "../_shared/admin-handlers/tag-propagation-handlers.ts";
import { handleBackfillPdfFilesUsed, handleResolveSkuFilesUsed } from "../_shared/admin-handlers/pdf-files-handlers.ts";

import { handleApplyErpEnrichment } from "../_shared/admin-handlers/erp-handlers.ts";

import { handleReprocessAssetMetadata } from "../_shared/admin-handlers/metadata-handlers.ts";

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
import {
  handleGetDirBrowseResult,
  handleGetPathTestResult,
  handleRequestDirBrowse,
  handleRequestPathTest,
} from "../_shared/admin-handlers/dir-browse-handlers.ts";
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
  handleDismissAiSentinel,
  handleGetAiSentinelStatus,
  handleGetBlankThumbCleanupStatus,
  handleRunAiSentinelCleanup,
  handleSnoozeAiSentinel,
  handleTriggerAiSentinelScan,
  handleTriggerBlankThumbCleanup,
} from "../_shared/admin-handlers/ai-sentinel-handlers.ts";

import { handleListHygieneFindings, handleTriggerHygieneScan, handleUpdateHygieneFindings } from "../_shared/admin-handlers/hygiene-handlers.ts";
import { handleCancelScanRequest, handleGetScanRequest } from "../_shared/admin-handlers/scan-request-handlers.ts";
import { refuseStaleConfigSave } from "../_shared/admin-handlers/config-save-guard.ts";
import { handleGetSgNasConfig, handleSetSgNasConfig } from "../_shared/admin-handlers/sg-nas-handlers.ts";
import { handlePlanGridBulkEdit } from "../_shared/admin-handlers/grid-ai-handler.ts";
import { handleRankMasterDataMatchCandidates } from "../_shared/admin-handlers/master-data-jev-handler.ts";
import { handleAddScopedTag, handleRemoveScopedTag, handleReviewScopedTag } from "../_shared/admin-handlers/scoped-tag-review-handlers.ts";
import {
  handleCreateAiTagBakeoffRun,
  handleGetAiTagBakeoffRun,
  handleListAiTagBakeoffRuns,
  handleScoreAiTagBakeoffField,
} from "../_shared/admin-handlers/tagging-comparison-handlers.ts";
import {
  handleGetPdfBackfillStatus,
  handleGetPopSgPdfBackfillStatus,
  handlePausePdfBackfill,
  handlePausePopSgPdfBackfill,
  handleResumePdfBackfill,
  handleTriggerPdfBackfill,
  handleTriggerPopSgPdfBackfill,
} from "../_shared/admin-handlers/pdf-backfill-handlers.ts";
import { handleGetPdfTextSamples, handleResetPdfTextSample, handleTriggerPdfTextSample } from "../_shared/admin-handlers/pdf-text-sample-handlers.ts";
import { handleBrowseStyleGuideFiles, handleGetStyleGuideCrawlStatus, handleTriggerStyleGuideCrawl } from "../_shared/admin-handlers/style-guide-handlers.ts";
import { handleGetLatestAgentBuild, handleTriggerWindowsUpdate } from "../_shared/admin-handlers/agent-build-handlers.ts";
import { handleRebuildCharacterStats, handleUpdateBulkOp } from "../_shared/admin-handlers/bulk-operation-handlers.ts";
import { handleGetOpenrouterVisionModels } from "../_shared/admin-handlers/ai-model-handlers.ts";
import { handleFetchThumbnailByUrl } from "../_shared/admin-handlers/thumbnail-handlers.ts";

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
  let apps: Array<typeof validApps[number]> = ["popdam"];
  if (Array.isArray(appsRaw) && appsRaw.length > 0) {
    apps = appsRaw.map(String).filter((a): a is typeof validApps[number] => validApps.includes(a as typeof validApps[number]));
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
    .insert({ email, role: roleStr as "admin" | "user", invited_by: userId === "system" ? null : userId, apps })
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
    .select("user_id, email, full_name, created_at, user_roles(role)")
    .order("created_at", { ascending: false });

  if (error) return err(error.message, 500);

  const access = await listActiveAppsByAuthUserId();
  if (!access.ok) return err(access.error, 500);

  return json({
    ok: true,
    users: (data ?? []).map((u) => ({
      id: u.user_id,
      email: u.email,
      full_name: u.full_name,
      created_at: u.created_at,
      isAdmin: Array.isArray(u.user_roles) &&
        (u.user_roles as { role: string }[]).some((r) => r.role === "admin"),
      apps: access.appsByAuthUserId.get(u.user_id) ?? [],
    })),
  });
}

// ── Route: set-user-apps ────────────────────────────────────────────

async function handleSetUserApps(req: Request, body: Record<string, unknown>, _userId: string) {
  const targetUserId = requireString(body, "user_id");
  const appsRaw = body.apps;
  if (!Array.isArray(appsRaw)) {
    return err("apps must be an array");
  }
  const validApps = ["popdam", "styleguides"] as const;
  const apps = appsRaw
    .map(String)
    .filter((a): a is typeof validApps[number] => validApps.includes(a as typeof validApps[number]));

  const parsed = extractBearerToken(req.headers.get("Authorization") ?? req.headers.get("authorization"), "strict");
  const actorBearerToken = parsed.kind === "token" ? parsed.token : undefined;
  const result = await setUserAppsByAuthUserId(targetUserId, apps, _userId, actorBearerToken);
  if (!result.ok) {
    return err(result.error, result.status);
  }

  return json({ ok: true, apps });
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

  // Parse body first so we can determine the action before selecting auth level
  const body: Record<string, unknown> = await readJsonObject(req, { allowEmpty: true });
  const url = new URL(req.url);
  const pathSegments = url.pathname.split("/").filter(Boolean);
  const route = pathSegments[pathSegments.length - 1] || "";
  const action = (body.action as string) || route;
  setRequestAction(action);

  console.log(`admin-api action: ${action}`);

  // Choose auth level: some actions are open to every PopDAM user.
  // Outside the try: a fault here comes before we know the caller is an administrator.
  const authResult = requiredAuth(action) === "dam" ? await authenticateDamUser(req) : await authenticateAdmin(req);
  if (authResult instanceof Response) return authResult;
  const { userId } = authResult;

  try {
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
        return await handleSetUserApps(req, body, userId);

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
      case "get-path-test-result":
        return await handleGetPathTestResult(body);
      case "request-dir-browse":
        return await handleRequestDirBrowse(body, userId);
      case "get-dir-browse-result":
        return await handleGetDirBrowseResult(body);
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
        return await handleCancelScanRequest({ kind: "HYGIENE_SCAN" });
      case "get-scan-request":
        return await handleGetScanRequest(body);
      case "cancel-scan-request":
        return await handleCancelScanRequest(body);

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
      case "dismiss-ai-sentinel":
        return await handleDismissAiSentinel(body);
      case "snooze-ai-sentinel":
        return await handleSnoozeAiSentinel(body);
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
      case "reset-pdf-text-sample":
        return await handleResetPdfTextSample(body);

      default:
        return err(`Unknown action: ${action}`, 404);
    }
  } catch (e) {
    // Administrators see the fault itself, because they report it. Others get the plain answer.
    if (e instanceof RequestError || requiredAuth(action) !== "admin") throw e;
    logger.error("request failed", { status: 500, error: e });
    return err(`${formatPostgrestError(e)} Reference: ${requestContext()?.requestId}`, 500);
  }
});
