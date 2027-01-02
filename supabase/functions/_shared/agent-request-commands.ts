/**
 * How each kind of request (agent-requests.ts, #2107) reaches an agent in the reply to
 * its check-in. A new kind needs one line here and no other hand-out code.
 */
import type { HeartbeatCommands } from "./agent-contract.ts";
import { type AgentRequest, claimFor } from "./agent-requests.ts";
import type { TypedClient } from "./typed-client.ts";

export interface CheckIn {
  agentId: string;
  /** Kinds this agent may take only when the request names its type. */
  onlyIfNamed: string[];
  /** Kinds this agent cannot start now. They wait. */
  notNow: string[];
  mountRoot: string;
  scanRoots: string[];
}

/** An update asked for longer ago is not started: nobody waits for it any more. */
const UPDATE_AGE_MS = 5 * 60 * 1000;

const COMMANDS: Record<string, (request: AgentRequest, checkIn: CheckIn) => HeartbeatCommands> = {
  PDF_TEXT_SAMPLE: ({ payload }) => ({ trigger_pdf_text_sample: true, pdf_text_sample_assets: payload.assets as HeartbeatCommands["pdf_text_sample_assets"] }),
  SNAPSHOT_VERSIONS: ({ id, payload }) => ({ snapshot_versions: { request_id: id, candidates: payload.candidates as string[] } }),
  SNAPSHOT_RESTORE: ({ id, payload }) => {
    const { snapshot, source_path, destination_dir } = payload as Record<string, string>;
    return { snapshot_restore: { request_id: id, snapshot, source_path, destination_dir } };
  },
  DIR_BROWSE: ({ id, payload }) => ({ browse_dir: { request_id: id, path: payload.path as string } }),
  PATH_TEST: ({ id }, { mountRoot, scanRoots }) => ({
    test_paths: { request_id: id, container_mount_root: mountRoot, scan_roots: scanRoots },
  }),
  SCAN: ({ id }) => ({ force_scan: true, scan_session_id: id }),
  // The bridge then asks for the crawl itself (claim-style-guide-crawl).
  STYLE_GUIDE_CRAWL: () => ({ trigger_style_guide_crawl: true }),
  COMPAT_AUDIT: () => ({ audit_compat_thumbnails: true }),
  COMPAT_AUDIT_PREVIEW: () => ({ audit_compat_preview: true }),
  AI_SENTINEL_SCAN: ({ payload }) => ({
    trigger_ai_sentinel_scan: true,
    ai_sentinel_scan_assets: payload.batch as HeartbeatCommands["ai_sentinel_scan_assets"],
  }),
  BLANK_THUMB_CLEANUP: ({ payload }) => ({
    trigger_blank_thumb_cleanup: true,
    blank_thumb_cleanup_assets: payload.batch as HeartbeatCommands["blank_thumb_cleanup_assets"],
  }),
  // Handed out once: a second "apply" could restart a bridge that has just been updated.
  AGENT_UPDATE: ({ payload }) => {
    if (Date.now() - new Date(String(payload.requested_at)).getTime() >= UPDATE_AGE_MS) return {};
    return payload.action === "apply" ? { apply_update: true } : { check_update: true };
  },
};

/** Takes the requests that wait for this agent. Kinds its type may not take are skipped by the database. */
export async function takeCommands(db: Pick<TypedClient, "from" | "rpc">, checkIn: CheckIn): Promise<HeartbeatCommands> {
  const taken = await claimFor(db, { id: checkIn.agentId }, Object.keys(COMMANDS).filter((kind) => !checkIn.notNow.includes(kind)), checkIn.onlyIfNamed);
  return Object.assign({}, ...taken.map((request) => COMMANDS[request.kind](request, checkIn)));
}
