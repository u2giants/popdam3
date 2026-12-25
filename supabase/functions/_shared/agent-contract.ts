/**
 * Every message between the server (agent-api) and the two agents, as it is today (#2108).
 *
 * Types and plain data only: the server runs this in Deno, the agents in Node.
 *
 * How to read a type:
 * - A request says what the server accepts. A field is required only when the server
 *   refuses the message without it; the comment says what a missing one means.
 * - A reply says what the server sends when it answers `ok: true`. Every refusal is a
 *   `RefusedReply` with an HTTP error status. The server may add reply fields; an agent
 *   ignores the ones it does not know.
 * - Installed agents are older than the server. Never rename or remove a field one reads.
 *
 * agent-contract.test.ts compares AGENT_MESSAGES with the running router and with the
 * table in docs/API_CONTRACTS.md.
 */

// ── Shared pieces ───────────────────────────────────────────────────

export type AgentType = "bridge" | "windows-render";

export interface OkReply {
  ok: true;
}

/**
 * Any refusal or failure. Two report-snapshot refusals leave `ok` out. Status 401 means the
 * key is not accepted; agents slow down on it. A database error is 500 and may be retried.
 */
export interface RefusedReply {
  ok?: false;
  error: string;
}

/** Counters an agent keeps. The server stores them as sent and reads only a few by name. */
export type AgentCounters = Record<string, unknown>;

export interface AssetRef {
  id: string;
  relative_path: string;
}

/** Who the file's licensor and property are, as ERP says. */
export interface LicensingReply {
  licensor_id: string | null;
  property_id: string | null;
  licensor_code: string | null;
  licensor_name: string | null;
  property_code: string | null;
  property_name: string | null;
  unresolved_licensor: boolean;
  unresolved_property: boolean;
  reason: string | null;
  /** Absent or null when ERP does not know the item. */
  is_licensed?: boolean | null;
}

// ── Sign-in and pairing ─────────────────────────────────────────────

/** Refreshes the agent's own record; it never creates one or changes a key. */
export interface RegisterRequest {
  agent_name: string;
  /** Must match the type the key was issued for. */
  agent_type: AgentType;
  /** Sent, not read: the key is taken from the x-agent-key header. */
  agent_key?: string;
}
export interface RegisterReply extends OkReply {
  agent_id: string;
}

export interface PairRequest {
  /** One-time code made by an administrator. */
  pairing_code: string;
  agent_name?: string | null;
}
export interface PairReply extends OkReply {
  agent_id: string;
  /** The permanent key. It is sent once, here. */
  agent_key: string;
  agent_type: AgentType;
}

/** Old name of `pair`. Its token is a pairing code. */
export interface BootstrapRequest {
  bootstrap_token: string;
  agent_name?: string | null;
}

// ── Check-in ────────────────────────────────────────────────────────

/** Asks the server to hold back commands during a short maintenance step (Windows only). */
export interface CommandDeferral {
  /** 32 lower-case hexadecimal characters. */
  nonce: string;
  /** Milliseconds since 1970, at most five minutes ahead. */
  expires_at: number;
}

export interface HeartbeatRequest {
  /** Sent, not read: the agent is known by its key. */
  agent_id?: string;
  counters?: AgentCounters;
  /** Absent when all is well. */
  last_error?: string | null;
  version_info?: {
    /** Bridge only. */
    image_tag?: string | null;
    version?: string | null;
    build_sha?: string | null;
    /** Windows only, from here on. */
    update_available?: boolean | null;
    latest_version?: string | null;
    last_update_check?: string | null;
    updating?: boolean;
    update_error?: string | null;
    runtime_id?: string | null;
    node_version?: string | null;
    installer_needed?: boolean | null;
  };
  /** The last 50 lines are kept. */
  log_tail?: string[];
  /** Bridge only: mount and folder checks, stored as sent. */
  diagnostics?: Record<string, unknown>;
  /** Windows only. */
  health?: {
    healthy?: boolean;
    nasHealthy?: boolean;
    lastPreflightError?: string | null;
    lastPreflightAt?: string | null;
  };
  /** Windows only: text recognition status, stored as sent. The server reads `state`. */
  ocr_indra?: {
    state: string;
    python?: string | null;
    models_dir?: string | null;
    detail?: string | null;
    checked_at?: string;
  };
  /** Windows only. An invalid one is ignored and commands are delivered as usual. */
  command_deferral?: CommandDeferral;
}

export interface WindowsRenderPolicy {
  mode: "fallback_only" | "shared" | "primary";
  shared_percent: number;
  shared_types: ("psd" | "ai" | "pdf")[];
  shared_min_mb: number;
  require_windows_healthy: boolean;
  max_pending_jobs: number;
  final_fallback_on_local_failure: boolean;
}

export interface HeartbeatConfig {
  do_spaces: {
    /** Empty when not set, as is `secret`. */
    key: string;
    secret: string;
    bucket: string;
    region: string;
    endpoint: string;
    public_base_url: string;
  };
  scanning: {
    container_mount_root: string;
    nas_host_path: string;
    roots: string[];
    batch_size: number;
    scan_min_date: string | null;
    allowed_subfolders: string[];
    /** The ingestion rules an administrator saved; checked by the agent. */
    ingestion_rules: unknown;
    adaptive_polling: { idle_seconds: number; active_seconds: number };
  };
  /** The active schedule's limits, else the defaults. */
  resource_guard: { cpu_percentage_limit: number; memory_limit_mb: number; concurrency: number };
  auto_scan: { enabled: boolean; interval_hours: number };
  windows_render_mode: string;
  /** Bridge only, else null. Holds a secret. */
  nas_file_activity: { url?: string; token?: string } | null;
  windows_render_policy: WindowsRenderPolicy | null;
  windows_healthy: boolean;
  pending_render_jobs: number;
  /** All blank for a bridge. Holds secrets. */
  windows_agent: {
    nas_host: string;
    nas_share: string;
    nas_username: string;
    nas_password: string;
    nas_mount_path: string;
    sg_nas_host: string;
    sg_nas_share: string;
    sg_nas_mount_path: string;
    sg_nas_username: string;
    sg_nas_password: string;
    /** 0 when not set. */
    render_concurrency: number;
  };
  /** Empty for a Windows agent, as are all bridge-only settings. */
  style_guide_scanning: { roots: string[] };
  helper_root_mappings: Array<{ root_id: string; display_name: string; server_path: string }>;
  ai: {
    /** Provider keys; "" means unavailable, and `key_status` says why. */
    anthropic_api_key: string;
    google_ai_api_key: string;
    openai_api_key: string;
    openrouter_api_key: string;
    openai_route: "direct" | "openrouter";
    scaledown_api_key: string;
    straitly_api_key: string;
    /** Per provider: ok, missing, unseal_failed, no_secret or rpc_failed. */
    key_status: Record<string, string>;
    /** Only the providers that are not ok. */
    key_errors: Record<string, string>;
    /** Retired, always empty. Kept because released agents read it. */
    models: Array<{ id: string; provider: string; apiModel: string; capabilities: string[] }>;
    /** Chosen model per task. "" when the choice is refused. */
    ai_task_models: Record<string, string>;
    pdf_extraction: { ai_vision_model_id: string } | null;
    /** Allowed models per provider. Null when unreadable: every model is then refused. */
    model_pool: Record<string, string[]> | null;
    model_pool_refusals: string[];
  };
}

/** `commands` is empty while a command deferral is accepted. An absent command means no. */
export interface HeartbeatCommands {
  force_scan?: boolean;
  scan_session_id?: string | null;
  abort_scan?: boolean;
  test_paths?: { request_id: string; container_mount_root: string; scan_roots: string[] } | null;
  /** An empty path lists the scan folders. */
  browse_dir?: { request_id: string; path: string } | null;
  /** Bridge only. */
  snapshot_versions?: { request_id: string; candidates: string[] } | null;
  /** Bridge only. */
  snapshot_restore?: { request_id: string; snapshot: string; source_path: string; destination_dir: string } | null;
  check_update?: boolean;
  apply_update?: boolean;
  trigger_update?: boolean;
  force_restart?: boolean;
  force_apply_update?: boolean;
  force_stop_jobs?: boolean;
  /** Windows only. Works once. */
  repair_pairing_code?: string | null;
  trigger_style_guide_crawl?: boolean;
  trigger_pdf_text_sample?: true;
  pdf_text_sample_assets?: unknown[];
  /** The server gives the two audit commands to Windows agents only. */
  audit_compat_thumbnails?: true;
  audit_compat_preview?: true;
  trigger_ai_sentinel_scan?: true;
  ai_sentinel_scan_assets?: unknown[];
  trigger_blank_thumb_cleanup?: true;
  blank_thumb_cleanup_assets?: unknown[];
  trigger_pdf_backfill?: boolean;
  /** Windows only. */
  trigger_popsg_pdf_backfill?: boolean;
}

export interface HeartbeatReply extends OkReply {
  config: HeartbeatConfig;
  /** The accepted deferral, repeated. Absent when none was accepted. */
  command_deferral?: CommandDeferral;
  commands: HeartbeatCommands;
}

// ── Updates ─────────────────────────────────────────────────────────

/** Unknown fields are dropped. A text over its limit is refused, except `error`, which is cut. */
export interface ReportUpdateStatusRequest {
  /** Sent, not read. */
  agent_id?: string;
  status?: "updating" | "restarting" | "completed" | "failed" | "rolled_back" | "installer_required" | null;
  error?: string | null;
  old_version?: string | null;
  new_version?: string | null;
  current_digest?: string | null;
  latest_digest?: string | null;
  checked_tag?: string | null;
  container_id?: string | null;
  checked_at?: string | null;
  started_at?: string | null;
  failed_at?: string | null;
  update_available?: boolean | null;
}

export interface GetLatestBuildRequest {
  /** "bridge", else the Windows build. */
  agent_type?: string | null;
}
export interface GetLatestBuildReply extends OkReply {
  /** "0.0.0" when no build is recorded. */
  latest_version: string;
  download_url: string;
  checksum_sha256: string;
  release_notes: string;
  published_at: string | null;
  /** Absent when no build is recorded. */
  runtime_id?: string | null;
}

/** Signed in with the x-deploy-key header. */
export interface NotifyBuildRequest {
  agent_type?: string | null;
  version: string;
  download_url: string;
  checksum_sha256?: string | null;
  installer_url?: string | null;
  commit_sha?: string | null;
}
export interface NotifyBuildReply extends OkReply {
  config_key: string;
  version: string;
}

// ── Scanning and intake ─────────────────────────────────────────────

export interface CheckChangedRequest {
  /** 1 to 500 files. */
  files: Array<{
    relative_path: string;
    modified_at: string;
    file_size: number;
    /** Only an explicit false keeps an unchanged file out of the large-picture backfill. */
    hires_backfill_eligible?: boolean;
  }>;
}
export interface CheckChangedReply extends OkReply {
  /** New files, and files whose size or date differs. */
  changed: string[];
  /** Files older than the scan cutoff that may still be taken in. */
  old_sheets: string[];
  /** Unchanged files that need a new picture. */
  needs_thumbnail: string[];
  existing_content_identities: Array<{ relative_path: string; filename: string; quick_hash: string }>;
  existing_thumbnails: Array<{ relative_path: string; quick_hash: string; thumbnail_url: string }>;
}

export interface IngestRequest {
  relative_path: string;
  /** Exactly as on disk, spaces included. */
  filename: string;
  file_type: "psd" | "ai" | "pdf" | "png" | "jpg";
  /** Missing counts as 0. */
  file_size?: number | null;
  modified_at: string;
  /** Missing: modified_at is stored instead. */
  file_created_at?: string | null;
  /** A sampled hash: a hint, never proof that two files are the same. */
  quick_hash: string;
  /** Missing counts as 1. */
  quick_hash_version?: number | null;
  /** True when this scan already saw the same hash and name, so a copy is not read as a move. */
  skip_move_detection?: boolean;
  /** The file's identity on its volume. The number travels as text. */
  nas_volume?: string | null;
  nas_ino?: string | number | null;
  /** Hash of the whole file. Null clears the stored one; absent keeps it. */
  content_sha256?: string | null;
  thumbnail_url?: string | null;
  /** Stored only together with a new thumbnail_url. */
  hires_url?: string | null;
  thumbnail_error?: string | null;
  width?: number | null;
  height?: number | null;
  pdf_page2_url?: string | null;
}
export type IngestReply =
  & OkReply
  & (
    | {
      action: "created";
      asset_id: string;
      licensing: LicensingReply;
      /** Up to 20 live copies; the bridge checks each on disk. */
      stale_candidates: AssetRef[];
      /** Always true; no agent reads it. */
      needs_group_rebuild: true;
    }
    | { action: "updated" | "moved"; asset_id: string; licensing: LicensingReply }
    /** Not taken in: no asset_id. */
    | { action: "skipped" | "rejected_subfolder" | "noop"; reason: string }
    /** An excluded folder: no action at all. */
    | { skipped: true; reason: "excluded_path"; id: null }
  );

export interface RetireStaleAssetRequest {
  /** The record to hide. */
  asset_id: string;
  surviving_asset_id: string;
  /** The stale record's path, which the agent found to be gone. */
  confirmed_absent_path: string;
}
export interface RetireStaleAssetReply extends OkReply {
  retired: boolean;
  /** Only when nothing was retired. */
  reason?: string;
}

export interface ListLiveAssetPathsRequest {
  after_id?: string | null;
}
export interface ListLiveAssetPathsReply extends OkReply {
  /** Up to 1000, in order of id. */
  assets: Array<AssetRef & { file_missing_at: string | null }>;
  /** Null on the last page. */
  next_after_id: string | null;
}

/** At least one of `assets` and `clear_missing_flags` must hold something. */
export interface RetireMissingAssetsRequest {
  /** At most 100. */
  assets?: Array<{ asset_id: string; confirmed_absent_path: string }>;
  /** Records whose file was seen again. At most 100. */
  clear_missing_flags?: string[];
  /** Every record this scan missed: none of them can prove a move. */
  scan_missing_ids?: string[] | null;
}
export interface RetireMissingAssetsReply extends OkReply {
  retired: number;
  /** Left in place because no surviving copy proved a move. */
  kept: number;
  flagged: number;
  cleared: number;
  /** Count per reason. */
  skipped: Record<string, number>;
  /** Set, with `error`, when the work stopped half way. */
  partial?: true;
  error?: string;
}

export interface ScanProgressRequest {
  session_id: string;
  /** Any text is stored; these are the ones agents send. */
  status: "running" | "completed" | "completed_with_warnings" | "completed_with_errors" | "failed";
  counters?: AgentCounters;
  current_path?: string | null;
  /** On a failure without one, the server writes a reason from the counters. */
  error?: string | null;
  skipped_dirs?: string[];
}
export interface ScanProgressReply extends OkReply {
  /** The scan had already ended, so a late "running" was dropped. */
  skipped?: "terminal_status_already_set";
}

export interface SaveCheckpointRequest {
  session_id: string;
  last_completed_dir: string;
}
export interface GetCheckpointReply extends OkReply {
  /** Null when there is none, or it is another agent's. */
  checkpoint: { session_id: string; last_completed_dir: string; saved_at: string; agent_id: string } | null;
}

export interface LoadAiIgnoreListReply extends OkReply {
  ignores: Array<{ relative_path: string; reason: string; snoozed_until: string | null }>;
}
export interface MarkAiIgnoredRequest {
  relative_path: string;
  reason: "no_pdf_compat" | "pdf_sibling";
}

/** Only the listed fields are stored; at least one is needed. */
export interface UpdateAssetRequest {
  asset_id: string;
  thumbnail_url?: unknown;
  thumbnail_error?: unknown;
  status?: unknown;
  tags?: unknown;
  width?: unknown;
  height?: unknown;
  artboards?: unknown;
  file_size?: unknown;
  ai_description?: unknown;
  scene_description?: unknown;
  workflow_status?: unknown;
  is_licensed?: unknown;
  licensor_id?: unknown;
  property_id?: unknown;
  asset_type?: unknown;
  art_source?: unknown;
  big_theme?: unknown;
  little_theme?: unknown;
  design_ref?: unknown;
  design_style?: unknown;
  /** The only one an agent sends. */
  pdf_page2_url?: unknown;
}
export interface AssetIdReply extends OkReply {
  asset_id: string;
}

export interface MoveAssetRequest {
  asset_id: string;
  new_relative_path: string;
  /** Missing: the name stays. */
  filename?: string | null;
}
export interface MoveAssetReply extends AssetIdReply {
  licensing: LicensingReply;
}

// ── Pictures (render jobs) ──────────────────────────────────────────

export interface QueueRenderRequest {
  asset_id: string;
  /** Sent, not stored. */
  reason?: string | null;
}
export interface QueueRenderReply extends OkReply {
  /** Null when skipped. */
  job_id: string | null;
  skipped?: true;
  reason?: string;
  already_queued?: true;
}

export interface ClaimRenderRequest {
  /** Sent, not read. */
  agent_id?: string;
  /** Missing counts as 1. */
  batch_size?: number;
}
export interface RenderJob {
  job_id: string;
  asset_id: string;
  /** The five file fields are null when the record is gone. */
  relative_path: string | null;
  file_type: string | null;
  filename: string | null;
  file_size: number | null;
  modified_at: string | null;
  attempts: number;
  lease_expires_at: string;
}
export interface ClaimRenderReply extends OkReply {
  /** The first of `jobs`. The Windows agent reads only this one. */
  job: RenderJob | null;
  jobs: RenderJob[];
}

export interface CompleteRenderRequest {
  job_id: string;
  /** Anything but true is a failure. */
  success?: boolean;
  thumbnail_url?: string | null;
  hires_url?: string | null;
  width?: number | null;
  height?: number | null;
  error?: string | null;
}
export interface CompleteRenderReply extends OkReply {
  /** Nothing was changed; `reason` says why. */
  noop?: true;
  reason?: string;
}

export interface SgRenderJob {
  job_id: string;
  style_guide_file_id: string;
  relative_path: string;
  /** Lower case, without a dot. */
  file_type: string;
  filename: string;
}
export interface ClaimSgRenderRequest {
  /** Sent, not read. */
  agent_id?: string;
}
export interface ClaimSgRenderReply extends OkReply {
  job: SgRenderJob | null;
}
export interface CompleteSgRenderRequest {
  job_id: string;
  success?: boolean;
  thumbnail_url?: string;
  error?: string;
  /** Not sent by the agent. Missing: the file of the job. */
  style_guide_file_id?: string;
}

// ── Answers to requests made in Settings ────────────────────────────

export interface ReportPathTestRequest {
  request_id: string;
  /** Stored as sent. */
  results: {
    mount_root_valid?: boolean;
    scan_root_results?: Array<{ path: string; valid: boolean; file_count?: number; error?: string }>;
  };
}

export interface ReportDirBrowseRequest {
  request_id: string;
  /** Missing counts as "". */
  path?: string | null;
  /** Stored as sent; empty on a failure. */
  entries: Array<{ name: string; is_dir: boolean; size?: number; modified?: string }>;
  error?: string | null;
}
export interface ReportDirBrowseReply extends OkReply {
  /** False when the request was no longer the pending one. */
  stored: boolean;
}

/** Every field besides request_id is stored as sent. */
export interface ReportSnapshotVersionsRequest {
  request_id: string;
  /** Whether the search worked. */
  ok?: boolean;
  error?: string;
  versions?: Array<Record<string, unknown>>;
  truncated?: boolean;
}
/** Every field besides request_id is stored as sent. */
export interface ReportSnapshotRestoreRequest {
  request_id: string;
  /** Whether the restore worked. */
  ok?: boolean;
  error?: string;
  restored_relative_path?: string;
  size?: number;
}
/** `ignored`: the request was no longer pending, so nothing was stored. */
export interface MaybeIgnoredReply extends OkReply {
  ignored?: true;
}

export interface SiblingScanJob {
  request_id: string;
  folder_path: string;
  extensions: string[];
}
export interface ClaimSiblingScanReply extends OkReply {
  request: SiblingScanJob | null;
}
export interface CompleteSiblingScanRequest {
  request_id: string;
  status: "completed" | "failed";
  /** Stored only on "completed". */
  images?: Array<{ filename: string; relative_path: string; file_size: number; thumbnail_url?: string }>;
  /** Stored only on "failed". */
  error_message?: string | null;
}

// ── TIFF files and file checks ──────────────────────────────────────

/** The stored request, claimed: the server sends back every field it holds. */
export interface StoredScanRequest {
  request_id?: string;
  status: "claimed";
  claimed_by: string;
  claimed_at: string;
  [stored: string]: unknown;
}
export interface ClaimStoredScanReply extends OkReply {
  request: StoredScanRequest | null;
}

export interface ReportTiffScanRequest {
  /** May be empty; at most 1000. One bad file refuses the message and ends the scan. */
  files: Array<{
    relative_path: string;
    filename: string;
    file_size: number;
    file_modified_at: string;
    file_created_at?: string | null;
    compression_type?: string;
  }>;
  session_id?: string | null;
  done?: boolean;
  /** "claimed" only marks the scan as started: any files sent with it are dropped. */
  status?: string | null;
  error?: string | null;
  progress?: Record<string, unknown>;
}
export type ReportTiffScanReply = OkReply & ({ status: "claimed" } | { inserted: number });

export interface ClaimTiffRequest {
  /** Sent, not read. */
  agent_id?: string;
  /** Missing: 1 for jobs (kept between 1 and 50), 50 for re-inspection (1 to 200). */
  batch_size?: number;
}
export interface ClaimTiffJobReply extends OkReply {
  jobs: Array<{
    id: string;
    relative_path: string;
    filename: string;
    file_size: number;
    file_modified_at: string;
    file_created_at: string | null;
    /** "test" or "process". */
    mode: string;
  }>;
}
export interface CompleteTiffJobRequest {
  job_id: string;
  success?: boolean;
  error?: string | null;
  /** Stored on success, when present. */
  new_file_size?: number;
  new_filename?: string;
  new_file_modified_at?: string;
  new_file_created_at?: string;
  original_backed_up?: boolean;
  original_deleted?: boolean;
  /** Not sent by the agent. */
  file_size?: number;
  /** Sent, not read, from here on. */
  error_code?: string;
  timestamp_restore_status?: string;
  creation_time_restored?: boolean;
  mtime_restored?: boolean;
  verification_details?: unknown;
}
export interface ClaimTiffReinspectReply extends OkReply {
  jobs: AssetRef[];
  /** False with no jobs means another agent holds the work. The agent does not read it. */
  done: boolean;
}
export interface CompleteTiffReinspectRequest {
  job_id: string;
  success?: boolean;
  new_file_modified_at?: string;
  new_file_created_at?: string | null;
  error?: string | null;
}

export interface ReportHygieneFindingsRequest {
  /** May be empty. */
  findings: Array<{
    relative_path: string;
    filename: string;
    check_type: string;
    /** Missing counts as "warning". */
    severity?: string;
    details?: Record<string, unknown>;
    /** Neither is sent by the agent. */
    asset_id?: string | null;
    found_by_agent?: string | null;
  }>;
  session_id?: string | null;
  done?: boolean;
  error?: string | null;
  progress?: Record<string, unknown>;
}
export interface ReportHygieneFindingsReply extends OkReply {
  inserted: number;
  /** The agent stops its scan when this is true. */
  cancelled: boolean;
}

// ── Style guides ────────────────────────────────────────────────────

export interface ClaimStyleGuideCrawlReply extends OkReply {
  /** Null when there is nothing to crawl; the other two fields are then absent. */
  run_id: string | null;
  roots?: string[];
  /** The agent restarted and gets its earlier run back. It does not read this. */
  resumed?: true;
}

export interface StyleGuideFile {
  root_label: string;
  relative_path: string;
  directory_path: string;
  filename: string;
  basename_no_ext: string;
  /** A file whose type PopSG cannot show is dropped. */
  file_extension: string | null;
  property_folder?: string | null;
  style_guide_folder?: string | null;
  normalized_name: string;
  normalized_style_guide_folder?: string | null;
  size_bytes?: number | null;
  /** A date too far ahead is stored as empty. */
  modified_at?: string | null;
  /** Both sent, not read. */
  thumbnail_url?: string | null;
  thumbnail_error?: string | null;
}
export interface CompleteStyleGuideCrawlRequest {
  run_id: string;
  files?: StyleGuideFile[];
  /** True on the last call, and on each repeat the server asks for. */
  done?: boolean;
  /** Missing counts as 0, and a finished crawl of 0 files fails. */
  total_files?: number;
  error?: string;
  inaccessible_roots?: string[];
}
export interface CompleteStyleGuideCrawlReply extends OkReply {
  /** Absent unless `done` was sent. On "reconciling" and "refreshing" the agent calls again. */
  state?: "reconciling" | "refreshing" | "completed" | "failed" | "attention_required";
  retry_after_ms?: number;
  counters?: Record<string, number>;
  error?: string;
}

export interface ClaimStyleGuidePdfTextRequest {
  /** Sent, not read. */
  agent_id?: string;
}
export interface ClaimStyleGuidePdfTextReply extends OkReply {
  /** Up to 10. */
  jobs: Array<{
    style_guide_file_id: string;
    root_label: string;
    relative_path: string;
    content_identity: string;
    attempts: number;
  }>;
  /** "running", "completed", "waiting_for_popdam", or the stored status. */
  status: string;
}
export interface TranscribeStyleGuidePdfPageRequest {
  style_guide_file_id: string;
  content_identity: string;
  image_base64: string;
  /** Must be a model chosen in Settings. */
  model: string;
}
export interface TranscribeReply extends OkReply {
  text: string;
}
export interface CompleteStyleGuidePdfTextRequest {
  /** 1 to 10. */
  results: Array<{
    style_guide_file_id: string;
    content_identity: string;
    status: "extracted" | "failed" | "skipped";
    extraction_method?: string | null;
    extracted_text?: string | null;
    page_count?: number | null;
    /** Required unless extracted. */
    terminal_reason?: string | null;
  }>;
}
export interface CompleteStyleGuidePdfTextReply extends OkReply {
  accepted: number;
  /** Results for a file that changed or was claimed again meanwhile. */
  refused: number;
}

// ── Text from PDF files ─────────────────────────────────────────────

export interface TranscribePdfPageRequest {
  asset_id: string;
  image_base64: string;
  /** Must be a model chosen in Settings. */
  model: string;
}

/** A Windows agent and a bridge may both ask. */
export interface ClaimPdfBackfillBatchReply extends OkReply {
  /** Up to 10. */
  assets: Array<{ id: string; filename: string; relative_path: string; needs_thumbnail: boolean }>;
  remaining: number;
  total: number;
  /** The agent goes on only while this is "running". */
  status: string;
  /** Only while already read files are being read again. The agent sends it back. */
  mode?: "indra_rescan";
}
export interface PdfTextResult {
  asset_id: string | null;
  filename: string;
  relative_path: string;
  extraction_method: string;
  extracted_text?: string | null;
  ocr_engine?: string | null;
  page_count?: number | null;
  char_count?: number;
  extraction_error?: string | null;
}
export interface CompletePdfBackfillBatchRequest {
  /** Missing or empty: nothing is done. */
  results?: Array<PdfTextResult & { sample_thumbnail_url?: string | null; asset_thumbnail_url?: string | null }>;
  mode?: string;
}
export interface CompletePdfBackfillBatchReply extends OkReply {
  remaining: number;
}
export interface PdfBackfillProgressRequest {
  processed?: number;
  total?: number;
  current_file?: string | null;
  current_step?: string | null;
}

export interface CompletePdfTextSampleRequest {
  /** Missing or empty: nothing is done, so the request stays open. */
  results?: Array<PdfTextResult & { thumbnail_url?: string | null; /** Sent, not read. */ skip_reason?: string }>;
}
export interface PdfTextSampleProgressRequest {
  processed?: number | null;
  total?: number | null;
  current_file?: string | null;
  current_step?: string | null;
  error?: string | null;
  /** Only the newest are kept. */
  file_results?: unknown[];
}
export interface PdfTextSampleProgressReply extends OkReply {
  ignored?: true;
  reason?: "no_active_request" | "already_completed";
}

// ── Checks on existing pictures ─────────────────────────────────────

export interface GetCompatAuditBatchRequest {
  after_id?: string | null;
  /** Old agents only. Not used when after_id is sent. */
  offset?: number | null;
}
export interface GetCompatAuditBatchReply extends OkReply {
  assets: Array<AssetRef & { thumbnail_url: string }>;
  batch_size: number;
}
export interface ClearCompatThumbnailsRequest {
  /** Missing or empty: nothing is done. */
  asset_ids?: string[];
}
export interface ClearCompatThumbnailsReply extends OkReply {
  cleared: number;
}
export interface CompleteCompatAuditRequest {
  scanned?: number | null;
  cleared?: number | null;
  error?: string | null;
}
export interface UpdateCompatAuditPreviewRequest {
  scanned?: number | null;
  /** Those found since the last report. Stored by id, so a repeat does no harm. */
  flagged?: Array<AssetRef & { thumbnail_url: string }>;
}
export interface CompleteCompatAuditPreviewRequest extends UpdateCompatAuditPreviewRequest {
  error?: string | null;
}

export interface CompleteAiSentinelScanRequest {
  results?: Array<{ asset_id: string; filename: string; relative_path: string; is_sentinel: boolean }>;
}
export interface CompleteAiSentinelScanReply extends OkReply {
  /** Both absent when no scan is stored. */
  found?: number;
  processed?: number;
}
export interface CompleteBlankThumbCleanupRequest {
  results?: Array<{ asset_id: string; thumbnail_url: string; file_type: string; relative_path: string; is_blank: boolean }>;
}
export interface CompleteBlankThumbCleanupReply extends OkReply {
  /** Both absent when no cleanup is stored. */
  processed?: number;
  cleaned?: number;
}

// ── Check-in of edited files ────────────────────────────────────────

export interface ClaimCheckinVerificationsRequest {
  /** Missing counts as 25; kept between 1 and 100. */
  limit?: number;
}
export interface ClaimCheckinVerificationsReply extends OkReply {
  items: Array<{
    checkout_id: string;
    relative_path: string | null;
    filename: string | null;
    expected_hash: string | null;
    expected_size: number | null;
    original_hash: string | null;
    original_size: number | null;
    verify_deadline_at: string | null;
    verify_attempts: number;
    already_flagged: boolean;
    resolve_due: boolean;
  }>;
}
export interface ReportCheckinVerificationRequest {
  checkout_id: string;
  outcome: "verified" | "not_ready" | "mismatch" | "resolved";
  final_hash?: string | null;
  final_size?: number | null;
  detail?: string;
  /** With "resolved": what is on the server now. */
  disk_state?: "matches_original" | "foreign" | "missing";
}
export interface ReportCheckinVerificationReply extends OkReply {
  checkout_id: string;
  status: string;
  /** The check-in had already ended, so nothing was changed. */
  noop?: true;
  resolution?: string;
  flagged?: boolean;
  redrive_requested?: boolean;
}

// ── Factory approval forms ──────────────────────────────────────────

export interface ClaimFactoryApprovalFormsRequest {
  /** Missing counts as 10; kept between 1 and 10. */
  limit?: number;
}
export interface ClaimFactoryApprovalFormsReply extends OkReply {
  forms: Array<{
    id: string;
    program: string;
    file_name: string | null;
    /** Works for 30 minutes. */
    download_url: string;
    attempts: number;
  }>;
}
/** A value that is too long or malformed is stored as empty, not refused. */
export interface CompleteFactoryApprovalFormRequest {
  form_id: string;
  ocr_text?: string | null;
  name?: string | null;
  number?: string | null;
  /** YYYY-MM-DD, as is issued_on. */
  expires_on?: string | null;
  issued_on?: string | null;
  form_reference?: string | null;
  aliases?: string[] | null;
  error?: string | null;
}

// ── Messages no agent sends ─────────────────────────────────────────

export interface ClaimRequest {
  /** Missing counts as 5. */
  batch_size?: number | null;
}
export interface ClaimReply extends OkReply {
  jobs: Array<Record<string, unknown>>;
}
export interface CompleteRequest {
  job_id: string;
  success?: boolean;
  error_message?: string | null;
}
export interface GetConfigRequest {
  /** Setting names. Those this agent type may not read are left out. */
  keys: string[];
}
export interface GetConfigReply extends OkReply {
  config: Record<string, unknown>;
}
export interface SetScanRootsRequest {
  scan_roots: unknown[];
}
export interface GetScanRootsReply extends OkReply {
  scan_roots: unknown[];
}
export interface IngestionProgressRequest {
  processed: number;
  total: number;
}
export interface ResetStaleRequest {
  /** Missing counts as 30. */
  timeout_minutes?: number | null;
}
export interface ResetStaleReply extends OkReply {
  reset_count: number;
}
export interface TriggerScanReply extends OkReply {
  request_id: string;
}

// ── The list ────────────────────────────────────────────────────────

/** A message with nothing in it but its name. */
export type NoFields = Record<never, never>;

/** Every message by the name sent in `action`. */
export interface AgentMessages {
  "register": { request: RegisterRequest; reply: RegisterReply };
  "pair": { request: PairRequest; reply: PairReply };
  "bootstrap": { request: BootstrapRequest; reply: PairReply };
  "heartbeat": { request: HeartbeatRequest; reply: HeartbeatReply };
  "report-update-status": { request: ReportUpdateStatusRequest; reply: OkReply };
  "get-latest-build": { request: GetLatestBuildRequest; reply: GetLatestBuildReply };
  "notify-build": { request: NotifyBuildRequest; reply: NotifyBuildReply };
  "check-changed": { request: CheckChangedRequest; reply: CheckChangedReply };
  "ingest": { request: IngestRequest; reply: IngestReply };
  "retire-stale-asset": { request: RetireStaleAssetRequest; reply: RetireStaleAssetReply };
  "list-live-asset-paths": { request: ListLiveAssetPathsRequest; reply: ListLiveAssetPathsReply };
  "retire-missing-assets": { request: RetireMissingAssetsRequest; reply: RetireMissingAssetsReply };
  "scan-progress": { request: ScanProgressRequest; reply: ScanProgressReply };
  "clear-checkpoint": { request: NoFields; reply: OkReply };
  "load-ai-ignore-list": { request: NoFields; reply: LoadAiIgnoreListReply };
  "mark-ai-ignored": { request: MarkAiIgnoredRequest; reply: OkReply };
  "update-asset": { request: UpdateAssetRequest; reply: AssetIdReply };
  "queue-render": { request: QueueRenderRequest; reply: QueueRenderReply };
  "claim-render": { request: ClaimRenderRequest; reply: ClaimRenderReply };
  "complete-render": { request: CompleteRenderRequest; reply: CompleteRenderReply };
  "claim-sg-render": { request: ClaimSgRenderRequest; reply: ClaimSgRenderReply };
  "complete-sg-render": { request: CompleteSgRenderRequest; reply: OkReply };
  "report-path-test": { request: ReportPathTestRequest; reply: OkReply };
  "report-dir-browse": { request: ReportDirBrowseRequest; reply: ReportDirBrowseReply };
  "report-snapshot-versions": { request: ReportSnapshotVersionsRequest; reply: MaybeIgnoredReply };
  "report-snapshot-restore": { request: ReportSnapshotRestoreRequest; reply: MaybeIgnoredReply };
  "claim-sibling-scan": { request: NoFields; reply: ClaimSiblingScanReply };
  "complete-sibling-scan": { request: CompleteSiblingScanRequest; reply: OkReply };
  "claim-tiff-scan": { request: NoFields; reply: ClaimStoredScanReply };
  "report-tiff-scan": { request: ReportTiffScanRequest; reply: ReportTiffScanReply };
  "claim-tiff-job": { request: ClaimTiffRequest; reply: ClaimTiffJobReply };
  "complete-tiff-job": { request: CompleteTiffJobRequest; reply: OkReply };
  "claim-tiff-reinspect": { request: ClaimTiffRequest; reply: ClaimTiffReinspectReply };
  "complete-tiff-reinspect": { request: CompleteTiffReinspectRequest; reply: OkReply };
  "claim-hygiene-scan": { request: NoFields; reply: ClaimStoredScanReply };
  "report-hygiene-findings": { request: ReportHygieneFindingsRequest; reply: ReportHygieneFindingsReply };
  "claim-style-guide-crawl": { request: NoFields; reply: ClaimStyleGuideCrawlReply };
  "complete-style-guide-crawl": { request: CompleteStyleGuideCrawlRequest; reply: CompleteStyleGuideCrawlReply };
  "claim-style-guide-pdf-text": { request: ClaimStyleGuidePdfTextRequest; reply: ClaimStyleGuidePdfTextReply };
  "transcribe-style-guide-pdf-page": { request: TranscribeStyleGuidePdfPageRequest; reply: TranscribeReply };
  "complete-style-guide-pdf-text": { request: CompleteStyleGuidePdfTextRequest; reply: CompleteStyleGuidePdfTextReply };
  "claim-pdf-backfill-batch": { request: NoFields; reply: ClaimPdfBackfillBatchReply };
  "transcribe-pdf-page": { request: TranscribePdfPageRequest; reply: TranscribeReply };
  "complete-pdf-backfill-batch": { request: CompletePdfBackfillBatchRequest; reply: CompletePdfBackfillBatchReply };
  "pdf-backfill-progress": { request: PdfBackfillProgressRequest; reply: OkReply };
  "complete-pdf-text-sample": { request: CompletePdfTextSampleRequest; reply: OkReply };
  "pdf-text-sample-progress": { request: PdfTextSampleProgressRequest; reply: PdfTextSampleProgressReply };
  "get-compat-audit-batch": { request: GetCompatAuditBatchRequest; reply: GetCompatAuditBatchReply };
  "clear-compat-thumbnails": { request: ClearCompatThumbnailsRequest; reply: ClearCompatThumbnailsReply };
  "complete-compat-audit": { request: CompleteCompatAuditRequest; reply: MaybeIgnoredReply };
  "update-compat-audit-preview": { request: UpdateCompatAuditPreviewRequest; reply: MaybeIgnoredReply };
  "complete-compat-audit-preview": { request: CompleteCompatAuditPreviewRequest; reply: MaybeIgnoredReply };
  "complete-ai-sentinel-scan": { request: CompleteAiSentinelScanRequest; reply: CompleteAiSentinelScanReply };
  "complete-blank-thumb-cleanup": { request: CompleteBlankThumbCleanupRequest; reply: CompleteBlankThumbCleanupReply };
  "claim-checkin-verifications": { request: ClaimCheckinVerificationsRequest; reply: ClaimCheckinVerificationsReply };
  "report-checkin-verification": { request: ReportCheckinVerificationRequest; reply: ReportCheckinVerificationReply };
  "claim-factory-approval-forms": { request: ClaimFactoryApprovalFormsRequest; reply: ClaimFactoryApprovalFormsReply };
  "complete-factory-approval-form": { request: CompleteFactoryApprovalFormRequest; reply: OkReply };
  "save-checkpoint": { request: SaveCheckpointRequest; reply: OkReply };
  "get-checkpoint": { request: NoFields; reply: GetCheckpointReply };
  "claim": { request: ClaimRequest; reply: ClaimReply };
  "complete": { request: CompleteRequest; reply: OkReply };
  "get-config": { request: GetConfigRequest; reply: GetConfigReply };
  "get-scan-roots": { request: NoFields; reply: GetScanRootsReply };
  "set-scan-roots": { request: SetScanRootsRequest; reply: OkReply };
  "ingestion-progress": { request: IngestionProgressRequest; reply: OkReply };
  "move-asset": { request: MoveAssetRequest; reply: MoveAssetReply };
  "reset-stale": { request: ResetStaleRequest; reply: ResetStaleReply };
  "trigger-scan": { request: NoFields; reply: TriggerScanReply };
}

export type AgentAction = keyof AgentMessages;

export interface AgentMessageInfo {
  /** Who sends it in the present code. "none" = no known caller; an old installed agent still might. */
  sentBy: "bridge" | "windows" | "both" | "none";
  /** What the caller must show. "none" for a one-time code or a public answer. */
  signIn: "agent key" | "deploy key" | "none";
  /** The server refuses any other agent type with 403. */
  onlyFor?: AgentType;
  purpose: string;
}

/** The order here is the order of the table in docs/API_CONTRACTS.md. */
export const AGENT_MESSAGES: Record<AgentAction, AgentMessageInfo> = {
  "register": { sentBy: "both", signIn: "agent key", purpose: "Refresh the agent's own record at start" },
  "pair": { sentBy: "both", signIn: "none", purpose: "Exchange a one-time pairing code for a permanent key" },
  "bootstrap": { sentBy: "none", signIn: "none", purpose: "Old name of `pair`" },
  "heartbeat": { sentBy: "both", signIn: "agent key", purpose: "Report health; receive settings and commands" },
  "report-update-status": { sentBy: "both", signIn: "agent key", purpose: "Report how a self-update went" },
  "get-latest-build": { sentBy: "windows", signIn: "none", purpose: "Ask for the newest agent build" },
  "notify-build": { sentBy: "none", signIn: "deploy key", purpose: "Record a new agent build" },
  "check-changed": { sentBy: "bridge", signIn: "agent key", purpose: "Ask which scanned files are new, changed or need a picture" },
  "ingest": { sentBy: "bridge", signIn: "agent key", purpose: "Add, update or move one file" },
  "retire-stale-asset": { sentBy: "bridge", signIn: "agent key", purpose: "Hide a duplicate record whose file is gone" },
  "list-live-asset-paths": { sentBy: "bridge", signIn: "agent key", purpose: "Page through all live records after a scan" },
  "retire-missing-assets": { sentBy: "bridge", signIn: "agent key", purpose: "Hide records of moved files; mark or unmark missing ones" },
  "scan-progress": { sentBy: "bridge", signIn: "agent key", purpose: "Report the progress and end of a scan" },
  "clear-checkpoint": { sentBy: "bridge", signIn: "agent key", purpose: "Remove a leftover scan checkpoint" },
  "load-ai-ignore-list": { sentBy: "bridge", signIn: "agent key", purpose: "Load the `.ai` files to skip" },
  "mark-ai-ignored": { sentBy: "bridge", signIn: "agent key", purpose: "Add an `.ai` file to skip" },
  "update-asset": { sentBy: "windows", signIn: "agent key", purpose: "Store the second page picture of a PDF" },
  "queue-render": { sentBy: "bridge", signIn: "agent key", purpose: "Ask for a picture from the Windows agent" },
  "claim-render": { sentBy: "windows", signIn: "agent key", purpose: "Take the next picture job" },
  "complete-render": { sentBy: "windows", signIn: "agent key", purpose: "Report a picture job's result" },
  "claim-sg-render": { sentBy: "windows", signIn: "agent key", purpose: "Take the next style guide picture job" },
  "complete-sg-render": { sentBy: "windows", signIn: "agent key", purpose: "Report a style guide picture job's result" },
  "report-path-test": { sentBy: "bridge", signIn: "agent key", purpose: "Answer the `test_paths` command" },
  "report-dir-browse": { sentBy: "both", signIn: "agent key", purpose: "Answer the `browse_dir` command" },
  "report-snapshot-versions": { sentBy: "bridge", signIn: "agent key", purpose: "Answer the `snapshot_versions` command" },
  "report-snapshot-restore": { sentBy: "bridge", signIn: "agent key", purpose: "Answer the `snapshot_restore` command" },
  "claim-sibling-scan": { sentBy: "bridge", signIn: "agent key", purpose: "Take a request to list the pictures beside a file" },
  "complete-sibling-scan": { sentBy: "bridge", signIn: "agent key", purpose: "Answer that request" },
  "claim-tiff-scan": { sentBy: "windows", signIn: "agent key", purpose: "Take a requested TIFF scan" },
  "report-tiff-scan": { sentBy: "windows", signIn: "agent key", purpose: "Report TIFF files found, progress and the end" },
  "claim-tiff-job": { sentBy: "windows", signIn: "agent key", purpose: "Take a TIFF compression job" },
  "complete-tiff-job": { sentBy: "windows", signIn: "agent key", purpose: "Report a TIFF compression job's result" },
  "claim-tiff-reinspect": { sentBy: "windows", signIn: "agent key", purpose: "Take compressed TIFF files whose dates must be read again" },
  "complete-tiff-reinspect": { sentBy: "windows", signIn: "agent key", purpose: "Report those dates" },
  "claim-hygiene-scan": { sentBy: "windows", signIn: "agent key", purpose: "Take a requested check of `.ai` files" },
  "report-hygiene-findings": { sentBy: "windows", signIn: "agent key", purpose: "Report its findings, progress and end" },
  "claim-style-guide-crawl": { sentBy: "bridge", signIn: "agent key", purpose: "Take a requested style guide crawl" },
  "complete-style-guide-crawl": { sentBy: "bridge", signIn: "agent key", purpose: "Report crawled files and the end; repeat while asked to" },
  "claim-style-guide-pdf-text": {
    sentBy: "windows",
    signIn: "agent key",
    onlyFor: "windows-render",
    purpose: "Take style guide PDFs to read",
  },
  "transcribe-style-guide-pdf-page": {
    sentBy: "windows",
    signIn: "agent key",
    onlyFor: "windows-render",
    purpose: "Have the server read one style guide page (paid)",
  },
  "complete-style-guide-pdf-text": { sentBy: "windows", signIn: "agent key", purpose: "Report the text of style guide PDFs" },
  "claim-pdf-backfill-batch": { sentBy: "both", signIn: "agent key", purpose: "Take tech packs and licensing sheets to read" },
  "transcribe-pdf-page": { sentBy: "both", signIn: "agent key", purpose: "Have the server read one PDF page (paid)" },
  "complete-pdf-backfill-batch": { sentBy: "both", signIn: "agent key", purpose: "Report their text" },
  "pdf-backfill-progress": { sentBy: "both", signIn: "agent key", purpose: "Report which PDF is being read" },
  "complete-pdf-text-sample": { sentBy: "both", signIn: "agent key", purpose: "Report the text of a PDF sample" },
  "pdf-text-sample-progress": { sentBy: "both", signIn: "agent key", purpose: "Report the progress of a PDF sample" },
  "get-compat-audit-batch": { sentBy: "both", signIn: "agent key", purpose: "Page through `.ai` files that have a picture" },
  "clear-compat-thumbnails": { sentBy: "both", signIn: "agent key", purpose: "Remove placeholder pictures" },
  "complete-compat-audit": { sentBy: "both", signIn: "agent key", purpose: "Report the end of that audit" },
  "update-compat-audit-preview": { sentBy: "both", signIn: "agent key", purpose: "Report placeholder pictures found so far" },
  "complete-compat-audit-preview": { sentBy: "both", signIn: "agent key", purpose: "Report the end of that preview" },
  "complete-ai-sentinel-scan": { sentBy: "bridge", signIn: "agent key", purpose: "Report `.ai` files saved without PDF content" },
  "complete-blank-thumb-cleanup": { sentBy: "bridge", signIn: "agent key", purpose: "Report blank pictures" },
  "claim-checkin-verifications": { sentBy: "bridge", signIn: "agent key", purpose: "Get check-ins whose file must be confirmed on disk" },
  "report-checkin-verification": { sentBy: "bridge", signIn: "agent key", purpose: "Report whether the file arrived" },
  "claim-factory-approval-forms": {
    sentBy: "windows",
    signIn: "agent key",
    onlyFor: "windows-render",
    purpose: "Take factory approval forms to read",
  },
  "complete-factory-approval-form": {
    sentBy: "windows",
    signIn: "agent key",
    onlyFor: "windows-render",
    purpose: "Report what a form says",
  },
  "save-checkpoint": { sentBy: "none", signIn: "agent key", purpose: "Store how far a scan got" },
  "get-checkpoint": { sentBy: "none", signIn: "agent key", purpose: "Read the agent's own checkpoint" },
  "claim": { sentBy: "none", signIn: "agent key", purpose: "Take jobs from the old processing queue" },
  "complete": { sentBy: "none", signIn: "agent key", purpose: "Report a job of the old processing queue" },
  "get-config": { sentBy: "none", signIn: "agent key", purpose: "Read named settings" },
  "get-scan-roots": { sentBy: "none", signIn: "agent key", purpose: "Read the scan folders in the agent's record" },
  "set-scan-roots": { sentBy: "none", signIn: "agent key", purpose: "Store scan folders in the agent's record" },
  "ingestion-progress": { sentBy: "none", signIn: "agent key", purpose: "Store intake progress" },
  "move-asset": { sentBy: "none", signIn: "agent key", purpose: "Move one record to a new path" },
  "reset-stale": { sentBy: "none", signIn: "agent key", purpose: "Free stuck jobs of the old processing queue" },
  "trigger-scan": { sentBy: "none", signIn: "agent key", purpose: "Ask for a scan" },
};
