import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { FailingDb } from "./failing-db-harness.ts";

/**
 * What an installed agent sees for each kind of request (#2107).
 *
 * Agents update separately from the server, so these messages must stay the same
 * while the requests move from admin_config to the agent_requests table. Each
 * request is made through its real admin action and handed out by the real
 * agent-api. Never assert here on how a request is stored: a kind must be able to
 * move without a change to this file. The messages the agents send are copied from
 * the api-client.ts and the loops of both agents. Every value is invented.
 */
type Handler = (request: Request) => Promise<Response>;
type Json = Record<string, unknown>;
const state = vi.hoisted(() => ({ db: null as unknown as FailingDb, handler: null as unknown as Handler }));
vi.mock("./http-server.ts", () => ({ serve: (handler: Handler) => (state.handler = handler) }));
vi.mock("./service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("./supabase-js.ts", () => ({ createClient: () => state.db.client }));
vi.mock("./admin-auth.ts", () => ({
  authenticateUser: () => Promise.resolve({ ok: true, userId: "user-1", via: "jwt" }),
  requireAdmin: () => Promise.resolve({ ok: true, userId: "user-1", via: "jwt" }),
}));
vi.mock("./dam-gate.ts", async (original) => ({ ...await original<object>(), damAccessRefusal: () => Promise.resolve(null) }));

const NOW = "2026-06-01T12:00:00.000Z";
const KEY = "synthetic-agent-key";
const ASSET = "00000000-0000-4000-8000-000000000001";
let agentApi: Handler;
let adminApi: Handler;

async function send(handler: Handler, headers: Record<string, string>, action: string, body: Json): Promise<Json> {
  const response = await handler(
    new Request("https://example.test/functions/v1/api", { method: "POST", headers, body: JSON.stringify({ action, ...body }) }),
  );
  const answer = await response.json();
  expect(response.status, `${action}: ${JSON.stringify(answer)}`).toBe(200);
  return answer;
}
const agentCall = (action: string, body: Json = {}) => send(agentApi, { "x-agent-key": KEY }, action, body);
const adminCall = (action: string, body: Json = {}) => send(adminApi, { Authorization: "Bearer synthetic" }, action, body);

type AgentType = "bridge" | "windows-render";

/** The whole `commands` part of a check-in reply when nothing waits. */
const idle = (type: AgentType): Json => ({
  force_scan: false,
  scan_session_id: null,
  abort_scan: false,
  test_paths: null,
  browse_dir: null,
  ...(type === "bridge" ? { snapshot_versions: null, snapshot_restore: null } : {}),
  check_update: false,
  apply_update: false,
  trigger_update: false,
  force_restart: false,
  force_apply_update: false,
  force_stop_jobs: false,
  repair_pairing_code: null,
  trigger_style_guide_crawl: false,
  trigger_pdf_backfill: false,
  trigger_popsg_pdf_backfill: false,
});

interface Kind {
  agent: AgentType;
  /** The admin action that makes the request. */
  ask: [action: string, body?: Json];
  settings?: Record<string, unknown>;
  tables?: Record<string, Json[]>;
  /** What a check-in reply adds to the idle commands. `id` is the request id. */
  commands?: (id: string) => Json;
  /** For a kind the agent asks for itself: the action, and the replies with and without work. */
  claim?: { action: string; body?: Json; waiting: (id: unknown) => Json; none: Json };
  /** What the agent sends back, in order, and the reply to each. */
  reports: (id: string) => Array<[action: string, body: Json, reply: Json]>;
}

const pdfAsset = { id: ASSET, relative_path: "art/sheet.pdf", filename: "sheet.pdf" };
const aiAsset = { id: ASSET, relative_path: "art/one.ai", filename: "one.ai" };
const live = (row: Json) => ({ ...row, is_deleted: false });
const ok = { ok: true };
const snapshotVersions = {
  ok: true,
  versions: [{
    source_path: "art/one.ai",
    size: 7,
    mtime: NOW,
    first_snapshot: "GMT-05-2026.05.01-01.00.00",
    last_snapshot: "GMT-05-2026.05.01-01.00.00",
    first_taken_at: "2026-05-01T06:00:00.000Z",
    last_taken_at: "2026-05-01T06:00:00.000Z",
    snapshot_count: 1,
  }],
  truncated: false,
};
const hygieneProgress = (checked: number) => ({
  files_checked: checked,
  dirs_scanned: 1,
  findings_count: 0,
  current_file: "art/one.ai",
  elapsed_ms: 5,
  errors: 0,
  skipped: 0,
});
const counters = { files_checked: 1, errors: 0 };
const sampleReports: Kind["reports"] = () => [
  ["pdf-text-sample-progress", { processed: 0, total: 1, current_file: "sheet.pdf", current_step: "reading", file_results: [] }, ok],
  ["complete-pdf-text-sample", {
    results: [{
      asset_id: ASSET,
      filename: "sheet.pdf",
      relative_path: "art/sheet.pdf",
      extraction_method: "pdf_text",
      extracted_text: "words",
      page_count: 1,
      char_count: 5,
      extraction_error: null,
    }],
  }, ok],
  // Agents report progress without waiting, so a late report can follow the result.
  ["pdf-text-sample-progress", {
    processed: 1,
    total: 1,
    current_file: null,
    current_step: "done",
    file_results: [{ filename: "sheet.pdf", status: "success", method: "pdf_text", chars: 5 }],
  }, { ok: true, ignored: true, reason: "already_completed" }],
];
const sample = { trigger_pdf_text_sample: true, pdf_text_sample_assets: [pdfAsset] };
const samplePdf = { assets: [live({ ...pdfAsset, file_type: "pdf" })] };
const flagged = [{ id: ASSET, thumbnail_url: "https://example.test/t.jpg", relative_path: "art/one.ai" }];
const aiWithThumbnail = { assets: [live({ ...aiAsset, file_type: "ai", thumbnail_url: "https://example.test/t.jpg" })] };

const KINDS: Record<string, Kind> = {
  SCAN: {
    agent: "bridge",
    ask: ["trigger-scan"],
    commands: (id) => ({ force_scan: true, scan_session_id: id }),
    reports: (id) => [
      ["scan-progress", { session_id: id, status: "running", counters, current_path: "/scan/art" }, ok],
      ["scan-progress", { session_id: id, status: "completed", counters }, ok],
    ],
  },
  PATH_TEST: {
    agent: "bridge",
    ask: ["request-path-test"],
    settings: { NAS_CONTAINER_MOUNT_ROOT: "/mnt/test", SCAN_ROOTS: ["/mnt/test/art"] },
    commands: (id) => ({ test_paths: { request_id: id, container_mount_root: "/mnt/test", scan_roots: ["/mnt/test/art"] } }),
    reports: (
      id,
    ) => [["report-path-test", {
      request_id: id,
      results: { mount_root_valid: true, scan_root_results: [{ path: "/mnt/test/art", valid: true, file_count: 3 }] },
    }, ok]],
  },
  DIR_BROWSE: {
    agent: "bridge",
    ask: ["request-dir-browse", { path: "art" }],
    commands: (id) => ({ browse_dir: { request_id: id, path: "art" } }),
    reports: (id) => [
      ["report-dir-browse", { request_id: "an-older-request", path: "old", entries: [] }, { ok: true, stored: false }],
      ["report-dir-browse", { request_id: id, path: "art", entries: [{ name: "one", is_dir: true }] }, { ok: true, stored: true }],
      ["report-dir-browse", { request_id: id, path: "art", entries: [] }, { ok: true, stored: false }],
    ],
  },
  SNAPSHOT_VERSIONS: {
    agent: "bridge",
    ask: ["request-snapshot-versions", { asset_id: ASSET }],
    tables: { assets: [live(aiAsset)] },
    commands: (id) => ({ snapshot_versions: { request_id: id, candidates: ["art/one.ai"] } }),
    reports: (id) => [
      ["report-snapshot-versions", { request_id: "an-older-request", ...snapshotVersions }, { ok: true, ignored: true }],
      ["report-snapshot-versions", { request_id: id, ...snapshotVersions }, ok],
      ["report-snapshot-versions", { request_id: id, ...snapshotVersions }, { ok: true, ignored: true }],
    ],
  },
  SNAPSHOT_RESTORE: {
    agent: "bridge",
    ask: ["request-snapshot-restore", { asset_id: ASSET, snapshot: "GMT-05-2026.05.01-01.00.00", source_path: "art/one.ai" }],
    tables: { assets: [live(aiAsset)] },
    commands: (id) => ({
      snapshot_restore: { request_id: id, snapshot: "GMT-05-2026.05.01-01.00.00", source_path: "art/one.ai", destination_dir: "art" },
    }),
    reports: (id) => [["report-snapshot-restore", { request_id: id, ok: true, restored_relative_path: "art/one_restored.ai", size: 7 }, ok]],
  },
  "AGENT_UPDATE check": {
    agent: "bridge",
    ask: ["trigger-agent-update", { update_action: "check", agent_type: "bridge" }],
    commands: () => ({ check_update: true }),
    reports: () => [["report-update-status", {
      current_digest: "sha256:a",
      latest_digest: "sha256:a",
      update_available: false,
      checked_tag: "stable",
      checked_at: NOW,
    }, ok]],
  },
  "AGENT_UPDATE apply": {
    agent: "bridge",
    ask: ["trigger-agent-update", { update_action: "apply", agent_type: "bridge" }],
    commands: () => ({ apply_update: true }),
    reports: () => [["report-update-status", { status: "updating", started_at: NOW, container_id: "synthetic" }, ok]],
  },
  "PDF_TEXT_SAMPLE on Windows": {
    agent: "windows-render",
    ask: ["trigger-pdf-text-sample"],
    tables: samplePdf,
    commands: () => sample,
    reports: sampleReports,
  },
  "PDF_TEXT_SAMPLE on the bridge": {
    agent: "bridge",
    ask: ["trigger-pdf-text-sample"],
    settings: { WINDOWS_RENDER_POLICY: { mode: "fallback_only" } },
    tables: samplePdf,
    commands: () => sample,
    reports: sampleReports,
  },
  COMPAT_AUDIT: {
    agent: "windows-render",
    ask: ["trigger-compat-audit"],
    tables: aiWithThumbnail,
    commands: () => ({ audit_compat_thumbnails: true }),
    reports: () => [
      ["get-compat-audit-batch", {}, { ok: true, assets: [expect.objectContaining(flagged[0])], batch_size: 200 }],
      ["clear-compat-thumbnails", { asset_ids: [ASSET] }, { ok: true, cleared: 1 }],
      ["complete-compat-audit", { scanned: 1, cleared: 1 }, ok],
    ],
  },
  COMPAT_AUDIT_PREVIEW: {
    agent: "windows-render",
    ask: ["trigger-compat-audit-preview"],
    commands: () => ({ audit_compat_preview: true }),
    reports: () => [
      ["update-compat-audit-preview", { scanned: 1, flagged }, ok],
      ["complete-compat-audit-preview", { scanned: 2, flagged: [] }, ok],
    ],
  },
  AI_SENTINEL_SCAN: {
    agent: "bridge",
    ask: ["trigger-ai-sentinel-scan"],
    settings: { BRIDGE_LATEST_BUILD: { version: "1.0.0" } },
    tables: { assets: [live({ ...aiAsset, file_type: "ai" })] },
    commands: () => ({ trigger_ai_sentinel_scan: true, ai_sentinel_scan_assets: [expect.objectContaining(aiAsset)] }),
    reports: () => [
      ["complete-ai-sentinel-scan", { results: [{ asset_id: ASSET, filename: "one.ai", relative_path: "art/one.ai", is_sentinel: true }] }, {
        ok: true,
        found: 1,
        processed: 1,
      }],
    ],
  },
  BLANK_THUMB_CLEANUP: {
    agent: "bridge",
    ask: ["trigger-blank-thumb-cleanup"],
    tables: aiWithThumbnail,
    commands: () => ({
      trigger_blank_thumb_cleanup: true,
      blank_thumb_cleanup_assets: [expect.objectContaining({ ...flagged[0], file_type: "ai" })],
    }),
    reports: () => [
      ["complete-blank-thumb-cleanup", {
        results: [{ asset_id: ASSET, thumbnail_url: "https://example.test/t.jpg", file_type: "ai", relative_path: "art/one.ai", is_blank: true }],
      }, { ok: true, processed: 1, cleaned: 1 }],
    ],
  },
  STYLE_GUIDE_CRAWL: {
    agent: "bridge",
    ask: ["trigger-style-guide-crawl"],
    settings: { STYLE_GUIDE_SCAN_ROOTS: ["/mnt/test/guides"] },
    // The check-in tells the bridge to look; it then asks for the crawl itself.
    commands: () => ({ trigger_style_guide_crawl: true }),
    claim: {
      action: "claim-style-guide-crawl",
      waiting: () => ({ ok: true, run_id: "style_guide_crawl_runs-0", roots: ["/mnt/test/guides"] }),
      none: { ok: true, run_id: null },
    },
    reports: () => [
      ["complete-style-guide-crawl", { run_id: "style_guide_crawl_runs-0", files: [], done: false }, ok],
      ["complete-style-guide-crawl", { run_id: "style_guide_crawl_runs-0", files: [], done: true, total_files: 0, error: "stopped" }, {
        ok: true,
        state: "completed",
      }],
    ],
  },
  HYGIENE_SCAN: {
    agent: "windows-render",
    ask: ["trigger-hygiene-scan"],
    claim: {
      action: "claim-hygiene-scan",
      waiting: () => ({
        ok: true,
        request: {
          request_id: expect.any(String),
          status: "claimed",
          check_types: ["ai_embedded_raster"],
          requested_by: "user-1",
          requested_at: NOW,
          claimed_by: "agent-1",
          claimed_at: NOW,
        },
      }),
      none: { ok: true, request: null },
    },
    reports: (id) => [
      ["report-hygiene-findings", { findings: [], session_id: id, done: false, progress: hygieneProgress(5) }, { ok: true, inserted: 0, cancelled: false }],
      ["report-hygiene-findings", { findings: [], session_id: id, done: true, progress: hygieneProgress(9) }, { ok: true, inserted: 0, cancelled: false }],
    ],
  },
  TIFF_SCAN: {
    agent: "windows-render",
    ask: ["trigger-tiff-scan"],
    claim: {
      action: "claim-tiff-scan",
      waiting: (id) => ({
        ok: true,
        request: { request_id: id, status: "claimed", requested_by: "user-1", requested_at: NOW, claimed_by: "agent-1", claimed_at: NOW },
      }),
      none: { ok: true, request: null },
    },
    reports: (id) => [
      ["report-tiff-scan", { files: [], session_id: id, done: false, status: "claimed" }, { ok: true, status: "claimed" }],
      ["report-tiff-scan", {
        files: [{ relative_path: "art/a.tif", filename: "a.tif", file_size: 1, file_modified_at: NOW, file_created_at: null, compression_type: "none" }],
        session_id: id,
        done: false,
        progress: { dirs_scanned: 2, files_found: 1, current_dir: "art", elapsed_ms: 5 },
      }, { ok: true, inserted: 1 }],
      ["report-tiff-scan", { files: [], session_id: id, done: true, progress: { dirs_scanned: 2, files_found: 1, elapsed_ms: 5 } }, { ok: true, inserted: 0 }],
    ],
  },
  TIFF_REINSPECT: {
    agent: "windows-render",
    ask: ["refresh-tiff-dates", { ids: [ASSET] }],
    tables: { tiff_optimization_queue: [{ id: ASSET, relative_path: "art/a.tif", status: "completed" }] },
    claim: {
      action: "claim-tiff-reinspect",
      body: { agent_id: "agent-1", batch_size: 50 },
      waiting: () => ({ ok: true, jobs: [expect.objectContaining({ id: ASSET, relative_path: "art/a.tif" })], done: false }),
      none: { ok: true, jobs: [], done: true },
    },
    reports: () => [
      ["complete-tiff-reinspect", { job_id: ASSET, success: true, new_file_modified_at: NOW, new_file_created_at: null }, ok],
      // The next question finds no more files, which ends the request.
      ["claim-tiff-reinspect", { agent_id: "agent-1", batch_size: 50 }, { ok: true, jobs: [], done: true }],
    ],
  },
  SIBLING_SCAN: {
    agent: "bridge",
    ask: ["list-sibling-images", { folder_path: "art", style_group_id: "group-1" }],
    tables: { style_groups: [{ id: "group-1", folder_path: "art" }] },
    claim: {
      action: "claim-sibling-scan",
      waiting: (id) => ({ ok: true, request: { request_id: id, folder_path: "art", extensions: [".jpg", ".jpeg", ".png", ".pdf"] } }),
      none: { ok: true, request: null },
    },
    reports: (id) => [
      ["complete-sibling-scan", {
        request_id: id,
        status: "completed",
        images: [{ filename: "a.jpg", relative_path: "art/a.jpg", file_size: 1 }],
      }, ok],
    ],
  },
};

function database(kind: Kind): void {
  const db = state.db = new FailingDb({
    agent_registrations: [{
      id: "agent-1",
      agent_name: "Synthetic",
      agent_type: kind.agent,
      agent_key_hash: createHash("sha256").update(KEY).digest("hex"),
      last_heartbeat: NOW,
      metadata: { version_info: { version: "1.0.0" } },
    }],
    admin_config: Object.entries(kind.settings ?? {}).map(([key, value]) => ({ key, value })),
    ...kind.tables,
  });
  db.rpcs.agent_registrations_apply_metadata = ({ p_set }) => Object.assign(db.rows("agent_registrations")[0].metadata as Json, p_set);
  db.rpcs.dam_asset_path_candidates = () => ["art/one.ai"];
  db.rpcs.count_style_guide_crawl_seen = () => 0;
}
const commands = async () => (await agentCall("heartbeat", { agent_id: "agent-1", counters })).commands;

beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => "synthetic" } });
  await import("../agent-api/index.ts");
  agentApi = state.handler;
  await import("../admin-api/index.ts");
  adminApi = state.handler;
}, 60_000);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
  vi.stubGlobal("Deno", { env: { get: () => "synthetic" } });
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(Object.entries(KINDS))("%s", (_name, kind) => {
  it("tells the agent nothing when no request waits", async () => {
    database(kind);
    expect(await commands()).toEqual(idle(kind.agent));
    if (kind.claim) expect(await agentCall(kind.claim.action, kind.claim.body)).toEqual(kind.claim.none);
  });

  it("hands out a waiting request, takes the agent's reports and then has nothing more", async () => {
    database(kind);
    const [action, body] = kind.ask;
    const answer = await adminCall(action, body);
    let id = answer.request_id as string;
    expect(await commands()).toEqual({ ...idle(kind.agent), ...kind.commands?.(id) });
    if (kind.claim) {
      const reply = await agentCall(kind.claim.action, kind.claim.body);
      expect(reply).toEqual(kind.claim.waiting(id));
      id ??= (reply.request as Json | undefined)?.request_id as string;
    }
    for (const [report, message, reply] of kind.reports(id)) expect(await agentCall(report, message), report).toEqual(reply);
    expect(await commands()).toEqual(idle(kind.agent));
    if (kind.claim) expect(await agentCall(kind.claim.action, kind.claim.body)).toEqual(kind.claim.none);
  });
});

it("restore payload is computed by the server", async () => {
  database(KINDS.SNAPSHOT_RESTORE);
  const [action, body] = KINDS.SNAPSHOT_RESTORE.ask;
  await expect(adminCall(action, { ...body, source_path: "../elsewhere/one.ai" })).rejects.toThrow("not one of this file's known locations");
  expect(await commands()).toEqual(idle("bridge"));
  await adminCall(action, { ...body, destination_dir: "../elsewhere" });
  expect(await commands()).toMatchObject({ snapshot_restore: { source_path: "art/one.ai", destination_dir: "art" } });
});

it("a cancelled hygiene scan tells the agent to stop", async () => {
  database(KINDS.HYGIENE_SCAN);
  await adminCall("trigger-hygiene-scan");
  const { request } = await agentCall("claim-hygiene-scan");
  await adminCall("stop-hygiene-scan");
  const report = { findings: [], session_id: (request as Json).request_id, progress: hygieneProgress(5) };
  const stopped = { ok: true, inserted: 0, cancelled: true };
  expect(await agentCall("report-hygiene-findings", { ...report, done: false })).toEqual(stopped);
  expect(await agentCall("report-hygiene-findings", { ...report, done: true, error: "Scan cancelled by user" })).toEqual(stopped);
});
