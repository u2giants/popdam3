/**
 * What a heartbeat may deliver: whether the agent asked to wait for its commands,
 * and the settings each agent type is sent.
 */

// ── Route: heartbeat ────────────────────────────────────────────────

// A short, nonce-bound maintenance heartbeat must not consume work the caller
// cannot execute. Unknown/legacy callers retain normal command delivery.
export function acceptedCommandDeferral(body: Record<string, unknown>, agentType: string, nowMs: number) {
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
  "SCAN_ROOTS",
  "NAS_CONTAINER_MOUNT_ROOT",
  "NAS_HOST_PATH",
  "SCAN_PROGRESS",
  "SCAN_ALLOWED_SUBFOLDERS",
  "SCAN_MIN_DATE",
  "INGESTION_RULES",
  "STYLE_GUIDE_SCAN_ROOTS",
  "STYLE_GUIDE_CRAWL_REQUEST", // written by the nightly database job only
  // The six AI provider keys are NOT admin_config keys: they come only from the
  // central sealed store (core.ai_app_provider_key) — see loadCentralPopdamKeys.
  "OPENAI_ROUTE",
  "PDF_BACKFILL",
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
  "PDF_BACKFILL", // windows is now the primary full-library backfill processor
  "POPSG_PDF_BACKFILL", // trigger_popsg_pdf_backfill reads this key; absent = command always false
  "STYLE_GUIDE_CRAWL_PROGRESS", // a crawl finished after the last PopSG PDF run restarts it (#107)
  // The six AI provider keys are NOT admin_config keys: they come only from the
  // central sealed store (core.ai_app_provider_key) — see loadCentralPopdamKeys.
  "OPENAI_ROUTE",
];

export function getConfigKeysForAgent(agentType: string): string[] {
  if (agentType === "windows-render") return HEARTBEAT_CONFIG_KEYS_WINDOWS;
  return HEARTBEAT_CONFIG_KEYS_BRIDGE; // bridge and unknown types
}
