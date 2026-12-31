/**
 * The newest agent build, and the button that updates the Windows agent.
 */
import { changeAgentRecord, changeAllAgentRecords } from "../agent-metadata.ts";
import { json } from "../http.ts";
import { serviceClient } from "../service-client.ts";
import { optionalString } from "../validators.ts";
import { readConfig } from "./stored-config.ts";

// ── Route: get-latest-agent-build ───────────────────────────────────

export async function handleGetLatestAgentBuild(body: Record<string, unknown>) {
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

export async function handleTriggerWindowsUpdate(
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
