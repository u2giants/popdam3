/**
 * Agent updates: the newest build, and what an agent reports about installing it.
 */
import type { GetLatestBuildReply, OkReply } from "../agent-contract.ts";
import { finish, heldBy } from "../agent-requests.ts";
import { err, json } from "../http.ts";
import { serviceClient } from "../service-client.ts";
import { optionalString } from "../validators.ts";
import { readRequest } from "./stored-config.ts";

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

export async function handleReportUpdateStatus(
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
  // The first report ends the request; an update reports more while it runs.
  const request = agentType === "bridge" ? await heldBy(db, { id: agentId }, "AGENT_UPDATE") : null;
  if (request) await finish(db, request, { id: agentId }, { result: fields });
  return json<OkReply>({ ok: true });
}

// ── Route: get-latest-build (for self-update) ───────────────────────

export async function handleGetLatestBuild(
  body: Record<string, unknown>,
  _agentId: string,
) {
  const agentType = optionalString(body, "agent_type") ?? "windows-render";
  const db = serviceClient();

  const configKey = agentType === "bridge" ? "BRIDGE_LATEST_BUILD" : "WINDOWS_LATEST_BUILD";

  const val = await readRequest(db, configKey) as Partial<Record<string, string>> | null;

  if (!val) {
    const repoBase = "https://github.com/u2giants/popdam3/releases";
    return json<GetLatestBuildReply>({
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

  return json<GetLatestBuildReply>({
    ok: true,
    latest_version: val.version || "0.0.0",
    download_url: val.download_url || "",
    checksum_sha256: val.checksum_sha256 || "",
    release_notes: val.release_notes || "",
    published_at: val.published_at || null,
    runtime_id: val.runtime_id || null,
  });
}
