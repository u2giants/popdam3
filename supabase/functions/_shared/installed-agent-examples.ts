/**
 * Test support, not deployed: what the agent versions in use send, and the reply fields
 * they read (#2108). installed-agents.test.ts sends each message to the real server.
 *
 * `send` is the message as that version's code writes it. `reads` holds only the reply
 * fields that version's code uses, with the value the test's settings must give; a field
 * nobody reads does not belong here. Commands that wait for an agent are covered by
 * agent-requests.contract.test.ts. Every value is invented.
 *
 * When an agent version is released, add it to INSTALLED_AGENTS. Reuse the messages when
 * its api-client.ts did not change:
 *
 *   { agent: "bridge", version: "1.18.0", commit: "abc1234", messages: { ...BRIDGE_1_17_25, "check-in": {...} } }
 *
 * Remove a version only when Settings shows no agent on it. If a server change makes a
 * test fail here, change the server, not the example.
 */

import { expect } from "vitest";

type Json = Record<string, unknown>;

export interface MessageExample {
  action: string;
  send: Json;
  reads: Json;
}

export interface InstalledAgent {
  agent: "bridge" | "windows-render";
  version: string;
  /** The version was built from this commit. */
  commit: string;
  messages: Record<string, MessageExample>;
}

const DATE = "2026-05-01T06:00:00.000Z";

/** Both agents take their AI settings the same way. */
const AI_SETTINGS = {
  anthropic_api_key: "",
  google_ai_api_key: "",
  openai_api_key: "synthetic-openai",
  openrouter_api_key: "",
  scaledown_api_key: "",
  straitly_api_key: "synthetic-straitly",
  openai_route: "openrouter",
  // An agent keeps an old key when this is missing, and clears it when the key is "" here.
  key_status: { openai: "ok", straitly: "ok", anthropic: "missing" },
  key_errors: { anthropic: expect.any(String) },
  models: [],
  ai_task_models: { pdf_extraction: "openai/synthetic-1", pdf_extraction_fallback: "openai/synthetic-2" },
  pdf_extraction: { ai_vision_model_id: "openai/synthetic-1" },
  model_pool: { openrouter: ["openai/synthetic-1", "openai/synthetic-2"] },
};

const UPLOAD_SETTINGS = {
  key: "synthetic-key",
  secret: "synthetic-value",
  bucket: "synthetic-bucket",
  region: "test1",
  endpoint: "https://spaces.example.test",
};

const file = {
  relative_path: "Decor/Synthetic/ Sheet A.ai",
  filename: " Sheet A.ai",
  file_type: "ai",
  file_size: 10,
  modified_at: DATE,
  file_created_at: null,
  quick_hash: "hash-1",
  quick_hash_version: 1,
  nas_volume: "volume-1",
  nas_ino: "123456",
  content_sha256: "sha-1",
  thumbnail_url: "https://example.test/a.jpg",
  hires_url: "https://example.test/a-large.jpg",
  width: 800,
  height: 600,
  skip_move_detection: false,
};
const licensing = { unresolved_licensor: false, unresolved_property: false };

const guideFile = {
  root_label: "guides",
  relative_path: "licensor/property/Guide One/page 1.pdf",
  directory_path: "licensor/property/Guide One",
  filename: "page 1.pdf",
  basename_no_ext: "page 1",
  file_extension: "pdf",
  property_folder: "property",
  style_guide_folder: "Guide One",
  normalized_name: "page_1",
  normalized_style_guide_folder: "guide_one",
  size_bytes: 10,
  modified_at: DATE,
  thumbnail_url: null,
  thumbnail_error: null,
};

const tiffJob = { id: "tiff-1", relative_path: "Decor/Synthetic/Sheet B.tif", file_created_at: DATE, mode: "test" };

const BRIDGE_1_17_25: InstalledAgent["messages"] = {
  "check-in": {
    action: "heartbeat",
    send: {
      agent_id: "agent-1",
      counters: { files_checked: 5, candidates_found: 2, ingested_new: 1, errors: 0 },
      version_info: { image_tag: "stable", version: "1.17.25", build_sha: "abc1234" },
      diagnostics: {
        mount_root_path: "/mnt/test",
        scan_roots: ["/mnt/test/art"],
        mount_root_exists: true,
        readable_roots: ["/mnt/test/art"],
        unreadable_roots: [],
        scan_roots_readable: true,
        marker_statuses: {},
        activity: null,
      },
      log_tail: ["a line"],
    },
    reads: {
      config: {
        do_spaces: UPLOAD_SETTINGS,
        scanning: {
          container_mount_root: "/mnt/test",
          nas_host_path: "/host/test",
          roots: ["/mnt/test/art"],
          batch_size: 25,
          scan_min_date: "2020-01-01",
          ingestion_rules: [{ id: "rule-1" }],
        },
        resource_guard: { concurrency: 3 },
        auto_scan: { enabled: true, interval_hours: 4 },
        windows_render_mode: "primary",
        windows_render_policy: {
          mode: "shared",
          shared_percent: 50,
          shared_types: ["psd", "ai", "pdf"],
          shared_min_mb: 10,
          require_windows_healthy: true,
          max_pending_jobs: 20,
          final_fallback_on_local_failure: true,
        },
        windows_healthy: true,
        pending_render_jobs: 1,
        style_guide_scanning: { roots: ["/mnt/test/guides"] },
        nas_file_activity: { url: "https://activity.example.test", token: "synthetic" },
        ai: AI_SETTINGS,
      },
      commands: { force_scan: false, abort_scan: false, trigger_pdf_backfill: false },
    },
  },
  "ask which files changed": {
    action: "check-changed",
    send: {
      files: [
        { relative_path: "art/new.ai", modified_at: DATE, file_size: 1 },
        { relative_path: "art/edited.ai", modified_at: DATE, file_size: 2 },
        { relative_path: "art/same.ai", modified_at: DATE, file_size: 1, hires_backfill_eligible: true },
        { relative_path: "art/no-picture.ai", modified_at: DATE, file_size: 1 },
        { relative_path: "art/no-large-picture.ai", modified_at: DATE, file_size: 1, hires_backfill_eligible: true },
      ],
    },
    reads: {
      changed: ["art/new.ai", "art/edited.ai"],
      old_sheets: [],
      needs_thumbnail: ["art/no-picture.ai", "art/no-large-picture.ai"],
      existing_content_identities: [
        { relative_path: "art/same.ai", filename: "same.ai", quick_hash: "hash-same" },
        { relative_path: "art/no-picture.ai", filename: "no-picture.ai", quick_hash: "hash-none" },
        { relative_path: "art/no-large-picture.ai", filename: "no-large-picture.ai", quick_hash: "hash-small" },
      ],
      existing_thumbnails: [
        { relative_path: "art/edited.ai", quick_hash: "hash-edited", thumbnail_url: "https://example.test/e.jpg" },
        // Without has_content_hash the bridge reads the whole file again.
        { relative_path: "art/no-large-picture.ai", quick_hash: "hash-small", thumbnail_url: "https://example.test/n.jpg", has_content_hash: true },
      ],
    },
  },
  "take in a new file": {
    action: "ingest",
    // A second copy in one scan, so the server must not treat it as moved.
    send: { ...file, relative_path: "Decor/Synthetic/Copy/ Sheet A.ai", skip_move_detection: true },
    reads: {
      action: "created",
      asset_id: "assets-1",
      stale_candidates: [{ id: "asset-1", relative_path: file.relative_path }],
      licensing,
    },
  },
  "take in a known file": { action: "ingest", send: file, reads: { action: "updated", asset_id: "asset-1", licensing } },
  "take in a moved file": {
    action: "ingest",
    send: { ...file, relative_path: "Decor/Synthetic/Moved/ Sheet A.ai" },
    reads: { action: "moved", asset_id: "asset-1", licensing },
  },
  "take in a file without a picture": {
    action: "ingest",
    send: {
      ...file,
      thumbnail_url: undefined,
      hires_url: undefined,
      width: undefined,
      height: undefined,
      thumbnail_error: "deferred_to_windows_agent",
    },
    reads: { action: "updated", asset_id: "asset-1" },
  },
  // The server said it has the full hash, so the bridge leaves it out.
  "take in a file again without its full hash": {
    action: "ingest",
    send: {
      ...file,
      content_sha256: undefined,
      thumbnail_url: undefined,
      hires_url: undefined,
      width: undefined,
      height: undefined,
      thumbnail_error: "deferred_to_windows_agent",
    },
    reads: { action: "updated", asset_id: "asset-1" },
  },
  "ask for a thumbnail": {
    action: "queue-render",
    send: { asset_id: "asset-new", reason: "no_pdf_compat" },
    reads: { job_id: "render_queue-1" },
  },
  "ask for a style guide crawl": {
    action: "claim-style-guide-crawl",
    send: {},
    reads: { run_id: "style_guide_crawl_runs-1", roots: ["/mnt/test/guides"] },
  },
  "report crawled files": {
    action: "complete-style-guide-crawl",
    send: { run_id: "run-1", files: [guideFile], done: false },
    reads: { ok: true },
  },
  "end a crawl": {
    action: "complete-style-guide-crawl",
    send: { run_id: "run-1", files: [guideFile], done: true, total_files: 1 },
    // Without `state` the bridge would take the crawl as finished.
    reads: { state: "reconciling", retry_after_ms: expect.any(Number) },
  },
  "ask for the TIFF job it left unfinished": {
    action: "claim-tiff-job",
    send: { batch_size: 1, after_start: true },
    // Without interrupted the bridge would compress the file again and not put the original back.
    reads: { jobs: [tiffJob], interrupted: true },
  },
  "ask for a TIFF job": {
    action: "claim-tiff-job",
    send: { batch_size: 1, after_start: false },
    reads: { jobs: [tiffJob] },
  },
  "finish a TIFF job": {
    action: "complete-tiff-job",
    send: {
      job_id: "tiff-1",
      mode: "test",
      success: true,
      new_file_size: 5,
      new_filename: "Sheet B.tif",
      new_file_modified_at: DATE,
      new_file_created_at: DATE,
      original_backed_up: true,
      original_deleted: false,
    },
    reads: { ok: true },
  },
  "report a failed TIFF job": {
    action: "complete-tiff-job",
    send: { job_id: "tiff-1", mode: "test", success: false, error: "synthetic" },
    reads: { ok: true },
  },
  "report an update check": {
    action: "report-update-status",
    send: { current_digest: "sha256:a", latest_digest: "sha256:b", update_available: true, checked_tag: "stable", checked_at: DATE },
    reads: { ok: true },
  },
  "report a started update": {
    action: "report-update-status",
    send: { status: "updating", started_at: DATE, container_id: "synthetic" },
    reads: { ok: true },
  },
  "report a failed update": {
    action: "report-update-status",
    send: { status: "failed", error: "synthetic", started_at: DATE, failed_at: DATE },
    reads: { ok: true },
  },
};

const windowsCheckIn: Json = {
  agent_id: "agent-1",
  counters: {},
  health: { healthy: true, nasHealthy: true, lastPreflightError: null, lastPreflightAt: DATE },
  version_info: {
    version: "0.17.7.279",
    build_sha: "abc1234",
    update_available: false,
    latest_version: "0.17.7.279",
    last_update_check: DATE,
    updating: false,
    update_error: null,
    runtime_id: "runtime-1",
    node_version: "24.0.0",
    installer_needed: false,
  },
  log_tail: ["a line"],
  ocr_indra: { state: "ready", python: "python", models_dir: "models", detail: null, checked_at: DATE },
};
const windowsConfig = {
  do_spaces: UPLOAD_SETTINGS,
  windows_agent: {
    nas_host: "nas.example.test",
    nas_share: "art",
    nas_username: "synthetic-user",
    nas_password: "synthetic-value",
    nas_mount_path: "Z:",
    sg_nas_host: "guides.example.test",
    sg_nas_share: "guides",
    sg_nas_mount_path: "Y:",
    sg_nas_username: "synthetic-guide-user",
    sg_nas_password: "synthetic-guide-value",
    render_concurrency: 2,
  },
  ai: AI_SETTINGS,
};
/** Two minutes after the test's time; the server accepts at most five. */
const PAUSE = { nonce: "a".repeat(32), expires_at: Date.parse("2026-06-01T12:02:00.000Z") };
const NO_COMMANDS = expect.toSatisfy((commands) => Object.keys(commands as object).length === 0, "is empty");
const updateReport = (status: string, error?: string): MessageExample => ({
  action: "report-update-status",
  send: { agent_id: "agent-1", status, old_version: "0.17.7.278", new_version: "0.17.7.279", error },
  reads: { ok: true },
});

const WINDOWS_0_17_7_279: InstalledAgent["messages"] = {
  "check-in": {
    action: "heartbeat",
    send: windowsCheckIn,
    reads: {
      config: windowsConfig,
      commands: {
        trigger_update: true,
        force_apply_update: true,
        force_restart: true,
        force_stop_jobs: true,
        repair_pairing_code: "synthetic-code",
        trigger_pdf_backfill: false,
        trigger_popsg_pdf_backfill: false,
      },
    },
  },
  // Sent once at start, before the version and the log are known.
  "first check-in": {
    action: "heartbeat",
    send: { ...windowsCheckIn, version_info: undefined, log_tail: undefined },
    reads: { config: windowsConfig },
  },
  "check-in during a pause": {
    action: "heartbeat",
    send: { ...windowsCheckIn, command_deferral: PAUSE },
    // The commands must wait: the agent drops what it gets while paused.
    reads: { config: windowsConfig, command_deferral: PAUSE, commands: NO_COMMANDS },
  },
  "ask for a thumbnail job": {
    action: "claim-render",
    send: { agent_id: "agent-1" },
    reads: {
      job: {
        job_id: "job-1",
        asset_id: "asset-1",
        relative_path: file.relative_path,
        file_type: "ai",
        filename: file.filename,
        file_size: 10,
        modified_at: DATE,
      },
    },
  },
  "finish a thumbnail": {
    action: "complete-render",
    send: {
      job_id: "job-1",
      success: true,
      thumbnail_url: "https://example.test/b.jpg",
      hires_url: "https://example.test/b-large.jpg",
      width: 800,
      height: 600,
    },
    reads: { ok: true },
  },
  "report a failed thumbnail": {
    action: "complete-render",
    send: { job_id: "job-1", success: false, error: "synthetic" },
    reads: { ok: true },
  },
  "save the second page": {
    action: "update-asset",
    send: { asset_id: "asset-1", pdf_page2_url: "https://example.test/p2.jpg" },
    reads: { ok: true },
  },
  "ask for a style guide thumbnail job": {
    action: "claim-sg-render",
    send: { agent_id: "agent-1" },
    reads: {
      job: { job_id: "sg-job-1", style_guide_file_id: "guide-1", relative_path: guideFile.relative_path, file_type: "pdf", filename: "page 1.pdf" },
    },
  },
  "finish a style guide thumbnail": {
    action: "complete-sg-render",
    send: { job_id: "sg-job-1", success: true, thumbnail_url: "https://example.test/g.jpg" },
    reads: { ok: true },
  },
  "report a failed style guide thumbnail": {
    action: "complete-sg-render",
    send: { job_id: "sg-job-1", success: false, error: "synthetic" },
    reads: { ok: true },
  },
  "ask for the newest version": {
    action: "get-latest-build",
    send: { agent_type: "windows-render" },
    reads: {
      latest_version: "0.18.0.1",
      download_url: "https://example.test/agent.zip",
      checksum_sha256: "c".repeat(64),
      runtime_id: "runtime-1",
    },
  },
  "report a started update": updateReport("restarting"),
  "report a finished update": updateReport("completed"),
  "report a failed update": updateReport("failed", "synthetic"),
  "report an update that was undone": updateReport("rolled_back", "synthetic"),
  "report that the installer is needed": updateReport("installer_required", "synthetic"),
};

/** The same messages from a later version that changed none of them. */
function sameMessages(messages: InstalledAgent["messages"], version: string): InstalledAgent["messages"] {
  const checkIn = messages["check-in"];
  return {
    ...messages,
    "check-in": { ...checkIn, send: { ...checkIn.send, version_info: { ...checkIn.send.version_info as Json, version } } },
  };
}

/** From 0.17.7.281 it asks for the inside pages too, and is told what the cover said. */
const WINDOWS_0_17_7_282: InstalledAgent["messages"] = {
  ...sameMessages(WINDOWS_0_17_7_279, "0.17.7.282"),
  "ask for style guide PDFs to read": {
    action: "claim-style-guide-pdf-text",
    send: { agent_id: "agent-1", inside_pages: true },
    reads: {
      jobs: [{
        style_guide_file_id: "guide-1",
        relative_path: guideFile.relative_path,
        content_identity: "guide-hash-1",
        cover: { extracted_text: "Synthetic cover", extraction_method: "ocr_text", page_count: 12 },
      }],
    },
  },
};

export const INSTALLED_AGENTS: InstalledAgent[] = [
  { agent: "bridge", version: "1.17.25", commit: "51dbee3c1", messages: BRIDGE_1_17_25 },
  { agent: "bridge", version: "1.17.26", commit: "bf693efeb", messages: sameMessages(BRIDGE_1_17_25, "1.17.26") },
  { agent: "windows-render", version: "0.17.7.279", commit: "3940fe89b", messages: WINDOWS_0_17_7_279 },
  { agent: "windows-render", version: "0.17.7.282", commit: "f989fb438", messages: WINDOWS_0_17_7_282 },
];
